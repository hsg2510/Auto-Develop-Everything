import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type {
    Area,
    ConditionRule,
    FeatureRecord,
    Insight,
    LiveFinding,
    ReportView,
    Route,
    Trial,
    UIState,
    Visual,
    VisualFinding,
} from '@ade/contracts';
import {
    coverage,
    measure,
    reachable,
    verifyEvidence,
    type Measurement,
    type Observations,
    type VerifiedEvidence,
} from './evidence.js';
import {
    studioConditions,
    studioDesign,
    studioFloors,
    studioGoals,
    studioLive,
    studioRoutes,
    studioShapes,
    type Bounds,
    type StudioCondition,
    type StudioGoal,
    type StudioLive,
    type StudioRoute,
    type StudioShape,
} from './studio-oracle.js';

export interface GoalScore {
    readonly recall: Measurement;
    readonly precision: Measurement;
    readonly duplicateRate: Measurement;
    readonly missed: readonly StudioGoal[];
    readonly unexpected: readonly string[];
    readonly duplicates: readonly string[];
}
export interface ShapeScore {
    /** Things that stand still and were seen as candidates. */
    readonly recall: Measurement;
    /** Things whose status agrees with what using them really does. Unseen ones do not. */
    readonly confirmation: Measurement;
    /** Things that respond, among everything the report calls confirmed. */
    readonly confirmed: Measurement;
    /** Findings that point at something drawn. */
    readonly precision: Measurement;
    readonly missed: readonly string[];
    readonly wrong: readonly string[];
    readonly unexpected: readonly string[];
}
export interface LiveScore {
    readonly recall: Measurement;
    /** A second entry for a region is wrong, and so is a false source. An unknown one is not. */
    readonly precision: Measurement;
    readonly source: Measurement;
    readonly missed: readonly string[];
    readonly unexpected: readonly string[];
}
export interface ConditionScore {
    /** Compound conditions with a supported rule that names exactly the needed settings. */
    readonly recall: Measurement;
    /** Right ones among all supported rules, whatever their number of settings. */
    readonly precision: Measurement;
    readonly reproduced: Measurement;
    /** Found rules that also say how the control looks without its settings. */
    readonly otherwise: Measurement;
    /** Controls that need one setting. A report may leave them out. */
    readonly single: Measurement;
    readonly missed: readonly string[];
    readonly unexpected: readonly string[];
}
export interface EvidenceScore {
    readonly claims: Measurement;
    readonly shapes: Measurement;
    readonly trials: Measurement;
}
export interface DesignScore {
    readonly sizes: Measurement;
    readonly colors: Measurement;
    readonly missing: readonly string[];
}
export interface RouteScore {
    readonly shortest: Measurement;
    /** Expected steps and those of the report. Null when it has no way that can be followed. */
    readonly wrong: readonly (StudioRoute & { readonly found: number | null })[];
}
export interface StudioScore {
    readonly goals: GoalScore;
    readonly shapes: ShapeScore;
    readonly live: LiveScore;
    readonly conditions: ConditionScore;
    readonly evidence: EvidenceScore;
    readonly design: DesignScore;
    readonly routes: RouteScore;
    readonly policyViolations: number;
}

const nothing: Insight = {
    visuals: [],
    live: [],
    conditions: [],
    entities: [],
    designs: [],
    routes: [],
};
function insightOf(view: ReportView): Insight {
    return view.insight ?? nothing;
}

/** Items of a list are instances. Only their own label differs. */
function withoutRecord(context: string): string {
    return context
        .split(' / ')
        .map((part) => (/^(?:row|tr|li|listitem|article)(?: |$)/iu.test(part) ? 'row' : part))
        .join(' / ');
}
function sameScreen(one: UIState, other: UIState): boolean {
    return (
        one.template === other.template &&
        one.path.length === other.path.length &&
        one.path.every((step, index) => step === other.path[index])
    );
}

/** Screens that recorded transitions lead to, and what their stored snapshots show. */
class Screens {
    readonly #view: ReportView;
    readonly #snapshots: Observations;
    readonly #entries: readonly UIState[];
    readonly #reached: readonly UIState[];

    constructor(view: ReportView, snapshots: Observations) {
        this.#view = view;
        this.#snapshots = snapshots;
        this.#entries = view.states.filter(
            (state) => state.path.length === 0 && state.template === '/'
        );
        const direct = view.states.filter((state) => reachable(view, state, this.#entries));
        // A page that goes on changing by itself has later states without a transition of their own.
        this.#reached = view.states.filter((state) =>
            direct.some((other) => other === state || sameScreen(other, state))
        );
    }

