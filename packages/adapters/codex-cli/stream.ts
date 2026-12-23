import { z } from 'zod';

/** Largest prompt that is sent and largest answer that is accepted. */
export const MAX_BYTES = 64 * 1024;

const progress = z.object({
    type: z.string(),
    message: z.string().optional(),
    item: z
        .object({ type: z.enum(['agent_message', 'reasoning']), text: z.string().optional() })
        .optional(),
});

function message(stdout: string): string {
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
    return answer;
}

/**
 * Takes the final answer out of the event stream of the CLI. The error is always the same
 * bare code, because the reason would quote what the model wrote.
 */
export function readAnswer<T>(stdout: string, convert: (answer: unknown) => T): T {
    try {
        return convert(JSON.parse(message(stdout)));
    } catch {
        throw new Error('CODEX_MALFORMED_RESPONSE');
    }
}
