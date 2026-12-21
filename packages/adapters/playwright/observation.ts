import { z } from 'zod';
import type { Page } from 'playwright';
import type { Observation } from '@ade/contracts';
import { bindings, nodeSchema } from './controls.js';
import type { Binding, AriaNode } from './controls.js';
import { clean, safeUrl } from './privacy.js';

export interface Reading {
    readonly bindings: ReadonlyMap<string, Binding>;
    readonly data: Pick<
        Observation,
        'url' | 'title' | 'headings' | 'dialogs' | 'summary' | 'actions'
    >;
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
export async function inspect(page: Page): Promise<Reading> {
    const raw: unknown = await page.ariaSnapshotJSON({ mode: 'ai', timeout: 2000 });
    const nodes = flatten(raw);
    const bindings = await choices(page, nodes);
    const actions = [...bindings.values()].map((item) => item.action);
    const title = clean(await page.title());
    return { bindings, data: { url: safeUrl(page.url()), title, ...context(nodes), actions } };
}
