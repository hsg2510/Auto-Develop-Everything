import type {
    FactOf,
    Need,
    ReportView,
    SourceCatalog,
    SourceConflict,
    SourceFact,
    Transition,
    UIState,
} from '@ade/contracts';
import { stableId } from '@ade/scenarios';
import { pageOf, pageOfUrl, type Router } from './address.js';
import type { Pairing } from './link.js';
import type { Objection } from './premise.js';
import { sameRole, type ControlFact, type Sighting } from './sighting.js';
import { describeNeeds } from './wording.js';

type Draft = Pick<SourceConflict, 'featureId' | 'kind' | 'source' | 'observed'> & {
    readonly fact: SourceFact;
    readonly states: readonly UIState[];
};
interface Limit {
    readonly key: string;
    readonly value: string;
}
function limitOf(rule: string): Limit {
    const [key = '', ...rest] = rule.split('=');
    const value = rest.join('=').trim();
    // A present flag such as `required` is written with or without a value.
    return { key: key.trim().toLowerCase(), value: value === 'true' ? '' : value };
}
function wording({ key, value }: Limit): string {
    return value === '' ? key : key + '=' + value;
}

/** Where use of a control led, apart from staying on the page. */
class Outcomes {
    readonly #pages = new Map<string, string>();
    readonly #edges = new Map<string, Transition[]>();
    constructor({ states, transitions }: ReportView) {
        for (const { id, template } of states) this.#pages.set(id, pageOf(template));
        for (const edge of transitions)
            this.#edges.set(edge.actionId, [...(this.#edges.get(edge.actionId) ?? []), edge]);
    }
    of({ action, states }: Sighting): readonly string[] {
        const own = new Set(states.map(({ id }) => id));
        const edges = (this.#edges.get(action.id) ?? []).filter(({ from }) => own.has(from));
        const pages = edges.flatMap(({ from, to }) => {
            const [before, after] = [this.#pages.get(from), this.#pages.get(to)];
            return after === undefined || after === before ? [] : [after];
        });
        return [...new Set(pages)];
    }
}

/** Finds where the running service differs from its code. */
export class Conflicts {
    readonly #outcomes: Outcomes;
    readonly #changed: ReadonlyMap<string, boolean | null>;
    readonly #signedIn: ReadonlySet<string>;
    readonly #controls: readonly ControlFact[];
    constructor(
        private readonly view: ReportView,
        catalog: SourceCatalog,
        private readonly router: Router
    ) {
        this.#outcomes = new Outcomes(view);
        this.#controls = catalog.facts.filter((fact) => fact.kind === 'control');
        this.#changed = new Map(catalog.changes.map(({ file, sinceBuild }) => [file, sinceBuild]));
        this.#signedIn = new Set(view.autonomy?.sessions.map(({ role }) => role));
    }
    all(
        seen: readonly Sighting[],
        pairings: readonly Pairing[],
        objections: readonly Objection[]
    ): readonly SourceConflict[] {
        const drafts = [
            ...pairings.flatMap(({ sighting, facts }) => {
                const [fact] = facts;
                return fact && facts.length === 1 ? this.#compare(sighting, fact) : [];
            }),
            ...objections.flatMap(({ premise, fact, ...rest }): Draft[] =>
                premise.featureId === null
                    ? []
                    : [{ ...rest, fact, kind: 'condition', featureId: premise.featureId }]
            ),
            ...this.#guards(pairings),
            ...this.#uneven(seen, pairings),
        ];
        const found = drafts.map((draft) => this.#record(draft));
        return [...new Map(found.map((item) => [item.id, item])).values()];
    }
    #record({ fact, states, ...draft }: Draft): SourceConflict {
        const { featureId, kind, source, observed } = draft;
        const id = stableId('conflict', [kind, featureId, fact.id, source, observed]);
        const evidence = states.slice(0, 5).flatMap(({ evidenceIds }) => evidenceIds);
        return {
            ...draft,
            id,
            factId: fact.id,
            changed: this.#changed.get(fact.place.file) ?? null,
            stateIds: states.slice(0, 5).map((state) => state.id),
            evidenceIds: [...new Set(evidence)],
        };
    }
    #compare(sighting: Sighting, fact: ControlFact): readonly Draft[] {
        return [...this.#target(sighting, fact), ...this.#rules(sighting, fact)];
    }
    #target(sighting: Sighting, fact: ControlFact): Draft[] {
        const { opens } = fact;
        const { action, featureId, states } = sighting;
        if (opens === null) return [];
        const href = action.href === undefined ? undefined : pageOfUrl(action.href);
        const pages = href === undefined ? this.#outcomes.of(sighting) : [href];
        const agrees = pages.some((page) => this.router.same(opens, page));
        if (pages.length === 0 || agrees) return [];
        const observed = pages.join(', ');
        return [{ featureId, fact, kind: 'target', source: opens, observed, states }];
    }
    #rules({ action, featureId, states }: Sighting, fact: ControlFact): Draft[] {
        if (fact.rules.length === 0 || action.constraints === undefined) return [];
        const seen = new Map(
            action.constraints.map((rule) => limitOf(rule)).map((l) => [l.key, l])
        );
        return fact.rules
            .map((rule) => limitOf(rule))
            .filter((rule) => {
                const other = seen.get(rule.key);
                return other?.value !== rule.value && other?.value !== '[private]';
            })
            .map((rule) => {
                const other = seen.get(rule.key);
                const observed = other ? wording(other) : rule.key + ' 없음';
                const source = wording(rule);
                return { featureId, fact, kind: 'rule', source, observed, states };
            });
    }
    /** Pages and controls that the code guards but that a visitor without a session could use. */
    #guards(pairings: readonly Pairing[]): readonly Draft[] {
        return pairings.flatMap(({ sighting, facts }): Draft[] => {
            const { featureId, page } = sighting;
            const states = sighting.states.filter((state) => this.#anonymous(state));
            const [fact] = facts;
            if (states.length === 0 || !fact || facts.length > 1) return [];
            const route = this.router.route(page);
            return [route, fact].flatMap((guarded): Draft[] => {
                const needs = guarded ? guardsOf(guarded) : [];
                if (!guarded || needs.length === 0) return [];
                const source = describeNeeds(needs);
                const observed = '로그인하지 않은 방문자가 사용할 수 있음';
                return [{ featureId, fact: guarded, kind: 'access', source, observed, states }];
            });
        });
    }
    /** A control is there although another one that asks for the same right never is. */
    #uneven(seen: readonly Sighting[], pairings: readonly Pairing[]): readonly Draft[] {
        const present = new Set(pairings.flatMap(({ facts }) => facts));
        const absent = this.#controls.filter(
            (fact) =>
                !present.has(fact) &&
                fact.name !== null &&
                !fact.name.includes('{}') &&
                onlyGuarded(fact)
        );
        const joined = new Set(pairings.map(({ sighting }) => sighting));
        const strange = seen.filter((sighting) => !joined.has(sighting));
        return pairings.flatMap(({ sighting, facts }): Draft[] => {
            const { featureId, page } = sighting;
            const [fact] = facts;
            const needs = fact && facts.length === 1 ? guardsOf(fact) : [];
            const other = absent.find(
                (item) =>
                    this.router.covers(item.pages, page) &&
                    item.shown.every((need) => needs.some((own) => sameNeed(own, need))) &&
                    // It may be there by a name that the analysis does not know.
                    !strange.some((one) => one.page === page && sameRole(item, one.action))
            );
            const states = sighting.states.filter(({ observation }) => observation.stable);
            if (!fact || !other || states.length === 0) return [];
            const source = describeNeeds(needs);
            const observed = '같은 조건의 ‘' + (other.name ?? '') + '’ 컨트롤은 보이지 않음';
            return [{ featureId, fact, kind: 'access', source, observed, states }];
        });
    }
    /** Only a page that offers to sign in proves that nobody is signed in. */
    #anonymous({ role, observation }: UIState): boolean {
        const session = this.#signedIn.has(role ?? this.view.scope.role);
        return !session && observation.access?.kind === 'anonymous';
    }
}
function sameNeed(one: Need, other: Need): boolean {
    const { kind, name, value, negated } = one;
    return (
        kind === other.kind &&
        name === other.name &&
        value === other.value &&
        negated === other.negated
    );
}
/** Whether nothing but a missing right can keep a control from being shown. */
function onlyGuarded(fact: ControlFact): boolean {
    return fact.shown.length > 0 && guardsOf(fact).length === fact.shown.length;
}
function guardsOf(fact: FactOf<'route'> | ControlFact) {
    const needs = fact.kind === 'route' ? fact.needs : fact.shown;
    return needs.filter(
        ({ kind, negated }) => !negated && ['role', 'permission', 'session'].includes(kind)
    );
}
