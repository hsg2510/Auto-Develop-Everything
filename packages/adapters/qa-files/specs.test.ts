import { mkdir, readFile, rm, symlink } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SpecProblem } from '@ade/contracts';
import { loadSpecs } from './specs.js';
import { TemporaryProject } from './testing/project.js';

const templateFile = new URL(
    '../../../.agents/skills/ade-develop/assets/spec-template.md',
    import.meta.url
);
const file = 'docs/specs/todo-add.md';
const lines = [
    '---',
    'id: TODO-ADD',
    'title: 할 일 추가',
    'status: draft',
    'route: /todos',
    'roles: [guest]',
    'code: [src/add.ts]',
    '---',
    '',
    '# 할 일 추가',
    '',
    '## 목적',
    '',
    '할 일을 적어 둔다.',
    '',
    '## 인수 조건',
    '',
    '### TODO-ADD-01 추가하면 나타난다',
    '',
    '- 검증: e2e',
    '- 위험: 높음',
    '- 조작: ‘추가’ 버튼을 누른다.',
    '- 기대: 목록에 보인다.',
    '',
    '## 입력 규칙',
    '',
    '| 입력 | 종류 | 필수 | 허용 | 거부할 때 |',
    '| ---- | ---- | ---- | ---- | --------- |',
    '| 제목 | 글자 | 예 | 1자 | 막는다 |',
    '',
    '## QA 확인 항목',
    '',
    '- TODO-ADD-Q01: 두 번 눌러도 하나인가?',
];
const valid = lines.join('\n');
/** The document with one line replaced. Lines are counted from 1. */
function withLine(line: number, ...texts: readonly string[]): string {
    return lines.toSpliced(line - 1, 1, ...texts).join('\n');
}

let project: TemporaryProject;
beforeEach(async () => {
    project = await TemporaryProject.create();
    await project.write('src/add.ts', 'export {};');
});
afterEach(async () => {
    await project.remove();
});
async function load(source: string): ReturnType<typeof loadSpecs> {
    await project.write(file, source);
    return loadSpecs(project.root);
}

async function digest(code: string): Promise<string | undefined> {
    const { specs, problems } = await load(withLine(7, `code: ${code}`));
    expect(problems).toEqual([]);
    return specs[0]?.codeDigest;
}

