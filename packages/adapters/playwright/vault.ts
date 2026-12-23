import { createHash, randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { BrowserContext } from 'playwright';
import type { LoginPlan, Scope } from '@ade/contracts';
import type { SessionRef } from '@ade/ports';

const stateSchema = z.object({
    cookies: z.array(
        z.object({
            name: z.string(),
            value: z.string(),
            domain: z.string(),
            path: z.string(),
            expires: z.number(),
            httpOnly: z.boolean(),
            secure: z.boolean(),
            sameSite: z.enum(['Strict', 'Lax', 'None']),
        })
    ),
    origins: z.array(
        z.object({
            origin: z.string(),
            localStorage: z.array(z.object({ name: z.string(), value: z.string() })),
            indexedDB: z.unknown().optional(),
        })
    ),
});
/** Cookies and storage of one signed-in context. It never leaves this package. */
export type StoredState = z.infer<typeof stateSchema>;
const ownerSchema = z.object({
    serviceId: z.string(),
    environment: z.string(),
    origin: z.string(),
    account: z.string(),
    role: z.string(),
});
type Owner = z.infer<typeof ownerSchema>;
const fileSchema = z.object({ version: z.literal(1), owner: ownerSchema, state: stateSchema });

/** What the service itself stored. A login provider's own session never leaves the window. */
export async function captureState(context: BrowserContext, origin: string): Promise<StoredState> {
    // Some IndexedDB values cannot be serialized. Cookies and local storage still can.
    const raw = await context.storageState({ indexedDB: true }).catch(() => context.storageState());
    const { cookies, origins } = stateSchema.parse(raw);
    const { hostname } = new URL(origin);
    return {
        cookies: cookies.filter(({ domain }) => {
            const owner = domain.replace(/^\./u, '');
            return hostname === owner || hostname.endsWith('.' + owner);
        }),
        origins: origins.filter((item) => item.origin === origin),
    };
}
/** Known only when every HTTP-only cookie carries its own expiry. */
export function expiryOf({ cookies }: StoredState): number | null {
    const candidates = cookies.filter((cookie) => cookie.httpOnly);
    if (candidates.length === 0 || candidates.some((cookie) => cookie.expires <= 0)) return null;
    return Math.floor(Math.min(...candidates.map((cookie) => cookie.expires)) * 1000);
}

export class SessionVault {
    readonly #folder: string;

    constructor(root: string) {
        this.#folder = path.resolve(root, 'sessions');
    }

    idFor(scope: Scope, login: LoginPlan): string {
        const key = [scope.serviceId, scope.environment, login.account, login.role];
        const hash = createHash('sha256').update(JSON.stringify(key)).digest('hex');
        return 'sn-' + hash.slice(0, 32);
    }

    async save(scope: Scope, login: LoginPlan, state: StoredState): Promise<string> {
        const { serviceId, environment, origin } = scope;
        const { account, role } = login;
        const id = this.idFor(scope, login);
        const owner: Owner = { serviceId, environment, origin, account, role };
        await mkdir(this.#folder, { recursive: true, mode: 0o700 });
        const info = await lstat(this.#folder);
        if (!info.isDirectory()) throw new Error('Unsafe session folder');
        await chmod(this.#folder, 0o700);
        const target = this.#file(id);
        const temp = `${target}.${randomUUID()}.tmp`;
        try {
            const content = JSON.stringify({ version: 1, owner, state });
            await writeFile(temp, content, { flag: 'wx', mode: 0o600 });
            await rename(temp, target);
        } finally {
            await rm(temp, { force: true });
        }
        return id;
    }

    /** Undefined when nothing usable is stored for exactly this service, origin and role. */
    async load(ref: SessionRef, scope: Scope): Promise<StoredState | undefined> {
        try {
            const file = this.#file(ref.id);
            const info = await lstat(file);
            // A file that others could read is no longer a secret.
            if (!info.isFile() || (info.mode & 0o077) !== 0) {
                await this.remove(ref.id);
                return;
            }
            const raw: unknown = JSON.parse(await readFile(file, 'utf8'));
            const { owner, state } = fileSchema.parse(raw);
            const matches =
                owner.serviceId === scope.serviceId &&
                owner.environment === scope.environment &&
                owner.origin === scope.origin &&
                owner.role === ref.role;
            return matches ? state : undefined;
        } catch {
            return;
        }
    }

    async remove(id: string): Promise<void> {
        await rm(this.#file(id), { force: true });
    }

    #file(id: string): string {
        if (!/^sn-[a-f0-9]{32}$/.test(id)) throw new Error('Invalid session reference');
        return path.join(this.#folder, id + '.json');
    }
}
