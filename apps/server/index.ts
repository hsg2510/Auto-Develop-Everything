import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { FeatureMapAgentFacade } from '@ade/sdk';
import { Api, sendJson } from './api.js';
import { Guard } from './guard.js';
import { Jobs } from './jobs.js';
import { Pages } from './pages.js';
import { problemOf } from './problem.js';

export interface ServerOptions {
    readonly agent: FeatureMapAgentFacade;
    /** Zero picks a free port. */
    readonly port?: number;
    readonly log?: (line: string) => void;
}
export interface RunningServer {
    readonly origin: string;
    readonly token: string;
    /** Opens the page and signs in. The part with the token never reaches a server log. */
    readonly entry: string;
    /** Pauses the runs of this server and waits until their state is stored. */
    close(): Promise<void>;
}

/** Serves the page and its interface to this computer only. */
export async function startServer(options: ServerOptions): Promise<RunningServer> {
    const { agent, port = 0, log = () => null } = options;
    const token = randomBytes(32).toString('base64url');
    const pages = await Pages.load();
    const jobs = new Jobs(log);
    const api = new Api(agent, jobs);
    const guard = new Guard(token);
    const answer = async (request: IncomingMessage, response: ServerResponse) => {
        guard.checkHost(request);
        const url = new URL(request.url ?? '/', 'http://localhost');
        if (request.method === 'GET' && pages.send(url.pathname, response)) return;
        guard.checkCaller(request);
        await api.handle(request, response, url);
    };
    const server = createServer((request, response) => {
        response.setHeader('X-Content-Type-Options', 'nosniff');
        response.setHeader('Referrer-Policy', 'no-referrer');
        response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        answer(request, response).catch((error: unknown) => {
            const problem = problemOf(error);
            if (problem.status >= 500) log(`${problem.correlationId} ${problem.code}`);
            if (response.headersSent) response.destroy();
            else sendJson(response, problem.status, problem.report());
        });
    });
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('Expected a port');
    const origin = 'http://127.0.0.1:' + String(address.port);
    return {
        origin,
        token,
        entry: `${origin}/#token=${token}`,
        close: async () => {
            const closed = once(server, 'close');
            server.close();
            await jobs.stop(async (runId) => agent.pause(runId));
            server.closeAllConnections();
            await closed;
        },
    };
}
