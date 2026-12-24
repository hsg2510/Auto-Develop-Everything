import type { QaCheck, QaPage, QaStep } from '@ade/contracts';
import type { QaBrowserPort } from '@ade/ports';
import { comesBack, isBaseline, type Cause } from '@ade/quality';
import { isStuck } from './stuck.js';
import { uniqueToken } from './token.js';

export interface Scene {
    readonly start: string;
    readonly role: string;
    readonly steps: readonly QaStep[];
    readonly check: QaCheck;
    /** The error that has to come back. Without it any failure of the check counts. */
    readonly cause?: Cause | undefined;
}
/** The steps worked and the check did not hold. */
export interface Reproduced {
    readonly status: 'reproduced';
    readonly page: QaPage;
    readonly capture: Uint8Array | undefined;
    /** What a `same` check has compared the page with. */
    readonly remembered: string | undefined;
}
export type Replay =
    | Reproduced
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
            const performed = await this.#perform(browser, scene);
            if (typeof performed === 'string') return { status: 'broken', reason: performed };
            if (await browser.holds(scene.check)) return { status: 'held' };
            const page = await browser.read();
            // An outside change that was refused may be the only reason for the failure.
            if (page.signals.some(({ kind }) => kind === 'write-blocked'))
                return { status: 'broken', reason: 'write-blocked' };
            if (scene.cause && !comesBack(scene.cause, page.signals)) return { status: 'held' };
            const capture = await browser.capture();
            return { status: 'reproduced', page, capture, ...performed };
        } catch (error) {
            if (!isStuck(error)) throw error;
            return { status: 'broken', reason: 'page-unavailable' };
        } finally {
            await browser.close();
        }
    }
    /** Returns the reason when a step could not be done. */
    async #perform(
        browser: QaBrowserPort,
        scene: Scene
    ): Promise<string | Pick<Reproduced, 'remembered'>> {
        const { start: path, role } = scene;
        const opened = await browser.open({
            entry: this.entry,
            path,
            role,
            unique: uniqueToken(),
        });
        if (opened.status === 'failed') return opened.reason;
        let remembered: string | undefined;
        for (const step of scene.steps) {
            const result = await browser.act(step);
            if (result.status === 'failed') return result.reason;
            if (isBaseline(step, scene.check)) remembered = result.content;
        }
        return { remembered };
    }
}
