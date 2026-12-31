import type { Request } from 'playwright';
import { owns, type Home } from './addresses.js';

const permit = /^(?:authorization|x-.*(?:token|auth|session|csrf|xsrf|key).*)$/iu;

/** What the page itself sends to prove who it is. It never leaves the adapter. */
export class Permits {
    readonly #headers = new Map<string, string>();
    constructor(private readonly home: Home) {}
    learn(request: Request): void {
        if (!owns(this.home, request.url())) return;
        for (const [name, value] of Object.entries(request.headers()))
            if (permit.test(name)) this.#headers.set(name, value);
    }
    get headers(): Record<string, string> {
        return Object.fromEntries(this.#headers);
    }
}
