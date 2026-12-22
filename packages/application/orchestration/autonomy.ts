import type {
    AutonomyView,
    ExperimentRecord,
    HypothesisRecord,
    LedgerChange,
    RecoveryRecord,
    SessionRecord,
    WorkerRecord,
} from '@ade/contracts';
import { InterventionQueue } from '@ade/exploration';
import { PlanBook, RequirementBook, ResourceLedger } from '@ade/scenarios';

export type AutonomyRecords = Omit<
    AutonomyView,
    'status' | 'mode' | 'login' | 'cleanup' | 'unresolvedWrites'
>;

type Change<T extends LedgerChange['type']> = Extract<LedgerChange, { type: T }>;
const owned = [
    'session',
    'intervention',
    'requirement',
    'resource',
    'plan',
    'experiment',
    'hypothesis',
    'worker',
    'policy',
    'recovery',
] as const;
/** Changes that concern neither the UI graph nor the run lifecycle. */
export type AutonomyChange = Change<(typeof owned)[number]>;
export function concernsAutonomy(change: LedgerChange): change is AutonomyChange {
    return (owned as readonly string[]).includes(change.type);
}

/** Requests, owned data, sessions and plans of one run. The domain objects own every transition. */
export class AutonomyBook {
    readonly interventions = new InterventionQueue();
    readonly requirements = new RequirementBook();
    readonly resources = new ResourceLedger();
    readonly plans = new PlanBook();
    readonly #sessions = new Map<string, SessionRecord>();
    readonly #workers = new Map<string, WorkerRecord>();
    readonly #recoveries: RecoveryRecord[] = [];
    readonly #experiments = new Map<string, ExperimentRecord>();
    readonly #hypotheses = new Map<string, HypothesisRecord>();
    readonly #amendments: AutonomyView['amendments'][number][] = [];

    session(role: string): SessionRecord | undefined {
        return [...this.#sessions.values()].findLast(
            (item) => item.role === role && item.status === 'Valid'
        );
    }
    knows(hypothesisId: string): boolean {
        return this.#hypotheses.has(hypothesisId);
    }
    /** Statements about one control that no experiment has decided yet. */
    openHypotheses(actionId: string): readonly HypothesisRecord[] {
        return [...this.#hypotheses.values()].filter(
            (item) => item.actionId === actionId && item.status === 'Proposed'
        );
    }
    apply(change: AutonomyChange, at: number): void {
        switch (change.type) {
            case 'session': {
                this.#sessions.set(change.session.id, change.session);
                return;
            }
            case 'policy': {
                this.#amendments.push({ at, effect: change.effect, change: change.change });
                return;
            }
            case 'worker':
            case 'recovery':
            case 'experiment':
            case 'hypothesis': {
                this.#note(change);
                return;
            }
            case 'intervention':
            case 'requirement':
            case 'resource':
            case 'plan': {
                this.#put(change);
            }
        }
    }
    #note(change: Change<'worker' | 'recovery' | 'experiment' | 'hypothesis'>): void {
        const { record } = change;
        switch (change.type) {
            case 'worker': {
                this.#workers.set(record.id, change.record);
                return;
            }
            case 'recovery': {
                this.#recoveries.push(change.record);
                return;
            }
            case 'experiment': {
                this.#experiments.set(record.id, change.record);
                return;
            }
            case 'hypothesis': {
                this.#hypotheses.set(record.id, change.record);
            }
        }
    }
    #put(change: Change<'intervention' | 'requirement' | 'resource' | 'plan'>): void {
        switch (change.type) {
            case 'intervention': {
                this.interventions.put(change.record);
                return;
            }
            case 'requirement': {
                this.requirements.put(change.record);
                return;
            }
            case 'resource': {
                this.resources.put(change.record);
                return;
            }
            case 'plan': {
                this.plans.put(change.record);
            }
        }
    }
    snapshot(): AutonomyRecords {
        return {
            sessions: [...this.#sessions.values()],
            interventions: this.interventions.snapshot(),
            requirements: this.requirements.snapshot(),
            resources: this.resources.snapshot(),
            plans: this.plans.snapshot(),
            workers: [...this.#workers.values()],
            recoveries: [...this.#recoveries],
            experiments: [...this.#experiments.values()],
            hypotheses: [...this.#hypotheses.values()],
            amendments: [...this.#amendments],
        };
    }
    static restore(saved: AutonomyRecords): AutonomyBook {
        const book = new AutonomyBook();
        for (const session of saved.sessions) book.#sessions.set(session.id, session);
        for (const record of saved.interventions) book.interventions.put(record);
        for (const record of saved.requirements) book.requirements.put(record);
        for (const record of saved.resources) book.resources.put(record);
        for (const record of saved.plans) book.plans.put(record);
        for (const record of saved.workers) book.#workers.set(record.id, record);
        for (const record of saved.experiments) book.#experiments.set(record.id, record);
        for (const record of saved.hypotheses) book.#hypotheses.set(record.id, record);
        book.#recoveries.push(...saved.recoveries);
        book.#amendments.push(...saved.amendments);
        return book;
    }
}
