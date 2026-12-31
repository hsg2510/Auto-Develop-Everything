import { createHash } from 'node:crypto';
import { cp } from 'node:fs/promises';
import path from 'node:path';
import {
    AGENT_CONTRACT,
    agentManifestSchema,
    agentReportSchema,
    id as runIdSchema,
    originStateSchema,
    registrationSchema,
    type AgentManifest,
    type AgentPlace,
    type AgentReport,
    type OriginState,
    type Registration,
} from '@ade/contracts';
import type {
    AgentBrief,
    AgentFolders,
    AgentStorePort,
    ModuleFiles,
    OriginRecordPort,
    SealedAgent,
} from '@ade/ports';
import { renderBrief } from './brief.js';
import { digestOf, Enclosure, lies, realPlace, versioned, type Files } from './files.js';
import { json, MANIFEST, manifestOf, plainFiles, registrationIn } from './manifest.js';
import { overviewOf, type AgentOverview } from './overview.js';
import { renderReport } from './report.js';

export { ProjectOriginals } from './originals.js';
export { ProjectSettings } from './settings.js';
export type { AgentOverview } from './overview.js';

export interface AgentFilesOptions {
    /** Holds one folder for each project. */
    readonly home: string;
    /** How to write checks. Shown to every author. */
    readonly guide: string;
    /** Also receives the reports of runs, unless it lies inside of the project. */
    readonly mirror?: string;
    /** Where an earlier version kept the agents. Read once for each project, and never changed. */
    readonly before?: string | undefined;
}
/** `left`: older folder with something that was not taken over, which the user has to know. */
export interface Inheritance {
    readonly taken: boolean;
    readonly left: string | null;
}
const ORIGIN = 'origin.json';

function modulesOf(files: Files): ReadonlyMap<string, string> {
    const shared = [...files].filter(([name]) => name.startsWith('lib/'));
    const checks = [...files].filter(([name]) => name.startsWith('checks/'));
    return new Map(
        checks.map(([name, text]) => [
            path.posix.basename(name, '.mjs'),
            digestOf(new Map([...shared, [name, text]])),
        ])
    );
}
function sealedOf(id: string, folder: string, files: Files): SealedAgent {
    return { id, folder, manifest: manifestOf(files), modules: modulesOf(files) };
}
/** Readable, and different for two projects with the same name. */
function folderName(project: string): string {
    const slug = path
        .basename(project)
        .replaceAll(/[^\w-]+/gu, '-')
        .slice(0, 40);
    return `${slug}-${createHash('sha256').update(project).digest('hex').slice(0, 10)}`;
}

function backupName(label: string): string {
    return `backups/${new Date().toISOString().replaceAll(/[:.]/gu, '-')}-${label}`;
}

/** Whether other checks were registered in the older folder after those that are in use here. */
async function isLater(old: Enclosure, own: Enclosure): Promise<boolean> {
    const [theirs, mine] = await Promise.all(
        [old, own].map((folder) => registrationIn(folder).catch(() => null))
    );
    if (!theirs) return false;
    return theirs.registeredAt > (mine?.registeredAt ?? 0) && theirs.id !== mine?.id;
}
async function copyRegistration(
    old: Enclosure,
    own: Enclosure
): Promise<'none' | 'copied' | 'unusable'> {
    const registration = await registrationIn(old).catch(() => null);
    if (registration === undefined) return 'none';
    if (registration === null) return 'unusable';
    const version = 'versions/' + registration.id;
    const files = await old.version(version).catch(() => null);
    if (!files || digestOf(files) !== registration.id) return 'unusable';
    await own.putVersion(version, files);
    await own.put('current.json', json(registration));
    return 'copied';
}

/** One folder per project. Only `current.json` decides which version is in use. */
export class AgentFiles implements AgentStorePort, OriginRecordPort {
    constructor(private readonly options: AgentFilesOptions) {}

