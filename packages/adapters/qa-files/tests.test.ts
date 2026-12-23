import { symlink } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findTests } from './calls.js';
import { loadTests, readTests } from './test-files.js';
import { TemporaryProject } from './testing/project.js';

/** Title and activity of every test that the source declares. */
function found(source: string): readonly string[] {
    return findTests(source).calls.map(({ title, active }) => (active ? '' : '(off) ') + title);
}

describe('test calls', () => {
    it.each([
        ['plain calls', `it('a', f); test("b", f); test(\`c\`, f);`, ['a', 'b', 'c']],
        ['calls over several lines', `test(\n  // why\n  'a',\n  async () => {}\n);`, ['a']],
        [
            'modifiers',
            `it.only('a', f); it.concurrent('b', f); test.skipIf(win)('c', f); it.runIf(ci())('d', f);`,
            ['a', 'b', 'c', 'd'],
        ],
        [
            'tables',
            "it.each([['x', 1], ['it(\"no\")', 2]])('a %s', f); it.for([1])('b', f);" +
                "it.concurrent.each`a | b\n${1} | ${'x'}`('c', f); it.each<{ a: () => void }>([])('d', f);",
            ['a %s', 'b', 'c', 'd'],
        ],
        [
            'tests that prove nothing',
            `it.skip('a', f); it.todo('b'); test.fixme('c', f); it.fails('d', f); test.fail('e', f);
             xit('f', f); xtest('g', f); it.skip.each([1])('h', f); it('i'); it('j', { skip: true }, f);`,
            ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].map((name) => `(off) ${name}`),
        ],
        ['options that change nothing', `it('a', { retry: 2, skip: false }, f);`, ['a']],
        [
            'skipped blocks',
            `describe.skip('x', () => { it('a', () => { if (x) { y(); } }); describe('y', () => { it('b', f); }); });
             it('c', f); test.describe.fixme(() => { test('d', f); }); describe.each([1])('z', () => { it('e', f); });
             xdescribe('q', () => { it('f', f); }); describe.todo('later'); it('g', f);`,
            ['(off) a', '(off) b', 'c', '(off) d', 'e', '(off) f', 'g'],
        ],
        [
            'comments',
            `// it('no', f)\n/* it('no', f) */ it('a', f); /** test('no') */ const url = 'http://x'; it('b', f);`,
            ['a', 'b'],
        ],
        [
            'strings and templates',
            `const s = "it('no', f)", t = 'it("no", f)', u = \`it('no', f) \${\`\${it('no', f)}\`} test('no')\`; it('a', f);`,
            ['a'],
        ],
        [
            'patterns',
            `const r = /it\\('no', f\\)|['"\`]/u; x = a / b; it('a', f); y = [/[/'"]/g]; it('b', f); z = (1) / 2 / 'c'.length;`,
            ['a', 'b'],
        ],
        ['quotes in a title', `it('it\\'s "a"', f); it("b\\u0021\\\n!", f);`, [`it's "a"`, 'b!!']],
        [
            'methods of other objects',
            `/a/.test('no'); pattern.test('no'); test.step('no', f); test.describe('no', () => {}); it(name, f); it.length;`,
            [],
        ],
        ['conditions of Playwright', `test.skip(isMobile, 'no'); test('a', f);`, ['a']],
        [
            'the text of JSX',
            `it('a', () => { render(<p title="x">Don't (panic</p>); });
             it('b', () => { render(<><Icon size={2} /> it's :) </>); });
             describe.skip('x', () => { it('c', () => <b>1 / 2</b>); }); it('d', f);`,
            ['a', 'b', '(off) c', 'd'],
        ],
        ['texts without an end', "it('a', f); const x = `never ${ ` ${ ` it('b', f);", ['a', 'b']],
    ])('finds %s', (_name, source, expected) => {
        expect(found(source)).toEqual(expected);
    });

    it('takes no longer for many texts without an end', () => {
        const start = performance.now();
        findTests('`${'.repeat(60) + "'" + String.raw`\a`.repeat(5000));
        expect(performance.now() - start).toBeLessThan(2000);
    });
});

