import type { FactOf } from '@ade/contracts';

/** The path that a router sees. Services with addresses such as `/#/plans` keep it in the hash. */
export function pageOf(address: string): string {
    const hash = address.indexOf('#/');
    const path = hash === -1 ? address.replace(/[#?].*$/su, '') : address.slice(hash + 1);
    return tidy(path);
}
export function pageOfUrl(url: string): string | undefined {
    if (!URL.canParse(url)) return undefined;
    const { pathname, hash } = new URL(url);
    return pageOf(pathname + hash);
}
function tidy(path: string): string {
    const plain = path.replace(/[?].*$/su, '').replace(/\/+$/u, '');
    return plain === '' ? '/' : plain;
}
function segments(path: string): readonly string[] {
    return tidy(path)
        .split('/')
        .filter((part) => part !== '');
}
function open(segment: string): boolean {
    return segment.startsWith(':') || segment.includes('{}');
}
// Addresses of records are observed as `:id`, and private parts of an address as `_`.
function unknown(segment: string): boolean {
    return segment.startsWith(':') || segment === '_' || segment === '{}';
}
function agrees(pattern: string, segment: string): boolean {
    if (open(pattern)) return true;
    return unknown(segment) ? segment === '_' : pattern === segment;
}
/** Whether an observed address can come from an address in the code. */
export function fits(pattern: string, page: string): boolean {
    const [wanted, seen] = [segments(pattern), segments(page)];
    if (wanted.at(-1) === '*')
        return wanted.slice(0, -1).every((part, index) => agrees(part, seen[index] ?? '\n'));
    return (
        wanted.length === seen.length &&
        wanted.every((part, index) => agrees(part, seen[index] ?? '\n'))
    );
}
function precision(pattern: string): number {
    const parts = segments(pattern);
    const written = parts.filter((part) => !open(part) && part !== '*').length;
    // A page that takes every address is asked last, even for the first page.
    return written * 2 + (parts.at(-1) === '*' ? parts.length - 1.5 : parts.length);
}

/** Tells which route of a project answers an address. A literal one wins over a parameter. */
export class Router {
    readonly #routes: readonly FactOf<'route'>[];
    constructor(routes: readonly FactOf<'route'>[]) {
        this.#routes = routes.toSorted((a, b) => precision(b.path) - precision(a.path));
    }
    route(page: string): FactOf<'route'> | undefined {
        return this.#routes.find(({ path }) => fits(path, page));
    }
    /** Whether one of the addresses in the code stands for the page. */
    covers(paths: readonly string[], page: string): boolean {
        const route = this.route(page);
        return route ? paths.includes(route.path) : paths.some((path) => fits(path, page));
    }
    /** Whether two addresses lead to the same place. */
    same(pattern: string, page: string): boolean {
        if (fits(pattern, page)) return true;
        const route = this.route(page);
        return route !== undefined && route === this.route(pattern);
    }
}