    async locate(place: AgentPlace): Promise<AgentFolders> {
        const own = await this.#own(place);
        return {
            root: own.root,
            draft: await own.path('draft'),
            brief: await own.path('brief', 'brief.md'),
        };
    }
    async prepare(place: AgentPlace, brief: AgentBrief): Promise<AgentFolders> {
        const own = await this.#own(place);
        const project = await realPlace(path.resolve(place.project));
        await own.put('brief/brief.md', renderBrief(project, brief));
        await own.put('brief/facts.json', json(brief.facts));
        await own.put('brief/GUIDE.md', this.options.guide);
        const about = { name: 'ade-qa-agent', private: true, type: 'module', dependencies: {} };
        await own.put('package.json', json({ ...about, ade: { contract: AGENT_CONTRACT } }));
        // An author may be in the middle of something.
        if ((await own.text('draft/' + MANIFEST)) === undefined)
            await own.putVersion('draft', await this.#seed(place, own));
        return this.locate(place);
    }
    async current(place: AgentPlace): Promise<Registration | undefined> {
        return registrationIn(await this.#own(place));
    }
    async open(place: AgentPlace, { id }: Registration): Promise<SealedAgent> {
        const own = await this.#own(place);
        const files = await own.version('versions/' + id).catch(() => null);
        if (!files || digestOf(files) !== id) throw new Error('QA agent files changed');
        return sealedOf(id, await own.path('versions', id), files);
    }
    async seal(place: AgentPlace, given?: ModuleFiles): Promise<SealedAgent> {
        const own = await this.#own(place);
        const files = given ?? (await this.read(place));
        const id = digestOf(files);
        const name = 'versions/' + id;
        const sealed = sealedOf(id, await own.path('versions', id), files);
        const known = await own.version(name).catch(() => null);
        if (known && digestOf(known) === id) return sealed;
        // Somebody has changed the files of this version. The draft has the right ones.
        await own.drop(name);
        const temp = name + '.tmp';
        await own.drop(temp);
        await own.putVersion(temp, files);
        await own.move(temp, name);
        return sealed;
    }
    async register(place: AgentPlace, registration: Registration): Promise<void> {
        const own = await this.#own(place);
        await own.put('current.json', json(registrationSchema.parse(registration)));
    }

    async read(place: AgentPlace): Promise<Files> {
        const own = await this.#own(place);
        const files = await own.version('draft');
        if (!files) throw new Error('Agent draft missing');
        return files;
    }
    async write(place: AgentPlace, files: Files, manifest: AgentManifest): Promise<void> {
        const own = await this.#own(place);
        const modules = [...files].filter(([name]) => name !== MANIFEST);
        if (modules.some(([name]) => !versioned.test(name))) throw new Error('Agent draft invalid');
        for (const [name, text] of modules) await own.put('draft/' + name, text);
        await own.put('draft/' + MANIFEST, json(agentManifestSchema.parse(manifest)));
    }
    async reject(place: AgentPlace, names: readonly string[]): Promise<void> {
        const own = await this.#own(place);
        const files = await this.read(place);
        for (const name of names) {
            const text = files.get(name);
            if (text === undefined || name === MANIFEST) continue;
            await own.put('rejected/' + name, text);
            await own.drop('draft/' + name);
        }
    }

    async capture(
        place: AgentPlace,
        runId: string,
        name: string,
        data: Uint8Array
    ): Promise<string> {
        const own = await this.#own(place);
        const webp = Buffer.from(data.subarray(8, 12)).toString('latin1') === 'WEBP';
        const file = `${name.replaceAll(/[^\w-]+/gu, '-')}.${webp ? 'webp' : 'png'}`;
        await own.put(`runs/${runIdSchema.parse(runId)}/${file}`, data);
        return file;
    }
    async publish(place: AgentPlace, input: AgentReport): Promise<readonly string[]> {
        const report = agentReportSchema.parse(input);
        const own = await this.#own(place);
        const name = 'runs/' + report.runId;
        const texts = { 'report.json': json(report), 'report.md': renderReport(report) };
        for (const [file, text] of Object.entries(texts)) await own.put(`${name}/${file}`, text);
        const folder = await own.path(name);
        const copy = await this.#mirrored(place, report.runId);
        if (copy !== undefined) await cp(folder, copy, { recursive: true });
        return Object.keys(texts).map((file) => path.join(copy ?? folder, file));
    }

    identify(files: ModuleFiles): string {
        return digestOf(plainFiles(files));
    }
    async origin(place: AgentPlace): Promise<OriginState> {
        const own = await this.#own(place);
        const text = await own.text(ORIGIN);
        if (text === undefined) return { version: 1, base: null, known: [] };
        try {
            return originStateSchema.parse(JSON.parse(text));
        } catch {
            throw new Error('Project data is newer');
        }
    }
    async remember(place: AgentPlace, state: OriginState): Promise<void> {
        const own = await this.#own(place);
        await own.put(ORIGIN, json(originStateSchema.parse(state)));
    }
    /** A draft without any module has not been begun. */
    async draft(place: AgentPlace): Promise<ModuleFiles | 'unreadable' | undefined> {
        const own = await this.#own(place);
        const files = await own.version('draft').catch((error: unknown) => {
            if (error instanceof Error && error.message === 'Agent draft invalid') return null;
            throw error;
        });
        if (files === null) return 'unreadable';
        const begun = [...(files?.keys() ?? [])].some((name) => name !== MANIFEST);
        return begun || (files && !this.#untouched(files)) ? files : undefined;
    }
    async registered(place: AgentPlace): Promise<ModuleFiles | undefined> {
        const registration = await this.current(place);
        if (registration === undefined) return undefined;
        await this.open(place, registration);
        const own = await this.#own(place);
        return own.version('versions/' + registration.id);
    }
    async replaceDraft(place: AgentPlace, files: ModuleFiles): Promise<void> {
        const own = await this.#own(place);
        await own.drop('draft.tmp');
        await own.putVersion('draft.tmp', files);
        await own.drop('draft');
        await own.move('draft.tmp', 'draft');
    }
    async setAside(place: AgentPlace): Promise<string> {
        const own = await this.#own(place);
        const name = backupName('draft');
        await own.folder('backups');
        await own.move('draft', name);
        return own.path(name);
    }
    async backUp(place: AgentPlace, label: string, files: ModuleFiles): Promise<string> {
        const own = await this.#own(place);
        const name = backupName(label);
        for (const [file, text] of files) await own.put(`${name}/${file}`, text);
        return own.path(name);
    }
    /** Takes over what an earlier version has registered, unless there is something already. */
    async inherit(place: AgentPlace): Promise<Inheritance> {
        const { before } = this.options;
        if (before === undefined) return { taken: false, left: null };
        const own = await this.#own(place);
        const old = await this.#own(place, before);
        for (const name of ['current.json', 'draft', ORIGIN])
            if (await own.has(name))
                return { taken: false, left: (await isLater(old, own)) ? old.root : null };
        const registered = await copyRegistration(old, own);
        // Last, because a draft alone would look like work that has begun here.
        const draft = await old.version('draft').catch(() => null);
        if (draft) await own.putVersion('draft', draft);
        const lost = registered === 'unusable' || draft === null;
        const taken = registered === 'copied' || Boolean(draft);
        return { taken, left: lost ? old.root : null };
    }
    /** Where everything of this project lies. Creates nothing. */
    async overview(place: AgentPlace): Promise<AgentOverview> {
        return overviewOf(await this.#own(place));
    }

    #untouched(files: ModuleFiles): boolean {
        const empty: AgentManifest = { version: AGENT_CONTRACT, excluded: [], defects: [] };
        return this.identify(files) === digestOf(new Map([[MANIFEST, json(empty)]]));
    }
    async #own({ project, name }: AgentPlace, given = this.options.home): Promise<Enclosure> {
        const inspected = await realPlace(path.resolve(project));
        const home = await realPlace(path.resolve(given));
        const root = path.join(home, name ?? folderName(inspected));
        // Neither may hold the other: the files of one would then belong to both.
        if (lies(root, inspected) || lies(inspected, root))
            throw new Error('Agent folder inside project');
        const own = new Enclosure(home, root);
        await own.path();
        return own;
    }
    /** A tool that starts runs may look for the reports where those of an ordinary run are. */
    async #mirrored({ project }: AgentPlace, runId: string): Promise<string | undefined> {
        const { mirror } = this.options;
        if (mirror === undefined) return undefined;
        const folder = await realPlace(path.resolve(mirror, 'qa', runId));
        return lies(folder, await realPlace(path.resolve(project))) ? undefined : folder;
    }
    async #seed(place: AgentPlace, own: Enclosure): Promise<Files> {
        const registration = await this.current(place).catch(() => null);
        const sealed = registration && (await this.open(place, registration).catch(() => null));
        const files = sealed && (await own.version('versions/' + sealed.id));
        const empty: AgentManifest = { version: AGENT_CONTRACT, excluded: [], defects: [] };
        return files ?? new Map([[MANIFEST, json(empty)]]);
    }
}