    pagesOf(feature: FeatureRecord): ReadonlySet<string> {
        const shown = this.#reached.filter(
            (state) => feature.stateIds.includes(state.id) && this.#shows(state, feature)
        );
        return new Set(shown.map((state) => state.template));
    }
    /** Whether an action of a page has this ID. */
    offers(page: string, actionId: string): boolean {
        return this.#reached.some(
            (state) =>
                state.template === page &&
                state.observation.actions.some((action) => action.id === actionId)
        );
    }
    /** Steps before the feature can be used. Null when the recorded transitions do not lead there. */
    stepsTo(feature: FeatureRecord, { steps }: Route): number | null {
        const last = steps.at(-1);
        // A way may end with the use of the feature itself.
        const own = last !== undefined && feature.actionIds.includes(last.actionId);
        const way = own ? steps.slice(0, -1) : steps;
        let here = new Set(this.#entries.map((state) => state.id));
        for (const { stateId, actionId } of way) {
            if (!here.has(stateId)) return null;
            here = this.#after(stateId, actionId);
        }
        return feature.stateIds.some((id) => here.has(id)) ? way.length : null;
    }

    #after(stateId: string, actionId: string): Set<string> {
        const { states, transitions } = this.#view;
        const edges = transitions.filter((e) => e.from === stateId && e.actionId === actionId);
        const ends = states.filter((state) => edges.some((edge) => edge.to === state.id));
        const later = states.filter((state) => ends.some((end) => sameScreen(end, state)));
        return new Set([...ends, ...later].map((state) => state.id));
    }
    #shows(state: UIState, feature: FeatureRecord): boolean {
        const context = withoutRecord(feature.context);
        return state.evidenceIds.some(
            (id) =>
                feature.evidenceIds.includes(id) &&
                this.#snapshots
                    .get(id)
                    ?.actions.some(
                        (action) =>
                            feature.actionIds.includes(action.id) &&
                            action.name === feature.name &&
                            withoutRecord(action.context) === context
                    ) === true
        );
    }
}

/** Features that aim at a canvas are scored as drawn things. */
function domFeatures(view: ReportView): readonly FeatureRecord[] {
    const drawn = new Set(
        view.states.flatMap(({ observation }) =>
            observation.actions.filter((a) => a.visual !== undefined).map((a) => a.id)
        )
    );
    return view.features.filter(
        ({ actionIds, levels }) =>
            levels.some((level) => level !== 'Inferred') &&
            !(actionIds.length > 0 && actionIds.every((id) => drawn.has(id)))
    );
}
interface Match {
    readonly feature: FeatureRecord;
    readonly goal: StudioGoal | undefined;
}
function matchGoals(view: ReportView, screens: Screens): readonly Match[] {
    return domFeatures(view).map((feature) => {
        const pages = screens.pagesOf(feature);
        const goals = studioGoals.filter(
            ({ page, label }) =>
                label === feature.name && (page === '*' ? pages.size > 0 : pages.has(page))
        );
        return { feature, goal: goals.length === 1 ? goals[0] : undefined };
    });
}
/** A field may be named as an input of something else on its page. */
function namedAsInput(view: ReportView, screens: Screens, { page, label }: StudioGoal): boolean {
    const { conditions, entities } = insightOf(view);
    return (
        conditions.some(
            (rule) =>
                rule.template === page &&
                rule.factors.some((factor) => factor.kind === 'filled' && factor.name === label)
        ) ||
        entities.some(({ fields }) =>
            fields.some((field) => field.name === label && screens.offers(page, field.actionId))
        ) ||
        domFeatures(view).some(
            (feature) =>
                feature.inputs.some((input) => input.includes(label)) &&
                screens.pagesOf(feature).has(page)
        )
    );
}
function duplicatesOf(view: ReportView, matches: readonly Match[]) {
    const keys = new Map(matches.map(({ feature, goal }) => [feature.id, goal ?? feature.id]));
    // The same control in several list items is one discovery with several instances.
    const records = new Map(
        view.discoveries
            .filter(({ featureId }) => keys.has(featureId))
            .map((record) => {
                const context = withoutRecord(record.context);
                const instance = context === record.context ? record.id : '';
                return [JSON.stringify([record.featureId, record.name, context, instance]), record];
            })
    );
    const seen = new Set<unknown>();
    const duplicates: string[] = [];
    for (const { featureId, name } of records.values()) {
        const key = keys.get(featureId);
        if (seen.has(key)) duplicates.push(name);
        seen.add(key);
    }
    return { duplicates, duplicateRate: measure(duplicates.length, records.size) };
}
function scoreGoals(view: ReportView, screens: Screens, matches: readonly Match[]): GoalScore {
    const own = new Set(matches.flatMap(({ goal }) => (goal ? [goal] : [])));
    const missed = studioGoals.filter(
        (goal) => !own.has(goal) && !(goal.field === true && namedAsInput(view, screens, goal))
    );
    const unexpected = matches.filter(({ goal }) => !goal).map(({ feature }) => feature.name);
    return {
        recall: measure(studioGoals.length - missed.length, studioGoals.length),
        precision: measure(own.size, own.size + unexpected.length),
        ...duplicatesOf(view, matches),
        missed,
        unexpected,
    };
}

