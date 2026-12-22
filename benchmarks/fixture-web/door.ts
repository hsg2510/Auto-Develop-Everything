import { randomBytes, randomInt, randomUUID } from 'node:crypto';

export type Role = 'member' | 'staff';
export type AccountKey = Role | 'mfa';
export interface Account {
    readonly key: AccountKey;
    readonly role: Role;
    readonly id: string;
    readonly secret: string;
}
export interface Accounts {
    readonly member: Account;
    readonly staff: Account;
    /** A member whose login also asks for a one-time code. */
    readonly mfa: Account & { readonly code: string };
}
export type Cookies = ReadonlyMap<string, string>;
export const roleNames: Readonly<Record<Role, string>> = { member: '회원', staff: '직원' };

const cookies = { session: 'portal', challenge: 'portal_step', device: 'portal_device' } as const;
// A device request whose page was closed can no longer be approved.
const DEVICE_WINDOW_MS = 5000;

interface DeviceRequest {
    readonly order: number;
    seen: number;
    account?: Account;
}
function issue(key: AccountKey, role: Role): Account {
    return {
        key,
        role,
        id: key + '-' + randomBytes(4).toString('hex'),
        secret: randomBytes(12).toString('base64url'),
    };
}
function cookie(name: string, value: string, path = '/'): string {
    return `${name}=${value}; Path=${path}; HttpOnly; SameSite=Lax`;
}
export function readCookies(header: string | undefined): Cookies {
    const pairs = (header ?? '').split(';').map((part) => {
        const [name = '', ...value] = part.trim().split('=');
        return [name, value.join('=')] as const;
    });
    return new Map(pairs);
}

/** Keeps logins on the server. A cookie carries only a random reference. */
export class Door {
    readonly accounts: Accounts;
    readonly #sessions = new Map<string, Account>();
    readonly #challenges = new Map<string, Account>();
    readonly #devices = new Map<string, DeviceRequest>();
    #order = 0;

    constructor() {
        const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
        this.accounts = {
            member: issue('member', 'member'),
            staff: issue('staff', 'staff'),
            mfa: { ...issue('mfa', 'member'), code },
        };
    }

    visitor(jar: Cookies): Account | undefined {
        return this.#sessions.get(jar.get(cookies.session) ?? '');
    }

    authenticate(id: string, secret: string): Account | undefined {
        const { member, staff, mfa } = this.accounts;
        return [member, staff, mfa].find(
            (account) => account.id === id && account.secret === secret
        );
    }

    enter(account: Account): string {
        const reference = randomUUID();
        this.#sessions.set(reference, account);
        return cookie(cookies.session, reference);
    }

    /** Remembers that the password was right. It does not sign anyone in. */
    challenge(account: Account): string {
        const reference = randomUUID();
        this.#challenges.set(reference, account);
        return cookie(cookies.challenge, reference, '/login');
    }

    challenged(jar: Cookies): boolean {
        return this.#challenges.has(jar.get(cookies.challenge) ?? '');
    }

    confirm(jar: Cookies, code: string): Account | undefined {
        const reference = jar.get(cookies.challenge) ?? '';
        const account = this.#challenges.get(reference);
        if (!account || code !== this.accounts.mfa.code) return undefined;
        this.#challenges.delete(reference);
        return account;
    }

    requestDevice(now: number): string {
        const reference = randomUUID();
        this.#devices.set(reference, { order: ++this.#order, seen: now });
        return cookie(cookies.device, reference, '/session/device');
    }

    pollDevice(jar: Cookies, now: number): Account | undefined {
        const reference = jar.get(cookies.device) ?? '';
        const request = this.#devices.get(reference);
        if (!request) return undefined;
        request.seen = now;
        if (request.account) this.#devices.delete(reference);
        return request.account;
    }

    /** The person approves the newest login page that is still open. */
    approveDevice(role: Role, now: number): boolean {
        const waiting = [...this.#devices.values()].filter(
            (request) => !request.account && now - request.seen <= DEVICE_WINDOW_MS
        );
        const [newest] = waiting.toSorted((a, b) => b.order - a.order);
        if (!newest) return false;
        newest.account = this.accounts[role];
        return true;
    }

    leave(jar: Cookies): string {
        this.#sessions.delete(jar.get(cookies.session) ?? '');
        return cookie(cookies.session, '') + '; Max-Age=0';
    }

    expireAll(): number {
        const count = this.#sessions.size;
        this.#sessions.clear();
        return count;
    }
}
