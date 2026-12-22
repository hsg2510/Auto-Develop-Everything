import path from 'node:path';
import { z } from 'zod';
import type { LoginAssistPort, LoginWindow } from '@ade/ports';
import { run } from './process.js';

const readinessSchema = z.object({ ok: z.literal(true), ready: z.literal(true) });
const resultSchema = z.object({
    ok: z.boolean(),
    submitted: z.boolean().optional(),
    answer: z.string().optional(),
});
type Answer = Awaited<ReturnType<LoginAssistPort['assist']>>;

export interface SkydiveOptions {
    /** Absolute path of an installed command. It is never searched for or downloaded. */
    readonly executable: string;
    /** How long to wait for the window to come to the front. */
    readonly timeoutMs?: number;
}

/** Names the window and forbids everything except bringing it to the front. */
export function instructions({ title, origin, purpose }: LoginWindow): string {
    return [
        `Find the browser window whose title starts with "${title}" and bring it to the front.`,
        `It shows ${origin}. ${purpose}`,
        'Do nothing else. Do not click, type, paste, scroll or read anything inside the window.',
        'Do not sign in. Never enter an account name, a password or a verification code.',
        'Do not approve a device, a permission or any consent. The user does all of this.',
        'If the window is missing, or more than one matches, change nothing.',
        'Answer with exactly one word: FRONT when it is in front, otherwise MISSING.',
    ].join('\n');
}
function parsed<T>(schema: z.ZodType<T>, output: string | undefined): T | undefined {
    try {
        return schema.safeParse(JSON.parse(output ?? '')).data;
    } catch {
        return undefined;
    }
}

/**
 * Uses the unofficial `skydive-mac-cli` to bring the login window to the front. Its output is
 * reduced to a status, because it may repeat what is on the desktop.
 */
export class SkydiveLoginAdapter implements LoginAssistPort {
    readonly name = 'skydive';
    readonly #executable: string;
    readonly #timeoutMs: number;
    // A submitted task may still be running, so the same window is never requested again.
    readonly #asked = new Set<string>();

    constructor({ executable, timeoutMs = 45_000 }: SkydiveOptions) {
        if (!path.isAbsolute(executable)) throw new Error('Skydive needs an absolute path');
        this.#executable = executable;
        this.#timeoutMs = timeoutMs;
    }

    async available(signal: AbortSignal): Promise<boolean> {
        const probe = {
            executable: this.#executable,
            args: ['--check', '--json'],
            timeoutMs: Math.min(this.#timeoutMs, 10_000),
        };
        return parsed(readinessSchema, await run(probe, signal)) !== undefined;
    }

    async assist(window: LoginWindow, signal: AbortSignal): Promise<Answer> {
        if (signal.aborted || this.#asked.has(window.title)) return 'declined';
        this.#asked.add(window.title);
        const seconds = Math.max(1, Math.floor(this.#timeoutMs / 1000));
        const task = {
            executable: this.#executable,
            args: ['--json', '--timeout', String(seconds), '-'],
            // The command reports its own timeout first.
            timeoutMs: this.#timeoutMs + 5000,
            input: instructions(window),
        };
        const result = parsed(resultSchema, await run(task, signal));
        if (!result) return 'failed';
        if (result.ok) return result.answer?.trim() === 'FRONT' ? 'returned' : 'declined';
        return result.submitted === false ? 'declined' : 'failed';
    }
}
