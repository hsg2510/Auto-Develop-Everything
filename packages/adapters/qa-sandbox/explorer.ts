import {
    breachSchema,
    browserQaCardSchema,
    checkCallSchema,
    exploreActionsSchema,
    screenStateSchema,
    type Breach,
    type BrowserQaCard,
    type ExploreAction,
    type BrowserQaScene,
    type ScreenState,
    type BrowserQaTransition,
} from '@ade/contracts';
import type { CheckAnswer, CheckHands, ExplorerHostPort } from '@ade/ports';
import { z } from 'zod';
import type { Order } from './guest.js';
import { inSandbox, type Respond } from './session.js';

const FILE = 'index.mjs';
const OBSERVE = 30_000;
const THINK = 10_000;
const breachesSchema = z.array(breachSchema).max(100).readonly();
const nobody: Respond = () => Promise.reject(new Error('not available here'));

function checked<T>(answer: CheckAnswer<unknown>, schema: z.ZodType<T>): CheckAnswer<T> {
    if (answer.status === 'failed') return answer;
    const parsed = schema.safeParse(answer.value);
    if (parsed.success) return { status: 'done', value: parsed.data };
    const [first] = parsed.error.issues;
    const where = first?.path.join('.') ?? '';
    const reason = `형식이 맞지 않습니다: ${where === '' ? '전체' : where} (${first?.message ?? ''})`;
    return { status: 'failed', reason };
}

/** Runs `.ade/browser-qa/index.mjs` without any right but to read through `CheckHands`. */
export class SandboxedExplorer implements ExplorerHostPort {
    /** `able` rejects where the computer has no sandbox. */
    constructor(private readonly able: () => Promise<void>) {}
    ready(): Promise<void> {
        return this.able();
    }
    async describe(folder: string): Promise<CheckAnswer<BrowserQaCard>> {
        return checked(await this.#think(folder, 'browser-card'), browserQaCardSchema);
    }
    async observe(
        folder: string,
        hands: CheckHands,
        signal: AbortSignal
    ): Promise<CheckAnswer<ScreenState>> {
        const respond: Respond = async (call) => {
            const parsed = checkCallSchema.safeParse(call);
            if (!parsed.success) throw new Error('요청의 형식이 맞지 않습니다.');
            return hands.use(parsed.data);
        };
        const order = { mode: 'observe', file: FILE } as const;
        const answer = await inSandbox({ folder, order, signal, limitMs: OBSERVE, respond });
        return checked(answer, screenStateSchema);
    }
    async actions(
        folder: string,
        scene: BrowserQaScene
    ): Promise<CheckAnswer<readonly ExploreAction[]>> {
        return checked(await this.#think(folder, 'actions', scene), exploreActionsSchema);
    }
    async judge(
        folder: string,
        seen: BrowserQaTransition
    ): Promise<CheckAnswer<readonly Breach[]>> {
        return checked(await this.#think(folder, 'judge', seen), breachesSchema);
    }

    #think(folder: string, mode: Order['mode'], seen?: unknown): Promise<CheckAnswer<unknown>> {
        const order = { mode, file: FILE, ...(seen === undefined ? {} : { seen }) };
        return inSandbox({ folder, order, limitMs: THINK, respond: nobody });
    }
}
