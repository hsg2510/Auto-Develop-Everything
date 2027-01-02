/** What the program sends first. `seen` is what an earlier process has observed. */
export interface Order {
    readonly mode: 'describe' | 'browser-card' | 'observe' | 'actions' | 'judge';
    readonly file: string;
    readonly seen?: unknown;
}
type Loose = Readonly<Record<string, unknown>>;
interface Waiting {
    readonly resolve: (value: unknown) => void;
    readonly reject: (error: Error) => void;
}

/**
 * Runs inside the sandbox before any generated code, so it must not refer to anything outside of
 * the class. Nothing here is what protects the computer: the operating system refuses files,
 * network and programs. It keeps honest mistakes from getting that far.
 */
export class Guest {
    readonly #waiting = new Map<number, Waiting>();
    readonly #stdin = process.stdin;
    readonly #stdout = process.stdout;
    #asked = 0;
    #rest = '';

    constructor(
        private readonly root: string,
        private readonly load: (url: string) => Promise<unknown>
    ) {
        this.#stdin.setEncoding('utf8');
        this.#stdin.on('data', (chunk) => {
            this.#receive(String(chunk));
        });
        this.#confine();
        this.#undress();
    }

    #send(message: object): void {
        this.#stdout.write(JSON.stringify(message) + '\n');
    }
    #receive(chunk: string): void {
        const lines = (this.#rest + chunk).split('\n');
        this.#rest = lines.pop() ?? '';
        for (const line of lines) {
            const message = JSON.parse(line) as Loose;
            if ('order' in message) void this.#follow(message['order'] as Order);
            else this.#settle(message);
        }
    }
    #settle({ answer, value, error }: Loose): void {
        const waiting = this.#waiting.get(Number(answer));
        this.#waiting.delete(Number(answer));
        if (typeof error === 'string') waiting?.reject(new Error(error));
        else waiting?.resolve(value);
    }
    #ask(call: object): Promise<unknown> {
        const ask = ++this.#asked;
        return new Promise((resolve, reject) => {
            this.#waiting.set(ask, { resolve, reject });
            this.#send({ ask, call });
        });
    }
    async #follow(order: Order): Promise<void> {
        try {
            this.#send({ done: (await this.#work(order)) ?? null });
        } catch (error) {
            const text = error instanceof Error ? error.name + ': ' + error.message : 'Error';
            this.#send({ failed: text });
        }
    }
    async #work({ mode, file, seen }: Order): Promise<unknown> {
        const module = (await this.load(this.root + file)) as { readonly default?: Loose };
        const check = module.default;
        if (typeof check !== 'object') throw new Error('default export is missing');
        const { observe, judge, ...card } = check;
        if (typeof observe !== 'function' || typeof judge !== 'function')
            throw new Error('observe and judge must be functions');
        if (mode === 'browser-card') {
            if (typeof card['actions'] !== 'function')
                throw new Error('actions must be a function');
            return card;
        }
        if (mode === 'describe') return card;
        if (mode === 'actions') return this.#choose(card['actions'], seen);
        const answer: unknown =
            mode === 'observe'
                ? observe.call(undefined, this.#tools())
                : judge.call(undefined, seen);
        return answer;
    }
    /** Only the browser QA code of a project has this function. */
    #choose(actions: unknown, scene: unknown): unknown {
        if (typeof actions !== 'function') throw new Error('actions must be a function');
        const answer: unknown = actions.call(undefined, scene);
        return answer;
    }
    /** The parameter `qa` of `observe`. */
    #tools(): object {
        const act = (step: object) => this.#ask({ kind: 'act', step });
        const see = (query: object) => this.#ask({ kind: 'see', query }) as Promise<unknown[]>;
        return Object.freeze({
            unique: '{{unique}}',
            account: Object.freeze({ id: '{{account.id}}', secret: '{{account.secret}}' }),
            open: (path: string) => act({ kind: 'open', path }),
            reload: () => act({ kind: 'reload' }),
            back: () => act({ kind: 'back' }),
            click: (target: object) => act({ kind: 'click', target }),
            doubleClick: (target: object) => act({ kind: 'double-click', target }),
            hover: (target: object) => act({ kind: 'hover', target }),
            fill: (target: object, value: string) => act({ kind: 'fill', target, value }),
            select: (target: object, option: string) => act({ kind: 'select', target, option }),
            press: (key: string) => act({ kind: 'press', key }),
            resize: (screen: string) => act({ kind: 'resize', screen }),
            see,
            one: async (query: object) => {
                const found = await see(query);
                if (found.length === 1) return found[0];
                const text = JSON.stringify(query);
                throw new Error(
                    'expected one element but saw ' + String(found.length) + ': ' + text
                );
            },
            data: (path: string) => this.#ask({ kind: 'data', path }),
            page: () => this.#ask({ kind: 'page' }),
        });
    }

    /** Only files of the agent may be imported. */
    #confine(): void {
        const { root } = this;
        process.getBuiltinModule('node:module').registerHooks({
            resolve(name, context, next) {
                const own = /^\.\.?\//u.test(name) ? new URL(name, context.parentURL).href : name;
                if (own.startsWith(root)) return next(own, context);
                throw new Error('import refused: ' + name);
            },
        });
    }
    /** Leaves the language itself and takes away what belongs to Node.js. */
    #undress(): void {
        const kept = new Set(
            (
                'globalThis undefined NaN Infinity Object Function Array Number Boolean String Symbol ' +
                'Date Promise RegExp Error AggregateError EvalError RangeError ReferenceError ' +
                'SyntaxError TypeError URIError JSON Math Intl ArrayBuffer Uint8Array Int8Array ' +
                'Uint16Array Int16Array Uint32Array Int32Array Float32Array Float64Array ' +
                'Uint8ClampedArray BigUint64Array BigInt64Array DataView Map BigInt Set WeakMap ' +
                'WeakSet WeakRef Proxy Reflect Iterator decodeURI decodeURIComponent encodeURI ' +
                'encodeURIComponent parseFloat parseInt isFinite isNaN URL URLSearchParams ' +
                'structuredClone eval'
            ).split(' ')
        );
        for (const name of Object.getOwnPropertyNames(globalThis))
            if (!kept.has(name)) Reflect.deleteProperty(globalThis, name);
        // Whatever a check prints would otherwise be taken for a message to the program.
        const quiet = { log: () => null, warn: () => null, error: () => null };
        Object.assign(globalThis, { console: quiet });
    }
}
/** The importing function stands outside, because a test runner rewrites it inside of a class. */
export const guestScript = 'new (' + Guest.toString() + ')(process.argv[1], (url) => import(url));';
