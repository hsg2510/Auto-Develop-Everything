import type { Bug, QaCheck, QaStep, QaTarget } from '@ade/contracts';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { draftTest } from './draft.js';
import { bug, hostile } from './testing/project.js';

const button: QaTarget = { role: 'button', name: '저장' };
const inside: QaTarget = { ...button, inside: '우유 {{unique}}' };
const field: QaTarget = { role: 'textbox', name: '제목' };
const byButton = `page.getByRole('button', { name: '저장', exact: true })`;
const byField = `page.getByRole('textbox', { name: '제목', exact: true })`;
const steps: readonly [QaStep, string][] = [
    [{ kind: 'open', path: '/a?b=1#/c' }, `await page.goto('/a?b=1#/c');`],
    [{ kind: 'reload' }, 'await page.reload();'],
    [{ kind: 'back' }, 'await page.goBack();'],
    [{ kind: 'click', target: button }, `await ${byButton}.click();`],
    [{ kind: 'double-click', target: button }, `await ${byButton}.dblclick();`],
    [{ kind: 'hover', target: inside }, `await inside(\`우유 \${unique}\`, ${byButton}).hover();`],
    [
        { kind: 'click', target: { role: 'text', name: '더 보기' } },
        `await page.getByText('더 보기', { exact: true }).click();`,
    ],
    [{ kind: 'fill', target: field, value: '' }, `await ${byField}.fill('');`],
    [{ kind: 'fill', target: field, value: '{{unique}}' }, `await ${byField}.fill(unique);`],
    [{ kind: 'fill', target: field, value: '{{account.id}}' }, `await ${byField}.fill(accountId);`],
    [
        { kind: 'fill', target: field, value: '{{account.secret}}!' },
        `await ${byField}.fill(\`\${accountSecret}!\`);`,
    ],
    [
        { kind: 'select', target: field, option: '완료' },
        `await ${byField}.selectOption({ label: '완료' });`,
    ],
    [{ kind: 'press', key: 'ArrowDown' }, `await page.keyboard.press('ArrowDown');`],
    [
        { kind: 'resize', screen: 'phone' },
        'await page.setViewportSize({ width: 390, height: 844 });',
    ],
    [
        { kind: 'resize', screen: 'desktop' },
        'await page.setViewportSize({ width: 1280, height: 720 });',
    ],
];
const seen = `page.getByText('완료').filter({ visible: true })`;
const control = (state: Extract<QaCheck, { kind: 'control' }>['state']): QaCheck => ({
    kind: 'control',
    target: button,
    state,
});
const checks: readonly [QaCheck, string][] = [
    [{ kind: 'text', text: '완료', present: true }, `await expect(${seen}.first()).toBeVisible();`],
    [{ kind: 'text', text: '완료', present: false }, `await expect(${seen}).toHaveCount(0);`],
    [{ kind: 'count', text: '완료', count: 2 }, `await expect(${seen}).toHaveCount(2);`],
    [control('visible'), `await expect(${byButton}).toBeVisible();`],
    [control('hidden'), `await expect(${byButton}).toBeHidden();`],
    [control('enabled'), `await expect(${byButton}).toBeEnabled();`],
    [control('disabled'), `await expect(${byButton}).toBeDisabled();`],
    [control('checked'), `await expect(${byButton}).toBeChecked();`],
    [control('unchecked'), `await expect(${byButton}).not.toBeChecked();`],
    [{ kind: 'value', target: field, value: 'x' }, `await expect(${byField}).toHaveValue('x');`],
    [
        { kind: 'same', target: inside },
        `await expect.poll(() => inside(\`우유 \${unique}\`, ${byButton}).ariaSnapshot()).toBe(before);`,
    ],
    [
        { kind: 'address', path: '/#/runs' },
        `await expect(page).toHaveURL((url) => url.pathname + url.hash === '/#/runs');`,
    ],
    [
        { kind: 'address', path: '/a?b=1' },
        `await expect(page).toHaveURL((url) => url.pathname + url.search + url.hash === '/a?b=1');`,
    ],
    [
        { kind: 'address', path: '/%ED%95%A0' },
        `await expect(page).toHaveURL((url) => decodeURI(url.pathname + url.hash) === '/할');`,
    ],
    [{ kind: 'clean', signal: 'page-error' }, 'expect(errors).toEqual([]);'],
    [{ kind: 'clean', signal: 'server-error' }, 'expect(errors).toEqual([]);'],
];

function syntaxErrors(source: string): readonly string[] {
    const { diagnostics = [] } = ts.transpileModule(source, {
        reportDiagnostics: true,
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    });
    return diagnostics.map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, '\n'));
}
function linesOf(changes: Partial<Bug>): readonly string[] {
    const source = draftTest({ ...bug, steps: [], check: control('visible'), ...changes });
    expect(syntaxErrors(source)).toEqual([]);
    return source.split('\n').map((line) => line.trim());
}

