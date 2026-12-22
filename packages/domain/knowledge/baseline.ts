import { createHash } from 'node:crypto';
import type { ReportView, UIState } from '@ade/contracts';
import { framed } from './identity.js';
import { outcomesOf, placeOf, type Outcome } from './outcomes.js';

/** What one role got out of a feature in an earlier run. */
interface Experience {
    readonly operations: ReadonlySet<string>;
    /** Other screens that the feature opened. */
    readonly targets: ReadonlySet<string>;
    /** Features that became visible without leaving the page. */
    readonly reveals: ReadonlySet<string>;
    readonly results: ReadonlyMap<string, ReadonlySet<string>>;
}
const anyone = '*';
const keyOf = (...parts: readonly string[]) => JSON.stringify(parts);

function experienceOf(
    uses: readonly Outcome[],
    visible: ReadonlyMap<string, readonly string[]>
): Experience {
    const results = new Map<string, Set<string>>();
    for (const { from, to } of uses) results.set(from, (results.get(from) ?? new Set()).add(to));
    const stays = uses.filter(({ from, to }) => from === to);
    return {
        operations: new Set(uses.map(({ operation }) => operation)),
        targets: new Set(uses.filter(({ from, to }) => from !== to).map(({ to }) => to)),
        reveals: new Set(stays.flatMap(({ stateId }) => visible.get(stateId) ?? [])),
        results,
    };
}
function visibleFeatures(view: ReportView): ReadonlyMap<string, readonly string[]> {
    const visible = new Map<string, string[]>();
    for (const { id, stateIds } of view.features)
        for (const stateId of stateIds) {
            const known = visible.get(stateId);
            if (known) known.push(id);
            else visible.set(stateId, [id]);
        }
    return visible;
}

/**
 * Knowledge of earlier runs that a later one may rely on. The newest run decides which features
 * exist. What it left for later is filled in from the runs it was itself based on.
 */
export class Baseline {
    readonly ref: Readonly<{ runId: string; revision: number }>;
    // Declared limits by feature. A control that declares another one has changed.
    readonly #known: ReadonlyMap<string, ReadonlySet<string>>;
    readonly #uses = new Map<string, Experience>();
    constructor(newest: ReportView, older: readonly ReportView[] = []) {
        this.ref = { runId: newest.runId, revision: newest.revision };
        this.#known = new Map(
            newest.features.map(({ id, constraints }) => [id, new Set(constraints)])
        );
        for (const view of [newest, ...older]) this.#absorb(view);
    }
    #absorb(view: ReportView): void {
        const visible = visibleFeatures(view);
        const uses = outcomesOf(view);
        const groups = [
            ...Map.groupBy(uses, ({ featureId, role }) => keyOf(role, featureId)),
            ...Map.groupBy(uses, ({ featureId }) => keyOf(anyone, featureId)),
        ];
        for (const [key, items] of groups)
            if (!this.#uses.has(key)) this.#uses.set(key, experienceOf(items, visible));
    }
    knows(featureId: string): boolean {
        return this.#known.has(featureId);
    }
    expects({ featureId, constraints }: Sighting): boolean {
        const declared = this.#known.get(featureId);
        return declared !== undefined && constraints.every((value) => declared.has(value));
    }
    /** Falls back to what another role experienced, because most features are shared. */
    experience(featureId: string, role: string): { role: string; found: Experience } | undefined {
        for (const who of [role, anyone]) {
            const found = this.#uses.get(keyOf(who, featureId));
            if (found) return { role: who, found };
        }
        return undefined;
    }
}

/** A control as it appears on a screen of the current run. */
export interface Sighting {
    readonly featureId: string;
    readonly context: string;
    readonly constraints: readonly string[];
}
export interface Occasion {
    readonly featureId: string;
    readonly context: string;
    readonly role: string;
    readonly template: string;
}
interface Practice {
    readonly count: number;
    readonly differs: boolean;
}
// One known feature in this many is used again although nothing suggests a change.
const SAMPLE = 5;
// A form needs its fields filled before the submit button shows what it does.
const SPARE_USES = 2;

/**
 * Decides which known features an incremental run leaves for later. Everything it has not seen
 * itself stays open: a screen that nobody opened again is never assumed to be the same.
 */
export class Revisit {
    readonly #seen = new Set<string>();
    readonly #reached = new Set<string>();
    readonly #changed = new Set<string>();
    readonly #practice = new Map<string, Practice>();
    constructor(
        readonly baseline: Baseline,
        private readonly runId: string
    ) {}
    visit(state: UIState, role: string, controls: readonly Sighting[]): void {
        for (const who of [role, anyone]) {
            this.#reached.add(keyOf(who, placeOf(state)));
            for (const { featureId } of controls) this.#seen.add(keyOf(who, featureId));
        }
        // A new entry in the menu says nothing about the pages that show it.
        const content = controls.filter(({ context }) => !framed(context));
        if (content.some((control) => !this.baseline.expects(control)))
            this.#changed.add(keyOf(role, state.template));
    }
    conclude(outcome: Outcome, template: string): void {
        const { featureId, role, from, to } = outcome;
        const key = keyOf(role, featureId);
        const known = this.baseline.experience(featureId, role)?.found.results.get(from);
        const contradicts = known !== undefined && !known.has(to);
        if (contradicts) this.#changed.add(keyOf(role, template));
        const before = this.#practice.get(key);
        this.#practice.set(key, {
            count: (before?.count ?? 0) + 1,
            differs: contradicts || before?.differs === true,
        });
    }
    postpones({ featureId, context, role, template }: Occasion): boolean {
        const { count, differs } = this.#practice.get(keyOf(role, featureId)) ?? {
            count: 0,
            differs: false,
        };
        const known = this.baseline.experience(featureId, role);
        // A new entry of the menu is the same on every page, so one use is enough.
        if (!this.baseline.knows(featureId) || !known) return framed(context) && count > 0;
        if (differs) return false;
        const enough = known.found.operations.size;
        if (count < enough + SPARE_USES && this.#opensMore(known)) return false;
        const suspicious = this.#changed.has(keyOf(role, template)) && !framed(context);
        return count >= enough || !(suspicious || this.#sampled(featureId));
    }
    #opensMore({ role, found }: { role: string; found: Experience }): boolean {
        return (
            [...found.targets].some((place) => !this.#reached.has(keyOf(role, place))) ||
            [...found.reveals].some((id) => !this.#seen.has(keyOf(role, id)))
        );
    }
    // Another run picks others, so repeated runs cover everything in the end.
    #sampled(featureId: string): boolean {
        const hash = createHash('sha256').update(this.runId).update(featureId).digest();
        return (hash[0] ?? 0) % SAMPLE === 0;
    }
}