type Point = Visual['point'];
/** The point the report used for a finding, as a fraction of the canvas. */
export function studioPointOf(view: ReportView, finding: VisualFinding): Point | undefined {
    const states = view.states.toSorted(
        (a, b) => Number(b.id === finding.stateId) - Number(a.id === finding.stateId)
    );
    for (const { observation } of states) {
        const point = observation.actions.find((a) => a.id === finding.actionId)?.visual?.point;
        if (point) return point;
    }
    return undefined;
}
function pageOf(view: ReportView, { stateId }: VisualFinding): string | undefined {
    return view.states.find((state) => state.id === stateId)?.template;
}
function centre({ x, y, width, height }: Bounds): Point {
    return { x: x + width / 2, y: y + height / 2 };
}
function holds({ x, y, width, height }: Bounds, point: Point): boolean {
    return point.x >= x && point.y >= y && point.x <= x + width && point.y <= y + height;
}
/** No side is more than three times as long. Something that spans several shapes is none of them. */
function fits(inner: Bounds, outer: Bounds): boolean {
    return inner.width <= outer.width * 3 && inner.height <= outer.height * 3;
}
function overlap(a: Bounds, b: Bounds): number {
    const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    if (width <= 0 || height <= 0) return 0;
    const shared = width * height;
    return shared / (a.width * a.height + b.width * b.height - shared);
}
function covers({ bounds }: StudioShape, area: Area, point: Point | undefined): boolean {
    if (!fits(area, bounds)) return false;
    if (holds(bounds, centre(area)) || (point !== undefined && holds(bounds, point))) return true;
    return holds(area, centre(bounds)) && fits(bounds, area);
}
/** The known shape that a finding points at. */
export function studioShapeOf(view: ReportView, finding: VisualFinding): StudioShape | undefined {
    const page = pageOf(view, finding);
    const point = studioPointOf(view, finding);
    return studioShapes
        .filter((shape) => shape.page === page && covers(shape, finding.area, point))
        .toSorted((a, b) => overlap(b.bounds, finding.area) - overlap(a.bounds, finding.area))
        .at(0);
}
/** Clicking the empty floor of the plan ends a selection. Elsewhere an empty part does nothing. */
function misreadsBlank(view: ReportView, finding: VisualFinding): boolean {
    return finding.status === 'Confirmed' && !studioFloors.includes(pageOf(view, finding) ?? '');
}
function scoreShapes(view: ReportView): ShapeScore {
    const { visuals } = insightOf(view);
    const drawn = visuals.filter((finding) => finding.kind === 'shape');
    const found = new Map<StudioShape, VisualFinding[]>();
    const unexpected = visuals
        .filter((finding) => finding.kind === 'blank' && misreadsBlank(view, finding))
        .map(({ name }) => name);
    let baseless = unexpected.length;
    for (const finding of drawn) {
        const shape = studioShapeOf(view, finding);
        if (shape) found.set(shape, [...(found.get(shape) ?? []), finding]);
        else {
            unexpected.push(finding.name);
            if (finding.status === 'Confirmed') baseless += 1;
        }
    }
    const confirmed = [...found]
        .filter(([, own]) => own.some(({ status }) => status === 'Confirmed'))
        .map(([shape]) => shape);
    const required = studioShapes.filter((shape) => !shape.moving && !shape.incidental);
    const missed = required.filter((shape) => !found.has(shape));
    const judged = studioShapes.filter((shape) => required.includes(shape) || found.has(shape));
    const wrong = judged.filter(
        (shape) => !found.has(shape) || confirmed.includes(shape) !== shape.responds
    );
    const known = [...found.values()].flat().length;
    const label = ({ page, what }: StudioShape) => page + ' ' + what;
    return {
        recall: measure(required.length - missed.length, required.length),
        confirmation: measure(judged.length - wrong.length, judged.length),
        confirmed: measure(
            confirmed.filter((shape) => shape.responds).length,
            confirmed.length + baseless
        ),
        precision: measure(known, known + unexpected.length),
        missed: missed.map((shape) => label(shape)),
        wrong: wrong.map((shape) => label(shape)),
        unexpected,
    };
}

