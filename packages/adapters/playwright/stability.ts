import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import type { Page } from 'playwright';
import type { NetworkGuard } from './network.js';

const sample = z.object({ version: z.number(), busy: z.boolean() });
declare global {
    interface Window {
        readonly __adeTick?: number;
    }
}

export function installObserver(): void {
    let tick = 0;
    const observer = new MutationObserver(() => {
        tick++;
    });
    observer.observe(document, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: [
            'hidden',
            'disabled',
            'aria-expanded',
            'aria-selected',
            'aria-checked',
            'aria-busy',
            'open',
        ],
    });
    Object.defineProperty(globalThis, '__adeTick', { get: () => tick });
}

async function state(page: Page): Promise<number | undefined> {
    const input: unknown = await page.evaluate(() => ({
        version: globalThis.window.__adeTick,
        busy:
            document.readyState === 'loading' ||
            [
                ...document.querySelectorAll(
                    '[aria-busy=true],progress:indeterminate,[role=progressbar]'
                ),
            ].some((element) => element.getClientRects().length > 0),
    }));
    const result = sample.safeParse(input);
    return result.success && !result.data.busy ? result.data.version : undefined;
}

export async function settle(page: Page, network: NetworkGuard): Promise<boolean> {
    const start = Date.now();
    let previous: number | undefined;
    do {
        await delay(65);
        const current = await state(page).catch((): undefined => {
            return;
        });
        if (
            !network.busy &&
            current !== undefined &&
            current === previous &&
            Date.now() - start >= 185
        )
            return true;
        previous = current;
    } while (Date.now() - start < 2000 && !page.isClosed());
    return false;
}
