import type { AgentPlace, ProjectRun, SetupRequest } from '@ade/contracts';
import type {
    OriginalsState,
    ProjectAdoption,
    ProjectQaReceipt,
    RestoreResult,
    SaveResult,
    SetupResult,
} from '@ade/ports';
import type { AdoptionDependencies } from './dependencies.js';
import { Originals } from './originals.js';
import { ProjectQa } from './qa.js';
import { ProjectSetup } from './setup.js';

export type { AdoptionDependencies } from './dependencies.js';

/** One entry to everything that joins a project with its version of ADE and with its checks. */
export class Adoption implements ProjectAdoption {
    readonly #setup: ProjectSetup;
    readonly #originals: Originals;
    readonly #qa: ProjectQa;
    constructor(deps: AdoptionDependencies) {
        this.#setup = new ProjectSetup(deps);
        this.#originals = new Originals(deps);
        this.#qa = new ProjectQa(deps, this.#originals);
    }
    init(request: SetupRequest): Promise<SetupResult> {
        return this.#setup.init(request);
    }
    update(request: SetupRequest): Promise<SetupResult> {
        return this.#setup.update(request);
    }
    state(place: AgentPlace): Promise<OriginalsState> {
        return this.#originals.state(place);
    }
    restore(place: AgentPlace, discardDraft = false): Promise<RestoreResult> {
        return this.#originals.restore(place, discardDraft);
    }
    save(place: AgentPlace, replace = false): Promise<SaveResult> {
        return this.#originals.save(place, replace);
    }
    qa(request: ProjectRun, signal?: AbortSignal): Promise<ProjectQaReceipt> {
        const { project, name } = request;
        const place = name === undefined ? { project } : { project, name };
        return this.#qa.run(place, request, signal);
    }
}
