import type { Bug, QaCheck, QaStep, QaTarget } from '@ade/contracts';
import { escapeHidden, oneLine } from './text.js';
import { screens } from './wording.js';

const holders: ReadonlyMap<string, string> = new Map([
    ['{{unique}}', 'unique'],
    ['{{account.id}}', 'accountId'],
    ['{{account.secret}}', 'accountSecret'],
]);
const placeholder = /(\{\{(?:unique|account\.id|account\.secret)\}\})/u;

function quoted(text: string): string {
    return `'${escapeHidden(text.replaceAll(/['\\]/gu, String.raw`\$&`))}'`;
}
/** A string literal, or a template when the text differs in every visit. */
function literal(text: string): string {
    const parts = text.split(placeholder).filter((part) => part !== '');
    const [only = ''] = parts;
    if (parts.length <= 1) return holders.get(only) ?? quoted(text);
    const inner = parts.map((part) => {
        const name = holders.get(part);
        if (name !== undefined) return '${' + name + '}';
        return escapeHidden(part.replaceAll(/[`\\]|\$(?=\{)/gu, String.raw`\$&`));
    });
    return '`' + inner.join('') + '`';
}
/** The same words as the browser of QA uses, so that both find the same control. */
function locator({ role, name, inside }: QaTarget): string {
    // The outline of a page calls whatever has no role `text`.
    const control =
        role === 'text'
            ? `page.getByText(${literal(name)}, { exact: true })`
            : `page.getByRole(${quoted(role)}, { name: ${literal(name)}, exact: true })`;
    return inside === undefined ? control : `inside(${literal(inside)}, ${control})`;
}
type Use = Exclude<Extract<QaStep, { target: QaTarget }>, { kind: 'remember' }>;
function useOf(step: Use): string {
    switch (step.kind) {
        case 'click':
        case 'hover': {
            return `${step.kind}()`;
        }
        case 'double-click': {
            return 'dblclick()';
        }
        case 'fill': {
            return `fill(${literal(step.value)})`;
        }
        case 'select': {
            return `selectOption({ label: ${literal(step.option)} })`;
        }
    }
}
function moveOf(step: Exclude<QaStep, { target: QaTarget }>): string {
    switch (step.kind) {
        case 'open': {
            return `goto(${literal(step.path)})`;
        }
        case 'reload': {
            return 'reload()';
        }
        case 'back': {
            return 'goBack()';
        }
        case 'press': {
            return `keyboard.press(${quoted(step.key)})`;
        }
        case 'resize': {
            const { width, height } = screens[step.screen];
            return `setViewportSize({ width: ${String(width)}, height: ${String(height)} })`;
        }
    }
}
function snapshot(target: QaTarget): string {
    return `${locator(target)}.ariaSnapshot()`;
}
/** A part that the check does not compare needs no line. */
function writeMemory(target: QaTarget, check: QaCheck): readonly string[] {
    if (check.kind !== 'same' || locator(check.target) !== locator(target)) return [];
    return [
        '// 앞 조작의 결과가 화면에 모두 나타난 뒤의 모습을 기억한다.',
        '// 동시에 실행하는 다른 테스트가 이 데이터를 바꾸지 않아야 한다.',
        'await page.waitForTimeout(1000);',
        `before = await ${snapshot(target)};`,
    ];
}
function writeStep(step: QaStep, check: QaCheck): readonly string[] {
    if (step.kind === 'remember') return writeMemory(step.target, check);
    return [
        'target' in step
            ? `await ${locator(step.target)}.${useOf(step)};`
            : `await page.${moveOf(step)};`,
    ];
}

const states: Readonly<Record<Extract<QaCheck, { kind: 'control' }>['state'], string>> = {
    visible: 'toBeVisible()',
    hidden: 'toBeHidden()',
    enabled: 'toBeEnabled()',
    disabled: 'toBeDisabled()',
    checked: 'toBeChecked()',
    unchecked: 'not.toBeChecked()',
};
function visible(text: string): string {
    return `page.getByText(${literal(text)}).filter({ visible: true })`;
}
function controlCheck(check: Extract<QaCheck, { target: QaTarget }>): string {
    if (check.kind === 'same')
        return `await expect.poll(() => ${snapshot(check.target)}).toBe(before);`;
    const state =
        check.kind === 'value' ? `toHaveValue(${literal(check.value)})` : states[check.state];
    return `await expect(${locator(check.target)}).${state};`;
}
function decoded(path: string): string {
    try {
        return decodeURI(path);
    } catch {
        return path;
    }
}
function addressCheck(path: string): string {
    const parts = path.includes('?') ? ['pathname', 'search', 'hash'] : ['pathname', 'hash'];
    const joined = parts.map((part) => `url.${part}`).join(' + ');
    const wanted = decoded(path);
    // A browser encodes letters such as Hangul, and people write them as they are.
    const address = /^[\u0020-\u007E]*$/u.test(wanted) ? joined : `decodeURI(${joined})`;
    return `await expect(page).toHaveURL((url) => ${address} === ${literal(wanted)});`;
}
/** States what must hold, so the test fails until the bug is fixed. */
function writeCheck(check: QaCheck): readonly string[] {
    if ('target' in check) return [controlCheck(check)];
    switch (check.kind) {
        case 'text': {
            const state = check.present ? '.first()).toBeVisible()' : ').toHaveCount(0)';
            return [`await expect(${visible(check.text)}${state};`];
        }
        case 'count': {
            return [`await expect(${visible(check.text)}).toHaveCount(${String(check.count)});`];
        }
        case 'address': {
            return [addressCheck(check.path)];
        }
        case 'clean': {
            return [
                '// 오류는 마지막 조작보다 조금 늦게 올 수 있다.',
                'await page.waitForTimeout(1000);',
                'expect(errors).toEqual([]);',
            ];
        }
    }
}

const listeners = {
    'page-error': ["page.on('pageerror', (error) => {", '    errors.push(error.message);', '});'],
    'server-error': [
        "page.on('response', (response) => {",
        '    if (response.status() >= 500) errors.push(`${response.status()} ${response.url()}`);',
        '});',
    ],
} as const;
const places = [
    'row',
    'listitem',
    'article',
    'group',
    'region',
    'dialog',
    'alertdialog',
    'form',
    'navigation',
    'tabpanel',
    'treeitem',
];
/** Entries may stand inside of each other. The innermost one with both parts is meant. */
function insideHelper(): readonly string[] {
    const [first = '', ...others] = places.map((role) => `page.getByRole('${role}')`);
    return [
        '// 글자와 컨트롤이 함께 들어 있는 가장 안쪽 항목에서 찾는다.',
        'const inside = (text: string, control: Locator) => {',
        `    const entries = ${first}`,
        ...others.map((other) => `        .or(${other})`),
        '        .filter({ hasText: text, has: control });',
        '    return entries.filter({ hasNot: entries }).locator(control);',
        '};',
    ];
}
function account(kind: 'ID' | 'SECRET', role: string): string {
    const suffix = role.toUpperCase().replaceAll(/[^A-Z\d]/gu, '_');
    return `process.env['ADE_LOGIN_${kind}_${suffix}'] ?? ''`;
}
function needsInside({ steps, check }: Bug): boolean {
    return [...steps, check].some((item) => 'target' in item && item.target.inside !== undefined);
}
/** Only what the steps below really use, since many projects refuse unused names. */
function prepare(bug: Bug): readonly string[] {
    const { role, check, steps, start } = bug;
    const texts = JSON.stringify([start, steps, check]);
    const lines: string[] = [];
    if (texts.includes('{{unique}}')) lines.push('const unique = `qa${Date.now().toString(36)}`;');
    if (texts.includes('{{account.id}}')) lines.push(`const accountId = ${account('ID', role)};`);
    if (texts.includes('{{account.secret}}'))
        lines.push(`const accountSecret = ${account('SECRET', role)};`);
    if (needsInside(bug)) lines.push(...insideHelper());
    if (check.kind === 'same') lines.push("let before = '';");
    if (check.kind === 'clean')
        lines.push('const errors: string[] = [];', ...listeners[check.signal]);
    return lines;
}

/** A Playwright test that repeats the bug. It is a start for a developer, not a finished test. */
export function draftTest(bug: Bug): string {
    const body = [
        `// 기대: ${oneLine(bug.expected)}`,
        ...prepare(bug),
        `await page.goto(${literal(bug.start)});`,
        ...bug.steps.flatMap((step) => writeStep(step, bug.check)),
        ...writeCheck(bug.check),
    ];
    const names = needsInside(bug) ? 'expect, test, type Locator' : 'expect, test';
    return [
        `import { ${names} } from '@playwright/test';`,
        '',
        `test(${quoted(`${bug.id} ${oneLine(bug.title)}`)}, async ({ page }) => {`,
        ...body.map((line) => `    ${line}`.trimEnd()),
        '});',
        '',
    ].join('\n');
}
