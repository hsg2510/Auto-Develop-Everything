import path from 'node:path';
import { Adoption } from '@ade/adoption';
import type { AgentPlace, Provider } from '@ade/contracts';
import type {
    AgentEvent,
    OriginalsState,
    ProjectSourcesPort,
    QaAgentWorkshop,
    QaAuthorPort,
} from '@ade/ports';
import { AgentWorkshop } from '@ade/qa-agent';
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
function placeOf(given: string | undefined): { readonly home: string; readonly before?: string } {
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
    const ready = async ({ project, name }: AgentPlace): Promise<void> => {
        const own = name === undefined ? { project } : { project, name };
        const { left } = await store.inherit(own);
        if (left !== null) options.left?.(left);
    };
    return { store, workshop, archives, settings, adoption, ready, close };
}

/** Builds, keeps and runs the QA agent that belongs to one project. */
export function createQaWorkshop(options: QaWorkshopOptions): QaWorkshop {
    const { workshop, adoption, ready, close } = workshopParts(options);
    /** The checks of a fresh clone lie in the project. Its work folder gets them here. */
    const prepared = async <T>(place: AgentPlace, work: () => Promise<T>): Promise<T> => {
        const { project, name } = place;
        await ready(place);
        const restored = await adoption.restore(
            name === undefined ? { project } : { project, name }
        );
        options.restored?.(restored);
        return work();
    };
    return {
        setup: (place) => prepared(place, () => workshop.setup(place)),
        inspect: (place) => prepared(place, () => workshop.inspect(place)),
        validate: (visit, signal) => prepared(visit, () => workshop.validate(visit, signal)),
        enroll: (visit, files, signal) =>
            prepared(visit, () => workshop.enroll(visit, files, signal)),
        write: (visit, signal) => prepared(visit, () => workshop.write(visit, signal)),
        sync: (request, signal) => prepared(request, () => workshop.sync(request, signal)),
        run: (request, signal) => prepared(request, () => workshop.run(request, signal)),
        close,
    };
}
