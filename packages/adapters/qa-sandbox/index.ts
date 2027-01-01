import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
    checkCallSchema,
    checkCardSchema,
    violationSchema,
    type CheckCard,
    type CheckProblem,
    type Json,
    type Violation,
} from '@ade/contracts';
import type { CheckAnswer, CheckHands, CheckHostPort } from '@ade/ports';
import { z } from 'zod';
import { confinable } from './launch.js';
import { inSandbox, type Respond } from './session.js';

export { SandboxedExplorer } from './explorer.js';

export interface SandboxLimits {
    readonly observeMs: number;
    readonly judgeMs: number;
}
const usual: SandboxLimits = { observeMs: 180_000, judgeMs: 10_000 };
const violationsSchema = z.array(violationSchema).max(200);
const nobody: Respond = () => Promise.reject(new Error('not available here'));

function issue(error: z.ZodError): string {
    const [first] = error.issues;
    const where = first?.path.join('.') ?? '';
    return `형식이 맞지 않습니다: ${where === '' ? '전체' : where} (${first?.message ?? ''})`;
}
function fileOf(check: string): string {
    return `checks/${check}.mjs`;
}

/** Runs generated checks without any right but to ask `CheckHands`. */
export class SandboxedChecks implements CheckHostPort {
    readonly #limits: SandboxLimits;
    constructor(limits: Partial<SandboxLimits> = {}) {
        this.#limits = { ...usual, ...limits };
    }
    async ready(): Promise<void> {
        // Linux may have the program and still refuse what it needs.
        const able = confinable() && (process.platform !== 'linux' || (await this.#answers()));
        if (!able) throw new Error('sandbox-unavailable');
    }
    async describe(folder: string): ReturnType<CheckHostPort['describe']> {
        const names = await readdir(path.join(folder, 'checks')).catch(() => []);
        const checks = names.filter((name) => name.endsWith('.mjs')).toSorted();
        const cards: CheckCard[] = [];
        const problems: CheckProblem[] = [];
        for (const name of checks) {
            const card = await this.#card(folder, name.slice(0, -'.mjs'.length));
            if ('message' in card) problems.push(card);
            else cards.push(card);
        }
        return { cards, problems };
    }
    async observe(
        folder: string,
        check: string,
        hands: CheckHands,
        signal: AbortSignal
    ): Promise<CheckAnswer<Json>> {
        const respond: Respond = (call) => {
            const parsed = checkCallSchema.safeParse(call);
            if (!parsed.success) throw new Error(issue(parsed.error));
            return hands.use(parsed.data);
        };
        const order = { mode: 'observe', file: fileOf(check) } as const;
        const limitMs = this.#limits.observeMs;
        return inSandbox({
            folder,
            order,
            signal,
            limitMs,
            respond: async (call) => respond(call),
        });
    }
    async judge(
        folder: string,
        check: string,
        seen: Json
    ): Promise<CheckAnswer<readonly Violation[]>> {
        const order = { mode: 'judge', file: fileOf(check), seen } as const;
        const limitMs = this.#limits.judgeMs;
        const answer = await inSandbox({ folder, order, limitMs, respond: nobody });
        if (answer.status === 'failed') return answer;
        const parsed = violationsSchema.safeParse(answer.value);
        return parsed.success
            ? { status: 'done', value: parsed.data }
            : { status: 'failed', reason: issue(parsed.error) };
    }

    /** Runs a check of our own that does nothing, the way every other check is run. */
    async #answers(): Promise<boolean> {
        const folder = await mkdtemp(path.join(tmpdir(), 'ade-sandbox-'));
        try {
            await writeFile(
                path.join(folder, 'empty.mjs'),
                'export default { observe() {}, judge() {} };'
            );
            const order = { mode: 'describe', file: 'empty.mjs' } as const;
            const limitMs = this.#limits.judgeMs;
            const answer = await inSandbox({ folder, order, limitMs, respond: nobody });
            return answer.status === 'done';
        } finally {
            await rm(folder, { recursive: true, force: true });
        }
    }
    async #card(folder: string, check: string): Promise<CheckCard | CheckProblem> {
        const order = { mode: 'describe', file: fileOf(check) } as const;
        const limitMs = this.#limits.judgeMs;
        const answer = await inSandbox({ folder, order, limitMs, respond: nobody });
        if (answer.status === 'failed') return { check, message: answer.reason };
        const parsed = checkCardSchema.safeParse(answer.value);
        if (!parsed.success) return { check, message: issue(parsed.error) };
        return parsed.data.id === check
            ? parsed.data
            : { check, message: `id는 파일 이름과 같아야 합니다: ${parsed.data.id}` };
    }
}
