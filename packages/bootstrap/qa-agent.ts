import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Adoption } from '@ade/adoption';
import { agentPlaceSchema, type AgentPlace, type Provider } from '@ade/contracts';
import type {
    AgentEvent,
    OriginalsState,
    ProjectSourcesPort,
    QaAgentWorkshop,
    QaProjectPort,
    QaAuthorPort,
} from '@ade/ports';
import { AgentWorkshop, projectTests } from '@ade/qa-agent';
import { AgentFiles, ProjectOriginals, ProjectSettings } from '@ade/qa-agent-files';
import { QaBrowserRuntime } from '@ade/qa-browser';
import { ProjectFiles } from '@ade/qa-files';
import { SandboxedChecks } from '@ade/qa-sandbox';
import { AdeArchives, adeHome, ProjectApps } from '@ade/runtime';
import { EnvironmentAccounts } from './credentials.js';
import { authorOf, DEFAULT_PROVIDER } from './providers.js';
import { NetworkTargetGuard } from './target.js';

export interface QaWorkshopOptions {
    /** How checks are written. Every author gets it. */
    readonly guide: string;
    /** Holds the agents of all projects, outside of them. */
    readonly home?: string | undefined;
    /** Also receives the reports of runs, unless it lies inside of the project. */
    readonly mirror?: string | undefined;
    readonly provider?: Provider | undefined;
    /** Used in place of the installed CLIs. */
    readonly author?: QaAuthorPort;
    readonly observe?: (event: AgentEvent) => void;
    /** Told how the originals, the draft and the registered checks relate before the work begins. */
    readonly restored?: (state: OriginalsState) => void;
    /** Told about a folder of an earlier version whose checks are not in use here. */
    readonly left?: ((folder: string) => void) | undefined;
}
export interface QaWorkshop extends QaAgentWorkshop {
    close(): Promise<void>;
}
type Excerpts = () => Promise<ProjectSourcesPort>;
// The compiler that reads a project takes a while to load.
const excerpts: Excerpts = async () => {
    const { ProjectExcerpts } = await import('@ade/source-analyzer');
    return new ProjectExcerpts(() => Date.now());
};
const sources: ProjectSourcesPort = {
    async read(project, paths) {
        const reader = await excerpts();
        return reader.read(project, paths);
    },
    async tests(project) {
        const reader = await excerpts();
        return reader.tests(project);
    },
    async facts(project) {
        const reader = await excerpts();
        return reader.facts(project);
    },
};
/** An agent that was given a place of its own is not looked for anywhere else. */
function placeOf(given?: string): { readonly home: string; readonly before?: string } {
    const chosen = given ?? process.env['ADE_QA_HOME'];
    if (chosen !== undefined && chosen !== '') return { home: chosen };
    // Version 0.6.0 kept them in the second folder.
    return { home: path.join(adeHome(), 'projects'), before: path.join(adeHome(), 'qa-agents') };
}

function workshopOf(options: QaWorkshopOptions, store: AgentFiles) {
    const { guide, provider = DEFAULT_PROVIDER, author, observe } = options;
    const guard = new NetworkTargetGuard();
    const browsers = new QaBrowserRuntime({
        accounts: new EnvironmentAccounts(),
        reachable: (url) => guard.check(url, true),
    });
    const workshop = new AgentWorkshop({
        guard,
        sources,
        store,
        project: new ProjectFiles(),
        host: new SandboxedChecks(),
        browser: () => browsers.browser(),
        author: author ?? authorOf(provider, guide),
        clock: { now: () => Date.now() },
        ...(observe === undefined ? {} : { observe }),
    });
    return { workshop, close: () => browsers.close() };
}
export interface WorkshopParts {
    readonly store: AgentFiles;
    readonly workshop: AgentWorkshop;
    readonly archives: AdeArchives;
    readonly settings: ProjectSettings;
    readonly adoption: Adoption;
    readonly ready: (place: AgentPlace) => Promise<void>;
    readonly close: () => Promise<void>;
}
function ownPlace({ project, name }: AgentPlace): AgentPlace {
    return name === undefined ? { project } : { project, name };
}

