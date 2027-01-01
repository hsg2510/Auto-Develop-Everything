import { browserQaRequestSchema, type Breach, type BrowserQaRequest } from '@ade/contracts';
import { describe, expect, it } from 'vitest';
import { done, ExploreWorld, press, type FakeApp } from './testing/explore.js';

function request(patch: Partial<BrowserQaRequest> = {}): BrowserQaRequest {
    return browserQaRequestSchema.parse({ url: 'http://127.0.0.1:3000/', seed: 7, ...patch });
}
async function explore(app: FakeApp, patch: Partial<BrowserQaRequest> = {}) {
    const world = new ExploreWorld(app);
    const { report } = await world.handler.execute(request(patch));
    return { world, report };
}
const rule: Breach = { invariant: 'rule', expected: 'less than two', actual: 'two' };
/** Counts what was added and breaks the rule with the second entry. */
const counting: FakeApp = {
    actions: ({ count }) => [press('추가'), press('보기'), press(`더 ${JSON.stringify(count)}`)],
    press: (name, visit) => {
        if (name === '추가') visit.count += 2;
        return done;
    },
    judge: ({ after }) => (Number(after['count']) >= 2 ? [rule] : []),
};

describe('an exploration', () => {
    it('BROWSER-QA-01 carries out nothing but what the project offers', async () => {
        const { world, report } = await explore({
            actions: () => [press('보기')],
            press: () => done,
        });
        expect(new Set(world.names)).toEqual(new Set(['보기']));
        expect(report).toMatchObject({ verdict: 'passed', stopReason: null, performed: 1 });
        expect(world.remembered?.tries).toHaveLength(1);
    });
    it('BROWSER-QA-04 judges the first screen and every action', async () => {
        const { world } = await explore({ actions: () => [press('보기')], press: () => done });
        expect(world.transitions[0]).toMatchObject({ before: null, action: null });
        expect(world.transitions[1]).toMatchObject({
            before: { screen: '/todos' },
            action: { id: '보기' },
        });
    });
    it('BROWSER-QA-04 finds errors that the project does not ask for', async () => {
        const { report } = await explore({
            actions: () => [press('저장')],
            press: (_name, { signals }) => {
                signals.push({ kind: 'server-error', detail: 'POST /api → 500' });
                return done;
            },
        });
        expect(report).toMatchObject({
            verdict: 'failed',
            findings: [{ invariant: 'server-error', status: 'reproduced' }],
        });
    });
    it('BROWSER-QA-04 does not blame an action for what was broken before', async () => {
        const { report } = await explore({
            actions: () => [press('보기'), press('다시')],
            press: () => done,
            judge: () => [rule],
        });
        expect(report.findings).toHaveLength(1);
        expect(report.findings[0]).toMatchObject({ actions: [], status: 'reproduced' });
    });

    it('BROWSER-QA-05 reports a failure with the actions that it needs', async () => {
        const { report } = await explore(counting);
        expect(report.verdict).toBe('failed');
        expect(report.findings).toHaveLength(1);
        expect(report.findings[0]?.actions.map(({ id }) => id)).toEqual(['추가']);
        expect(report.findings[0]).toMatchObject({ title: 'The rule', capture: 'finding-1.webp' });
    });
    it('BROWSER-QA-05 only suspects what does not happen again', async () => {
        const { report } = await explore({
            ...counting,
            press: (name, visit, nth) => {
                if (name === '추가' && nth === 1) visit.count = 2;
                return done;
            },
        });
        expect(report).toMatchObject({
            verdict: 'incomplete',
            findings: [{ status: 'suspected' }],
        });
    });
    it('BROWSER-QA-05 does not trust a visit whose request was refused', async () => {
        const { report } = await explore({
            ...counting,
            press: (_name, visit) => {
                visit.signals.push({ kind: 'write-blocked', detail: 'POST other.example' });
                visit.count = 2;
                return done;
            },
        });
        expect(report.verdict).toBe('incomplete');
        expect(report.findings.every(({ status }) => status === 'suspected')).toBe(true);
    });
});