describe('feature documents', () => {
    it('reads the template of the skill completely', async () => {
        const { specs, problems, warnings } = await load(await readFile(templateFile, 'utf8'));
        expect([problems, warnings]).toEqual([[], []]);
        expect(specs).toEqual([
            {
                id: 'TODO-ADD',
                title: '할 일 추가',
                status: 'draft',
                file,
                route: '/todos',
                roles: ['guest'],
                code: ['src/todos/add.ts'],
                codeDigest: specs[0]?.codeDigest,
                purpose: '사용자가 해야 할 일을 잊지 않도록 목록에 적어 둔다.',
                exclusions: ['할 일을 다른 사람과 나누지 않는다. 혼자 쓰는 목록이다.'],
                preconditions: ['할 일 목록 화면을 볼 수 있다.'],
                criteria: [
                    {
                        id: 'TODO-ADD-01',
                        title: '제목을 넣고 추가하면 목록에 나타난다',
                        given: ['할 일 목록 화면을 연다.'],
                        when: [
                            '‘제목’에 우유 사기 {{unique}}를 입력한다.',
                            '‘추가’ 버튼을 누른다.',
                        ],
                        expected: [
                            '목록에 우유 사기 {{unique}}가 보인다.',
                            '‘제목’ 입력란이 비워진다.',
                        ],
                        check: 'e2e',
                        risk: 'high',
                        byCase: false,
                        line: 26,
                    },
                    {
                        id: 'TODO-ADD-02',
                        title: '쓸 수 없는 제목은 거부한다',
                        given: [],
                        when: ['‘제목’에 값을 넣고 추가한다.'],
                        expected: [
                            '목록의 개수가 그대로다.',
                            '제목의 값: 빈 값 → ‘제목을 입력하세요’가 보인다',
                            '제목의 값: 공백 세 개 → ‘제목을 입력하세요’가 보인다',
                            '제목의 값: 101자 → ‘제목은 100자까지 쓸 수 있습니다’가 보인다',
                        ],
                        check: 'unit',
                        risk: 'normal',
                        byCase: true,
                        line: 36,
                    },
                    {
                        id: 'TODO-ADD-03',
                        title: '추가한 할 일은 새로고침해도 남는다',
                        given: ['계란 {{unique}}를 추가했다.'],
                        when: ['화면을 새로고침한다.'],
                        expected: ['목록에 계란 {{unique}}가 보인다.'],
                        check: 'qa',
                        risk: 'high',
                        byCase: false,
                        line: 49,
                    },
                ],
                fields: [
                    {
                        name: '제목',
                        kind: '글자',
                        required: true,
                        accepts: '1자–100자',
                        rejects: '저장하지 않고 이유를 보인다',
                    },
                ],
                probes: [
                    {
                        id: 'TODO-ADD-Q01',
                        question:
                            '‘추가’ 버튼을 연달아 두 번 누르면 같은 할 일이 두 개 생기지 않는가?',
                        line: 65,
                    },
                    {
                        id: 'TODO-ADD-Q02',
                        question: '100자 제목이 휴대폰 화면에서도 끝까지 보이는가?',
                        line: 66,
                    },
                ],
                unknowns: ['같은 제목을 두 번 추가할 수 있는지 정하지 않았다.'],
            },
        ]);
    });

    it('tolerates Windows line ends, quotes, wrapped lines and escapes of a formatter', async () => {
        const source = withLine(
            22,
            '- 조작: ‘추가’ 버튼을',
            '  누르고 `a_b`와 1\\*2를',
            '  확인한다.'
        ).replace('title: 할 일 추가', 'title: "할 일: 추가"');
        const { specs, problems } = await load('\uFEFF' + source.replaceAll('\n', '\r\n'));
        expect(problems).toEqual([]);
        expect(specs[0]).toMatchObject({
            title: '할 일: 추가',
            criteria: [{ when: ['‘추가’ 버튼을 누르고 a_b와 1*2를 확인한다.'] }],
        });
    });

    it.each([
        ['one line', ['code: [src/add.ts, "src/b, c.ts"]']],
        [
            'a list that a formatter has broken',
            ['code:', '    [', '        src/add.ts,', "        'src/b, c.ts',", '    ]'],
        ],
        ['a block list', ['code:', '    - src/add.ts', '    - "src/b, c.ts"']],
        ['a block list without indentation', ['code:', '- src/add.ts', '- src/b, c.ts']],
    ])('reads a front matter list as %s', async (_form, texts) => {
        const { specs, problems } = await load(withLine(7, ...texts));
        expect(problems).toEqual([]);
        expect(specs[0]?.code).toEqual(['src/add.ts', 'src/b, c.ts']);
    });

    it('takes neither fenced blocks nor comments for structure', async () => {
        const { specs, problems } = await load(
            withLine(
                23,
                '- 기대: 목록에 보인다.',
                '',
                '```md',
                '## 모르는 제목',
                '- 아무 내용: x',
                '```',
                '<!-- ## 다른 제목',
                '- 메모: x --> <!-- 하나 --><!-- 둘 -->'
            )
        );
        expect(problems).toEqual([]);
        expect(specs[0]?.criteria[0]?.expected).toEqual(['목록에 보인다.']);
    });

    it('takes a comment sign in code for text', async () => {
        const { specs, problems } = await load(withLine(22, '- 조작: `<!--`와 \\<!-- 를 넣는다.'));
        expect(problems).toEqual([]);
        expect(specs[0]?.criteria[0]?.when).toEqual(['<!--와 <!-- 를 넣는다.']);
    });

    it('accepts a feature without a screen as long as only tests prove it', async () => {
        const { specs, problems } = await load(lines.toSpliced(30, 3).toSpliced(4, 1).join('\n'));
        expect(problems).toEqual([]);
        expect(specs[0]).toMatchObject({ route: null, probes: [] });
    });

    it('looks into folders but not at guides, partial files, links and missing folders', async () => {
        expect(await loadSpecs(project.root)).toEqual({ specs: [], problems: [], warnings: [] });
        await project.write('docs/specs/README.md', 'guide');
        await project.write('docs/specs/_draft.md', 'partial');
        await project.write('docs/specs/notes.txt', 'notes');
        await project.write('outside.md', 'outside');
        await project.write('docs/specs/deep/todo.md', valid);
        await symlink(project.at('outside.md'), project.at('docs/specs/link.md'));
        const { specs, problems } = await loadSpecs(project.root);
        expect(problems).toEqual([]);
        expect(specs.map((spec) => spec.file)).toEqual(['docs/specs/deep/todo.md']);
    });

    it('refuses a documents folder outside of the project', async () => {
        const other = await TemporaryProject.create();
        try {
            await other.write('todo.md', valid);
            await mkdir(project.at('docs'));
            await symlink(other.root, project.at('docs/specs'));
            const { specs, problems } = await loadSpecs(project.root);
            expect(specs).toEqual([]);
            expect(problems).toMatchObject([{ file: 'docs/specs' }]);
        } finally {
            await other.remove();
        }
    });
});

