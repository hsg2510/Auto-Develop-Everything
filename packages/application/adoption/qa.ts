import { agentRunSchema, agentVisitSchema, type AgentPlace, type ProjectRun } from '@ade/contracts';
import type { ProjectQaReceipt, RunningApp } from '@ade/ports';
import type { AdoptionDependencies } from './dependencies.js';
import type { Originals } from './originals.js';

/** Proves the originals where that is still to be done, and runs them. One call for the project. */
export class ProjectQa {
    constructor(
        private readonly deps: Pick<
            AdoptionDependencies,
            'apps' | 'originals' | 'settings' | 'workshop'
        >,
        private readonly keeper: Originals
    ) {}

    async run(
        place: AgentPlace,
        request: ProjectRun,
        signal?: AbortSignal
    ): Promise<ProjectQaReceipt> {
        const restored = await this.keeper.restore(place);
        const { originals, checks, registered } = restored;
        const files = await this.deps.originals.read(place.project);
        if (originals === null || checks.length === 0 || files === undefined)
            throw new Error('QA originals missing');
        if (registered === 'unsaved') throw new Error('QA registration not saved');
        const app = await this.#app(place, request, signal);
        try {
            const { only, e2e, ...visit } = agentRunSchema.parse({ ...request, url: app.url });
            const enrolled =
                registered === 'same'
                    ? null
                    : await this.deps.workshop.enroll(agentVisitSchema.parse(visit), files, signal);
            const refused = enrolled !== null && enrolled.registered === null;
            const run = refused
                ? null
                : await this.deps.workshop.run(
                      { ...visit, only, ...(e2e === true ? { e2e } : {}) },
                      signal
                  );
            return { restored, enrolled, run };
        } finally {
            await app.stop();
        }
    }
    async #app(place: AgentPlace, request: ProjectRun, signal?: AbortSignal): Promise<RunningApp> {
        if (request.url !== undefined) return { url: request.url, stop: () => Promise.resolve() };
        const config = await this.deps.settings.config(place.project);
        if (config?.app === undefined) throw new Error('Project app not set');
        return this.deps.apps.start(place.project, config.app, signal);
    }
}
