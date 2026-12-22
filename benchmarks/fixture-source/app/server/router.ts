export interface Visitor {
    readonly id: number;
    readonly name: string;
    readonly role: string;
    readonly permissions: readonly string[];
    readonly flags: readonly string[];
}
export interface ApiRequest {
    readonly method: string;
    readonly path: string;
    readonly query: URLSearchParams;
    readonly body: Readonly<Record<string, unknown>>;
    readonly visitor: Visitor;
    readonly params: Readonly<Record<string, string>>;
}
export interface Reply {
    readonly status: number;
    readonly data?: unknown;
}
/** `null`이면 다음 차례로 넘어간다. */
export type Handler = (request: ApiRequest) => Reply | null;

export class HttpError extends Error {
    constructor(
        readonly status: number,
        message: string
    ) {
        super(message);
    }
}
export function ok(data: unknown): Reply {
    return { status: 200, data };
}
export const done: Reply = { status: 204 };

interface Layer {
    readonly method: string | null;
    readonly path: string;
    readonly handlers: readonly (Handler | Router)[];
}
function segments(path: string): readonly string[] {
    return path.split('/').filter((part) => part !== '');
}

/** express의 라우터처럼 쓴다. 앞에 건 것부터 차례로 물어본다. */
export class Router {
    readonly #layers: Layer[] = [];

    get(path: string, ...handlers: readonly Handler[]): void {
        this.#layers.push({ method: 'GET', path, handlers });
    }
    post(path: string, ...handlers: readonly Handler[]): void {
        this.#layers.push({ method: 'POST', path, handlers });
    }
    put(path: string, ...handlers: readonly Handler[]): void {
        this.#layers.push({ method: 'PUT', path, handlers });
    }
    patch(path: string, ...handlers: readonly Handler[]): void {
        this.#layers.push({ method: 'PATCH', path, handlers });
    }
    delete(path: string, ...handlers: readonly Handler[]): void {
        this.#layers.push({ method: 'DELETE', path, handlers });
    }
    use(path: string, ...handlers: readonly (Handler | Router)[]): void {
        this.#layers.push({ method: null, path, handlers });
    }
    handle(request: ApiRequest): Reply | null {
        for (const { method, path, handlers } of this.#layers) {
            if (method !== null && method !== request.method) continue;
            const inner = this.#enter(request, path, method !== null);
            if (!inner) continue;
            for (const handler of handlers) {
                const reply = handler instanceof Router ? handler.handle(inner) : handler(inner);
                if (reply) return reply;
            }
        }
        return null;
    }
    #enter(request: ApiRequest, path: string, whole: boolean): ApiRequest | undefined {
        const parts = segments(request.path);
        const pattern = segments(path);
        if (whole ? parts.length !== pattern.length : parts.length < pattern.length) return;
        const params = { ...request.params };
        for (const [index, name] of pattern.entries()) {
            const part = parts[index] ?? '';
            if (name.startsWith(':')) params[name.slice(1)] = part;
            else if (name !== part) return undefined;
        }
        return { ...request, params, path: '/' + parts.slice(pattern.length).join('/') };
    }
}
