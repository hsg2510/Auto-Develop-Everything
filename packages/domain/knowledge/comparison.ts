import type {
    ChangedAspect,
    ChangeItem,
    ChangeReason,
    ChangeStatus,
    Comparison,
    FeatureRecord,
    Limitation,
    ReportView,
    RoleChange,
} from '@ade/contracts';
import { framed } from './identity.js';
import { outcomesOf, roleOf, type Outcome } from './outcomes.js';

export interface EarlierRun {
    readonly runId: string;
    readonly featureIds: readonly string[];
}
export interface History {
    /** Runs before the base, newest first. They tell a return from a first sight. */
    readonly earlier?: readonly EarlierRun[];
    /** Runs that the base was built on. They confirmed what the base left for later. */
    readonly foundations?: readonly ReportView[];
}
interface Side {
    readonly view: ReportView;
    readonly roles: ReadonlySet<string>;
    readonly templates: ReadonlySet<string>;
    readonly pages: ReadonlyMap<string, readonly string[]>;
    readonly outcomes: ReadonlyMap<string, readonly Outcome[]>;
    readonly stoppedEarly: boolean;
    readonly foundations: readonly Experience[];
}
interface Pair {
    readonly before: FeatureRecord;
    readonly after: FeatureRecord;
}
type Verdict = Pick<ChangeItem, 'status' | 'reasons' | 'aspects'> &
    Partial<Pick<ChangeItem, 'earlierRunId'>>;
interface Experience {
    readonly runId: string;
    readonly outcomes: ReadonlyMap<string, readonly Outcome[]>;
}

const early: ReadonlySet<string | null> = new Set([
    'TimeLimit',
    'ActionLimit',
    'Cancelled',
    'Failed',
]);
const rolesOf = ({ roles }: FeatureRecord, view: ReportView) => roles ?? [view.scope.role];

const outcomesById = (view: ReportView) =>
    Map.groupBy(outcomesOf(view), ({ featureId }) => featureId);

function look(view: ReportView, foundations: readonly ReportView[] = []): Side {
    const states = new Map(view.states.map((state) => [state.id, state]));
    const pages = view.features.map(({ id, stateIds }) => {
        const found = stateIds.flatMap((stateId) => states.get(stateId)?.template ?? []);
        return [id, [...new Set(found)]] as const;
    });
    return {
        view,
        roles: new Set(view.states.map((state) => roleOf(state, view))),
        templates: new Set(view.states.map(({ template }) => template)),
        pages: new Map(pages),
        outcomes: outcomesById(view),
        foundations: foundations.map((older) => ({
            runId: older.runId,
            outcomes: outcomesById(older),
        })),
        stoppedEarly: early.has(view.run.stopReason),
    };
}

/** Text that stays the same when only the name of a link changes. */
function addressKey(feature: FeatureRecord, view: ReportView): string | undefined {
    const known = new Set(feature.actionIds);
    for (const { observation } of view.states) {
        const link = observation.actions.find((a) => known.has(a.id) && a.href !== undefined);
        if (link) return JSON.stringify(['link', feature.context, link.role, link.href]);
    }
    return undefined;
}
/** Buttons around the content get their ID from the page where a run met them first. */
function frameKey({ context, description }: FeatureRecord): string | undefined {
    return framed(context) ? JSON.stringify(['frame', description]) : undefined;
}
function unique(
    features: readonly FeatureRecord[],
    keyOf: (feature: FeatureRecord) => string | undefined
): ReadonlyMap<string, FeatureRecord> {
    const groups = Map.groupBy(features, keyOf);
    const single = new Map<string, FeatureRecord>();
    for (const [key, [first, ...others]] of groups)
        if (key !== undefined && first && others.length === 0) single.set(key, first);
    return single;
}
/** The same ID first. What is left is matched only when exactly one partner fits. */
function match(base: ReportView, head: ReportView): readonly Pair[] {
    const known = new Map(base.features.map((feature) => [feature.id, feature]));
    const pairs = head.features.flatMap((after) => {
        const before = known.get(after.id);
        return before ? [{ before, after }] : [];
    });
    for (const keyOf of [frameKey, addressKey]) {
        const used = new Set(pairs.flatMap(({ before, after }) => [before.id, after.id]));
        const rest = (view: ReportView) =>
            unique(
                view.features.filter(({ id }) => !used.has(id)),
                (feature) => keyOf(feature, view)
            );
        const candidates = rest(head);
        for (const [key, before] of rest(base)) {
            const after = candidates.get(key);
            if (after) pairs.push({ before, after });
        }
    }
    return pairs;
}

