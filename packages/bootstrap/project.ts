import { realpathSync } from 'node:fs';
import path from 'node:path';
import type { AgentPlace, SetupRequest } from '@ade/contracts';
import type { OriginalsState, ProjectAdoption, RuntimeState } from '@ade/ports';
import { installChromium } from '@ade/qa-browser';
import type { AgentOverview } from '@ade/qa-agent-files';
import {
    adeHome,
    compareVersions,
    dataFolder,
    FIRST_WITH_PROJECTS,
    LauncherError,
    projectKey,
} from '@ade/runtime';
import { workshopParts, type QaWorkshopOptions, type WorkshopParts } from './qa-agent.js';

/** Where a project keeps what its runs leave behind. Undefined unless it names a version of ADE. */
export function projectData(start: string): string | undefined {
    return dataFolder(adeHome(), start);
}
/** Text that may be shown as it is: it says what to do and holds no input. */
export function launcherTrouble(error: unknown): string | undefined {
    return error instanceof LauncherError ? error.message : undefined;
}

/** Whether a version has the commands of `ade project`. */
export function managesProjects(version: string): boolean {
    return compareVersions(version, FIRST_WITH_PROJECTS) >= 0;
}

interface PinnedVersion extends RuntimeState {
    readonly version: string;
    readonly sha256: string;
    /** Null when the archive has to be handed over as a file. */
    readonly registry: string | null;
}
export interface ProjectStatus {
    readonly project: string;
    readonly home: string;
    readonly pinned: PinnedVersion | null;
    readonly checks: OriginalsState;
    readonly paths: AgentOverview & { readonly data: string };
}
export interface ProjectDesk extends ProjectAdoption {
    /** Writes nothing. */
    status(place: AgentPlace): Promise<ProjectStatus>;
    installBrowser(withDeps?: boolean): void;
    close(): Promise<void>;
}
async function statusOf(parts: WorkshopParts, place: AgentPlace): Promise<ProjectStatus> {
    const { adoption, archives, settings, store } = parts;
    const project = realpathSync(path.resolve(place.project));
    const config = await settings.config(project);
    const lock = await settings.text(project, 'ade.lock.json');
    const pinned = config && {
        version: config.ade.version,
        sha256: config.ade.sha256,
        registry: config.ade.registry ?? null,
        ...(await archives.state(config, lock)),
    };
    const home = adeHome();
    const data = path.join(home, 'projects', projectKey(project), 'data');
    const paths = { ...(await store.overview(place)), data };
    return { project, home, pinned: pinned ?? null, checks: await adoption.state(place), paths };
}
/** An older version goes on in its own folder. A copy made now would soon be out of date. */
async function takesOver(parts: WorkshopParts, request: SetupRequest): Promise<boolean> {
    const { archives, settings } = parts;
    if (request.registryVersion !== undefined) {
        const { version } = await archives.fetch(request.registryVersion);
        return managesProjects(version);
    }
    if (request.archive === undefined) {
        const config = await settings.config(request.project);
        return config !== undefined && managesProjects(config.ade.version);
    }
    const { version } = await archives.inspect(request.archive);
    return managesProjects(version);
}
function setupOf(parts: WorkshopParts): Pick<ProjectDesk, 'init' | 'update'> {
    const { adoption, ready } = parts;
    return {
        init: async (request) => {
            if (await takesOver(parts, request)) await ready(request);
            return adoption.init(request);
        },
        update: async (request) => {
            const result = await adoption.update(request);
            if (managesProjects(result.version)) await ready(request);
            return result;
        },
    };
}
export function createProjectDesk(options: QaWorkshopOptions): ProjectDesk {
    const parts = workshopParts(options);
    const { adoption, ready, close } = parts;
    return {
        status: (place) => statusOf(parts, place),
        ...setupOf(parts),
        state: (place) => adoption.state(place),
        restore: async (place, discard) => {
            await ready(place);
            return adoption.restore(place, discard);
        },
        save: async (place, replace) => {
            await ready(place);
            return adoption.save(place, replace);
        },
        qa: async (request, signal) => {
            await ready(request);
            return adoption.qa(request, signal);
        },
        installBrowser: installChromium,
        close,
    };
}