/** Everything around the agent of one project, joined once for both entries. */
export function workshopParts(options: QaWorkshopOptions): WorkshopParts {
    const { guide, home, mirror } = options;
    const store = new AgentFiles({
        ...placeOf(home),
        guide,
        ...(mirror === undefined ? {} : { mirror }),
    });
    const { workshop, close } = workshopOf(options, store);
    const archives = new AdeArchives(adeHome());
    const settings = new ProjectSettings();
    const adoption = new Adoption({
        archives,
        settings,
        workshop,
        originals: new ProjectOriginals(),
        records: store,
        apps: new ProjectApps(adeHome()),
    });
    /** What an earlier version has registered is there before anything looks for it. */
    const ready = async (place: AgentPlace): Promise<void> => {
        const { left } = await store.inherit(ownPlace(place));
        if (left !== null) options.left?.(left);
    };
    return { store, workshop, archives, settings, adoption, ready, close };
}

/** Builds, keeps and runs the QA agent that belongs to one project. */
export function createQaWorkshop(options: QaWorkshopOptions): QaWorkshop {
    const { workshop, adoption, ready, close } = workshopParts(options);
    /** The checks of a fresh clone lie in the project. Its work folder gets them here. */
    const prepared = async <T>(
        place: AgentPlace,
        work: (state: OriginalsState) => Promise<T>
    ): Promise<T> => {
        await ready(place);
        const restored = await adoption.restore(ownPlace(place));
        options.restored?.(restored);
        return work(restored);
    };
    return {
        setup: (place) => prepared(place, () => workshop.setup(place)),
        inspect: (place) => prepared(place, () => workshop.inspect(place)),
        validate: (visit, signal) => prepared(visit, () => workshop.validate(visit, signal)),
        enroll: (visit, files, signal) =>
            prepared(visit, () => workshop.enroll(visit, files, signal)),
        write: (visit, signal) => prepared(visit, () => workshop.write(visit, signal)),
        sync: (request, signal, e2e) =>
            prepared(request, ({ registered }) =>
                e2e === true && (registered === 'unsaved' || registered === 'outdated')
                    ? staleReceipt(workshop, request, registered)
                    : workshop.sync(request, signal, e2e)
            ),
        run: (request, signal) => prepared(request, () => workshop.run(request, signal)),
        close,
    };
}

// Never reprove an old copy just because an address was supplied.
async function staleReceipt(
    workshop: AgentWorkshop,
    request: AgentPlace,
    registered: 'unsaved' | 'outdated'
) {
    const { folders, changes } = await workshop.setup(request, true);
    const message =
        registered === 'unsaved'
            ? '등록한 검사를 검토하고 ade project save로 저장하세요.'
            : '원본이 바뀌었습니다. ade project e2e로 최신 원본을 등록하세요.';
    return {
        current: false,
        changes,
        folders,
        renewed: [],
        problems: [{ check: '.ade/qa', message }],
    };
}

export interface EvidenceOptions {
    readonly agentHome?: string;
    readonly agentName?: string;
}

/** Read only the sealed test descriptions. Never import project code or start a browser. */
export function projectWithChecks(options: EvidenceOptions = {}): QaProjectPort {
    const projectFiles = new ProjectFiles();
    return {
        saveBug: projectFiles.saveBug.bind(projectFiles),
        saveLedger: projectFiles.saveLedger.bind(projectFiles),
        async load(project) {
            const place = agentPlaceSchema.parse({ project, name: options.agentName });
            const state = await projectFiles.load(project);
            const files = await new ProjectOriginals().read(project);
            if (!files || ![...files.keys()].some((name) => name.startsWith('checks/')))
                return state;
            const store = new AgentFiles({ ...placeOf(options.agentHome), guide: '' });
            const current = await store.current(place);
            if (current?.id !== store.identify(files)) return state;
            await store.open(place, current);
            const e2e = await projectTests(project, state, current, sources);
            return { ...state, tests: [...state.tests, ...e2e] };
        },
    };
}

/** Describe shared originals in an ephemeral store. Do not read or modify any registration. */
export async function inspectOriginalChecks(project: string): Promise<{
    checks: { id: string; covers: readonly string[] }[];
    invalid: boolean;
}> {
    const files = await new ProjectOriginals().read(project);
    if (!files) return { checks: [], invalid: true };
    const host = new SandboxedChecks();
    await host.ready();
    const home = await mkdtemp(path.join(tmpdir(), 'ade-onboard-checks-'));
    try {
        const store = new AgentFiles({ home, guide: '' });
        const sealed = await store.seal(agentPlaceSchema.parse({ project }), files);
        const { cards, problems } = await host.describe(sealed.folder);
        return {
            checks: cards.map(({ id, covers }) => ({ id, covers })),
            invalid: problems.length > 0,
        };
    } finally {
        await rm(home, { recursive: true, force: true });
    }
}
