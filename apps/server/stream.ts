import type { ServerResponse } from 'node:http';
import type { RunCard } from '@ade/contracts';
import type { FeatureMapAgentFacade } from '@ade/sdk';

const POLL_MS = 400;
const SILENCE_MS = 15_000;
type Send = (event: string, data: unknown, id?: number) => void;

function writer(response: ServerResponse): Send {
    return (event, data, id) => {
        const lines = [...(id === undefined ? [] : [`id: ${String(id)}`]), `event: ${event}`];
        response.write([...lines, `data: ${JSON.stringify(data)}`].join('\n') + '\n\n');
    };
}
/**
 * Sends committed events after the last one the reader has, then waits for more. They come from
 * the store, because another process may be the one that explores.
 */
class Subscription {
    #sent: number;
    #shown = '';
    #quietSince = Date.now();
    constructor(
        private readonly agent: FeatureMapAgentFacade,
        private readonly runId: string,
        after: number,
        private readonly send: Send
    ) {
        this.#sent = after;
    }
    /** Returns false once the run is over and everything has been sent. */
    advance(): boolean {
        const { run } = this.agent.detail(this.runId);
        // The reader knows more than this store, for example after the data was replaced.
        if (this.#sent > run.revision) {
            this.#sent = 0;
            this.send('reset', {});
        }
        if (run.revision > this.#sent)
            for (const event of this.agent.events(run.serviceId, run.runId, this.#sent)) {
                this.send(event.kind, event, event.seq);
                this.#sent = event.seq;
            }
        this.#show(run);
        return run.status !== 'Finished' || run.active || this.#sent < run.revision;
    }
    #show(run: RunCard): void {
        const text = JSON.stringify(run);
        const quiet = Date.now() - this.#quietSince > SILENCE_MS;
        if (text === this.#shown && !quiet) return;
        this.#shown = text;
        this.#quietSince = Date.now();
        // Also tells a reader that the connection is alive.
        this.send('run', run);
    }
}
export function streamEvents(
    agent: FeatureMapAgentFacade,
    runId: string,
    after: number,
    response: ServerResponse
): void {
    // Refuses an unknown run before the answer has begun.
    agent.detail(runId);
    response.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
    });
    const send = writer(response);
    const subscription = new Subscription(agent, runId, after, send);
    const tick = () => {
        // A reader that cannot keep up gets the rest later. Nothing is dropped.
        if (response.writableNeedDrain) return;
        try {
            if (subscription.advance()) return;
            send('end', {});
        } catch {
            // The reader reconnects and learns the reason from the first answer.
        }
        response.end();
    };
    const timer = setInterval(tick, POLL_MS);
    response.once('close', () => {
        clearInterval(timer);
    });
    tick();
}
