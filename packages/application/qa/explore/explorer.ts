import type { Breach, ExploreAction, ExploreFinding, ExploreReport } from '@ade/contracts';
import type { ExploreEvent } from '@ade/ports';
import { outOfScope, suggestedActions, type ExplorationMap } from '@ade/quality';
import { Reproducer } from './reproducer.js';
import { ExploreVisit, type Arrival, type VisitParts } from './visit.js';

// A fresh visit now and then keeps failures short and returns to what lies near the start.
const LONGEST_WALK = 25;
const MOST_FINDINGS = 20;
const MOST_PROBLEMS = 5;

export interface ExplorerParts extends VisitParts {
    readonly map: ExplorationMap;
    readonly maxSteps: number;
    readonly cancel: AbortSignal | undefined;
    /** Keeps a picture and returns its file name. */
    readonly keep: (name: string, data: Uint8Array) => Promise<string>;
    readonly observe: (event: ExploreEvent) => void;
}
export type Explored = Pick<
    ExploreReport,
    'stopReason' | 'visits' | 'performed' | 'unavailable' | 'findings' | 'problems'
>;
interface Walk {
    readonly visit: ExploreVisit;
    readonly start: string;
    readonly actions: ExploreAction[];
}

/** Walks through the service until nothing is left to try or a limit is reached. */
export class Explorer {
    readonly #reproducer: Reproducer;
    readonly #findings: ExploreFinding[] = [];
    /** The code of the project or the page has failed. */
    readonly #problems = new Set<string>();
    /** Actions whose effect nobody has judged. */
    readonly #unjudged = new Set<string>();
    /** Failures that need no second investigation. */
    readonly #known = new Set<string>();
    #visits = 0;
    #performed = 0;
    #unavailable = 0;
    constructor(private readonly parts: ExplorerParts) {
        this.#reproducer = new Reproducer(parts);
    }
    async run(): Promise<Explored> {
        const { starts } = this.parts.card;
        // Once no start leads to anything new, every action has been tried.
        for (let idle = 0, turn = 0; idle < starts.length && this.#stop() === null; turn++) {
            const start = starts[turn % starts.length] ?? '/';
            idle = (await this.#walk(start)) ? 0 : idle + 1;
        }
        return {
            stopReason: this.#stop(),
            visits: this.#visits,
            performed: this.#performed,
            unavailable: this.#unavailable,
            findings: this.#findings,
            problems: [...this.#problems, ...this.#unjudged],
        };
    }

    #stop(): ExploreReport['stopReason'] {
        const { cancel, signal, maxSteps } = this.parts;
        if (cancel?.aborted === true) return 'Cancelled';
        if (signal.aborted) return 'TimeLimit';
        if (this.#findings.length >= MOST_FINDINGS) return 'FindingLimit';
        if (this.#problems.size >= MOST_PROBLEMS) return 'ProblemLimit';
        return this.#performed + this.#unavailable >= maxSteps ? 'StepLimit' : null;
    }
    /** Whether anything was tried. */
    async #walk(start: string): Promise<boolean> {
        const walk: Walk = { visit: new ExploreVisit(this.parts), start, actions: [] };
        this.#visits++;
        this.parts.observe({ kind: 'visit', start });
        try {
            let here: Arrival | undefined = await walk.visit.open(start);
            while (here) here = await this.#advance(walk, here);
            return walk.actions.length > 0;
        } finally {
            await walk.visit.close();
        }
    }
    /** Undefined at the end of the walk. */
    async #advance(walk: Walk, here: Arrival): Promise<Arrival | undefined> {
        for (const breach of here.breaches) await this.#found(walk, here, breach);
        // What was cut off in the middle is no problem of the project.
        if (this.parts.signal.aborted || this.#spoiled(walk, here)) return undefined;
        const { state } = here;
        if (!state || walk.actions.length >= LONGEST_WALK) return undefined;
        const { map, observe } = this.parts;
        const action = map.choose(state.screen, await this.#candidates(here));
        if (!action || this.#stop() !== null) return undefined;
        const next = await walk.visit.act(action);
        walk.actions.push(action);
        // A failure ends the visit, so that no way leads past it.
        const open = next.breaches.length === 0 && next.problem === undefined && !next.left;
        map.record(state.screen, action.id, open ? next.state?.screen : undefined);
        const { trouble } = next;
        if (trouble === undefined) this.#performed++;
        else this.#unavailable++;
        observe({ kind: 'acted', ...(trouble === undefined ? {} : { trouble }) });
        return next;
    }
    /** Notes what nobody could find out. Whether the visit can tell nothing more. */
    #spoiled({ actions, start }: Walk, here: Arrival): boolean {
        const { left, trouble, problem, breaches } = here;
        const last = actions.at(-1)?.id ?? start;
        if (problem !== undefined) this.#problems.add(problem);
        if (left) this.#unjudged.add(`allow.paths 밖의 화면으로 나갔습니다: ${last}`);
        else if (trouble !== undefined)
            this.#unjudged.add(`행동을 끝내지 못했습니다: ${last} (${trouble})`);
        return left || problem !== undefined || breaches.length > 0;
    }
    async #candidates({ state, controls }: Arrival): Promise<readonly ExploreAction[]> {
        if (!state) return [];
        const { host, folder, card } = this.parts;
        const scene = { state, controls, suggested: suggestedActions(controls) };
        const offered = await host.actions(folder, scene);
        if (offered.status === 'failed') {
            this.#problems.add('actions: ' + offered.reason);
            return [];
        }
        return offered.value.filter((action) => {
            const objection = outOfScope(card, action);
            if (objection !== undefined) this.#problems.add(objection);
            return objection === undefined;
        });
    }
    async #found(walk: Walk, here: Arrival, breach: Breach): Promise<void> {
        const { start, actions, visit } = walk;
        const { invariant, expected, actual } = breach;
        const keyOf = (path: readonly ExploreAction[]) =>
            JSON.stringify([invariant, path.at(-1)?.id ?? start]);
        if (this.#known.has(keyOf(actions)) || this.#findings.length >= MOST_FINDINGS) return;
        this.#known.add(keyOf(actions));
        const id = `finding-${String(this.#findings.length + 1)}`;
        const picture = await visit.capture();
        const capture = picture ? await this.parts.keep(id, picture) : null;
        const settled = here.hindered
            ? {
                  status: 'suspected' as const,
                  reason: '다른 서비스에 쓰는 요청을 막아 결과를 믿을 수 없습니다.',
                  actions: [...actions],
              }
            : await this.#reproducer.confirm(start, [...actions], invariant);
        this.#known.add(keyOf(settled.actions));
        const own = this.parts.card.invariants.find((item) => item.id === invariant);
        const { title = expected, criterion = null } = own ?? {};
        const about = { id, invariant, title, criterion, start, expected, actual, capture };
        this.#findings.push({ ...about, ...settled });
        this.parts.observe({ kind: 'found', invariant, status: settled.status });
    }
}
