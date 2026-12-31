import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import net, { type AddressInfo } from 'node:net';
import path from 'node:path';

const HOST = 'artifactory.navercorp.com';
const READ = '/artifactory/api/npm/npm-naver/';
const WRITE = '/artifactory/api/npm/npm-local/';

export interface Seen {
    readonly method: string;
    readonly path: string;
    readonly authorized: boolean;
}
interface Published {
    readonly data: Buffer;
    /** What the registry claims, which may be a lie. */
    readonly integrity: string;
    readonly about: object;
}
export interface Answer {
    readonly status: number;
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: string | Buffer;
}
export function integrityOf(data: Uint8Array): string {
    return 'sha512-' + createHash('sha512').update(data).digest('base64');
}
function listening(server: net.Server): Promise<number> {
    return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => {
            resolve((server.address() as AddressInfo).port);
        });
    });
}
async function bodyOf(request: http.IncomingMessage): Promise<Buffer> {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part as Buffer);
    return Buffer.concat(parts);
}

/**
 * Stands in for the registries of the company behind a proxy. Programs keep their real addresses
 * and TLS, so that a test sees every host that they would have reached.
 */
export class FakeRegistry {
    readonly hosts: string[] = [];
    readonly seen: Seen[] = [];
    readonly versions = new Map<string, Published>();
    readonly tags = new Map<string, string>();
    /** Answers instead of the registry when it returns something. */
    override: ((request: Seen) => Answer | undefined) | undefined;
    readonly #sockets = new Set<net.Socket>();
    private constructor(
        private readonly folder: string,
        private readonly secure: https.Server,
        private readonly proxy: http.Server,
        private readonly port: number
    ) {}

