import type { BrowserQaControl, ExploreAction } from '@ade/contracts';

const pressed: ReadonlySet<string> = new Set([
    'button',
    'link',
    'tab',
    'checkbox',
    'radio',
    'switch',
    'menuitem',
    'option',
]);
const written: ReadonlySet<string> = new Set(['textbox', 'searchbox']);

function nameIn(quoted: string | undefined): string {
    if (quoted === undefined) return '';
    try {
        return String(JSON.parse(quoted));
    } catch {
        return '';
    }
}
/** Controls in an accessibility outline, in the order of the page. */
export function controlsOf(outline: string): readonly BrowserQaControl[] {
    return outline.split('\n').flatMap((raw): readonly BrowserQaControl[] => {
        const line = raw.trimStart();
        // A line with a colon inside of a name is quoted once more, and its quotes are doubled.
        const plain = line.startsWith("- '") ? '- ' + line.slice(3).replaceAll("''", "'") : line;
        const [, role = '', quoted, rest = ''] =
            /^- ([a-z]+)(?: ("(?:[^"\\]|\\.)*"))?(.*)$/u.exec(plain) ?? [];
        if (!pressed.has(role) && !written.has(role) && role !== 'combobox') return [];
        const [states = ''] = /^(?: \[[^\]]*\])*/u.exec(rest) ?? [];
        return [{ role, name: nameIn(quoted), disabled: states.includes('[disabled]') }];
    });
}
function actionFor({ role, name }: BrowserQaControl): ExploreAction {
    const target = { role, name };
    return pressed.has(role)
        ? { id: `click ${role} ${name}`, steps: [{ kind: 'click', target }] }
        : { id: `fill ${role} ${name}`, steps: [{ kind: 'fill', target, value: '{{unique}}' }] };
}
/** What a person could do with the controls. Left out is whatever a name alone cannot tell apart. */
export function suggestedActions(controls: readonly BrowserQaControl[]): readonly ExploreAction[] {
    const keyOf = ({ role, name }: BrowserQaControl) => `${role} ${name}`;
    const counts = new Map<string, number>();
    for (const control of controls)
        counts.set(keyOf(control), (counts.get(keyOf(control)) ?? 0) + 1);
    return controls
        .filter(({ role, name, disabled }) => {
            const known = pressed.has(role) || written.has(role);
            return known && !disabled && name !== '' && name.length <= 150;
        })
        .filter((control) => counts.get(keyOf(control)) === 1)
        .map((control) => actionFor(control));
}
