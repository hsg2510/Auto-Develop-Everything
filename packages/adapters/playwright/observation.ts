import { z } from 'zod';
import type { Page } from 'playwright';
import type { Access, Observation } from '@ade/contracts';
import { bindings, nodeSchema } from './controls.js';
import type { Binding, AriaNode } from './controls.js';
import { clean, safeUrl } from './privacy.js';
import { accessOf, readNotices, readSignals } from './signals.js';

export interface Reading {
    readonly bindings: ReadonlyMap<string, Binding>;
    readonly data: Pick<
        Observation,
        'url' | 'title' | 'headings' | 'dialogs' | 'summary' | 'actions' | 'access' | 'notices'
    >;
}
export interface PageContext {
    readonly origin: string;
    // HTTP status of the main document, unknown before the first response.
    readonly status: number | undefined;
}
function flatten(input: unknown): AriaNode[] {
    const pending = z.array(z.unknown()).parse(input).toReversed();
    const nodes: AriaNode[] = [];
    while (pending.length > 0 && nodes.length < 1500) {
        const result = nodeSchema.safeParse(pending.pop());
        if (!result.success) continue;
        const { data } = result;
        nodes.push(data);
        if (data.children) pending.push(...data.children.slice(0, 1500).toReversed());
    }
    return nodes;
}
function group(actions: readonly Binding[]): ReadonlyMap<string, Binding> {
    const choices = new Map<string, Binding>();
    for (const item of actions) {
        const { action } = item;
        if (choices.has(action.id)) {
            choices.set(action.id, { ...item, action: { ...action, ambiguous: true } });
        } else choices.set(action.id, item);
    }
    return choices;
}
function label(node: AriaNode): string {
    const children = (node.children ?? [])
        .slice(0, 4)
        .map((c) => nodeSchema.safeParse(c).data?.text ?? '');
    return clean(node.name ?? node.text ?? children.join(' '));
}
function context(nodes: AriaNode[]) {
    const headings = nodes
        .filter((n) => n.role === 'heading')
        .slice(0, 30)
        .map((n) => label(n));
    const dialogs = nodes
        .filter((n) => ['dialog', 'alertdialog'].includes(n.role))
        .map((n) => label(n) || 'dialog');
    const summary = nodes
        .filter((n) => ['alert', 'status', 'heading', 'progressbar', 'rowheader'].includes(n.role))
        .map((n) => label(n))
        .filter(Boolean)
        .join(' | ')
        .slice(0, 1000);
    return { headings, dialogs, summary };
}
async function choices(page: Page, nodes: AriaNode[]): Promise<ReadonlyMap<string, Binding>> {
    const controls = nodes.filter((n) => n.ref !== undefined).slice(0, 350);
    const all = await Promise.all(
        controls.map((node) => {
            if (node.ref === undefined) return Promise.resolve([]);
            return bindings(page.getByRef(node.ref), node);
        })
    );
    return group(all.flat());
}
export async function accessTo(
    page: Page,
    { origin, status }: PageContext
): Promise<Access | undefined> {
    return accessOf(await readSignals(page), { url: page.url(), status }, origin);
}
/** Credentials or one-time codes are being asked for. Such pages are never captured. */
export function atWall(access: Access | undefined): boolean {
    return access?.kind === 'login-required' || access?.kind === 'mfa-required';
}
// Only the ways out of a login page remain. Fields, buttons and texts are not recorded.
function minimal(bindings: ReadonlyMap<string, Binding>, page: Page, access: Access): Reading {
    const exits = new Map(
        [...bindings].filter(
            ([, { action }]) =>
                action.kind === 'click' && action.href !== undefined && !action.sensitive
        )
    );
    const actions = [...exits.values()].map((item) => item.action);
    const url = safeUrl(page.url());
    const empty = { title: '', headings: [], dialogs: [], summary: '' };
    return { bindings: exits, data: { url, ...empty, actions, access } };
}
export async function inspect(page: Page, target: PageContext): Promise<Reading> {
    const raw: unknown = await page.ariaSnapshotJSON({ mode: 'ai', timeout: 2000 });
    const nodes = flatten(raw);
    const bindings = await choices(page, nodes);
    const access = await accessTo(page, target);
    if (access !== undefined && atWall(access)) return minimal(bindings, page, access);
    const actions = [...bindings.values()].map((item) => item.action);
    const title = clean(await page.title());
    const notices = await readNotices(page);
    return {
        bindings,
        data: {
            url: safeUrl(page.url()),
            title,
            ...context(nodes),
            actions,
            ...(access === undefined ? {} : { access }),
            ...(notices.length === 0 ? {} : { notices }),
        },
    };
}