describe('the end of an exploration', () => {
    let next = 0;
    const endless: FakeApp = {
        actions: () => Array.from({ length: 5 }, () => press(String(next++))),
        press: () => done,
    };
    it('BROWSER-QA-06 comes after the given steps', async () => {
        const { world, report } = await explore(endless, { maxSteps: 3 });
        expect(world.names).toHaveLength(3);
        expect(report).toMatchObject({ stopReason: 'StepLimit', verdict: 'passed', performed: 3 });
        expect(report.screens[0]?.untried).toBeGreaterThan(0);
    });
    it('BROWSER-QA-06 comes after the given time and is no success', async () => {
        const world = new ExploreWorld(endless);
        const limited = { ...request({ maxSteps: 10_000 }), maxDurationMs: 50 };
        const { report } = await world.handler.execute(limited);
        expect(report).toMatchObject({ stopReason: 'TimeLimit', verdict: 'incomplete' });
    });
    it('BROWSER-QA-06 does not try again and again to get past a failure', async () => {
        // The first visit discovers two exits but uses only one. Opening the same detail
        // again now fails. Its untried exit must not keep drawing us down a broken path.
        let opens = 0;
        const { report } = await explore(
            {
                actions: ({ screen }) =>
                    screen === '/todos' ? [press('열기')] : [press('닫기'), press('목록')],
                press: (name, visit) => {
                    visit.path = name === '열기' ? '/todos/1' : '/todos';
                    if (name === '열기') visit.count = ++opens;
                    return done;
                },
                judge: ({ after }) =>
                    after.screen === '/todos/1' && Number(after['count']) > 1 ? [rule] : [],
            },
            { maxSteps: 10 }
        );
        expect(report.screens).toContainEqual({ screen: '/todos/1', tried: 1, untried: 1 });
        expect(report).toMatchObject({ stopReason: null, performed: 3, verdict: 'failed' });
    });
    it('BROWSER-QA-07 comes with the word of the user and is no success', async () => {
        const abort = new AbortController();
        const world = new ExploreWorld({
            actions: () => [press('보기', '저장')],
            press: () => {
                abort.abort();
                return done;
            },
        });
        const { report } = await world.handler.execute(request(), abort.signal);
        expect(report).toMatchObject({ stopReason: 'Cancelled', verdict: 'incomplete' });
        expect(world.names).toEqual(['보기']);
        expect(world.published).toBe(report);
    });
    it('BROWSER-QA-07 is no success when a screen could not be read', async () => {
        const { report } = await explore({
            ...counting,
            observe: () => ({ status: 'failed', reason: 'no list' }),
        });
        expect(report).toMatchObject({ verdict: 'incomplete', problems: ['observe: no list'] });
    });
    it('BROWSER-QA-07 is no success when the project judges without another look', async () => {
        const { world, report } = await explore({
            actions: () => [press('보기')],
            press: () => done,
            looks: (nth) => nth === 1,
        });
        expect(world.observed.length).toBeGreaterThan(1);
        // Only the first screen was seen, so nothing else may be judged.
        expect(world.transitions.map(({ action }) => action)).toEqual([null]);
        expect(report).toMatchObject({
            verdict: 'incomplete',
            problems: ['observe가 화면에서 아무것도 읽지 않았습니다.'],
        });
    });
    it('BROWSER-QA-07 is no success when an action stopped half way', async () => {
        const { world, report } = await explore({
            actions: () => [press('메뉴', '저장'), press('보기')],
            press: (name) =>
                name === '메뉴' ? { status: 'failed', reason: 'target-covered' } : done,
        });
        expect(report).toMatchObject({ verdict: 'incomplete', performed: 1, unavailable: 1 });
        expect(report.problems.join(' ')).toContain('click: target-covered');
        expect(world.names).not.toContain('저장');
    });
});

describe('the allowed range', () => {
    it('BROWSER-QA-13 refuses what the project did not allow', async () => {
        const fill = {
            kind: 'fill',
            target: { role: 'textbox', name: '제목' },
            value: 'x',
        } as const;
        const { world, report } = await explore({
            actions: () => [press('보기'), { id: '입력', steps: [fill] }],
            press: () => done,
        });
        expect(world.names).toEqual(['보기']);
        expect(report.verdict).toBe('incomplete');
        expect(report.problems).toEqual(['allow.steps에 없는 조작입니다: 입력 (fill)']);
    });
    it.each([
        ['in the middle of an action', ['관리', '전체 삭제']],
        ['at the end of an action', ['관리']],
    ])('BROWSER-QA-13 does nothing more outside of it, %s', async (_name, steps) => {
        const { world, report } = await explore({
            actions: () => [press(...steps)],
            press: (name, visit) => {
                if (name === '관리') visit.path = '/admin';
                return done;
            },
        });
        expect(world.names).toEqual(['관리']);
        // The code of the project does not even see the page.
        expect(world.observed).not.toContain('/admin');
        expect(report.verdict).toBe('incomplete');
        expect(report.problems.join(' ')).toContain('allow.paths');
    });
    it('BROWSER-QA-13 refuses a start outside of it', async () => {
        const world = new ExploreWorld({ ...counting, card: { starts: ['/admin'] } });
        await expect(world.handler.execute(request())).rejects.toThrow(/^Browser QA invalid: /u);
        expect(world.visits).toEqual([]);
    });
    it('BROWSER-QA-11 needs a word for another computer', async () => {
        const world = new ExploreWorld(counting);
        const far = request({ url: 'https://app.example.com/' });
        await expect(world.handler.execute(far)).rejects.toThrow('QA needs an isolated target');
        expect(world.visits).toEqual([]);
        const { report } = await world.handler.execute({ ...far, isolated: true });
        expect(report.origin).toBe('https://app.example.com');
    });
    it('BROWSER-QA-10 tells observers no name that may come from a page', async () => {
        const { world } = await explore(counting);
        expect(JSON.stringify(world.events)).not.toMatch(/추가|보기|더/u);
    });
});