function differing(
    kind: ChangedAspect['kind'],
    before: readonly string[],
    after: readonly string[]
): readonly ChangedAspect[] {
    const old = new Set(before);
    const now = new Set(after);
    const gone = before.filter((value) => !now.has(value));
    const added = after.filter((value) => !old.has(value));
    return gone.length + added.length === 0 ? [] : [{ kind, before: gone, after: added }];
}
const startOf = ({ role, from }: Outcome) => JSON.stringify([role, from]);
/** Compares results only for the same role on the same screen. Null when no such use exists. */
function compareOutcomes(
    before: readonly Outcome[],
    after: readonly Outcome[]
): readonly ChangedAspect[] | null {
    const later = Map.groupBy(after, startOf);
    const shared = [...Map.groupBy(before, startOf)].flatMap(([key, old]) => {
        const now = later.get(key);
        return now ? [{ old, now }] : [];
    });
    if (shared.length === 0) return null;
    // One screen can lead to several others, depending on the data. A common one is enough.
    const changed = shared.filter(({ old, now }) =>
        old.every(({ to }) => now.every((other) => other.to !== to))
    );
    const text = (items: readonly Outcome[]) => [
        ...new Set(items.map(({ from, to }) => from + ' → ' + to)),
    ];
    const old = text(changed.flatMap((item) => item.old));
    return differing('outcome', old, text(changed.flatMap((item) => item.now)));
}
/** The newest run that saw the feature work decides, starting with the base itself. */
function compareBehaviour(
    { before, after }: Pair,
    base: Side,
    head: Side
): Pick<Verdict, 'aspects' | 'earlierRunId'> | null {
    const now = head.outcomes.get(after.id) ?? [];
    for (const { runId, outcomes } of [
        { runId: null, outcomes: base.outcomes },
        ...base.foundations,
    ]) {
        const aspects = compareOutcomes(outcomes.get(before.id) ?? [], now);
        if (aspects) return { aspects, earlierRunId: runId };
    }
    return null;
}
function judge(pair: Pair, base: Side, head: Side): Verdict {
    const { before, after } = pair;
    const seen = compareBehaviour(pair, base, head);
    const aspects = [
        ...differing('name', [before.name], [after.name]),
        ...differing('inputs', before.inputs, after.inputs),
        ...differing('constraints', before.constraints, after.constraints),
        ...(seen?.aspects ?? []),
    ];
    const earlierRunId = seen?.earlierRunId ?? null;
    if (aspects.length > 0) return { status: 'Modified', reasons: [], aspects, earlierRunId };
    if (seen) return { status: 'Unchanged', reasons: [], aspects, earlierRunId };
    const later = postponed(head.view, after) ? (['left-for-later'] as const) : [];
    return { status: 'Unconfirmed', reasons: [...later, 'behavior-not-observed'], aspects };
}
function postponed({ pending }: ReportView, { actionIds }: FeatureRecord): boolean {
    const own = new Set(actionIds);
    return pending.some((p) => p.reason === 'left-for-later' && own.has(p.actionId));
}
/** Why a run that lacks the feature may simply not have come across it. */
function absence(feature: FeatureRecord, owner: Side, other: Side): readonly ChangeReason[] {
    const roles = rolesOf(feature, owner.view);
    if (roles.every((role) => !other.roles.has(role))) return ['role-not-explored'];
    const pages = owner.pages.get(feature.id) ?? [];
    const visited = pages.some((page) => other.templates.has(page));
    return [
        visited ? 'page-visited' : 'page-not-visited',
        ...(other.stoppedEarly ? (['stopped-early'] as const) : []),
    ];
}

