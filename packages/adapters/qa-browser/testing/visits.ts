import type { QaSignal, QaStep, QaTarget } from '@ade/contracts';
import type { QaBrowserPort, QaStepResult } from '@ade/ports';
import type { QaBrowserRuntime } from '../runtime.js';
import type { Site } from './site.js';

export const account = { id: 'demo@example.com', secret: 'Corr3ct-horse' };
export const unique = 'qa12ab34';
export const done: QaStepResult = { status: 'done' };

export interface Start {
    readonly entry?: string;
    readonly role?: string;
    readonly unique?: string;
}
/** Opens a page that is expected to work. */
export async function visit(
    runtime: QaBrowserRuntime,
    site: Site,
    path: string,
    { entry = '/', role = 'member', unique: own = unique }: Start = {}
): Promise<QaBrowserPort> {
    const browser = runtime.browser();
    const opened = await browser.open({ entry: site.origin + entry, path, role, unique: own });
    if (opened.status === 'failed') throw new Error(opened.reason);
    return browser;
}
export function target(role: string, name: string, inside?: string): QaTarget {
    return { role, name, ...(inside === undefined ? {} : { inside }) };
}
export function click(role: string, name: string, inside?: string): QaStep {
    return { kind: 'click', target: target(role, name, inside) };
}
export function fill(name: string, value: string, role = 'textbox'): QaStep {
    return { kind: 'fill', target: target(role, name), value };
}

export async function outlineOf(browser: QaBrowserPort): Promise<string> {
    const { outline } = await browser.read();
    return outline;
}
export async function pathOf(browser: QaBrowserPort): Promise<string> {
    const { path } = await browser.read();
    return path;
}
export async function signalsOf(browser: QaBrowserPort): Promise<readonly QaSignal[]> {
    const { signals } = await browser.read();
    return signals;
}
/** Of a role that has no account. */
export function nobody(): undefined {
    return;
}
