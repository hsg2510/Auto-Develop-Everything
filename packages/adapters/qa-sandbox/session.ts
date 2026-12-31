import { spawn, type ChildProcess } from 'node:child_process';
import type { CheckAnswer } from '@ade/ports';
import { z } from 'zod';
import type { Order } from './guest.js';
import { confined } from './launch.js';

const MOST = 4 * 1024 * 1024;
const messageSchema = z.union([
    z.strictObject({ ask: z.int().positive(), call: z.unknown() }),
    z.strictObject({ done: z.json() }),
    z.strictObject({ failed: z.string() }),
]);
type Message = z.infer<typeof messageSchema>;
export type Respond = (call: unknown) => Promise<unknown>;
export interface Work {
    readonly folder: string;
    readonly order: Order;
    readonly respond: Respond;
    readonly limitMs: number;
    readonly signal?: AbortSignal | undefined;
}
type Ended = CheckAnswer<z.infer<ReturnType<typeof z.json>>>;

function failed(reason: string): Ended {
    return { status: 'failed', reason: reason.slice(0, 1000) };
}

/** One process for one function. Whatever it does, the promise settles and the process ends. */
class Session {
    #rest = '';
    #end: (result: Ended) => void = () => null;
    constructor(
        private readonly child: ChildProcess,
        private readonly work: Work
    ) {}
    async run(): Promise<Ended> {
        const { child, work } = this;
        const ended = new Promise<Ended>((resolve) => {
            this.#end = resolve;
        });
        const stop = (reason: string) => () => {
            this.#end(failed(reason));
        };
        const timer = setTimeout(stop('time limit'), work.limitMs);
        const cancel = stop('cancelled');
        work.signal?.addEventListener('abort', cancel, { once: true });
        if (work.signal?.aborted === true) cancel();
        child.on('error', stop('sandbox-unavailable'));
        child.on('close', stop('process ended'));
        // The process may end before it has read everything.
        child.stdin?.on('error', () => null);
        child.stdout?.setEncoding('utf8').on('data', (chunk) => {
            this.#receive(String(chunk));
        });
        this.#send({ order: work.order });
        try {
            return await ended;
        } finally {
            clearTimeout(timer);
            work.signal?.removeEventListener('abort', cancel);
            child.kill('SIGKILL');
        }
    }
    #send(message: object): void {
        this.child.stdin?.write(JSON.stringify(message) + '\n');
    }
    #receive(chunk: string): void {
        const lines = (this.#rest + chunk).split('\n');
        this.#rest = lines.pop() ?? '';
        if (this.#rest.length > MOST) this.#end(failed('answer too large'));
        for (const line of lines) this.#take(line);
    }
    #take(line: string): void {
        const message = parsed(line);
        if (!message) this.#end(failed('malformed answer'));
        else if ('ask' in message) void this.#answer(message.ask, message.call);
        else if ('done' in message) this.#end({ status: 'done', value: message.done });
        else this.#end(failed(message.failed));
    }
    async #answer(ask: number, call: unknown): Promise<void> {
        try {
            this.#send({ answer: ask, value: await this.work.respond(call) });
        } catch (error) {
            const reason = error instanceof Error ? error.message : 'failed';
            this.#send({ answer: ask, error: reason });
        }
    }
}
function parsed(line: string): Message | undefined {
    try {
        return messageSchema.parse(JSON.parse(line));
    } catch {
        return undefined;
    }
}

export function inSandbox(work: Work): Promise<Ended> {
    const { cwd, program, args } = confined(work.folder);
    const child = spawn(program, args, { cwd, env: {}, stdio: ['pipe', 'pipe', 'ignore'] });
    return new Session(child, work).run();
}
