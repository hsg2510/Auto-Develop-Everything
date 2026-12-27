import { MAX_BYTES } from '@ade/model-cli';
import { z } from 'zod';

const progress = z.object({
    type: z.string(),
    message: z.string().optional(),
    item: z
        .object({ type: z.enum(['agent_message', 'reasoning']), text: z.string().optional() })
        .optional(),
});

/** Takes the final answer out of the event stream of the CLI. */
export function finalAnswer(stdout: string): unknown {
    let answer: string | undefined;
    let completed = false;
    for (const line of stdout.trim().split('\n')) {
        const { type, item, message: notice = '' } = progress.parse(JSON.parse(line));
        // The CLI reports each reconnect as an error although the turn goes on.
        const reconnecting = type === 'error' && /^Reconnecting\.{3} \d+\/\d+/u.test(notice);
        if (completed || type === 'turn.failed' || (type === 'error' && !reconnecting))
            throw new Error('Bad Codex event');
        if (type === 'item.completed' && item?.type === 'agent_message') answer = item.text;
        if (type === 'turn.completed') completed = true;
    }
    if (!completed || answer === undefined || Buffer.byteLength(answer) > MAX_BYTES)
        throw new Error('Bad Codex event');
    return JSON.parse(answer);
}
