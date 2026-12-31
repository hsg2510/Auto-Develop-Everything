import { MAX_BYTES } from '@ade/model-cli';
import { z } from 'zod';

const progress = z.object({
    type: z.string(),
    message: z.string().optional(),
    item: z
        .object({
            type: z.enum(['agent_message', 'reasoning', 'error']),
            text: z.string().optional(),
            message: z.string().optional(),
        })
        .optional(),
});

/** ADE confines Codex itself and hides bwrap from it. Codex notices that, but starts no commands. */
const harmless = 'Codex could not find bubblewrap on PATH.';

/** Any other error is a reason not to trust the answer. */
function failed({ type, item, message = '' }: z.infer<typeof progress>): boolean {
    if (type === 'turn.failed') return true;
    // The CLI reports each reconnect as an error although the turn goes on.
    if (type === 'error') return !/^Reconnecting\.{3} \d+\/\d+/u.test(message);
    return item?.type === 'error' && !(item.message ?? '').startsWith(harmless);
}
/** Takes the final answer out of the event stream of the CLI. */
export function finalAnswer(stdout: string): unknown {
    let answer: string | undefined;
    let completed = false;
    for (const line of stdout.trim().split('\n')) {
        const event = progress.parse(JSON.parse(line));
        if (completed || failed(event)) throw new Error('Bad Codex event');
        const { type, item } = event;
        if (type === 'item.completed' && item?.type === 'agent_message') answer = item.text;
        if (type === 'turn.completed') completed = true;
    }
    if (!completed || answer === undefined || Buffer.byteLength(answer) > MAX_BYTES)
        throw new Error('Bad Codex event');
    return JSON.parse(answer);
}
