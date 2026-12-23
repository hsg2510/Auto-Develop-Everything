import type { QaCheck, QaPage, QaStep } from '@ade/contracts';
import type { QaBrowserPort } from '@ade/ports';
import { isStuck } from './stuck.js';
import { uniqueToken } from './token.js';

export interface Scene {
    readonly start: string;
    readonly role: string;
    readonly steps: readonly QaStep[];
    readonly check: QaCheck;
}
export type Replay =
    /** The steps worked and the check did not hold. */
    | {
          readonly status: 'reproduced';
          readonly page: QaPage;
          readonly capture: Uint8Array | undefined;
      }
    | { readonly status: 'held' }
    /** The steps no longer fit the service, which proves neither. */
    | { readonly status: 'broken'; readonly reason: string };

/** Repeats recorded steps in a fresh browser with data of its own. Needs no model. */
export class Replayer {
    constructor(
        private readonly browser: () => QaBrowserPort,
        private readonly entry: string
    ) {}
    async replay(scene: Scene): Promise<Replay> {
        const browser = this.browser();
        try {
            const broken = await this.#perform(browser, scene);
            if (broken !== undefined) return { status: 'broken', reason: broken };
            if (await browser.holds(scene.check)) return { status: 'held' };
            const page = await browser.read();
            // An outside change that was refused may be the only reason for the failure.
            if (page.signals.some(({ kind }) => kind === 'write-blocked'))
                return { status: 'broken', reason: 'write-blocked' };
            return { status: 'reproduced', page, capture: await browser.capture() };
        } catch (error) {
            if (!isStuck(error)) throw error;
            return { status: 'broken', reason: 'page-unavailable' };
        } finally {
            await browser.close();
        }
    }
    async #perform(browser: QaBrowserPort, scene: Scene): Promise<string | undefined> {
        const { start: path, role } = scene;
        const opened = await browser.open({
            entry: this.entry,
            path,
            role,
            unique: uniqueToken(),
        });
        if (opened.status === 'failed') return opened.reason;
        for (const step of scene.steps) {
            const result = await browser.act(step);
            if (result.status === 'failed') return result.reason;
        }
        return undefined;
    }
}
