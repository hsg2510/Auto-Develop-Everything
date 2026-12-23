import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import type { Socket } from 'node:net';
import type { Duplex } from 'node:stream';

type Answer = (request: IncomingMessage, response: ServerResponse) => void;

/** A small web server whose pages and answers a test writes down next to its expectations. */
export class Site {
    /** Method and address of every request, in order. */
    readonly requests: string[] = [];
    readonly #answers = new Map<string, Answer>();
    readonly #sockets = new Set<Socket>();
    readonly #server: Server;
    #origin = '';
    constructor() {
        this.#server = createServer((request, response) => {
            this.#serve(request, response);
        });
        this.#server.on('connection', (socket) => {
            this.#sockets.add(socket);
        });
    }
    get origin(): string {
        return this.#origin;
    }
    page(path: string, body: string, status = 200): this {
        return this.answer(path, (_request, response) => {
            response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
            response.end('<!doctype html><title>Demo</title>' + body);
        });
    }
    answer(path: string, answer: Answer): this {
        this.#answers.set(path, answer);
        return this;
    }
    /** Handles connections that a page wants to keep, such as sockets. */
    upgrade(accept: (request: IncomingMessage, connection: Duplex) => void): this {
        this.#server.on('upgrade', accept);
        return this;
    }
    count(request: string): number {
        return this.requests.filter((item) => item === request).length;
    }
    async start(): Promise<void> {
        this.#server.listen(0, '127.0.0.1');
        await once(this.#server, 'listening');
        const address = this.#server.address();
        if (address === null || typeof address === 'string') throw new Error('No port');
        this.#origin = 'http://127.0.0.1:' + String(address.port);
    }
    async stop(): Promise<void> {
        const closed = once(this.#server, 'close');
        this.#server.close();
        for (const socket of this.#sockets) socket.destroy();
        await closed;
    }
    #serve(request: IncomingMessage, response: ServerResponse): void {
        const path = (request.url ?? '/').split('?')[0] ?? '/';
        this.requests.push([request.method, path].join(' '));
        const answer = this.#answers.get(path);
        if (answer) answer(request, response);
        else {
            response.writeHead(404, { 'content-type': 'text/html' });
            response.end('<h1>Nothing here</h1>');
        }
    }
}
