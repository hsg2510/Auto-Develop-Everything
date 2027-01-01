import { agentRunSchema, type AgentPlace, type AgentRun, type AgentVisit } from '@ade/contracts';
import type {
    AgentChanges,
    AgentReceipt,
    QaAgentWorkshop,
    SetupReceipt,
    SyncReceipt,
    ValidationReceipt,
} from '@ade/ports';
import { admit } from '@ade/qa';
import type { AgentDependencies } from './dependencies.js';
import { Prover } from './prover.js';
import { AgentRunner, type RunLimits } from './runner.js';
import { Validator, type Proving } from './validator.js';
import { cardsOf, ProjectView } from './view.js';
import { Visitor } from './visitor.js';
import { Writer } from './writer.js';

function placeOf({ project, name }: AgentPlace): AgentPlace {
    return name === undefined ? { project } : { project, name };
}
function isCurrent({ reprove, rewrite, remove, uncovered }: AgentChanges): boolean {
    return [reprove, rewrite, remove, uncovered].every((list) => list.length === 0);
}

export class AgentWorkshop implements QaAgentWorkshop {
    constructor(private readonly deps: AgentDependencies) {}

    async setup(request: AgentPlace, e2e = false): Promise<SetupReceipt> {
        const place = placeOf(request);
        const { store, sources } = this.deps;
        // Refuses a place inside of the project before anything is read or written.
        await store.locate(place);
        const current = await store.current(place);
        const cards = cardsOf(current);
        const view = await ProjectView.load(this.deps, place.project, cards);
        const coverage = view.coverage(cards, current?.manifest ?? { excluded: [] }, e2e);
        const changes = view.changes(current, e2e);
        const tests = await sources.tests(place.project);
        const folders = await store.prepare(place, {
            specs: view.specs,
            tests: view.state.tests,
            testFiles: tests.map(({ file }) => file),
            facts: await sources.facts(place.project),
            coverage,
            changes,
        });
        return { folders, coverage, changes };
    }
    async inspect(request: AgentPlace): Promise<ValidationReceipt> {
        const validator = new Validator(this.deps);
        const candidate = await validator.examine(placeOf(request));
        const problems = [...candidate.problems, ...validator.completeness(candidate)];
        return validator.receipt(candidate, [], problems);
    }
    async validate(visit: AgentVisit, signal?: AbortSignal): Promise<ValidationReceipt> {
        const { proving } = await this.#admitted(visit, signal);
        return new Validator(this.deps).validate(placeOf(visit), proving, visit.workers);
    }
    async enroll(
        visit: AgentVisit,
        files: ReadonlyMap<string, string>,
        signal?: AbortSignal
    ): Promise<ValidationReceipt> {
        const { proving } = await this.#admitted(visit, signal);
        return new Validator(this.deps, files).validate(placeOf(visit), proving, visit.workers);
    }
    async write(visit: AgentVisit, signal?: AbortSignal): Promise<ValidationReceipt> {
        const { proving, limits } = await this.#admitted(visit, signal);
        await this.deps.host.ready();
        const place = placeOf(visit);
        const { coverage } = await this.setup(place);
        const validator = new Validator(this.deps);
        const writer = new Writer(this.deps, validator, both(limits));
        const problems = await writer.write(place, proving);
        // A version in which something was given up must not replace the one in use.
        if (problems.length > 0)
            return { registered: null, proven: [], disputed: [], problems, coverage };
        return validator.validate(place, proving, visit.workers);
    }
    async sync(
        request: AgentPlace | AgentVisit,
        signal?: AbortSignal,
        e2e = false
    ): Promise<SyncReceipt> {
        const place = placeOf(request);
        const before = await this.deps.store.current(place);
        if (!before) throw new Error('QA agent missing');
        const { changes, folders } = await this.setup(place, e2e);
        if (!('url' in request) || changes.reprove.length === 0)
            return { current: isCurrent(changes), changes, renewed: [], problems: [], folders };
        // The same rules as in any other run decide what counts as proven again.
        const only = changes.reprove;
        const { report } = await this.run(agentRunSchema.parse({ ...request, only }), signal);
        const renewed = report.outcomes.filter((item) => item.renewed).map(({ check }) => check);
        const after = await this.setup(place, e2e);
        const problems = report.outcomes
            .filter(({ result }) => result !== 'passed')
            .map(({ check, reason, violations }) => ({
                check,
                message: reason ?? violations.map(({ actual }) => actual).join(' '),
            }));
        const { changes: left } = after;
        return { current: isCurrent(left), changes: left, renewed, problems, folders };
    }
    async run(request: AgentRun, signal?: AbortSignal): Promise<AgentReceipt> {
        const { origin, proving, limits } = await this.#admitted(request, signal);
        return new AgentRunner(this.deps, request).run(origin, proving, limits);
    }

    async #admitted(visit: AgentVisit, cancel: AbortSignal | undefined) {
        const { origin } = await admit(visit, this.deps.guard);
        const limits: RunLimits = { cancel, deadline: AbortSignal.timeout(visit.maxDurationMs) };
        const { host, browser, observe = () => null } = this.deps;
        const signal = both(limits);
        const proving: Proving = (folder) =>
            new Prover(new Visitor({ host, browser, folder, signal, entry: visit.url }), observe);
        return { origin, limits, proving };
    }
}
function both({ cancel, deadline }: RunLimits): AbortSignal {
    return cancel ? AbortSignal.any([cancel, deadline]) : deadline;
}