interface Subject {
    readonly before?: FeatureRecord;
    readonly after?: FeatureRecord;
}
function presence(inBase: boolean, inHead: boolean): RoleChange['explored'] {
    if (inBase && inHead) return 'both';
    return inBase ? 'base' : 'head';
}
function describeItem(
    { before, after }: Subject,
    { status, reasons, aspects, earlierRunId = null }: Verdict,
    sides: { readonly base: Side; readonly head: Side }
): readonly ChangeItem[] {
    const shown = after ?? before;
    if (!shown) return [];
    const { base, head } = sides;
    const old = before ? rolesOf(before, base.view) : [];
    const now = after ? rolesOf(after, head.view) : [];
    const pages = (after ? head : base).pages.get(shown.id) ?? [];
    return [
        {
            featureId: shown.id,
            baseFeatureId: before?.id ?? null,
            name: shown.name,
            context: shown.context,
            category: shown.category,
            pages,
            status,
            reasons,
            aspects,
            earlierRunId,
            roles: [...new Set([...old, ...now])].map((role) => ({
                role,
                seen: presence(old.includes(role), now.includes(role)),
            })),
        },
    ];
}
function compareFeatures(
    base: Side,
    head: Side,
    earlier: readonly EarlierRun[]
): readonly ChangeItem[] {
    const sides = { base, head };
    const pairs = match(base.view, head.view);
    const matched = new Set(pairs.flatMap(({ before, after }) => [before.id, after.id]));
    const rest = (side: Side) => side.view.features.filter(({ id }) => !matched.has(id));
    const none = { aspects: [] } as const;
    return [
        ...pairs.flatMap((pair) => describeItem(pair, judge(pair, base, head), sides)),
        ...rest(head).flatMap((after) => {
            const last = earlier.find(({ featureIds }) => featureIds.includes(after.id));
            const status: ChangeStatus = last ? 'Reappeared' : 'Added';
            const why = absence(after, head, base);
            const reasons = why.map((reason) =>
                reason === 'page-not-visited' ? 'page-new' : reason
            );
            const earlierRunId = last?.runId ?? null;
            return describeItem({ after }, { ...none, status, reasons, earlierRunId }, sides);
        }),
        ...rest(base).flatMap((before) => {
            const reasons = absence(before, base, head);
            return describeItem({ before }, { ...none, status: 'NotObserved', reasons }, sides);
        }),
    ];
}
function compareRoles(base: Side, head: Side, items: readonly ChangeItem[]): readonly RoleChange[] {
    return [...new Set([...base.roles, ...head.roles])].map((role) => {
        const seen = items.flatMap(({ roles }) => roles.filter((item) => item.role === role));
        const count = (where: RoleChange['explored']) =>
            seen.filter((item) => item.seen === where).length;
        return {
            role,
            explored: presence(base.roles.has(role), head.roles.has(role)),
            both: count('both'),
            base: count('base'),
            head: count('head'),
        };
    });
}
function sorted(values: Iterable<string>): string {
    return JSON.stringify([...values].toSorted());
}
function limitationsOf(base: Side, head: Side): readonly Limitation[] {
    const found: readonly (readonly [boolean, Limitation])[] = [
        [sorted(base.roles) !== sorted(head.roles), 'roles-differ'],
        [sorted(base.view.scope.allow) !== sorted(head.view.scope.allow), 'permissions-differ'],
        [base.stoppedEarly, 'base-stopped-early'],
        [head.stoppedEarly, 'head-stopped-early'],
        [head.view.autonomy?.baseline !== undefined, 'head-incremental'],
    ];
    return found.flatMap(([applies, name]) => (applies ? [name] : []));
}
function summary({ view, roles }: Side): Comparison['base'] {
    const { runId, revision, run, features } = view;
    const { startedAt } = run;
    return { runId, revision, startedAt, features: features.length, roles: [...roles] };
}
/**
 * Compares two runs of one service. Missing features are reported as not observed, together
 * with what limited the search. Whether they were removed is for a person to say.
 */
export function compareRuns(
    before: ReportView,
    after: ReportView,
    { earlier = [], foundations = [] }: History = {}
): Comparison {
    if (before.serviceId !== after.serviceId) throw new Error('Runs belong to different services');
    const blockers = (['origin', 'environment', 'role'] as const).filter(
        (key) => before.scope[key] !== after.scope[key]
    );
    const base = look(before, foundations);
    const head = look(after);
    const items = blockers.length > 0 ? [] : compareFeatures(base, head, earlier);
    return {
        serviceId: before.serviceId,
        base: summary(base),
        head: summary(head),
        blockers,
        limitations: limitationsOf(base, head),
        roles: compareRoles(base, head, items),
        items,
    };
}
