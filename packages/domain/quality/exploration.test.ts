import type { BrowserQaCard, ExploreAction, ExploreFinding } from '@ade/contracts';
import { describe, expect, it } from 'vitest';
import {
    controlsOf,
    ExplorationMap,
    exploreVerdict,
    inScope,
    outOfScope,
    seeded,
    suggestedActions,
} from './index.js';

const outline = String.raw`- heading "할 일" [level=1]
- form "새 할 일":
  - textbox "제목": 우유
  - button "추가"
  - button "저장" [disabled]
  - 'button "정렬: 최신순" [pressed]'
  - button "\"인용\""
- list:
  - listitem:
    - button "삭제"
  - listitem:
    - button "삭제"
- link "도움말":
  - /url: /help
- button
- text: button "가짜"`;

function action(id: string): ExploreAction {
    return { id, steps: [{ kind: 'reload' }] };
}
function mapOf(tries: readonly (readonly [string, string])[] = [], seed = 7): ExplorationMap {
    const earlier = new ExplorationMap({ version: 1, tries: [] }, seeded(1));
    for (const [screen, id] of tries) earlier.record(screen, id);
    return new ExplorationMap(earlier.history, seeded(seed));
}
const [a, b, go] = ['a', 'b', 'go'].map((id) => action(id)) as [
    ExploreAction,
    ExploreAction,
    ExploreAction,
];

function finding(status: ExploreFinding['status']): ExploreFinding {
    const about = { id: 'finding-1', invariant: 'one', title: 'One', criterion: null };
    const seen = { expected: 'yes', actual: 'no', capture: null, reason: null };
    return { ...about, ...seen, status, start: '/', actions: [] };
}

describe('candidates of a screen', () => {
    it('BROWSER-QA-01 reads the controls of the outline', () => {
        const controls = controlsOf(outline);
        expect(controls.map(({ name }) => name)).toEqual([
            '제목',
            '추가',
            '저장',
            '정렬: 최신순',
            '"인용"',
            '삭제',
            '삭제',
            '도움말',
            '',
        ]);
        expect(controls.filter(({ disabled }) => disabled)).toMatchObject([{ name: '저장' }]);
    });
    it('BROWSER-QA-01 suggests what can be used and told apart', () => {
        expect(suggestedActions(controlsOf(outline)).map(({ id }) => id)).toEqual([
            'fill textbox 제목',
            'click button 추가',
            'click button 정렬: 최신순',
            'click button "인용"',
            'click link 도움말',
        ]);
    });
});

describe('the next action', () => {
    it('BROWSER-QA-02 was not tried in this run', () => {
        const map = mapOf();
        map.record('home', 'a', 'home');
        expect(map.choose('home', [a, b])).toBe(b);
    });
    it('BROWSER-QA-02 was not tried in earlier runs either, if there is one', () => {
        for (let seed = 0; seed < 20; seed++)
            expect(mapOf([['home', 'a']], seed).choose('home', [a, b])).toBe(b);
        // The same name on another screen is another action.
        const elsewhere = mapOf([['other', 'a']]);
        expect(elsewhere.choose('home', [a])).toBe(a);
    });
    it('BROWSER-QA-02 leads to a screen that still has something to try', () => {
        const map = mapOf();
        map.choose('next', [a, b]);
        map.record('next', 'a', 'next');
        map.record('home', 'go', 'middle');
        map.record('home', 'a', 'home');
        map.record('middle', 'go', 'next');
        expect(map.choose('home', [a, go])).toBe(go);
    });
    it('BROWSER-QA-02 does not exist when everything was tried', () => {
        const map = mapOf();
        map.record('home', 'go', 'next');
        map.record('next', 'go', 'home');
        map.choose('next', [go]);
        expect(map.choose('home', [go])).toBeUndefined();
    });
    it('BROWSER-QA-03 is the same for the same seed', () => {
        const all = Array.from({ length: 12 }, (_, index) => action(String(index)));
        const order = (seed: number) => {
            const map = mapOf([], seed);
            return all.map(() => {
                const { id } = map.choose('home', all)!;
                map.record('home', id, 'home');
                return id;
            });
        };
        expect(order(7)).toEqual(order(7));
        expect(order(7)).not.toEqual(order(8));
        expect(new Set(order(7)).size).toBe(all.length);
    });
    it('BROWSER-QA-09 leaves no name in the history', () => {
        const map = mapOf();
        map.record('비밀 화면', 'token-1234', 'home');
        expect(JSON.stringify(map.history)).not.toMatch(/비밀|token/u);
        expect(map.history.tries).toMatchObject([{ count: 1 }]);
    });
});

describe('the allowed range', () => {
    const card: BrowserQaCard = {
        version: 1,
        starts: ['/todos'],
        role: 'guest',
        allow: { steps: ['click', 'open'], paths: ['/todos', '/#/runs'] },
        invariants: [{ id: 'one', title: 'One' }],
    };
    it.each([
        ['/todos', true],
        ['/todos/12?sort=new', true],
        ['/todos#top', true],
        ['/#/runs/4?tab=1', true],
        ['/', false],
        ['/todos-admin', false],
        ['/todos/../admin', false],
        ['/todos/%2e%2e/admin', false],
        ['/#/settings', false],
    ])('BROWSER-QA-13 judges the screen %s', (path, inside) => {
        expect(inScope(card, path)).toBe(inside);
    });
    it('BROWSER-QA-13 names what an action may not do', () => {
        const target = { role: 'button', name: '추가' };
        expect(outOfScope(card, { id: 'x', steps: [{ kind: 'click', target }] })).toBeUndefined();
        const fill = { kind: 'fill', target, value: '1' } as const;
        expect(outOfScope(card, { id: 'x', steps: [fill] })).toContain('fill');
        const open = { kind: 'open', path: '/todos/../admin' } as const;
        expect(outOfScope(card, { id: 'x', steps: [open] })).toContain('allow.paths');
    });
});

describe('the verdict', () => {
    const fine = { findings: [], problems: [], performed: 3, stopReason: null } as const;
    it.each([
        ['a bug', { findings: [finding('reproduced')], problems: ['x'] }, 'failed'],
        ['a suspicion', { findings: [finding('suspected')] }, 'incomplete'],
        ['no action', { performed: 0 }, 'incomplete'],
        ['a problem', { problems: ['x'] }, 'incomplete'],
        ['an interruption', { stopReason: 'Cancelled' as const }, 'incomplete'],
        ['the end of the time', { stopReason: 'TimeLimit' as const }, 'incomplete'],
        ['the end of the steps', { stopReason: 'StepLimit' as const }, 'passed'],
        ['nothing wrong', {}, 'passed'],
    ])('BROWSER-QA-07 is honest about %s', (_name, patch, verdict) => {
        expect(exploreVerdict({ ...fine, ...patch })).toBe(verdict);
    });
});
