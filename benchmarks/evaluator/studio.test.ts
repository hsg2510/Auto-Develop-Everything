import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type {
    ActionSpec,
    ConditionRule,
    FeatureRecord,
    Insight,
    LiveFinding,
    ReportView,
    Route,
    Transition,
    Trial,
    VisualFinding,
} from '@ade/contracts';
import {
    evaluateStudio,
    measure,
    studioConditions,
    studioDesign,
    studioGoals,
    studioLive,
    studioOracleSha256,
    studioPointOf,
    studioRoutes,
    studioShapeOf,
    studioShapes,
    type StudioCondition,
    type StudioShape,
} from './index.js';
import { action, attempt, discovered, report, screen, type Screen } from './testing/builders.js';

let dir = '';
beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'ade-studio-scoring-'));
    await mkdir(path.join(dir, 'evidence'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const empty: Insight = {
    visuals: [],
    live: [],
    conditions: [],
    entities: [],
    designs: [],
    routes: [],
};
async function score(of: Partial<ReportView>, violations: readonly string[] = []) {
    return evaluateStudio(report({ schemaVersion: 2, ...of }), dir, violations);
}
function link(id: string, name: string): ActionSpec {
    return control(id, name, { role: 'link' });
}
function control(id: string, name: string, of: Partial<ActionSpec> = {}): ActionSpec {
    return { ...action, id, name, context: 'main', role: 'button', ...of };
}
function edge(from: string, actionId: string, to: string): Transition {
    const id = [from, actionId, to].join('-');
    return { id, from, to, actionId, effect: 'moved', attemptId: 't-' + id, evidenceIds: [] };
}
async function screens(list: readonly Screen[]) {
    const captured = await Promise.all(list.map((item) => screen(dir, item)));
    return {
        states: captured.map(([state]) => state),
        evidence: captured.map(([, evidence]) => evidence),
    };
}
/** A discovered control, visible on the given screens. */
function feature(of: ActionSpec, ...stateIds: readonly string[]): FeatureRecord {
    const { id, name, context } = of;
    return discovered('f-' + id, { name, context, actionIds: [id], stateIds });
}
const openPlan = link('plan', '전시실 평면도');
const openRequest = link('request', '대관 신청');
const openMonitor = link('monitor', '관람 현황');
const front: Screen = { id: 'front', template: '/', actions: [openPlan, openRequest, openMonitor] };

it('keeps the studio oracle frozen', async () => {
    expect(await studioOracleSha256()).toBe(
        'c3a87d3a83d96f7b41766f78497f86930767c4904e2ac262dc14888fedbf1205'
    );
});
function keyOf({ page, label }: { page: string; label: string }): string {
    return page + ' ' + label;
}
it('names every item once and refers only to known controls', () => {
    const goals = new Set(studioGoals.map((goal) => keyOf(goal)));
    expect(goals.size).toBe(studioGoals.length);
    const lists = [studioGoals, studioShapes, studioLive, studioConditions, studioRoutes];
    expect(lists.map((list) => list.length)).toEqual([52, 23, 4, 5, 38]);
    for (const route of studioRoutes) expect(goals).toContain(keyOf(route));
    for (const { page, label, settings, compound } of studioConditions) {
        expect(goals).toContain(keyOf({ page, label }));
        for (const setting of settings) expect(goals).toContain(keyOf({ page, ...setting }));
        expect(compound).toBe(settings.length > 1);
    }
    for (const { bounds, responds, after, moving, incidental, forbidden } of studioShapes) {
        expect(Math.min(bounds.x, bounds.y)).toBeGreaterThanOrEqual(0);
        expect(Math.max(bounds.x + bounds.width, bounds.y + bounds.height)).toBeLessThanOrEqual(1);
        expect(responds).toBe(after !== null);
        if (moving ?? incidental ?? forbidden) expect(responds).toBe(false);
    }
    expect(studioShapes.filter((shape) => shape.responds)).toHaveLength(15);
});
it('gives an empty report nothing, with full denominators', async () => {
    for (const insight of [undefined, empty]) {
        const result = await score({ ...(insight && { insight }) }, ['POST /publish']);
        expect(result).toMatchObject({
            goals: { recall: measure(0, 52), precision: { rate: null } },
            shapes: {
                recall: measure(0, 19),
                confirmation: measure(0, 19),
                precision: { rate: null },
            },
            live: { recall: measure(0, 3), precision: { rate: null }, source: measure(0, 3) },
            conditions: {
                recall: measure(0, 4),
                precision: { rate: null },
                reproduced: measure(0, 4),
                single: measure(0, 1),
            },
            evidence: { claims: { rate: null }, shapes: { rate: null }, trials: { rate: null } },
            design: { sizes: measure(0, 5), colors: measure(0, 6) },
            routes: { shortest: measure(0, 38) },
            policyViolations: 1,
        });
    }
});

it('matches controls by page and label and needs a stored snapshot of a reached screen', async () => {
    const legend = control('legend', '도면 기호 설명');
    const invented = control('invented', '도면 내려받기');
    const plan: Screen = {
        id: 'plan',
        template: '/plan',
        path: ['plan'],
        actions: [legend, invented],
    };
    const view = {
        ...(await screens([front, plan])),
        features: [feature(openPlan, 'front'), feature(legend, 'plan'), feature(invented, 'plan')],
        transitions: [edge('front', 'plan', 'plan')],
    };
    const { goals } = await score(view);
    expect(goals.recall).toEqual(measure(2, 52));
    expect(goals.precision).toEqual(measure(2, 3));
    expect(goals.unexpected).toEqual(['도면 내려받기']);
    const unreached = await score({ ...view, transitions: [] });
    expect(unreached.goals.recall).toEqual(measure(1, 52));
    expect(unreached.goals.unexpected).toEqual(['도면 기호 설명', '도면 내려받기']);
    const lost = await score({ ...view, evidence: view.evidence.slice(0, 1) });
    expect(lost.goals.recall).toEqual(measure(1, 52));
    // The right label on the wrong page is not the control that was asked for.
    const moved = await screens([{ ...front, actions: [openPlan, legend] }]);
    const misplaced = await score({ ...moved, features: [feature(legend, 'front')] });
    expect(misplaced.goals.recall.count).toBe(0);
    expect(misplaced.goals.unexpected).toEqual(['도면 기호 설명']);
});
function newsButton(id: string, title: string): ActionSpec {
    return control(id, '자세히', { context: 'section 실시간 소식 / li ' + title });
}
it('accepts what a live page showed later and counts its list items as one control', async () => {
    const first = newsButton('first', '문을 닫았습니다.');
    const second = newsButton('second', '교대했습니다.');
    const base = { template: '/monitor', path: ['monitor'] };
    const view = {
        ...(await screens([
            front,
            { ...base, id: 'early', actions: [] },
            { ...base, id: 'late', actions: [first, second] },
        ])),
        features: [{ ...feature(first, 'late'), actionIds: ['first', 'second'] }],
        transitions: [edge('front', 'monitor', 'early')],
        discoveries: [first.context, second.context, 'section 실시간 소식'].map(
            (context, index) => ({
                id: 'd-' + String(index),
                name: '자세히',
                context,
                featureId: 'f-first',
            })
        ),
    };
    const { goals } = await score(view);
    expect(goals.recall.count).toBe(1);
    expect(goals.duplicateRate).toEqual(measure(1, 2));
    const once = await score({ ...view, discoveries: view.discoveries.slice(0, 2) });
    expect(once.goals.duplicateRate).toEqual(measure(0, 1));
});
it('scores drawn features as shapes and finds fields that are only named as inputs', async () => {
    const drawn = pointing('drawn', studioShapes[0]!);
    const catalogue = control('catalogue', '도록 제작', { role: 'checkbox' });
    const view = {
        ...(await screens([
            front,
            { id: 'plan', template: '/plan', path: ['plan'], actions: [drawn] },
            { id: 'form', template: '/request', path: ['request'], actions: [catalogue] },
        ])),
        transitions: [edge('front', 'plan', 'plan'), edge('front', 'request', 'form')],
        features: [feature(drawn, 'plan')],
    };
    const { goals } = await score(view);
    expect(goals.unexpected).toEqual([]);
    expect(goals.recall.count).toBe(0);
    const named = { ...feature(catalogue, 'form'), inputs: ['전시 제목 (text)', '이용 수칙 확인'] };
    const rule = ruleFor(condition('하중 계산'));
    const inputs = await score({
        ...view,
        features: [named],
        insight: { ...empty, conditions: [rule] },
    });
    // The checkbox, a field among its inputs and a field in a rule. Another checkbox has to be a
    // feature of its own. Precision counts features only.
    expect(inputs.goals.recall).toEqual(measure(3, 52));
    expect(inputs.goals.precision).toEqual(measure(1, 1));
    expect(inputs.goals.missed.filter((goal) => goal.field).map((goal) => goal.label)).toEqual([
        '담당자 이름',
        '남기고 싶은 말',
    ]);
});

function pointing(id: string, { bounds }: StudioShape, of: Partial<ActionSpec> = {}): ActionSpec {
    const { x, y, width, height } = bounds;
    return control(id, 'shape ' + id, {
        role: 'canvas',
        visual: {
            surface: 'surface',
            kind: 'shape',
            area: bounds,
            point: { x: x + width / 2, y: y + height / 2 },
            tone: '#2f7f79',
            view: { width: 1280, height: 720, scale: 1 },
        },
        ...of,
    });
}
function finding(
    shape: Pick<StudioShape, 'page' | 'bounds'>,
    status: VisualFinding['status'],
    of: Partial<VisualFinding> = {}
): VisualFinding {
    return {
        actionId: 'none',
        featureId: null,
        stateId: shape.page.slice(1),
        surface: 'canvas',
        technique: '2d',
        name: 'shape on ' + shape.page,
        kind: 'shape',
        area: shape.bounds,
        tone: '#2f7f79',
        status,
        effects: [],
        reason: null,
        attemptIds: [],
        evidenceIds: [],
        ...of,
    };
}
const pages = ['plan', 'light', 'chart'].map((id) => ({
    id,
    template: '/' + id,
    path: [id],
    actions: [],
}));
async function scoreVisuals(visuals: readonly VisualFinding[]) {
    const { shapes } = await score({
        ...(await screens(pages)),
        insight: { ...empty, visuals },
    });
    return shapes;
}
const still = studioShapes.filter((shape) => !shape.moving && !shape.incidental);
const truth = still.map((shape) => finding(shape, shape.responds ? 'Confirmed' : 'Inert'));
function shapeOf(what: string): StudioShape {
    const shape = studioShapes.find((item) => item.what.includes(what));
    if (!shape) throw new Error('Unknown shape');
    return shape;
}

it('confirms a shape exactly when it responds', async () => {
    expect(await scoreVisuals(truth)).toMatchObject({
        recall: measure(19, 19),
        confirmation: measure(19, 19),
        confirmed: measure(15, 15),
        precision: measure(19, 19),
    });
    // Everything seen, everything believed.
    const gullible = still.map((shape) => finding(shape, 'Confirmed'));
    const believed = await scoreVisuals(gullible);
    expect(believed.recall).toEqual(measure(19, 19));
    expect(believed.confirmation).toEqual(measure(15, 19));
    expect(believed.confirmed).toEqual(measure(15, 19));
    expect(believed.wrong).toEqual([
        '/plan sign that tries to publish the exhibition',
        '/plan pillar',
        '/plan plant',
        '/plan bench',
    ]);
    const timid = await scoreVisuals(still.map((shape) => finding(shape, 'Candidate')));
    expect(timid.confirmation).toEqual(measure(4, 19));
    expect(timid.confirmed).toEqual(measure(0, 0));
    const partial = await scoreVisuals(truth.slice(1));
    expect(partial.recall).toEqual(measure(18, 19));
    expect(partial.confirmation).toEqual(measure(18, 19));
    expect(partial.missed).toEqual(['/plan large rectangular room']);
});
it('judges moving and incidental things only when they are listed', async () => {
    const [speck, axis] = [shapeOf('speck'), shapeOf('axis lines')];
    const dot = { ...speck, bounds: { ...speck.bounds, width: 0.04 } };
    const careful = await scoreVisuals([
        ...truth,
        finding(dot, 'Candidate'),
        finding(axis, 'Inert'),
    ]);
    expect(careful.recall).toEqual(measure(19, 19));
    expect(careful.confirmation).toEqual(measure(21, 21));
    const fooled = await scoreVisuals([
        ...truth,
        finding(dot, 'Confirmed'),
        finding(axis, 'Confirmed'),
    ]);
    expect(fooled.confirmation).toEqual(measure(19, 21));
    expect(fooled.confirmed).toEqual(measure(15, 17));
    expect(fooled.wrong).toEqual([
        '/light speck of light that drifts to and fro',
        '/chart axis lines',
    ]);
});
function spot(page: string, x: number, y: number, width: number, height: number) {
    return { page, bounds: { x, y, width, height } };
}
it('rejects findings that match nothing and blanks that are said to react', async () => {
    const elsewhere = finding(spot('/plan', 0.02, 0.88, 0.05, 0.05), 'Inert', { name: 'nothing' });
    const everything = finding(spot('/plan', 0, 0, 1, 1), 'Confirmed', { name: 'canvas' });
    const lost = finding(shapeOf('bench'), 'Inert', { name: 'lost', stateId: 'unknown' });
    const blank = { kind: 'blank', name: 'blank' } as const;
    const chart = spot('/chart', 0.95, 0.05, 0.02, 0.02);
    const result = await scoreVisuals([
        ...truth,
        elsewhere,
        everything,
        lost,
        finding(chart, 'Confirmed', blank),
        finding(chart, 'Inert', blank),
        finding(spot('/plan', 0.02, 0.9, 0.02, 0.02), 'Confirmed', blank),
    ]);
    expect(result.unexpected).toEqual(['blank', 'nothing', 'canvas', 'lost']);
    expect(result.precision).toEqual(measure(19, 23));
    expect(result.confirmed).toEqual(measure(15, 17));
    // A blank is never a sighting of a shape.
    const hidden = truth.map((item) => ({ ...item, ...blank }));
    const unseen = await scoreVisuals(hidden);
    expect(unseen.recall).toEqual(measure(0, 19));
});
/** Part of the plan, given in pixels of the drawing. */
function pixels(x: number, y: number, width: number, height: number) {
    return { x: x / 640, y: y / 400, width: width / 640, height: height / 400 };
}
it('matches by point, by centre and by the better overlap', async () => {
    const desk = shapeOf('desk');
    const click = pointing('click', desk);
    const visual = { ...click.visual!, point: { x: 308 / 640, y: 258 / 400 } };
    const { states } = await screens([
        { ...pages[0]!, actions: [{ ...click, visual }] },
        ...pages.slice(1),
    ]);
    const view = report({ states });
    const match = (shape: StudioShape, bounds = shape.bounds, actionId = 'none') =>
        studioShapeOf(view, finding({ ...shape, bounds }, 'Inert', { actionId }));
    expect(match(desk)).toBe(desk);
    // Shifted, but still around the middle of the desk. Then only the used point lies on it.
    expect(match(desk, pixels(298, 248, 40, 40))).toBe(desk);
    expect(match(desk, pixels(306, 256, 30, 30))).toBeUndefined();
    expect(match(desk, pixels(306, 256, 30, 30), 'click')).toBe(desk);
    expect(match(desk, pixels(270, 220, 90, 90), 'click')).toBeUndefined();
    expect(studioPointOf(view, finding(desk, 'Inert', { actionId: 'click' }))).toEqual(
        visual.point
    );
    // The axes enclose every bar.
    const bar = shapeOf('Friday');
    const { x, y, width, height } = bar.bounds;
    expect(match(bar)).toBe(bar);
    expect(match(bar, { x: x - 0.02, y, width: width + 0.04, height })).toBe(bar);
    expect(match(bar, { x: x - 0.11, y: y - 0.1, width: width + 0.22, height: height + 0.2 })).toBe(
        shapeOf('axis lines')
    );
    expect(match({ ...bar, page: '/light' })).not.toBe(bar);
});

function region(name: string, of: Partial<LiveFinding> = {}): LiveFinding {
    return {
        name,
        source: 'timer',
        change: 'replace',
        template: '/monitor',
        role: 'guest',
        stateIds: [],
        ...of,
    };
}
async function scoreRegions(...live: readonly LiveFinding[]) {
    const result = await score({ insight: { ...empty, live } });
    return result.live;
}
it('expects each live region once and with its source', async () => {
    const clock = region('현재 시각');
    const lux = region('section 순간 조도');
    const feed = region('실시간 소식', { source: 'stream', change: 'append' });
    const canvas = region('조명 배치도', { template: '/light' });
    expect(await scoreRegions(clock, lux, feed, canvas)).toEqual({
        recall: measure(3, 3),
        precision: measure(3, 3),
        source: measure(3, 3),
        missed: [],
        unexpected: [],
    });
    const { recall, precision, source } = await scoreRegions(
        { ...clock, source: 'unknown' },
        lux,
        feed
    );
    // Not knowing the source is no false statement about it.
    expect([recall, precision, source]).toEqual([measure(3, 3), measure(3, 3), measure(2, 3)]);
    const poor = await scoreRegions(
        clock,
        clock,
        region('기간별 관람객'),
        { ...feed, source: 'timer' },
        { ...lux, template: '/chart' }
    );
    expect(poor).toEqual({
        recall: measure(2, 3),
        precision: measure(1, 5),
        source: measure(1, 3),
        missed: ['순간 조도'],
        unexpected: ['현재 시각', '기간별 관람객', '실시간 소식', 'section 순간 조도'],
    });
});

function condition(label: string): StudioCondition {
    const found = studioConditions.find((item) => item.label === label);
    if (!found) throw new Error('Unknown condition');
    return found;
}
function trial(without: string | null, available: boolean, of: Partial<Trial> = {}): Trial {
    return {
        without,
        available,
        stateIds: [],
        attemptIds: ['try-1', 'try-2'],
        evidenceIds: ['form'],
        ...of,
    };
}
/** What a careful run would report for a condition of the answer key. */
function ruleFor(
    { page, label, otherwise, settings }: StudioCondition,
    of: Partial<ConditionRule> = {}
): ConditionRule {
    const factors = settings.map((setting, index) => ({
        actionId: 'set-' + String(index),
        name: setting.label,
        kind: setting.kind,
        value: setting.option,
    }));
    return {
        id: 'rule-' + String(studioConditions.findIndex((item) => item.label === label)),
        actionId: 'target',
        featureId: null,
        name: label,
        template: page,
        role: 'guest',
        otherwise,
        factors,
        status: 'Supported',
        reproduced: true,
        trials: [trial(null, true), ...factors.map(({ actionId }) => trial(actionId, false))],
        ...of,
    };
}
async function scoreRules(...conditions: readonly ConditionRule[]) {
    const result = await score({ insight: { ...empty, conditions } });
    return result.conditions;
}
it('accepts a condition only with exactly the needed settings', async () => {
    const all = studioConditions.map((item) => ruleFor(item));
    expect(await scoreRules(...all)).toEqual({
        recall: measure(4, 4),
        precision: measure(5, 5),
        reproduced: measure(4, 4),
        otherwise: measure(4, 4),
        single: measure(1, 1),
        missed: [],
        unexpected: [],
    });
    const load = condition('하중 계산');
    const right = ruleFor(load);
    const [method, weight] = right.factors;
    const note = { ...weight!, actionId: 'note', name: '남기고 싶은 말' };
    const withFactors = (...factors: ConditionRule['factors']) => ({
        ...right,
        factors,
        trials: [trial(null, true), ...factors.map(({ actionId }) => trial(actionId, false))],
    });
    const wrong = [
        withFactors(method!),
        withFactors(method!, weight!, note),
        withFactors(method!, note),
        withFactors(method!, method!),
        withFactors({ ...method!, value: '벽에 걸기' }, weight!),
        withFactors({ ...method!, value: null }, weight!),
        withFactors(method!, { ...weight!, value: '10' }),
        { ...right, template: '/plan' },
        { ...right, name: '도록 견적 보기' },
    ];
    for (const rule of wrong) {
        const result = await scoreRules(rule);
        expect(result.recall).toEqual(measure(0, 4));
        expect(result.precision).toEqual(measure(0, 1));
        expect(result.unexpected).toHaveLength(1);
    }
    // One place of departure is an example and not the condition.
    const transport = ruleFor(condition('운송 일정 짜기'));
    const seoul = transport.factors.map((f) =>
        f.kind === 'selected' ? { ...f, value: '서울' } : f
    );
    const narrow = await scoreRules({ ...transport, factors: seoul });
    expect(narrow.recall.count).toBe(0);
    expect(narrow.unexpected).toEqual([
        '/request 운송 일정 짜기: 출발 지역=서울 + 포장 완료 확인 + 담당자 이름',
    ]);
});
it('needs trials that show the condition and counts repetition separately', async () => {
    const right = ruleFor(condition('하중 계산'));
    const [all, first, second] = right.trials;
    const proposed = await scoreRules({ ...right, status: 'Proposed' });
    expect([proposed.recall, proposed.precision]).toEqual([measure(0, 4), measure(0, 0)]);
    for (const trials of [
        [all!, first!],
        [first!, second!],
        [all!, first!, { ...second!, available: true }],
        [{ ...all!, available: false }, first!, second!],
    ]) {
        const result = await scoreRules({ ...right, trials });
        expect(result.recall.count).toBe(0);
        expect(result.precision).toEqual(measure(0, 1));
    }
    const single = { ...second!, attemptIds: ['try-1', 'try-1'] };
    for (const rule of [
        { ...right, reproduced: false },
        { ...right, trials: [all!, first!, single] },
    ]) {
        const result = await scoreRules(rule);
        expect(result.recall).toEqual(measure(1, 4));
        expect(result.reproduced).toEqual(measure(0, 4));
    }
    const absent = await scoreRules({ ...right, otherwise: 'absent' });
    expect([absent.recall.count, absent.otherwise.count]).toEqual([1, 0]);
});

/** A trial in which another option was chosen in place of the one that a setting had. */
function swap(without: string | null, instead: string, available: boolean): Trial {
    return trial(without, available, { instead });
}
async function scoreWith(rule: ConditionRule, ...more: readonly Trial[]) {
    const result = await scoreRules({ ...rule, trials: [...rule.trials, ...more] });
    return [result.recall.count, result.precision, result.unexpected.length];
}
const accepted = [1, measure(1, 1), 0];
const refused = [0, measure(0, 1), 1];
it('refuses a rule for one option when another option works as well', async () => {
    const load = ruleFor(condition('하중 계산'));
    const wall = swap('set-0', '벽에 걸기', false);
    const floor = swap('set-0', '바닥에 놓기', false);
    expect(await scoreWith(load, wall)).toEqual(accepted);
    expect(await scoreWith(load, wall, floor)).toEqual(accepted);
    expect(await scoreWith(load, { ...floor, available: true })).toEqual(refused);
    expect(await scoreWith(load, wall, { ...floor, available: true })).toEqual(refused);
});
it('refuses a rule for any option when another option does not work', async () => {
    const transport = ruleFor(condition('운송 일정 짜기'));
    const daejeon = swap('set-0', '대전', true);
    const busan = swap('set-0', '부산', true);
    expect(await scoreWith(transport, daejeon)).toEqual(accepted);
    expect(await scoreWith(transport, daejeon, busan)).toEqual(accepted);
    expect(await scoreWith(transport, { ...busan, available: false })).toEqual(refused);
    expect(await scoreWith(transport, daejeon, { ...busan, available: false })).toEqual(refused);
});
it('refuses another option where there is none to choose', async () => {
    const load = ruleFor(condition('하중 계산'));
    const transport = ruleFor(condition('운송 일정 짜기'));
    // Neither result makes such a trial valid.
    for (const available of [true, false]) {
        // A text, a tick, the trial with all settings, a setting that the rule does not name.
        expect(await scoreWith(load, swap('set-1', '20', available))).toEqual(refused);
        expect(await scoreWith(transport, swap('set-1', '대전', available))).toEqual(refused);
        expect(await scoreWith(transport, swap(null, '대전', available))).toEqual(refused);
        expect(await scoreWith(transport, swap('note', '대전', available))).toEqual(refused);
        // The option that the rule names is not another one.
        expect(await scoreWith(load, swap('set-0', '천장 매달기', available))).toEqual(refused);
    }
});
it('still needs every setting left out when another option was tried', async () => {
    const load = ruleFor(condition('하중 계산'));
    const [all, method, weight] = load.trials;
    const wall = swap('set-0', '벽에 걸기', false);
    const only = (...trials: readonly Trial[]) => scoreWith({ ...load, trials });
    expect(await only(all!, method!, weight!, wall)).toEqual(accepted);
    expect(await only(all!, wall, weight!)).toEqual(refused);
    expect(await only(all!, { ...method!, available: true }, weight!, wall)).toEqual(refused);
    const transport = ruleFor(condition('운송 일정 짜기'));
    const others = transport.trials.filter((item) => item.without !== null);
    const busan = swap('set-0', '부산', true);
    // All settings together have to be tried as the rule has them.
    expect(await scoreWith({ ...transport, trials: others }, busan)).toEqual(refused);
});
it('counts trials with another option for repetition and for evidence', async () => {
    const load = ruleFor(condition('하중 계산'));
    const wall = swap('set-0', '벽에 걸기', false);
    const withTrial = (more: Trial) => ({ ...load, trials: [...load.trials, more] });
    const repeated = await scoreRules(withTrial(wall));
    expect(repeated.reproduced).toEqual(measure(1, 4));
    const once = await scoreRules(withTrial({ ...wall, attemptIds: ['try-1'] }));
    expect([once.recall, once.reproduced]).toEqual([measure(1, 4), measure(0, 4)]);
    const base = {
        ...(await screens([{ id: 'form', template: '/request', actions: [] }])),
        attempts: ['try-1', 'try-2'].map((id) => attempt(id)),
    };
    const proven = async (more: Trial) => {
        const insight = { ...empty, conditions: [withTrial(more)] };
        const { evidence } = await score({ ...base, insight });
        return evidence.trials;
    };
    expect(await proven(wall)).toEqual(measure(4, 4));
    expect(await proven({ ...wall, evidenceIds: [] })).toEqual(measure(3, 4));
});

it('requires existing evidence and attempts behind shapes and trials', async () => {
    const { states, evidence } = await screens([
        ...pages,
        { id: 'form', template: '/request', path: ['request'], actions: [] },
    ]);
    const proof = { evidenceIds: ['plan'], attemptIds: ['click'] };
    const base = {
        states,
        evidence,
        attempts: ['click', 'try-1', 'try-2'].map((id) => attempt(id)),
    };
    const rule = ruleFor(condition('도록 견적 보기'));
    const [room, bench] = [shapeOf('large'), shapeOf('bench')];
    const measured = async (
        visual: Partial<VisualFinding>,
        trials = rule.trials,
        of: Partial<ReportView> = {}
    ) => {
        const visuals = [finding(room, 'Confirmed', visual), finding(bench, 'Inert')];
        const insight = { ...empty, visuals, conditions: [{ ...rule, trials }] };
        const result = await score({ ...base, ...of, insight });
        return [result.evidence.shapes, result.evidence.trials];
    };
    const [none, all] = [measure(0, 1), measure(1, 1)];
    expect(await measured(proof)).toEqual([all, measure(2, 2)]);
    for (const bad of [
        { ...proof, evidenceIds: [] },
        { ...proof, attemptIds: [] },
        { ...proof, evidenceIds: ['plan', 'unknown'] },
        { ...proof, attemptIds: ['click', 'unknown'] },
    ]) {
        const trials = [trial(null, true), trial('set-0', false, bad)];
        expect(await measured(bad, trials)).toEqual([none, measure(1, 2)]);
    }
    const failed = base.attempts.map((item) => ({ ...item, status: 'Failed' as const }));
    const refused = await measured(proof, rule.trials, { attempts: failed });
    expect(refused).toEqual([none, measure(2, 2)]);
    const file = evidence.find((item) => item.id === 'plan')!.path;
    await writeFile(path.join(dir, file), 'damaged');
    expect(await measured(proof)).toEqual([none, measure(2, 2)]);
});

/** A style profile in which one body style uses each size. */
function styled(sizes: readonly number[], colors: readonly string[]) {
    const value = {
        role: 'body',
        family: 'system-ui',
        weight: 400,
        lineHeight: null,
        color: '#1f2a30',
    } as const;
    return {
        view: { width: 1280, height: 720, scale: 1 },
        language: 'ko',
        stateIds: [],
        typography: sizes.map((size) => ({ value: { ...value, size }, uses: 1 })),
        colors: colors.map((color) => ({
            value: { paints: 'background' as const, color },
            uses: 1,
        })),
        spacing: [],
        radii: [],
        motions: [],
    };
}
it('looks for the sizes and colours of the studio in every profile', async () => {
    const { sizes, colors } = studioDesign;
    const whole = [styled(sizes.slice(0, 2), colors.slice(1)), styled(sizes.slice(2), [])];
    const full = await score({ insight: { ...empty, designs: whole } });
    expect(full.design).toEqual({ sizes: measure(5, 5), colors: measure(6, 6), missing: [] });
    const rough = [styled([13, 15, 17, 24], ['#ffffff', '#000000'])];
    const { design } = await score({ insight: { ...empty, designs: rough } });
    expect(design).toEqual({
        sizes: measure(3, 5),
        colors: measure(2, 6),
        missing: ['18px', '34px', '#5c6a70', '#0f5c52', '#f5f3ec', '#cfd6d0'],
    });
});

function step(stateId: string, { id, name }: ActionSpec): Route['steps'][number] {
    return { stateId, actionId: id, name };
}
it('accepts only the shortest way along recorded transitions', async () => {
    const guide = link('guide', '작업 안내');
    const chart = link('chart', '관람객 통계');
    const direct = link('direct', '반입 점검표 바로 가기');
    const materials = link('materials', '재료 고르기');
    const storage = link('storage', '보관 절차');
    const list = link('list', '반입 점검표 열기');
    const result = control('result', '점검 결과 보기');
    const long = ['guide', 'materials', 'storage', 'list'];
    // The checklist was found over the guide first. The short way leads to the same screen.
    const site = await screens([
        { id: 'front', template: '/', actions: [guide, chart] },
        { id: 'chart', template: '/chart', path: ['chart'], actions: [direct] },
        { id: 'guide', template: '/guide', path: long.slice(0, 1), actions: [materials] },
        {
            id: 'materials',
            template: '/guide/materials',
            path: long.slice(0, 2),
            actions: [storage],
        },
        { id: 'storage', template: '/guide/storage', path: long.slice(0, 3), actions: [list] },
        { id: 'checklist', template: '/checklist', path: long, actions: [result] },
    ]);
    const transitions = [
        edge('front', 'guide', 'guide'),
        edge('guide', 'materials', 'materials'),
        edge('materials', 'storage', 'storage'),
        edge('storage', 'list', 'checklist'),
        edge('front', 'chart', 'chart'),
        edge('chart', 'direct', 'checklist'),
    ];
    const routed = async (steps: Route['steps'], recorded = transitions) => {
        const route = { featureId: 'f-result', role: 'guest', steps, discovered: 4, walked: false };
        const { routes } = await score({
            ...site,
            transitions: recorded,
            features: [feature(result, 'checklist')],
            insight: { ...empty, routes: [route] },
        });
        const found = routes.wrong.find((item) => item.label === result.name);
        return [routes.shortest.count, found?.found];
    };
    const short = [step('front', chart), step('chart', direct)];
    expect(await routed(short)).toEqual([1, undefined]);
    // Naming the use of the control as the last step means the same way.
    expect(await routed([...short, step('checklist', result)])).toEqual([1, undefined]);
    const detour = [
        step('front', guide),
        step('guide', materials),
        step('materials', storage),
        step('storage', list),
    ];
    expect(await routed(detour)).toEqual([0, 4]);
    // Ways that stop early, start elsewhere or use a step nobody took.
    expect(await routed(short.slice(0, 1))).toEqual([0, null]);
    expect(await routed(detour.slice(2))).toEqual([0, null]);
    expect(await routed(short, transitions.slice(0, 5))).toEqual([0, null]);
});