describe('problems in a document', () => {
    it.each<[string, string, readonly [number, string][]]>([
        ['no front matter', '# 할 일', [[1, '머리말']]],
        ['front matter without an end', withLine(8, ''), [[1, '머리말']]],
        ['a missing key', withLine(3), [[1, 'title']]],
        ['an unknown key', withLine(3, 'title: 할 일', 'owner: me'), [[4, 'owner']]],
        ['a repeated key', withLine(3, 'title: 할 일', 'title: 또'), [[4, 'title']]],
        ['an unreadable line', withLine(3, 'title: 할 일', '메모'), [[4, '형식']]],
        ['a wrong ID', withLine(2, 'id: todo'), [[2, '기능 ID']]],
        ['the ID of a bug', withLine(2, 'id: BUG-ADD'), [[2, '기능 ID']]],
        ['a wrong status', withLine(4, 'status: done'), [[4, 'status']]],
        ['a wrong address', withLine(5, 'route: todos'), [[5, 'route']]],
        ['an empty address', withLine(5, 'route:'), [[5, 'route']]],
        ['no role', withLine(6, 'roles: []'), [[6, 'roles']]],
        ['a role that is no list', withLine(6, 'roles: guest'), [[6, '목록']]],
        ['a role with other signs', withLine(6, 'roles: [손님]'), [[6, 'roles']]],
        ['no purpose', withLine(14, ''), [[12, '목적']]],
        ['no purpose heading', lines.toSpliced(11, 3).join('\n'), [[1, '목적']]],
        ['no criteria heading', lines.toSpliced(15, 8).join('\n'), [[1, '인수 조건']]],
        ['an unknown heading', withLine(25, '## 입력'), [[25, '‘입력’']]],
        ['a repeated heading', withLine(25, '## 목적'), [[25, '한 번만']]],
        ['an exclusion that is no list', withLine(15, '## 범위 밖', '없다', ''), [[16, '목록']]],
        [
            'headings in another order',
            withLine(33, '- TODO-ADD-Q01: 하나인가?', '', '## 선행 조건', '', '- 준비했다.'),
            [[35, '앞에']],
        ],
        ['a criterion elsewhere', withLine(15, '### TODO-ADD-02 다른 곳'), [[15, '제목']]],
        [
            'a deeper heading',
            withLine(19, '#### 자세히'),
            [
                [19, '제목'],
                [18, '검증'],
                [18, '기대'],
            ],
        ],
        ['a criterion without a title', withLine(18, '### TODO-ADD-01'), [[18, '형식']]],
        ['a criterion of another feature', withLine(18, '### TODO-01 제목'), [[18, 'TODO-01']]],
        [
            'a criterion of a longer ID',
            withLine(18, '### TODO-ADD-MANY-01 제목'),
            [[18, 'TODO-ADD-MANY-01']],
        ],
        ['an unknown label', withLine(22, '- 결과: 보인다'), [[22, '‘결과’']]],
        ['an entry without a label', withLine(22, '- 누른다'), [[22, '‘누른다’']]],
        ['a paragraph in a criterion', withLine(19, '설명이다.', ''), [[19, '‘설명이다.’']]],
        ['content above the criteria', withLine(17, '- 검증: e2e', ''), [[17, '아래에']]],
        ['an empty entry', withLine(22, '- 조작:'), [[22, '조작']]],
        ['no way to check', withLine(20), [[18, '검증']]],
        ['two ways to check', withLine(20, '- 검증: e2e', '- 검증: qa'), [[21, '한 번만']]],
        ['an unknown way to check', withLine(20, '- 검증: 수동'), [[20, '검증']]],
        ['a wrong risk', withLine(21, '- 위험: high'), [[21, '위험']]],
        ['no expectation', withLine(23), [[18, '기대']]],
        ['an empty expectation', withLine(23, '- 기대: '), [[23, '기대']]],
        ['no table', lines.toSpliced(26, 3).join('\n'), [[25, '표']]],
        ['wrong columns', withLine(27, '| 입력 | 종류 | 필수 | 허용 |'), [[27, '표']]],
        ['a short row', withLine(29, '| 제목 | 글자 | 예 |'), [[29, '다섯']]],
        ['an unclear answer', withLine(29, '| 제목 | 글자 | O | 1자 | 막는다 |'), [[29, '필수']]],
        ['a question without an ID', withLine(33, '- 하나인가?'), [[33, 'TODO-ADD-Q01']]],
        ['a question of another feature', withLine(33, '- DONE-Q01: 되나?'), [[33, 'DONE-Q01']]],
        [
            'a repeated question',
            withLine(33, '- TODO-ADD-Q01: 하나?', '- TODO-ADD-Q01: 둘?'),
            [[34, '33번째 줄']],
        ],
        [
            'a repeated criterion',
            withLine(24, '', '### TODO-ADD-01 또', '- 검증: unit', '- 기대: 된다', ''),
            [[25, '18번째 줄']],
        ],
        ['a question without a screen', withLine(5), [[30, 'route']]],
        [
            'a manual criterion without a screen',
            lines.toSpliced(30, 3).toSpliced(19, 1, '- 검증: qa').toSpliced(4, 1).join('\n'),
            [[19, 'route']],
        ],
        ['a text that is too long', withLine(23, '- 기대: ' + '가'.repeat(5000)), [[1, '길거나']]],
        ['code outside of the project', withLine(7, 'code: [../secret.ts]'), [[7, '밖의']]],
    ])('reports %s', async (_name, source, expected) => {
        const { specs, problems } = await load(source);
        expect(specs).toEqual([]);
        const hits = expected.map(([line, words]) =>
            problems.findIndex(
                (problem) =>
                    problem.file === file &&
                    problem.line === line &&
                    problem.message.includes(words)
            )
        );
        // Every expected problem once, and no other.
        expect(hits.toSorted((one, other) => one - other)).toEqual([...problems.keys()]);
    });

    it('asks more of a finished document', async () => {
        const empty = lines.toSpliced(17, 6).join('\n');
        const missing = withLine(7, 'code: [src/add.ts, src/gone.ts]');
        for (const source of [valid, empty, missing, withLine(7, 'code: []')])
            expect(await load(source)).toMatchObject({ problems: [] });
        const finished = [valid, empty, missing, withLine(7, 'code: []')].map((source) =>
            source.replace('status: draft', 'status: ready')
        );
        const found: (readonly SpecProblem[])[] = [];
        for (const source of finished) {
            const { problems } = await load(source);
            found.push(problems);
        }
        expect(found).toMatchObject([[], [{ line: 16 }], [{ line: 7 }], [{ line: 7 }]]);
        expect(found[2]?.[0]?.message).toContain('src/gone.ts');
    });

    it('QA-CHECK-02 names file and line of an unfinished criterion and loads the others', async () => {
        await project.write('docs/specs/done.md', valid.replaceAll('TODO-ADD', 'DONE'));
        const { specs, problems } = await load(withLine(23));
        expect(specs.map(({ id }) => id)).toEqual(['DONE']);
        expect(problems).toEqual([
            { file, line: 18, message: expect.stringContaining('기대') as string },
        ]);
    });
    it('QA-CHECK-06 warns of a vague word with its place and advice and still loads', async () => {
        const { specs, problems, warnings } = await load(withLine(23, '- 기대: 적절히 보인다.'));
        expect(problems).toEqual([]);
        expect(specs[0]?.criteria[0]?.expected).toEqual(['적절히 보인다.']);
        const advice = '화면에서 확인할 수 있는 글자, 개수, 상태로 바꾸세요.';
        const message = `모호한 표현이 있습니다: ‘적절히’. ${advice}`;
        expect(warnings).toEqual([{ file, line: 23, message }]);
    });
    it('reports IDs that two documents share and still loads the others', async () => {
        await project.write('docs/specs/copy.md', valid);
        await project.write('docs/specs/done.md', valid.replaceAll('TODO-ADD', 'DONE'));
        await project.write('docs/specs/broken.md', 'nothing');
        const { specs, problems } = await load(valid);
        expect(specs.map(({ id }) => id)).toEqual(['DONE']);
        const places = problems.map((problem) => `${problem.file}:${String(problem.line)}`);
        expect(places).toEqual([
            'docs/specs/broken.md:1',
            ...[2, 18, 33].map((line) => `docs/specs/copy.md:${String(line)}`),
            ...[2, 18, 33].map((line) => `${file}:${String(line)}`),
        ]);
        expect(problems[1]?.message).toContain(`${file}의 2번째 줄`);
    });
});

