import { setTimeout as delay } from 'node:timers/promises';
import type { AppData, SeenElement, SeeQuery } from '@ade/contracts';
import type { Locator, Page } from 'playwright';
import { z } from 'zod';
import type { Reachable } from './guard.js';
import type { ElementState } from './page-kit.js';
import { PATIENCE } from './targets.js';
import type { VisitSession } from './visit.js';

const MOST = 500;
const LONGEST = 4096;
const LARGEST = 1024 * 1024;
const PACE = 100;
const DATA_LIMIT = 10_000;
const bodySchema = z.json();
type Role = Parameters<Page['getByRole']>[0];
/** A label that stands around a list has the choices in its text, but not in the name it gives. */
function labelled(area: Page | Locator, label: string): Locator {
    const name = { name: label, exact: true };
    return area
        .getByLabel(label, { exact: true })
        .or(area.getByRole('combobox', name))
        .or(area.getByRole('listbox', name));
}
function locatorOf(visit: VisitSession, query: SeeQuery): Locator {
    const { role, name, label, css, within } = query;
    const area = within === undefined ? visit.page : visit.page.locator('css=' + within);
    if (css !== undefined) return area.locator('css=' + css);
    if (label !== undefined) return labelled(area, visit.words.fill(label) ?? label);
    const wanted = name === undefined ? undefined : (visit.words.fill(name) ?? name);
    return area.getByRole(role as Role, wanted === undefined ? {} : { name: wanted, exact: true });
}
async function look(visit: VisitSession, query: SeeQuery): Promise<readonly ElementState[]> {
    await visit.disturbance.touch(visit.page);
    const nodes = await locatorOf(visit, query).elementHandles();
    return visit.page.evaluate(
        (controls) => globalThis.window.__adeQa?.inspect(controls) ?? [],
        nodes.slice(0, MOST)
    );
}
/** Waits for as many as were asked for, and otherwise tells what there is. */
export async function see(visit: VisitSession, query: SeeQuery): Promise<readonly SeenElement[]> {
    const until = Date.now() + PATIENCE;
    let found = await look(visit, query).catch(rethrowSelector);
    while (found.length < query.atLeast && Date.now() < until && !visit.closed) {
        await delay(PACE);
        found = await look(visit, query).catch(rethrowSelector);
    }
    return found.map((state) => shownOf(state, (text) => visit.words.hide(text).slice(0, LONGEST)));
}
function shownOf({ secret, ...state }: ElementState, shown: (text: string) => string): SeenElement {
    const maybe = (text: string | null) => (text === null ? null : shown(text));
    return {
        ...state,
        text: shown(state.text),
        value: secret && state.value !== null ? '[secret]' : maybe(state.value),
        option: maybe(state.option),
        attributes: Object.fromEntries(
            Object.entries(state.attributes).map(([key, value]) => [key, shown(value)])
        ),
    };
}
/** A page that is being replaced is looked at again. A selector that is wrong stays wrong. */
function rethrowSelector(error: unknown): readonly ElementState[] {
    const message = error instanceof Error ? error.message : '';
    if (/selector|Unexpected token/iu.test(message)) throw new Error('invalid-selector');
    return [];
}

/** Asks the service directly, with the rights of the page. */
export async function data(
    visit: VisitSession,
    path: string,
    reachable: Reachable | undefined
): Promise<AppData> {
    const { origin } = visit.home;
    const url = new URL(path, origin);
    if (url.origin !== origin) throw new Error('foreign-address');
    await reachable?.(url).catch(() => {
        throw new Error('foreign-address');
    });
    const { page, permits, words } = visit;
    const response = await page
        .context()
        .request.get(url.href, {
            headers: permits.headers,
            maxRedirects: 0,
            timeout: DATA_LIMIT,
            failOnStatusCode: false,
        })
        .catch(() => {
            throw new Error('data-unavailable');
        });
    const raw = await response.text();
    if (raw.length > LARGEST) throw new Error('data-too-large');
    return { status: response.status(), body: bodyOf(words.hide(raw)) };
}
function bodyOf(text: string): AppData['body'] {
    try {
        return bodySchema.parse(JSON.parse(text));
    } catch {
        return text;
    }
}