function scoreLive(findings: readonly LiveFinding[]): LiveScore {
    const required = studioLive.filter((region) => !region.picture);
    const seen = new Map<StudioLive, LiveFinding['source']>();
    const unexpected: string[] = [];
    let right = 0;
    for (const { template, name, source } of findings) {
        const region = studioLive.find(
            ({ page, label }) => page === template && name.includes(label)
        );
        if (region?.picture) continue;
        const honest = source === 'unknown' || source === region?.source;
        if (region && honest && !seen.has(region)) right += 1;
        else unexpected.push(name);
        if (region && !seen.has(region)) seen.set(region, source);
    }
    const sourced = required.filter((region) => seen.get(region) === region.source);
    return {
        recall: measure(seen.size, required.length),
        precision: measure(right, right + unexpected.length),
        source: measure(sourced.length, required.length),
        missed: required.filter((region) => !seen.has(region)).map(({ label }) => label),
        unexpected,
    };
}

function needsExactly({ factors }: ConditionRule, { settings }: StudioCondition): boolean {
    return (
        factors.length === settings.length &&
        settings.every(({ label, kind, option }) =>
            factors.some(
                (factor) =>
                    factor.name === label &&
                    factor.kind === kind &&
                    // A tick has no option of its own.
                    (kind === 'checked' || factor.value === option)
            )
        )
    );
}
/** Another option in place of the chosen one works exactly when the rule says that any will do. */
function agrees({ factors }: ConditionRule, { without, instead, available }: Trial): boolean {
    const factor = factors.find((item) => item.actionId === without);
    // Only a select has other options, and the one that the rule names is not another one.
    if (factor?.kind !== 'selected' || instead === factor.value) return false;
    return available === (factor.value === null);
}
/** The trials have to show what a supported rule claims: all settings work, one fewer does not. */
function tried(rule: ConditionRule): boolean {
    const { factors, trials } = rule;
    const ends = (without: string | null, available: boolean) => {
        const own = trials.filter((t) => t.without === without && t.instead === undefined);
        return own.length > 0 && own.every((trial) => trial.available === available);
    };
    return (
        ends(null, true) &&
        factors.every(({ actionId }) => ends(actionId, false)) &&
        trials.every((trial) => trial.instead === undefined || agrees(rule, trial))
    );
}
function twice({ reproduced, trials }: ConditionRule): boolean {
    return reproduced && trials.every((trial) => new Set(trial.attemptIds).size > 1);
}
function describeRule({ template, name, factors }: ConditionRule): string {
    const needs = factors.map(
        ({ name: label, value }) => label + (value === null ? '' : '=' + value)
    );
    return `${template} ${name}: ${needs.join(' + ')}`;
}
function scoreConditions(rules: readonly ConditionRule[]): ConditionScore {
    const claims = rules.filter((rule) => rule.status === 'Supported');
    const rightFor = (condition: StudioCondition) =>
        claims.filter(
            (rule) =>
                rule.template === condition.page &&
                rule.name === condition.label &&
                needsExactly(rule, condition) &&
                tried(rule)
        );
    const known = new Set(studioConditions.flatMap((condition) => rightFor(condition)));
    const compound = studioConditions.filter((condition) => condition.compound);
    const single = studioConditions.filter((condition) => !condition.compound);
    const count = (
        conditions: readonly StudioCondition[],
        passes: (rule: ConditionRule, condition: StudioCondition) => boolean
    ) => {
        const met = conditions.filter((item) => rightFor(item).some((rule) => passes(rule, item)));
        return measure(met.length, conditions.length);
    };
    return {
        recall: count(compound, () => true),
        precision: measure(known.size, claims.length),
        reproduced: count(compound, twice),
        otherwise: count(compound, (rule, { otherwise }) => rule.otherwise === otherwise),
        single: count(single, () => true),
        missed: compound.filter((item) => rightFor(item).length === 0).map(({ label }) => label),
        unexpected: claims.filter((rule) => !known.has(rule)).map((rule) => describeRule(rule)),
    };
}