describe('the digest of the code', () => {
    it('changes with the content and the name of every named file', async () => {
        await project.write('src/deep/more.ts', 'one');
        const first = await digest('[src]');
        expect(await digest('[src]')).toBe(first);
        expect(await digest('[./src/, src/add.ts]')).toBe(first);
        expect(await digest('[src/add.ts]')).not.toBe(first);
        await project.write('src/deep/more.ts', 'two');
        const second = await digest('[src]');
        expect(second).not.toBe(first);
        await rm(project.at('src/deep/more.ts'));
        await project.write('src/deep/other.ts', 'two');
        expect(await digest('[src]')).not.toBe(second);
    });
    it('ignores built files, dependencies, links and its own records', async () => {
        const first = await digest('[src]');
        for (const folder of ['node_modules', 'dist', '.git'])
            await project.write(`src/${folder}/file.ts`, 'x');
        await symlink(project.at(file), project.at('src/link.ts'));
        expect(await digest('[src]')).toBe(first);
        const whole = await digest('[.]');
        await project.write('docs/qa/ledger.json', '{}');
        expect(await digest('[.]')).toBe(whole);
    });
    it('covers what exists of an unfinished feature', async () => {
        const nothing = await digest('[src/later.ts]');
        await project.write('src/later.ts', 'now');
        expect(await digest('[src/later.ts]')).not.toBe(nothing);
    });
    it('follows no link out of the project', async () => {
        const other = await TemporaryProject.create();
        try {
            await other.write('secret.ts', 'x');
            await symlink(other.root, project.at('linked'));
            const { problems } = await load(withLine(7, 'code: [linked/secret.ts]'));
            expect(problems).toMatchObject([{ line: 7 }]);
        } finally {
            await other.remove();
        }
    });
});
