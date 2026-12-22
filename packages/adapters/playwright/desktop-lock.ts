import { randomUUID } from 'node:crypto';
import { link, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';

const holderSchema = z.object({ pid: z.int().positive(), token: z.string(), until: z.number() });
type Holder = z.infer<typeof holderSchema>;
export type Release = () => Promise<void>;
export const desktopLockFile = path.join(tmpdir(), 'ade-login-window.lock');

function alive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        // Another user's process exists although it may not be signalled.
        return error instanceof Error && 'code' in error && error.code === 'EPERM';
    }
}
async function holderOf(file: string): Promise<Holder | undefined> {
    try {
        return holderSchema.parse(JSON.parse(await readFile(file, 'utf8')));
    } catch {
        return undefined;
    }
}
async function claim(file: string, holder: Holder): Promise<boolean> {
    const temp = `${file}.${holder.token}`;
    try {
        await writeFile(temp, JSON.stringify(holder), { flag: 'wx', mode: 0o600 });
        // Linking publishes the complete content, or fails when somebody holds the lock.
        await link(temp, file);
        return true;
    } catch {
        return false;
    } finally {
        await rm(temp, { force: true });
    }
}
async function evict(file: string, stale: Holder | undefined): Promise<void> {
    const aside = `${file}.${randomUUID()}.stale`;
    try {
        await rename(file, aside);
        const taken = await holderOf(aside);
        // Somebody replaced the stale lock in between: hand theirs back.
        if (taken?.token !== stale?.token) await link(aside, file);
    } catch {
        // The file is already gone or claimed again.
    } finally {
        await rm(aside, { force: true });
    }
}

/** One attended window per desktop. Undefined while another one is open. */
export async function lockDesktop(file: string, holdMs: number): Promise<Release | undefined> {
    const holder = { pid: process.pid, token: randomUUID(), until: Date.now() + holdMs };
    for (let attempt = 0; attempt < 3; attempt++) {
        if (await claim(file, holder)) {
            return async () => {
                const current = await holderOf(file);
                if (current?.token === holder.token) await rm(file, { force: true });
            };
        }
        const other = await holderOf(file);
        // A window never outlives its deadline, so a reused process ID cannot block forever.
        if (other && alive(other.pid) && Date.now() < other.until) return undefined;
        await evict(file, other);
    }
    return undefined;
}
