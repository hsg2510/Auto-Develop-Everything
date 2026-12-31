import type { CheckFault } from '@ade/contracts';
import { z } from 'zod';
import type { Page, Request, Route } from 'playwright';
import { serves, type Home } from './addresses.js';
import { edited } from './edits.js';

const bodySchema = z.json();
const reads = new Set(['fetch', 'xhr']);

/** A defect that one visit carries on purpose. It counts what it has really changed. */
export class Disturbance {
    #count = 0;
    constructor(
        private readonly fault: CheckFault | undefined,
        private readonly home: Home
    ) {}
    get count(): number {
        return this.#count;
    }
    /** Whether the page has to get another answer to this request. */
    meets(request: Request): boolean {
        const { fault } = this;
        if (fault?.kind !== 'data' || !reads.has(request.resourceType())) return false;
        const url = new URL(request.url());
        if (!serves(this.home, url)) return false;
        const wanted = new URL(fault.path, url.origin);
        return (
            url.pathname === wanted.pathname &&
            [...wanted.searchParams].every(([key, value]) => url.searchParams.has(key, value))
        );
    }
    /** The service answers as usual. Only what arrives in the page is different. */
    async answer(route: Route): Promise<void> {
        const { fault } = this;
        const response = await route.fetch({ maxRedirects: 0 });
        const text = await response.text();
        const body = fault?.kind === 'data' ? jsonOf(text) : undefined;
        if (body === undefined || fault?.kind !== 'data') {
            await route.fulfill({ response, body: text });
            return;
        }
        const { value, changed } = edited(body, fault.edits);
        if (changed) this.#count++;
        await route.fulfill({ response, body: JSON.stringify(value) });
    }
    /** To be called right before the page is read, because the service may have drawn it again. */
    async touch(page: Page): Promise<void> {
        const { fault } = this;
        if (fault?.kind !== 'page') return;
        const { css, change } = fault;
        const nodes = await page.locator('css=' + css).elementHandles();
        this.#count += await page.evaluate(
            (task) => globalThis.window.__adeQa?.disturb(task) ?? 0,
            { nodes, change }
        );
    }
}
/** Undefined when the answer is not JSON. */
function jsonOf(text: string) {
    try {
        return bodySchema.safeParse(JSON.parse(text)).data;
    } catch {
        return;
    }
}
