import type { AgentPlace, ProjectConfig, SetupRequest } from '@ade/contracts';
import type { AdeArchive, ModuleFiles, SetupResult } from '@ade/ports';
import type { AdoptionDependencies } from './dependencies.js';
import { configText, hasOldAddress } from './pin.js';

const LAUNCHER = 'ade.mjs';
const LOCK = 'ade.lock.json';
const CONFIG = 'config.json';
const IGNORE = '.gitignore';
const RULES = 'develop.md';
const MANIFEST = 'qa/agent.json';
/** Everything stays out of Git, unless a line of its own lets it in. */
const ignore = [
    '# 허용한 파일만 Git에 남긴다. 검사는 ade project save가 한 줄씩 더한다.',
    '*',
    '!/' + IGNORE,
    '!/' + CONFIG,
    '!/' + LAUNCHER,
    '!/' + LOCK,
    '!/qa/',
    '!/' + MANIFEST,
    '!/qa/checks/',
    '!/qa/lib/',
    '',
].join('\n');
const empty = JSON.stringify({ version: 1, excluded: [], defects: [] }, null, 4) + '\n';

/** Puts a version of ADE into a project. Touches nothing but the `.ade` folder. */
export class ProjectSetup {
    constructor(
        private readonly deps: Pick<
            AdoptionDependencies,
            'archives' | 'settings' | 'originals' | 'records'
        >
    ) {}

    async init(request: SetupRequest): Promise<SetupResult> {
        const { settings } = this.deps;
        const config = await settings.config(request.project);
        const archive = await this.#archive(request, config);
        if (config && config.ade.sha256.toLowerCase() !== archive.sha256)
            throw new Error('Project already pinned');
        return this.#apply(request, archive);
    }
    async update(request: SetupRequest): Promise<SetupResult> {
        const config = await this.deps.settings.config(request.project);
        if (config === undefined) throw new Error('Project not set up');
        return this.#apply(request, await this.#archive(request, config));
    }

    #archive(request: SetupRequest, config: ProjectConfig | undefined): Promise<AdeArchive> {
        const { archives } = this.deps;
        const { registryVersion } = request;
        if (registryVersion !== undefined) return archives.fetch(registryVersion);
        if (request.archive !== undefined) return archives.inspect(request.archive);
        if (config === undefined) throw new Error('ADE archive missing');
        return archives.locate(request.project, config);
    }
    async #apply(request: SetupRequest, archive: AdeArchive): Promise<SetupResult> {
        const { archives, settings, originals, records } = this.deps;
        const { project, name } = request;
        const place: AgentPlace = name === undefined ? { project } : { project, name };
        const launcher = await settings.text(project, LAUNCHER);
        const edited = launcher !== undefined && !archives.generated(launcher);
        if (edited && !request.replace) throw new Error('Project launcher changed');
        const checks = await this.#checks(request, place);
        const files = await this.#files(project, archive);
        const names = [...files.keys(), ...[...checks.keys()].map((file) => 'qa/' + file)];
        const before = await this.#texts(project, names);
        const pinned = await settings.config(project);
        const kept = before.get(IGNORE) === undefined ? await this.#sharedFiles(project) : [];
        // A version that cannot be installed here must not be written down.
        const runtime = request.install ? await archives.install(archive) : null;
        if (edited) await records.backUp(place, 'launcher', new Map([[LAUNCHER, launcher]]));
        if (checks.size > 0) await originals.write(project, checks);
        const ignored = await this.#write(project, files, [...names, MANIFEST, ...kept]);
        const lists = compared(before, await this.#texts(project, names));
        const hidden = [...ignored, ...(await originals.hidden(project))];
        const { version, sha256, source } = archive;
        const about = { version, sha256, registry: source?.registry ?? null, runtime };
        const urlToCheck = hasOldAddress(pinned?.ade, archive);
        return { ...about, ...lists, ignored: hidden, urlToCheck };
    }
    /** Keep existing sources visible when introducing the default allowlist. */
    async #sharedFiles(project: string): Promise<string[]> {
        const { originals, settings } = this.deps;
        const shared = await originals.read(project);
        const files = [...(shared?.keys() ?? [])].map((file) => 'qa/' + file);
        if (await settings.isShared(project, RULES)) files.push(RULES);
        if (await settings.isShared(project, 'quality.json')) files.push('quality.json');
        return files;
    }
    /** The rules come first: when they cannot be extended, the version stays as it was. */
    async #write(project: string, files: ModuleFiles, shown: readonly string[]) {
        const { settings } = this.deps;
        const [rules, others] = [true, false].map(
            (wanted) => new Map([...files].filter(([name]) => (name === IGNORE) === wanted))
        );
        await settings.write(project, rules ?? new Map());
        const ignored = await settings.show(project, shown);
        await settings.write(project, others ?? new Map());
        return ignored;
    }
    /** What this version needs in the project, with the pin at the end. */
    async #files(project: string, archive: AdeArchive): Promise<ModuleFiles> {
        const { settings } = this.deps;
        const config = configText(await settings.text(project, CONFIG), archive, project);
        return new Map([
            [IGNORE, (await settings.text(project, IGNORE)) ?? ignore],
            [LOCK, archive.lock],
            [LAUNCHER, archive.launcher],
            [CONFIG, config],
        ]);
    }
    async #texts(project: string, names: readonly string[]) {
        const texts = new Map<string, string | undefined>();
        for (const name of names) texts.set(name, await this.deps.settings.text(project, name));
        return texts;
    }
    /** Checks that the project has to get. Empty when it has its own. */
    async #checks(request: SetupRequest, place: AgentPlace): Promise<ModuleFiles> {
        const { originals, records } = this.deps;
        const there = await originals.read(request.project);
        if (request.from !== undefined) {
            const nothing = records.identify(new Map([['agent.json', empty]]));
            // Reasons for exclusions and shared modules are work as well.
            if (there !== undefined && records.identify(there) !== nothing)
                throw new Error('QA originals exist');
            return originals.readAgent(request.from);
        }
        if (there !== undefined) return new Map();
        const registered = await records.registered(place).catch(() => null);
        return registered ?? new Map([['agent.json', empty]]);
    }
}
function compared(
    before: ReadonlyMap<string, string | undefined>,
    after: ReadonlyMap<string, string | undefined>
): Pick<SetupResult, 'created' | 'updated' | 'unchanged'> {
    const kinds = Map.groupBy([...after], ([name, text]) => {
        const old = before.get(name);
        if (old === undefined) return 'created';
        return old === text ? 'unchanged' : 'updated';
    });
    const of = (kind: 'created' | 'updated' | 'unchanged') =>
        (kinds.get(kind) ?? []).map(([name]) => '.ade/' + name);
    return { created: of('created'), updated: of('updated'), unchanged: of('unchanged') };
}
