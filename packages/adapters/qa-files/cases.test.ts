import { describe, expect, it } from 'vitest';
import { readSpec } from './spec.js';

const above = [
    '---',
    'id: TODO-ADD',
    'title: 할 일 추가',
    'status: ready',
    'route: /todos',
    'roles: [guest]',
    'code: [src/add.ts]',
    '---',
    '## 목적',
    '할 일을 적어 둔다.',
    '## 인수 조건',
    '### TODO-ADD-01 역할에 따라 버튼이 다르다',
    '- 검증: unit',
    '- 조작: 화면을 연다.',
    '',
];
/** The first line of the table is line 16. */
const first = above.length + 1;
function read(table: readonly string[], check = 'unit') {
    const source = [...above, ...table].join('\n').replace('검증: unit', `검증: ${check}`);
    const { spec, problems, warnings } = readSpec('docs/specs/todo.md', source);
    return { expected: spec?.criteria[0]?.expected, problems, warnings };
}
const roles = [
    '| 역할 | 할 일 | 기대 |',
    '| --- | :-: | --- |',
    '| 손님 | - | ‘삭제’가 없다 |',
    '| 회원 | 내 것 | ‘삭제’가 보인다 |',
    '| 회원 | 남의 것 | ‘삭제’가 없다 |',
];

describe('a decision table', () => {
    it('QA-CHECK-09 becomes one expectation for each case', () => {
        expect(read(roles)).toEqual({
            expected: [
                '역할: 손님 → ‘삭제’가 없다',
                '역할: 회원, 할 일: 내 것 → ‘삭제’가 보인다',
                '역할: 회원, 할 일: 남의 것 → ‘삭제’가 없다',
            ],
            problems: [],
            warnings: [],
        });
    });
    it('QA-CHECK-09 follows the expectations that hold in every case', () => {
        const always = ['- 기대: ‘추가’가 보인다.', '', '| 역할 | 기대 |', '| - | - |'];
        const { expected, problems } = read([
            ...always,
            String.raw`| 손님 | \`a \| b\`가 보인다 |`.replaceAll(String.raw`\``, '`'),
        ]);
        expect(problems).toEqual([]);
        expect(expected).toEqual(['‘추가’가 보인다.', '역할: 손님 → a | b가 보인다']);
    });

    it('QA-CHECK-09 takes a hyphen in code for a value', () => {
        const table = ['| 금액 | 기대 |', '| - | - |', '| `-` | 거부한다 |', '| 0 | 받는다 |'];
        const { expected, problems } = read(table);
        expect(problems).toEqual([]);
        expect(expected).toEqual(['금액: ‘-’ → 거부한다', '금액: 0 → 받는다']);
    });
    it('QA-CHECK-09 reads a row without its first line sign', () => {
        const table = ['| 역할 | 기대 |', '| - | - |', '| 손님 | 없다 |', '회원 | 보인다 |'];
        expect(read(table)).toMatchObject({
            expected: ['역할: 손님 → 없다', '역할: 회원 → 보인다'],
            problems: [],
        });
    });

    it.each<[string, readonly string[], number, string]>([
        ['another last column', ['| 역할 | 결과 |', '| - | - |', '| 손님 | 없다 |'], 0, '마지막'],
        ['no case', ['| 기대 |', '| - |', '| 없다 |'], 0, '마지막'],
        ['a case without a name', ['| | 기대 |', '| - | - |', '| 손님 | 없다 |'], 0, '마지막'],
        ['no rule', ['| 역할 | 기대 |', '| 손님 | 없다 |'], 0, '마지막'],
        ['no row', ['| 역할 | 기대 |', '| - | - |'], 0, '마지막'],
        ['a short row', roles.with(3, '| 회원 | 보인다 |'), 3, '3개'],
        ['an empty cell', roles.with(3, '| 회원 | | 보인다 |'), 3, '빈 칸'],
        ['a case without a result', roles.with(3, '| 회원 | 내 것 | - |'), 3, '결과'],
        ['the same case twice', roles.with(4, roles[3]!), 4, '19번째 줄'],
        ['a case inside of another', roles.with(4, '| 손님 | 내 것 | 있다 |'), 4, '18번째 줄'],
        ['a case around another', roles.with(4, '| - | 내 것 | 있다 |'), 4, '18번째 줄'],
        ['a second table', [...roles, '', ...roles], 6, '하나만'],
    ])('QA-CHECK-10 is refused with %s', (_name, table, row, words) => {
        const { problems, warnings } = read(table);
        expect(problems).toMatchObject([
            { line: first + row, message: expect.stringContaining(words) as string },
        ]);
        expect(warnings).toEqual([]);
    });
    it('QA-CHECK-10 is refused where QA would see only one of the cases', () => {
        expect(read(roles, 'qa').problems).toMatchObject([
            { line: first, message: expect.stringContaining('테스트로만') as string },
        ]);
    });

    it('QA-CHECK-11 warns of combinations that are missing', () => {
        const table = ['| a | b | 기대 |', '| - | - | - |', '| 1 | - | 가 |', '| 2 | 1 | 나 |'];
        // Nothing says yet that the second column has another value.
        expect(read(table).warnings).toEqual([]);
        const three = [...table.with(2, '| 1 | 2 | 가 |'), '| 2 | 2 | 다 |'];
        const { expected, problems, warnings } = read(three);
        expect(problems).toEqual([]);
        expect(expected).toHaveLength(3);
        expect(warnings).toMatchObject([{ line: first }]);
        expect(warnings[0]?.message).toContain('1가지');
        expect(warnings[0]?.message).toContain('‘a: 1, b: 1’');
    });
    it('QA-CHECK-11 does not take long for many columns', () => {
        const names = Array.from({ length: 40 }, (_, index) => `c${String(index)}`);
        // Each row answers everything that the rows above have left open.
        const rows = names.map((_, at) => [
            ...names.map((_name, index) => (index < at ? '1' : index === at ? '2' : '-')),
            '된다',
        ]);
        // The first one now leaves out half of its cases.
        rows[0]![39] = '1';
        const lines = [[...names, '기대'], [...names.map(() => '-'), '-'], ...rows];
        const { problems, warnings } = read(lines.map((cells) => `| ${cells.join(' | ')} |`));
        expect(problems).toEqual([]);
        expect(warnings[0]?.message).toContain(`${String(2 ** 38 + 1)}가지`);
    });
});
