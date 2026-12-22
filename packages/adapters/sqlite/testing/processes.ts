import { fork, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';

/** Starts a separate process that opens the store and resolves when it is ready. */
export async function contender(
    root: string,
    ownerId: string,
    mode = 'race'
): Promise<ChildProcess> {
    const child = fork(path.join(import.meta.dirname, 'contender.ts'), [root, ownerId, mode], {
        cwd: import.meta.dirname,
        execArgv: ['--import', 'tsx'],
    });
    const ready = once(child, 'message');
    const failed = once(child, 'exit').then(() => {
        throw new Error('Contender stopped early');
    });
    await Promise.race([ready, failed]);
    return child;
}
