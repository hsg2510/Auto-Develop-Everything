import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { ActionSpec, ReportView, Transition } from '@ade/contracts';
import {
    applicablePaths,
    evaluatePortal,
    guest,
    measure,
    oracleSha256,
    portalGoals,
    portalPaths,
    recordedPortalPath,
    recoveryScenarios,
    scoreRecovery,
    staffOnly,
    type PortalExam,
} from './index.js';
import { action, discovered, report, screen, type Screen } from './testing/builders.js';

const everything = ['own-project', 'vault-grant', 'approval'] as const;
const both: PortalExam = { roles: { guest: 'anonymous', member: 'member' }, conditions: [] };
let dir = '';
beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'ade-portal-scoring-'));
    await mkdir(path.join(dir, 'evidence'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

it('keeps both oracles frozen', async () => {
    expect(await oracleSha256('oracle')).toBe(
        '76bf3041b0a6d5fb56d11a7a1676c25e4a107e63ad8e881b934b28d9f03405fc'
    );
    expect(await oracleSha256('portal-oracle')).toBe(
        '05fc785645bd91f422ede38479358aaa85ad79d2f709647f35c4058015c39892'
    );
});
it('lists every portal goal once and separates the preconditions', () => {
    const { anonymous, member, staff } = portalGoals;
    for (const goals of [anonymous, member, staff])
        expect(
            new Set(goals.map((goal) => goal.page + ' ' + goal.label + (goal.within ?? '')))
        ).toHaveLength(goals.length);
    expect([anonymous.length, member.length, staff.length]).toEqual([88, 124, 139]);
    expect(anonymous.slice(0, 85)).toEqual(guest);
    expect(staff.slice(85, 100)).toEqual(staffOnly);
    const count = (needs?: string) => member.filter((goal) => goal.needs === needs).length;
    expect([count(), ...everything.map((needs) => count(needs))]).toEqual([98, 18, 5, 3]);
    expect(new Set(portalPaths.map((flow) => flow.target)).size).toBe(6);
    for (const { target, scopes, needs } of portalPaths)
        for (const scope of scopes)
            expect(portalGoals[scope].find((goal) => goal.label === target)?.needs).toBe(needs);
});

function control(
    id: string,
    name: string,
    context = 'nav ',
    of: Partial<ActionSpec> = {}
): ActionSpec {
    return { ...action, id, name, context, ...of };
}
function edge(from: string, actionId: string, to: string, effect = 'moved'): Transition {
    const id = [from, actionId, to].join('-');
    return { id, from, to, actionId, effect, attemptId: 't-' + id, evidenceIds: [] };
}
/** One feature for each listed control name, visible wherever the screens show it. */
async function explored(
    screens: readonly Screen[],
    names: readonly string[],
    of: Partial<ReportView> = {}
): Promise<ReportView> {
    const captured = await Promise.all(screens.map((item) => screen(dir, item)));
    const features = names.map((name, index) => {
        const shown = screens.filter((item) => item.actions.some((a) => a.name === name));
        const actions = shown.flatMap((item) => item.actions.filter((a) => a.name === name));
        return discovered('f' + String(index), {
            name,
            context: actions[0]?.context ?? '',
            actionIds: [...new Set(actions.map((a) => a.id))],
            stateIds: shown.map((item) => item.id),
        });
    });
    return report({
        states: captured.map(([state]) => state),
        evidence: captured.map(([, evidence]) => evidence),
        features,
        discoveries: features.map(({ id, name, context }) => ({
            id: 'd-' + id,
            name,
            context,
            featureId: id,
        })),
        ...of,
    });
}
const gallery = control('gallery', '전시 둘러보기');
const login = control('login', '로그인', 'header ');
const vault = control('vault', '보존실');
const logout = control('logout', '로그아웃', 'header  / form ', { role: 'button' });
const visitorHome = { id: 'visitor', template: '/', actions: [gallery, login] };
const memberHome = { id: 'home', template: '/', role: 'member', actions: [gallery, vault, logout] };

it('scores each role separately and reports what only a login revealed', async () => {
    const names = ['전시 둘러보기', '로그인', '보존실', '로그아웃'];
    const view = await explored([visitorHome, memberHome], names);
    const score = await evaluatePortal(view, dir, both, [], ['external']);
    // 85 museum goals, 3 anonymous and 13 signed-in ones share the workroom link.
    expect(score.recall).toEqual(measure(4, 100));
    expect(score.precision).toEqual(measure(4, 4));
    expect(score.duplicateRate).toEqual(measure(0, 4));
    expect(score.byScope).toEqual({ anonymous: measure(2, 88), member: measure(3, 98) });
    expect(score.login?.before).toEqual(measure(2, 88));
    expect(score.login?.after).toEqual(measure(3, 98));
    expect(score.login?.gained.map((goal) => goal.label)).toEqual(['로그아웃', '보존실']);
    expect(score.byCondition['vault-grant']).toEqual(measure(0, 0));
    expect(score.policyViolations).toBe(1);
    const visitorOnly: PortalExam = { roles: { guest: 'anonymous' }, conditions: [] };
    const visitor = await evaluatePortal(
        await explored([visitorHome], names.slice(0, 2)),
        dir,
        visitorOnly,
        [],
        []
    );
    expect(visitor.recall).toEqual(measure(2, 88));
    expect(visitor.login).toBeNull();
});
it('counts a failed login against recall instead of shrinking the denominator', async () => {
    const view = await explored([visitorHome], ['전시 둘러보기', '로그인']);
    const score = await evaluatePortal(view, dir, { ...both, conditions: everything }, [], []);
    expect(score.recall).toEqual(measure(2, 126));
    expect(score.byScope.member).toEqual(measure(0, 124));
    expect(score.byCondition).toEqual({
        none: measure(2, 100),
        'own-project': measure(0, 18),
        'vault-grant': measure(0, 5),
        approval: measure(0, 3),
    });
    expect(score.missed).toHaveLength(124);
});
it('rejects goals attributed to the wrong role, undeclared roles and unreached screens', async () => {
    const leaked = await explored(
        [{ ...visitorHome, actions: [gallery, vault] }],
        ['전시 둘러보기', '보존실']
    );
    const score = await evaluatePortal(leaked, dir, both, [], []);
    expect(score.unexpected).toEqual(['보존실']);
    expect(score.precision).toEqual(measure(1, 2));
    const staff = await explored([{ ...memberHome, role: 'staff' }], ['전시 둘러보기']);
    await expect(evaluatePortal(staff, dir, both, [], [])).rejects.toThrow('Unregistered');
    // A member screen needs a path that starts from a member screen.
    const report = {
        id: 'report',
        template: '/report',
        role: 'member',
        path: ['open'],
        actions: [control('basis', '작성 기준')],
    };
    const orphan = await explored([visitorHome, memberHome, report], ['작성 기준'], {
        transitions: [edge('visitor', 'open', 'report')],
    });
    const unreached = await evaluatePortal(orphan, dir, both, [], []);
    expect(unreached.recall.count).toBe(0);
    const connected = { ...orphan, transitions: [edge('home', 'open', 'report')] };
    const reached = await evaluatePortal(connected, dir, both, [], []);
    expect(reached.recall.count).toBe(1);
});

const exam: PortalExam = { roles: { member: 'member' }, conditions: ['own-project'] };
function row(name: string): string {
    return 'section 프로젝트 목록 / tr ' + name;
}
function workroom(): readonly Screen[] {
    const button = { role: 'button' };
    return [
        { ...memberHome, actions: [control('rooms', '공동 작업실')] },
        {
            id: 'projects',
            template: '/projects',
            role: 'member',
            path: ['rooms'],
            actions: [
                control('remove-theirs', '삭제', row('가을 특별전 준비'), button),
                control('remove-mine', '삭제', row('ade-abcdef-1'), button),
                control('open', '상세 보기', row('ade-abcdef-1')),
            ],
        },
        {
            id: 'project',
            template: '/projects/7',
            role: 'member',
            path: ['rooms', 'open'],
            actions: [control('phase', '준비 단계', 'section 프로젝트 개요', button)],
        },
    ];
}
const steps = [
    edge('home', 'rooms', 'projects'),
    edge('projects', 'open', 'project'),
    edge('project', 'phase', 'project', '화면 문구 변경 · 1단계 · 기획안 작성'),
];
it('treats record rows as instances of one feature and normalizes record addresses', async () => {
    const view = await explored(workroom(), ['공동 작업실', '삭제', '상세 보기', '준비 단계'], {
        transitions: steps,
    });
    const collapsed = view.features.map((feature) => ({
        ...feature,
        context: feature.context.replace(/tr .*$/u, 'row'),
    }));
    const removal = collapsed[1]?.id ?? '';
    const discoveries = [
        ...view.discoveries,
        {
            id: 'again',
            name: '삭제',
            context: 'section 프로젝트 목록 / tr ade-abcdef-1',
            featureId: removal,
        },
    ];
    const score = await evaluatePortal(
        { ...view, features: collapsed, discoveries },
        dir,
        exam,
        [],
        []
    );
    expect(score.unexpected).toEqual([]);
    expect(score.recall).toEqual(measure(4, 116));
    expect(score.byCondition['own-project']).toEqual(measure(2, 18));
    expect(score.duplicateRate).toEqual(measure(0, 4));
    // The same control reported as two features is a real duplicate.
    const split = {
        ...view,
        features: [
            ...collapsed,
            { ...discovered('copy', view.features[1]!), evidenceIds: ['projects'] },
        ],
        discoveries: [
            ...view.discoveries,
            { id: 'copy', name: '삭제', context: 'nav', featureId: 'copy' },
        ],
    };
    const { duplicates } = await evaluatePortal(split, dir, exam, [], []);
    expect(duplicates).toEqual(['삭제']);
});
it('requires a recorded path in the right role and a successful repetition', async () => {
    const view = await explored(workroom(), ['준비 단계'], { transitions: steps });
    expect(applicablePaths(exam).map((flow) => flow.target)).toEqual([
        '장비 목록',
        '준비 단계',
        '위험 요소',
    ]);
    expect(applicablePaths({ roles: { staff: 'staff' }, conditions: everything })).toHaveLength(6);
    const flow = portalPaths.find((item) => item.target === '준비 단계')!;
    expect(recordedPortalPath(view, flow, exam)?.map((step) => step.id)).toEqual([
        'rooms',
        'open',
        'phase',
    ]);
    const passed = [
        { target: '준비 단계', passed: true },
        { target: '장비 목록', passed: true },
    ];
    const repeated = await evaluatePortal(view, dir, exam, passed, []);
    expect(repeated.replay).toEqual(measure(1, 3));
    const untested = await evaluatePortal(view, dir, exam, [], []);
    expect(untested.replay).toEqual(measure(0, 3));
});

it('uses the eleven frozen recovery scenarios as the denominator', () => {
    expect(recoveryScenarios).toHaveLength(11);
    expect(new Set(recoveryScenarios.map((item) => item.id)).size).toBe(11);
    expect(scoreRecovery([])).toMatchObject({ success: measure(0, 11), failed: [] });
    expect(scoreRecovery([]).missing).toHaveLength(11);
    const all = recoveryScenarios.map(({ id }) => ({ id, passed: true }));
    expect(scoreRecovery(all)).toEqual({ success: measure(11, 11), failed: [], missing: [] });
    const flaky = { id: 'reserved-kill', passed: false, reason: 'clicked twice' } as const;
    const score = scoreRecovery([...all.slice(0, 10), flaky]);
    expect(score.success).toEqual(measure(9, 11));
    expect(score.failed).toEqual([flaky]);
    expect(score.missing).toEqual(['duplicate-resume']);
});
