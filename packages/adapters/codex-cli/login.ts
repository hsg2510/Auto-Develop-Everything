import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { LoginRequired } from '@ade/model-cli';

const DAY = 24 * 60 * 60_000;
// Codex renews a token of unknown lifetime after this time.
const RENEWAL = 8 * DAY;
const loginSchema = z.looseObject({
    auth_mode: z.string().nullish(),
    tokens: z.looseObject({ access_token: z.string() }).nullish(),
    last_refresh: z.string().nullish(),
});
type Login = z.infer<typeof loginSchema>;
const claimsSchema = z.object({ exp: z.number() });

function expiryOf(token: string): number | undefined {
    try {
        const claims = Buffer.from(token.split('.')[1] ?? '', 'base64url').toString();
        return claimsSchema.parse(JSON.parse(claims)).exp * 1000;
    } catch {
        return undefined;
    }
}
/** An API key or an access token of a workspace. Codex never renews these. */
function lasting({ auth_mode: mode, tokens: _tokens, last_refresh: _at, ...others }: Login) {
    const given = Object.values(others).some((value) => value !== null && value !== '');
    return given && mode !== 'chatgpt';
}
/** When Codex wants to renew the login. Undefined if it holds no credentials at all. */
function renewalOf(login: Login): number | undefined {
    if (lasting(login)) return Number.POSITIVE_INFINITY;
    if (!login.tokens) return undefined;
    const refreshed = Date.parse(login.last_refresh ?? '');
    return expiryOf(login.tokens.access_token) ?? refreshed + RENEWAL;
}
async function read(file: string): Promise<Login | undefined> {
    try {
        return loginSchema.parse(JSON.parse(await readFile(file, 'utf8')));
    } catch {
        return undefined;
    }
}
/**
 * A login that Codex renews inside the sandbox is lost: the sandbox keeps the new token from the
 * file, and the old one can be used only once. The user therefore signs in before it comes to that.
 */
export async function ensureLogin(file: string, neededUntil: number): Promise<void> {
    const login = await read(file);
    const renewal = login && renewalOf(login);
    // A date that cannot be read compares as false as well.
    if (renewal === undefined || !(renewal > neededUntil))
        throw new LoginRequired('CODEX_LOGIN_REQUIRED');
}