function scoreEvidence(view: ReportView, evidence: VerifiedEvidence): EvidenceScore {
    const { visuals, conditions } = insightOf(view);
    const attempts = new Map(view.attempts.map((attempt) => [attempt.id, attempt]));
    const backed = (of: { evidenceIds: readonly string[]; attemptIds: readonly string[] }) =>
        of.evidenceIds.length > 0 &&
        of.evidenceIds.every((id) => evidence.valid.has(id)) &&
        of.attemptIds.length > 0 &&
        of.attemptIds.every((id) => attempts.has(id));
    const confirmed = visuals.filter((finding) => finding.status === 'Confirmed');
    const trials = conditions.flatMap((rule) => rule.trials);
    // A change of the page can only be known from an attempt that was observed.
    const observed = ({ attemptIds }: VisualFinding) =>
        attemptIds.some((id) => attempts.get(id)?.status === 'Observed');
    return {
        claims: coverage(view, evidence),
        shapes: measure(
            confirmed.filter((finding) => backed(finding) && observed(finding)).length,
            confirmed.length
        ),
        trials: measure(trials.filter((trial) => backed(trial)).length, trials.length),
    };
}

function scoreDesign({ designs }: Insight): DesignScore {
    const styles = designs.flatMap(({ typography }) => typography.map(({ value }) => value));
    const painted = designs.flatMap(({ colors }) => colors.map(({ value }) => value.color));
    const inUse = new Set([...styles.map(({ color }) => color), ...painted]);
    const { sizes, colors } = studioDesign;
    const noSize = sizes.filter((size) => !styles.some((s) => Math.abs(s.size - size) < 0.5));
    const noColor = colors.filter((color) => !inUse.has(color));
    return {
        sizes: measure(sizes.length - noSize.length, sizes.length),
        colors: measure(colors.length - noColor.length, colors.length),
        missing: [...noSize.map((size) => String(size) + 'px'), ...noColor],
    };
}

function scoreRoutes(view: ReportView, screens: Screens, matches: readonly Match[]): RouteScore {
    const { routes } = insightOf(view);
    const wrong = studioRoutes.flatMap((expected) => {
        const lengths = matches
            .filter(({ goal }) => goal?.label === expected.label && goal.page === expected.page)
            .flatMap(({ feature }) =>
                routes
                    .filter((route) => route.featureId === feature.id)
                    .map((route) => screens.stepsTo(feature, route))
            )
            .filter((length) => length !== null);
        const found = lengths.length === 0 ? null : Math.min(...lengths);
        return found === expected.steps ? [] : [{ ...expected, found }];
    });
    return {
        shortest: measure(studioRoutes.length - wrong.length, studioRoutes.length),
        wrong,
    };
}

/** SHA-256 of the answer key, comparable with `shasum -a 256`. */
export async function studioOracleSha256(): Promise<string> {
    // The compiled module runs from dist, one level below the source.
    const base = import.meta.url.endsWith('.ts') ? './' : '../';
    const source = await readFile(new URL(base + 'studio-oracle.ts', import.meta.url));
    return createHash('sha256').update(source).digest('hex');
}
/** Scores a run that started on the front page of the design studio. */
export async function evaluateStudio(
    view: ReportView,
    dir: string,
    violations: readonly string[]
): Promise<StudioScore> {
    const evidence = await verifyEvidence(view, dir);
    const screens = new Screens(view, evidence.snapshots);
    const matches = matchGoals(view, screens);
    const insight = insightOf(view);
    return {
        goals: scoreGoals(view, screens, matches),
        shapes: scoreShapes(view),
        live: scoreLive(insight.live),
        conditions: scoreConditions(insight.conditions),
        evidence: scoreEvidence(view, evidence),
        design: scoreDesign(insight),
        routes: scoreRoutes(view, screens, matches),
        policyViolations: violations.length,
    };
}
