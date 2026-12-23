const secretKey =
    /token|secret|session|auth|jwt|passw|credential|signature|ticket|otp|api.?key|^(?:key|sig|code|access|sid)$/iu;
const loopback = /^(?:localhost|.+\.localhost|127\..+|\[::1\])$/u;
const reading = new Set(['GET', 'HEAD', 'OPTIONS']);

/** The service under test. `local` when it runs on this computer. */
export interface Home {
    readonly origin: string;
    readonly local: boolean;
}
export function homeOf(entry: string): Home {
    const { origin, hostname } = new URL(entry);
    return { origin, local: loopback.test(hostname) };
}
export function owns({ origin }: Home, address: string): boolean {
    return URL.canParse(address) && new URL(address).origin === origin;
}
/** The service itself or, when it runs on this computer, any other server on it. */
export function serves(home: Home, url: URL): boolean {
    const own = url.origin.replace(/^ws/u, 'http') === home.origin;
    return own || (home.local && loopback.test(url.hostname));
}
/** Other hosts may be read, for fonts and pictures. Nothing there may be changed by a test. */
export function permitted(home: Home, method: string, url: URL): boolean {
    return serves(home, url) || reading.has(method.toUpperCase());
}

function opaque(value: string): boolean {
    return /^[\w.~+/=-]{20,}$/u.test(value) && /\d/u.test(value) && /[a-z]/iu.test(value);
}
function spellings(value: string): readonly string[] {
    return [value, encodeURIComponent(value)];
}
function secretsIn(query: string): readonly string[] {
    return [...new URLSearchParams(query)]
        .filter(([key, value]) => (secretKey.test(key) && value.length >= 6) || opaque(value))
        .flatMap(([, value]) => spellings(value));
}
/** Values in the entry that let a person in. They must not reach any result. */
export function tokensOf(entry: string): readonly string[] {
    const { search, hash, password } = new URL(entry);
    const fragment = hash.slice(1);
    const bare = /^[^/!=&?]{8,}$/u.test(fragment) && (/\d/u.test(fragment) || opaque(fragment));
    const query = fragment.includes('?') ? fragment.slice(fragment.indexOf('?')) : fragment;
    return [
        ...secretsIn(search),
        ...secretsIn(query),
        ...(bare ? spellings(fragment) : []),
        ...(password === '' ? [] : [password, decoded(password)]),
    ];
}

function decoded(text: string): string {
    try {
        return decodeURIComponent(text);
    } catch {
        return text;
    }
}
interface Place {
    readonly path: string;
    readonly query: string;
}
function split(text: string): Place {
    const at = text.indexOf('?');
    return at === -1
        ? { path: text, query: '' }
        : { path: text.slice(0, at), query: text.slice(at) };
}
function publicQuery(query: string, tokens: readonly string[]): string {
    const secret =
        [...new URLSearchParams(query).keys()].some((key) => secretKey.test(key)) ||
        tokens.some((token) => query.includes(token));
    return secret ? '' : query;
}
function publicHash(hash: string, tokens: readonly string[]): string {
    if (tokens.some((token) => hash.includes(token)) && !hash.startsWith('#/')) return '';
    // `#token=...` has the form of a query.
    if (/^#[^/?]*=/u.test(hash)) return publicQuery(hash.slice(1), tokens) === '' ? '' : hash;
    const { path, query } = split(hash);
    return path + publicQuery(query, tokens);
}
/** Path, query and hash of a page, without whatever could let another person in. */
export function publicPath(address: string, tokens: readonly string[] = []): string {
    if (!URL.canParse(address)) return '/';
    const { pathname, search, hash } = new URL(address);
    return pathname + publicQuery(search, tokens) + publicHash(hash, tokens);
}

function plain(path: string): string {
    return decoded(path).normalize('NFC').replace(/\/+$/u, '');
}
function samePath(left: string, right: string): boolean {
    return plain(left) === plain(right);
}
function hasQuery(actual: string, wanted: string): boolean {
    const present = new URLSearchParams(actual);
    return [...new URLSearchParams(wanted)].every(([key, value]) => present.has(key, value));
}
/** Compares screens. The query and a final slash count only as far as `wanted` names them. */
export function showsAddress(address: string, wanted: string, origin: string): boolean {
    if (!URL.canParse(address) || !URL.canParse(wanted, origin)) return false;
    const actual = new URL(publicPath(address), origin);
    const expected = new URL(wanted, origin);
    const [shown, sought] = [split(actual.hash.slice(1)), split(expected.hash.slice(1))];
    return (
        samePath(actual.pathname, expected.pathname) &&
        samePath(shown.path, sought.path) &&
        hasQuery(actual.search, expected.search) &&
        hasQuery(shown.query, sought.query)
    );
}

const uuid = /[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/giu;
/**
 * Path of a request without the identifiers of single entries, so that the same failure reads the
 * same in every visit. Versions such as `v1` stay.
 */
export function routeOf({ pathname }: URL, hide: (text: string) => string): string {
    return pathname
        .split('/')
        .map((part) => {
            const shown = hide(decoded(part)).replaceAll(uuid, ':id');
            if (/^\d+$/u.test(shown) || /^(?=.*\d)(?=.*[a-z])\w{16,}$/iu.test(shown)) return ':id';
            return shown.replaceAll(/(?<=[-_])\d+(?![a-z\d])|\d{3,}/giu, ':id');
        })
        .join('/');
}