describe('tests of a project', () => {
    let project: TemporaryProject;
    beforeEach(async () => {
        project = await TemporaryProject.create();
    });
    afterEach(async () => {
        await project.remove();
    });

    it('returns every ID in a title with its place', () => {
        const source = [
            "import { it } from 'vitest';",
            '',
            "it('TODO-ADD-01은 BUG-3F9A1C2E와 TODO-ADD-Q02, TODO-ADD-01을 지킨다', () => {});",
            "it('no ID', () => {});",
        ].join('\n');
        expect(readTests('a.test.ts', source)).toEqual([
            {
                file: 'a.test.ts',
                line: 3,
                title: 'TODO-ADD-01은 BUG-3F9A1C2E와 TODO-ADD-Q02, TODO-ADD-01을 지킨다',
                level: 'unit',
                ids: ['TODO-ADD-01', 'BUG-3F9A1C2E', 'TODO-ADD-Q02'],
                active: true,
            },
        ]);
    });
    it.each([
        ['a variable inside the ID', 'it(`TODO-ADD-0${n} x`, f); it(`TODO-ADD-01${n}`, f);'],
        ['a variable before the ID', 'it(`${prefix}TODO-ADD-01 x`, f);'],
        ['an ID that a program puts together', `it('TODO-ADD-01' + n, f);`],
        ['an ID in a value', "it(`x ${'TODO-ADD-01'}`, f);"],
        ['a longer number', `it('TODO-ADD-0123 x', f); it('BUG-3F9A1C2E0', f);`],
        ['small letters', `it('todo-add-01', f);`],
        ['an ID outside of the title', `it('x', () => { find('TODO-ADD-01'); });`],
    ])('does not count %s', (_name, source) => {
        expect(readTests('a.test.ts', source)).toEqual([]);
    });
    it('keeps an ID beside other inserted values', () => {
        const [test] = readTests('a.test.ts', 'it(`TODO-ADD-01 ${name}`, f);');
        expect(test).toMatchObject({ title: 'TODO-ADD-01 ${…}', ids: ['TODO-ADD-01'] });
    });
    it.each([
        [`import { test } from '@playwright/test';`, 'e2e'],
        [`const { test } = require("@playwright/test");`, 'e2e'],
        [`import 'cypress';`, 'e2e'],
        [`import type { Page } from '@playwright/test';`, 'unit'],
        [`// import { test } from '@playwright/test';`, 'unit'],
        [`import { test } from 'vitest'; const name = '@playwright/test';`, 'unit'],
    ])('sees from %s that the level is %s', (head, level) => {
        const [test] = readTests('a.test.ts', `${head}\ntest('TODO-ADD-01 x', f);`);
        expect(test).toMatchObject({ level, line: 2 });
    });
    it.each([
        ['tests/e2e/todo.spec.ts', 'e2e'],
        ['e2e/todo.test.ts', 'e2e'],
        ['src/todo.e2e.test.ts', 'e2e'],
        ['cypress/todo.cy.ts', 'e2e'],
        ['src/e2e.test.ts', 'unit'],
        ['src/te2e/todo.test.ts', 'unit'],
    ])('sees from the place %s that the level is %s', (file, level) => {
        const source = `import { test } from './fixtures.js';\ntest('TODO-ADD-01 x', f);`;
        expect(readTests(file, source)).toMatchObject([{ level }]);
    });
    it('looks at test files only, and not at copies or links', async () => {
        const source = `it('TODO-ADD-01 x', f);`;
        const wanted = [
            '__tests__/plain.js',
            'src/a.test.ts',
            'src/b.spec.tsx',
            'src/c.cy.ts',
            'x.test.mjs',
        ];
        const others = ['src/a.ts', 'src/a.test.md', 'contest.ts', 'src/__tests__/data.json'];
        const copies = ['node_modules', 'dist', 'build', 'coverage', '.git', '.ade'].map(
            (folder) => `packages/a/${folder}/a.test.ts`
        );
        for (const name of [...wanted, ...others, ...copies, 'worktrees/w/a.test.ts'])
            await project.write(name, source);
        await symlink(project.at('src'), project.at('linked'));
        await symlink(project.at('src/a.test.ts'), project.at('c.test.ts'));
        const tests = await loadTests(project.root);
        expect(tests.map(({ file }) => file)).toEqual(wanted);
    });
});
