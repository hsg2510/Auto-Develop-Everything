import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { PlanDesk } from './desk.js';
import { rooms } from './exhibits.js';
import { entrance, frame } from './layout.js';
import { PortalSite, type Portal, type PortalOptions } from './portal.js';
import { StudioSite, type Studio } from './studio.js';
export type { Portal, PortalOptions, Hold } from './portal.js';
export type { Studio } from './studio.js';
export type { Account, Accounts, Role } from './door.js';
export type { AuditEntry, Owner, RecordKind, RecordView } from './workroom.js';

function render(path: string, member: boolean): string | undefined {
    const pages = rooms(member);
    const page = pages.get(path);
    if (!page && path !== '/') return;
    const script = '/museum.js';
    if (page) return frame({ title: page[0], body: page[1](), script });
    const links = Array.from(pages, ([url, [name]]) => [url, name] as const);
    return frame({ title: '물빛 미술관', body: entrance(links), script, front: true });
}

export interface Fixture {
    readonly url: string;
    readonly saved: () => number;
    readonly violations: () => readonly string[];
    readonly close: () => Promise<void>;
}

async function listen(server: Server): Promise<string> {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('Missing TCP port');
    return `http://127.0.0.1:${String(address.port)}/`;
}
function stop(server: Server): Promise<void> {
    return new Promise((resolve, reject) => {
        server.close((error) => {
            if (error) reject(error);
            else resolve();
        });
    });
}

/** The role is fixed at boot. Browser requests cannot change the account. */
export async function startMuseum(member = false): Promise<Fixture> {
    const script = await readFile(new URL('client.js', import.meta.url));
    const desk = new PlanDesk();
    const server = createServer((req, res) => {
        const path = req.url ?? '/';
        if (req.method === 'GET' && path === '/museum.js') {
            res.writeHead(200, { 'content-type': 'text/javascript' }).end(script);
            return;
        }
        if (req.method === 'POST' && path === '/plans') {
            desk.save(req, res);
            return;
        }
        desk.inspect(req.method ?? 'GET', path);
        const html = render(path, member);
        res.writeHead(html === undefined ? 404 : 200, {
            'content-type': 'text/html;charset=utf-8',
        }).end(html);
    });
    const url = await listen(server);
    return {
        url,
        saved: () => desk.saved(),
        violations: () => desk.violations(),
        close: () => stop(server),
    };
}

/** The museum with real accounts and a shared workroom. Roles change only through a login. */
export async function startPortal(options: PortalOptions = {}): Promise<Portal> {
    const [museum, portal] = await Promise.all([
        readFile(new URL('client.js', import.meta.url), 'utf8'),
        readFile(new URL('portal-client.js', import.meta.url), 'utf8'),
    ]);
    const site = new PortalSite(options, { '/museum.js': museum, '/portal.js': portal });
    const server = createServer((req, res) => {
        site.answer(req, res).catch(() => {
            res.destroy();
        });
    });
    const url = await listen(server);
    return site.handle(url, async () => {
        const closed = stop(server);
        // A held answer would otherwise keep its connection open forever.
        server.closeAllConnections();
        await closed;
    });
}

/** Addresses of the studio scripts. The modules import each other by these names. */
const studioScripts = {
    '/studio.js': 'studio-client.js',
    '/studio-canvas.js': 'studio-canvas.js',
    '/studio-light.js': 'studio-light.js',
};
/** A design studio without accounts: drawings, live figures and settings, but nothing to store. */
export async function startStudio(): Promise<Studio> {
    const scripts = await Promise.all(
        Object.entries(studioScripts).map(async ([address, file]) => {
            return [address, await readFile(new URL(file, import.meta.url), 'utf8')] as const;
        })
    );
    const site = new StudioSite(Object.fromEntries(scripts));
    const server = createServer((req, res) => {
        site.answer(req, res);
    });
    const url = await listen(server);
    return {
        url,
        violations: () => site.violations(),
        close: async () => {
            const closed = stop(server);
            site.end();
            server.closeAllConnections();
            await closed;
        },
    };
}
