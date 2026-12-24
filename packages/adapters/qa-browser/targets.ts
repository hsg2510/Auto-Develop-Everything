import { setTimeout as delay } from 'node:timers/promises';
import type { ElementHandle, Locator, Page } from 'playwright';
import type { QaTarget } from '@ade/contracts';
import type { QaStepResult } from '@ade/ports';
import type { ControlState } from './page-kit.js';

type Role = Parameters<Page['getByRole']>[0];
export type FailureReason = Extract<QaStepResult, { status: 'failed' }>['reason'];
export type Control = ElementHandle;
export type Located =
    | { readonly status: 'found'; readonly control: Control }
    | { readonly status: 'failed'; readonly reason: FailureReason };

export const PATIENCE = 3000;
const PACE = 100;
const holderRoles: readonly Role[] = [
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

function union(locators: readonly Locator[]): Locator | undefined {
    let [all] = locators;
    for (const locator of locators.slice(1)) all = all?.or(locator);
    return all;
}
function plain(text: string): string {
    return text.replaceAll(/\\(?=["\\])/gu, '');
}
/** The outline quotes names, and a model may copy the quotation as it stands. */
function spellings(name: string): readonly string[] {
    const single = name.replaceAll("''", "'");
    return [...new Set([name, plain(name), single, plain(single)])];
}
interface Query {
    readonly locator: Locator;
    readonly text?: string;
}
/** Ways to find what the outline calls by this role and name. The role is always kept. */
function queries(page: Page, { role: raw, name }: QaTarget): readonly Query[] {
    // The outline uses `text` for whatever stands on the page without a role.
    if (raw === 'text')
        return spellings(name).map((text) => ({ locator: page.getByText(text, { exact: true }) }));
    const role = raw as Role;
    const unnamed = page.getByRole(role, { name: '', exact: true });
    const named = spellings(name).map((spelling) => ({
        locator: page.getByRole(role, { name: spelling, exact: true }),
    }));
    return name === ''
        ? // The outline leaves out names above this length.
          [{ locator: unnamed }, { locator: page.getByRole(role, { name: /^[\s\S]{901,}$/u }) }]
        : // `- status: Saved` shows text where other roles have their name.
          [...named, { locator: unnamed, text: name }];
}

/** All visible controls that the target can mean. */
export async function find(page: Page, target: QaTarget): Promise<readonly Control[]> {
    const { inside } = target;
    for (const { locator, text } of queries(page, target)) {
        const controls = await locator.elementHandles();
        if (controls.length === 0) continue;
        const [holders, named] = inside === undefined ? [[], []] : await surroundings(page, inside);
        const positions = await page.evaluate(
            (choice) => globalThis.window.__adeQa?.pick(choice) ?? [],
            { controls, holders, named, inside, text }
        );
        if (positions.length > 0) return positions.flatMap((index) => controls[index] ?? []);
    }
    return [];
}
async function surroundings(
    page: Page,
    name: string
): Promise<readonly [readonly Control[], readonly Control[]]> {
    const holders = union(holderRoles.map((role) => page.getByRole(role)));
    const named = union(holderRoles.map((role) => page.getByRole(role, { name })));
    return [(await holders?.elementHandles()) ?? [], (await named?.elementHandles()) ?? []];
}

export async function stateOf(control: Control): Promise<ControlState | undefined> {
    return control.evaluate((node) => globalThis.window.__adeQa?.state(node));
}
/** Undefined unless the target means exactly one visible part of the page. */
export async function contentOf(page: Page, target: QaTarget): Promise<string | undefined> {
    const [part, ...others] = await find(page, target);
    if (!part || others.length > 0) return undefined;
    return part.evaluate((node) => globalThis.window.__adeQa?.content(node));
}

/** Waits for exactly one visible control that can be used. */
export async function locate(
    page: Page,
    target: QaTarget,
    usable: (state: ControlState) => boolean
): Promise<Located> {
    const until = Date.now() + PATIENCE;
    let reason: FailureReason = 'target-missing';
    do {
        try {
            const [control, ...others] = await find(page, target);
            if (control && others.length === 0) {
                const state = await stateOf(control);
                if (state && usable(state)) return { status: 'found', control };
                reason = 'target-disabled';
            } else reason = control ? 'target-ambiguous' : 'target-missing';
        } catch {
            // The page is being replaced. The next look finds the new one.
            if (page.isClosed()) break;
        }
        await delay(PACE);
    } while (Date.now() < until);
    return { status: 'failed', reason };
}
