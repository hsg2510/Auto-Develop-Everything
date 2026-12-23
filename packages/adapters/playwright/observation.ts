import { z } from 'zod';
import type { Page } from 'playwright';
import type { Access, LiveRegion, Observation } from '@ade/contracts';
import { bindings, nodeSchema, operable } from './controls.js';
import type { Binding, AriaNode } from './controls.js';
import { describeLive } from './live.js';
import { clean, confidential, safeUrl } from './privacy.js';
import { accessOf, readNotices, readSignals } from './signals.js';
import { sample } from './stability.js';
import { readSurfaces, type Attention, type Drawings } from './surfaces.js';

export interface Reading {
    readonly bindings: ReadonlyMap<string, Binding>;
    readonly data: Pick<
        Observation,
        | 'url'
        | 'title'
        | 'headings'
        | 'dialogs'
        | 'summary'
        | 'actions'
        | 'access'
        | 'notices'
        | 'surfaces'
    >;
    /** Not part of the data: learning about a region is no change of the page. */
    readonly live: readonly LiveRegion[];
}
export interface PageContext extends Attention {
    readonly origin: string;
    // HTTP status of the main document, unknown before the first response.
    readonly status: number | undefined;
    // Links that lead to a change or a payment are not private on a service that may be changed.
    readonly live?: boolean;
}
// Controls often stand below long texts, so both kinds of elements have a limit of their own.
const MAX_NODES = 10_000;
const MAX_CONTROLS = 700;
const MAX_OTHERS = 350;
function flatten(input: unknown): AriaNode[] {
    const pending = z.array(z.unknown()).parse(input).toReversed();
    const nodes: AriaNode[] = [];
    while (pending.length > 0 && nodes.length < MAX_NODES) {
        const result = nodeSchema.safeParse(pending.pop());
        if (!result.success) continue;
        const { data } = result;
        nodes.push(data);
        if (data.children) pending.push(...data.children.slice(0, MAX_NODES).toReversed());
    }
    return nodes;
}
function group(actions: readonly Binding[]): ReadonlyMap<string, Binding> {
    const choices = new Map<string, Binding>();
    for (const item of actions) {
        const { action } = item;
        const known = choices.get(action.id);
        if (item.live && known) continue;
        if (known) {
            const twins = [...(known.twins ?? []), known.target];
            choices.set(action.id, { ...item, action: { ...action, ambiguous: true }, twins });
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
const speaking = new Set(['alert', 'status', 'heading', 'progressbar', 'rowheader']);
/** Text that a clock or feed shows says nothing about the state of the page. */
async function lasting(page: Page, nodes: AriaNode[]): Promise<AriaNode[]> {
    const checked = await Promise.all(
        nodes.map(async (node) => {
            if (node.ref === undefined || !speaking.has(node.role)) return true;
            const inside = page
                .getByRef(node.ref)
                .evaluate((el) => globalThis.window.__ade?.inside(el) === true, undefined, {
                    timeout: 500,
                });
            return !(await inside);
        })
    );
    return nodes.filter((_node, index) => checked[index] === true);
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
        .filter((n) => speaking.has(n.role))
        .map((n) => label(n))
        .filter(Boolean)
        .join(' | ')
        .slice(0, 1000);
    return { headings, dialogs, summary };
}
function inspected(nodes: readonly AriaNode[]): readonly AriaNode[] {
    const left = { controls: MAX_CONTROLS, others: MAX_OTHERS };
    return nodes.filter((node) => {
        if (node.ref === undefined) return false;
        return operable(node) ? left.controls-- > 0 : left.others-- > 0;
    });
}
async function choices(
    page: Page,
    nodes: AriaNode[],
    live?: boolean
): Promise<ReadonlyMap<string, Binding>> {
    const controls = inspected(nodes);
    const all = await Promise.all(
        controls.map((node) => {
            if (node.ref === undefined) return Promise.resolve([]);
            return bindings(page.getByRef(node.ref), node, live);
        })
    );
    return group(all.flat());
}
export async function accessTo(
    page: Page,
    { origin, status }: Omit<PageContext, keyof Attention>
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
    return { bindings: exits, data: { url, ...empty, actions, access }, live: [] };
}
/** Pages with a credential field are not captured, not even to measure what is drawn there. */
async function drawn(page: Page, attention: Attention): Promise<Drawings> {
    const nothing = { surfaces: [], bindings: [] };
    const secrets = page.locator('input[type=password],[autocomplete*=one-time]');
    if (confidential(page.url()) || (await page.locator('canvas').count()) === 0) return nothing;
    return (await secrets.count()) > 0 ? nothing : readSurfaces(page, attention);
}
function combined(
    controls: ReadonlyMap<string, Binding>,
    { surfaces, bindings }: Drawings
): ReadonlyMap<string, Binding> {
    if (surfaces.length === 0) return controls;
    const plain = [...controls].filter(([, item]) => item.canvas !== true);
    return new Map([...plain, ...bindings.map((item) => [item.action.id, item] as const)]);
}
export async function inspect(page: Page, target: PageContext): Promise<Reading> {
    const raw: unknown = await page.ariaSnapshotJSON({ mode: 'ai', timeout: 2000 });
    const nodes = flatten(raw);
    const controls = await choices(page, nodes, target.live);
    const access = await accessTo(page, target);
    if (access !== undefined && atWall(access)) return minimal(controls, page, access);
    const drawings = await drawn(page, target);
    const bindings = combined(controls, drawings);
    const actions = [...bindings.values()].map((item) => item.action);
    const title = clean(await page.title());
    const notices = await readNotices(page);
    const now = await sample(page, []);
    const regions = now?.live ?? [];
    const texts = regions.length === 0 ? nodes : await lasting(page, nodes);
    return {
        bindings,
        data: {
            url: safeUrl(page.url()),
            title,
            ...context(texts),
            actions,
            ...(access === undefined ? {} : { access }),
            ...(notices.length === 0 ? {} : { notices }),
            ...(drawings.surfaces.length === 0 ? {} : { surfaces: drawings.surfaces }),
        },
        live: describeLive(regions),
    };
}
