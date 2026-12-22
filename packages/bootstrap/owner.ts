import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import type { OwnerIdentity } from '@ade/ports';

/** Names this process, so that another one can tell a crash from a slow owner. */
export class ProcessIdentity implements OwnerIdentity {
    readonly id = [hostname(), String(process.pid), randomUUID()].join('|');
    gone(ownerId: string): boolean {
        const [host, pid, token] = ownerId.split('|');
        // Nothing can be said about a process of another machine.
        if (host !== hostname() || token === undefined || !/^\d+$/u.test(pid ?? '')) return false;
        try {
            process.kill(Number(pid), 0);
            return false;
        } catch (error) {
            return error instanceof Error && 'code' in error && error.code === 'ESRCH';
        }
    }
}
