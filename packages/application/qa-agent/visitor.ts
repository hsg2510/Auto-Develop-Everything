import type { CheckCard, CheckFault, Json, QaSignal, Violation } from '@ade/contracts';
import type { CheckHostPort, InspectingBrowserPort } from '@ade/ports';
import { uniqueToken } from '@ade/qa';
import { strayViolation } from '@ade/quality';
import { Hands } from './hands.js';

export interface Judged {
    readonly status: 'judged';
    readonly seen: Json;
    readonly violations: readonly Violation[];
    readonly signals: readonly QaSignal[];
    readonly capture: Uint8Array | undefined;
    /** How often the fault of the visit has changed something. */
    readonly disturbed: number;
}
/** `blocked`: nobody knows whether the service is right. */
export type Visited = Judged | { readonly status: 'blocked'; readonly reason: string };
export interface VisitorParts {
    readonly host: CheckHostPort;
    readonly browser: () => InspectingBrowserPort;
    /** It may carry a token, so it is handed to the browser and to nobody else. */
    readonly entry: string;
    readonly folder: string;
    readonly signal: AbortSignal;
}

function blocked(reason: string): Visited {
    return { status: 'blocked', reason };
}
/** Uses the service once for one check. Observation and judgement have a process each. */
export class Visitor {
    constructor(private readonly parts: VisitorParts) {}
    get cancelled(): boolean {
        return this.parts.signal.aborted;
    }
    async visit(card: CheckCard, fault?: CheckFault): Promise<Visited> {
        const browser = this.parts.browser();
        try {
            const { start: path, role } = card;
            const visit = { entry: this.parts.entry, path, role, unique: uniqueToken() };
            const opened = await browser.open(visit, fault);
            if (opened.status === 'failed')
                return blocked(`화면을 열지 못했습니다: ${opened.reason}`);
            return await this.#look(card, browser, fault === undefined);
        } catch (error) {
            // Nothing can be checked without a browser, and the user has to know why.
            const message = error instanceof Error ? error.message : '';
            if (message === 'browser-unavailable' || message === 'sandbox-unavailable') throw error;
            return blocked(message === '' ? 'failed' : message);
        } finally {
            await browser.close();
        }
    }
    judge(card: CheckCard, seen: Json): ReturnType<CheckHostPort['judge']> {
        return this.parts.host.judge(this.parts.folder, card.id, seen);
    }

    async #look(card: CheckCard, browser: InspectingBrowserPort, keep: boolean): Promise<Visited> {
        const { host, folder, signal } = this.parts;
        const hands = new Hands(browser);
        const observed = await host.observe(folder, card.id, hands, signal);
        if (observed.status === 'failed') return blocked(observed.reason);
        if (hands.looked === 0) return blocked('화면에서 아무것도 관찰하지 않았습니다.');
        const judged = await this.judge(card, observed.value);
        if (judged.status === 'failed') return blocked(judged.reason);
        const violations = judged.value;
        const stray = strayViolation(card, violations);
        if (stray !== undefined) return blocked(`covers에 없는 조건을 판정했습니다: ${stray}`);
        const { signals } = await browser.read();
        // A change at another service that was refused may be the only reason for the difference.
        if (violations.length > 0 && signals.some(({ kind }) => kind === 'write-blocked'))
            return blocked('다른 서비스에 쓰는 요청을 막아 결과를 믿을 수 없습니다.');
        const capture = keep && violations.length > 0 ? await browser.capture() : undefined;
        const { disturbed } = browser;
        return { status: 'judged', seen: observed.value, violations, signals, capture, disturbed };
    }
}