    static async start(base: string): Promise<FakeRegistry> {
        const folder = path.join(base, 'fake registry');
        await mkdir(folder, { recursive: true });
        const [key, cert] = [path.join(folder, 'key.pem'), path.join(folder, 'cert.pem')];
        const subject = ['-subj', `/CN=${HOST}`, '-addext', `subjectAltName=DNS:${HOST}`];
        const kind = ['-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2'];
        const files = ['-keyout', key, '-out', cert];
        execFileSync('openssl', ['req', ...kind, ...files, ...subject], { stdio: 'ignore' });
        const secure = https.createServer({ key: await readFile(key), cert: await readFile(cert) });
        const proxy = http.createServer();
        const inner = await listening(secure);
        const registry = new FakeRegistry(folder, secure, proxy, await listening(proxy));
        registry.#connect(inner);
        return registry;
    }
    /** Leads a program and everything that it starts to this registry. */
    get env(): NodeJS.ProcessEnv {
        const proxy = `http://127.0.0.1:${String(this.port)}`;
        return {
            HTTPS_PROXY: proxy,
            https_proxy: proxy,
            HTTP_PROXY: proxy,
            http_proxy: proxy,
            NO_PROXY: '',
            no_proxy: '',
            NODE_USE_ENV_PROXY: '1',
            NODE_EXTRA_CA_CERTS: path.join(this.folder, 'cert.pem'),
            npm_config_cache: path.join(this.folder, 'cache'),
        };
    }
    async add(name: string, version: string, file: string, claimed?: string): Promise<string> {
        const data = await readFile(file);
        const integrity = claimed ?? integrityOf(data);
        this.versions.set(`${name}@${version}`, { data, integrity, about: { name, version } });
        this.tags.set(name, version);
        return integrity;
    }
    /** A package without dependencies, to be installed beside ADE. */
    async addSmall(name: string, version = '1.0.0'): Promise<string> {
        const stage = path.join(this.folder, 'small');
        await mkdir(path.join(stage, 'package'), { recursive: true });
        const about = JSON.stringify({ name, version });
        await writeFile(path.join(stage, 'package/package.json'), about);
        const file = path.join(this.folder, `${name}-${version}.tgz`);
        execFileSync('tar', ['-czf', file, '-C', stage, 'package']);
        await rm(stage, { recursive: true });
        return this.add(name, version, file);
    }
    async close(): Promise<void> {
        for (const socket of this.#sockets) socket.destroy();
        const servers = [this.secure, this.proxy];
        await Promise.all(servers.map((server) => new Promise((done) => server.close(done))));
    }

    #connect(inner: number): void {
        const { proxy, secure } = this;
        proxy.on('connection', (socket) => {
            this.#sockets.add(socket);
        });
        proxy.on('request', (request, response) => {
            this.hosts.push(request.url ?? '');
            response.writeHead(502).end();
        });
        proxy.on('connect', (request: http.IncomingMessage, socket: net.Socket) => {
            const host = request.url ?? '';
            this.hosts.push(host);
            socket.on('error', () => socket.destroy());
            if (host !== `${HOST}:443`) {
                socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
                return;
            }
            const target = net.connect(inner, '127.0.0.1', () => {
                socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
                target.pipe(socket);
                socket.pipe(target);
            });
            this.#sockets.add(target);
            target.on('error', () => socket.destroy());
        });
        secure.on('request', (request, response) => {
            void this.#handle(request).then(({ status, headers, body }) => {
                response.writeHead(status, headers).end(body);
            });
        });
    }
    async #handle(request: http.IncomingMessage): Promise<Answer> {
        const method = request.method ?? '';
        const place = decodeURIComponent((request.url ?? '').split('?')[0] ?? '');
        const seen = {
            method,
            path: place,
            authorized: request.headers.authorization !== undefined,
        };
        this.seen.push(seen);
        const body = await bodyOf(request);
        const instead = this.override?.(seen);
        if (instead) return instead;
        if (place.startsWith(READ)) return this.#read(place.slice(READ.length));
        // Like the real one, it tells nothing to somebody without a login.
        if (!place.startsWith(WRITE) || !seen.authorized) return { status: 404, body: '{}' };
        const name = place.slice(WRITE.length);
        if (name === '-/whoami') return { status: 200, body: '{"username":"tester"}' };
        return method === 'PUT' ? this.#publish(name, body) : this.#read(name);
    }
    #read(name: string): Answer {
        const [, owner = '', version = ''] = /^(.+)\/-\/\1-(.+)\.tgz$/u.exec(name) ?? [];
        const file = this.versions.get(`${owner}@${version}`);
        if (file) return { status: 200, body: file.data };
        const found = [...this.versions].filter(([key]) => key.startsWith(name + '@'));
        if (found.length === 0) return { status: 404, body: '{"error":"not found"}' };
        const versions = found.map(([key, { about, integrity }]) => {
            const own = key.slice(name.length + 1);
            const tarball = `https://${HOST}${READ}${name}/-/${name}-${own}.tgz`;
            return [own, { ...about, dist: { integrity, tarball } }] as const;
        });
        const tags = { latest: this.tags.get(name) };
        const about = { name, 'dist-tags': tags, versions: Object.fromEntries(versions) };
        return {
            status: 200,
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(about),
        };
    }
    #publish(name: string, body: Buffer): Answer {
        const sent = JSON.parse(body.toString('utf8')) as {
            readonly 'dist-tags': Readonly<Record<string, string>>;
            readonly _attachments: Readonly<Record<string, { readonly data: string }>>;
            readonly versions: Readonly<Record<string, object>>;
        };
        const [version = '', about = {}] = Object.entries(sent.versions)[0] ?? [];
        const [attachment] = Object.values(sent._attachments);
        const data = Buffer.from(attachment?.data ?? '', 'base64');
        this.versions.set(`${name}@${version}`, { data, integrity: integrityOf(data), about });
        const latest = sent['dist-tags']['latest'];
        if (latest !== undefined) this.tags.set(name, latest);
        return { status: 201, body: '{"success":true}' };
    }
}