/** What the test declares before its first step. */
function names(changes: Partial<Bug>): readonly string[] {
    return linesOf(changes)
        .filter((line) => /^(?:const|page\.on)/u.test(line))
        .map((line) => line.replace(/ => \{$|;$/u, ''));
}

function remember(target: QaTarget): QaStep {
    return { kind: 'remember', target };
}

describe('drafted tests', () => {
    it('repeats a bug from the start screen and states what must hold', () => {
        expect(draftTest(bug)).toBe(
            [
                `import { expect, test } from '@playwright/test';`,
                '',
                `test('BUG-3F9A1C2E 같은 할 일이 두 번 저장된다', async ({ page }) => {`,
                '    // 기대: 목록에 한 번만 보인다',
                '    const unique = `qa${Date.now().toString(36)}`;',
                `    await page.goto('/todos');`,
                `    await ${byField}.fill(\`우유 \${unique}\`);`,
                `    await page.getByRole('button', { name: '추가', exact: true }).dblclick();`,
                '    await expect(page.getByText(`우유 ${unique}`).filter({ visible: true })).toHaveCount(1);',
                '});',
                '',
            ].join('\n')
        );
    });
    it.each(steps)('writes the step %j', (step, line) => {
        expect(linesOf({ steps: [step] })).toContain(line);
    });
    it.each(checks)('writes the check %j', (check, line) => {
        expect(linesOf({ check })).toContain(line);
    });
    it('QA-RUN-14 remembers only what the check compares', () => {
        const changes = { steps: [remember(field), remember(button), { kind: 'reload' } as const] };
        const lines = linesOf({ ...changes, check: { kind: 'same', target: button } });
        const at = lines.indexOf(`before = await ${byButton}.ariaSnapshot();`);
        expect(lines.indexOf(`let before = '';`)).toBeLessThan(at);
        expect(at).toBeLessThan(lines.indexOf('await page.reload();'));
        expect(lines.filter((line) => line.startsWith('before ='))).toHaveLength(1);
        expect(linesOf(changes).join('\n')).not.toContain('before');
    });
    it('declares only what the test uses', () => {
        expect(names({})).toEqual([]);
        expect(names({ steps: steps.map(([step]) => step), role: 'shop-owner' })).toEqual([
            'const unique = `qa${Date.now().toString(36)}`',
            `const accountId = process.env['ADE_LOGIN_ID_SHOP_OWNER'] ?? ''`,
            `const accountSecret = process.env['ADE_LOGIN_SECRET_SHOP_OWNER'] ?? ''`,
            'const inside = (text: string, control: Locator)',
            `const entries = page.getByRole('row')`,
        ]);
        expect(names({ check: { kind: 'clean', signal: 'page-error' } })).toEqual([
            'const errors: string[] = []',
            `page.on('pageerror', (error)`,
        ]);
        expect(names({ check: { kind: 'clean', signal: 'server-error' } })).toEqual([
            'const errors: string[] = []',
            `page.on('response', (response)`,
        ]);
    });
    it('listens for errors before the first page opens', () => {
        const lines = linesOf({ check: { kind: 'clean', signal: 'page-error' } });
        const listener = lines.findIndex((line) => line.startsWith('page.on('));
        expect(listener).toBeLessThan(lines.indexOf(`await page.goto('/todos');`));
    });
    it('keeps every hostile text inside of its literal', () => {
        const evil = hostile + ' {{unique}} ${x} `$';
        const target = { role: 'button', name: evil, inside: evil };
        const source = draftTest({
            ...bug,
            title: evil,
            expected: evil,
            start: "/a'`${x}",
            steps: [
                { kind: 'fill', target, value: evil },
                { kind: 'select', target, option: evil },
            ],
            check: { kind: 'value', target, value: evil },
        });
        expect(syntaxErrors(source)).toEqual([]);
        const file = ts.createSourceFile('x.ts', source, ts.ScriptTarget.ES2022, true);
        // The import and the test. Nothing has left the call.
        expect(file.statements).toHaveLength(2);
        const texts: string[] = [];
        const names = new Set<string>();
        const visit = (node: ts.Node): void => {
            if (ts.isIdentifier(node)) names.add(node.text);
            if (ts.isTemplateHead(node)) texts.push(node.text);
            ts.forEachChild(node, visit);
        };
        visit(file);
        expect(names).not.toContain('x');
        expect(names).not.toContain('exit');
        expect(texts.filter((text) => text === hostile + ' ')).toHaveLength(9);
        expect(source).not.toMatch(/[\u2028\u202E]/u);
    });
});
