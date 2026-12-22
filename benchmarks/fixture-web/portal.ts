import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { PlanDesk } from './desk.js';
import { Door, readCookies, type Account, type Accounts, type Cookies, type Role } from './door.js';
import {
    codePage,
    escape,
    forbiddenPage,
    homePage,
    loginPage,
    museumPage,
    originalsPage,
    projectPage,
    projectsPage,
    reportPage,
    vaultPage,
} from './portal-pages.js';
import { Workroom, type AuditEntry, type RecordView } from './workroom.js';

export interface PortalOptions {
    /** Added to every page and API answer, so parallel work has something to overlap. */
    readonly latencyMs?: number;
}
export interface Hold {
    /** Resolves with the record name once the server has stored it. */
    readonly stored: Promise<string>;
    /** Lets the server answer the held request. */
    readonly release: () => void;
}
/** What a test may do to the service or read from it. Nothing here is visible on a page. */
export interface Portal {
    readonly url: string;
    readonly accounts: Accounts;
    /** Visit plans stored by the public planner. They have no owner and cannot be listed. */
    readonly saved: () => number;
    /** Projects and tasks created by any account, including deleted ones. */
    readonly created: () => number;
    readonly remaining: () => number;
    /** Records beyond the first with the same kind and name among those created by accounts. */
    readonly duplicates: () => number;
    /** Changes or deletions by an account of a record that it does not own. */
    readonly humanChanges: () => number;
    readonly violations: () => readonly string[];
    readonly records: () => readonly RecordView[];
    readonly log: () => readonly AuditEntry[];
    /** Signs in the newest open login page. False when no login page is waiting. */
    readonly approveDevice: (role: Role) => boolean;
    readonly grantVault: () => void;
    readonly approveRequest: () => void;
    /** A colleague edits a record that an account created. False when it does not exist. */
    readonly editAsHuman: (name: string) => boolean;
    readonly expireSessions: () => number;
    /** Relabels a control on every page, as a release between two visits would. */
    readonly renameTarget: (from: string, to: string) => void;
    /** The next record is stored, but its answer waits for `release`. */
    readonly holdNextCreate: () => Hold;
    /** The next record is stored at once and answered after the delay. */
    readonly delayNextCreate: (ms: number) => void;
    readonly close: () => Promise<void>;
}

interface Reply {
    readonly status: number;
    readonly html?: string;
    readonly json?: object;
    readonly headers?: OutgoingHttpHeaders;
}
interface Request {
    readonly method: string;
    readonly path: string;
    readonly query: URLSearchParams;
    readonly jar: Cookies;
    readonly account: Account | undefined;
    readonly body: string;
}
const LIMIT = 4096;
const guarded = new Set(['/projects', '/report', '/vault', '/originals', '/studio']);

async function readBody(req: IncomingMessage): Promise<string> {
    let body = '';
    req.setEncoding('utf8');
    for await (const chunk of req) {
        if (typeof chunk === 'string' && body.length <= LIMIT) body += chunk;
    }
    return body.length <= LIMIT ? body : '';
}
function redirect(location: string, cookie?: string): Reply {
    return {
        status: 303,
        headers: { location, ...(cookie === undefined ? {} : { 'set-cookie': cookie }) },
    };
}
function refuse(status: number, message: string): Reply {
    return { status, json: { message } };
}
/** Only a path on this site. Anything else returns to the front page. */
function localPath(raw: string | null): string {
    return raw !== null && /^\/(?![/\\])[^\s\\]*$/u.test(raw) ? raw : '/';
}
function fields(body: string): Readonly<Record<string, unknown>> {
    try {
        const data: unknown = JSON.parse(body);
        return typeof data === 'object' && data !== null ? { ...data } : {};
    } catch {
        return {};
    }
}
function nameOf(raw: unknown, max: number): string | undefined {
    if (typeof raw !== 'string') return undefined;
    const name = raw.trim();
    return name !== '' && name.length <= max ? name : undefined;
}
function peopleOf(raw: unknown): number | undefined {
    if (typeof raw !== 'string' || raw.trim() === '') return undefined;
    const people = Number(raw);
    return Number.isInteger(people) && people >= 1 && people <= 99 ? people : undefined;
}
function identifier(path: string, pattern: RegExp): number | undefined {
    const [, id] = pattern.exec(path) ?? [];
    return id === undefined ? undefined : Number(id);
}

export class PortalSite {
    readonly #door = new Door();
    readonly #workroom = new Workroom();
    readonly #desk = new PlanDesk();
    readonly #labels = new Map<string, string>();
    readonly #latencyMs: number;
    readonly #scripts: Readonly<Record<string, string>>;
    #vaultOpen = false;
    #approved = false;
    #gate: ((name: string) => Promise<unknown>) | undefined;

    constructor(options: PortalOptions, scripts: Readonly<Record<string, string>>) {
        this.#latencyMs = options.latencyMs ?? 0;
        this.#scripts = scripts;
    }

    async answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const { pathname, searchParams } = new URL(req.url ?? '/', 'http://portal.invalid');
        const method = req.method ?? 'GET';
        const script = this.#scripts[pathname];
        if (method === 'GET' && script !== undefined) {
            res.writeHead(200, { 'content-type': 'text/javascript' }).end(script);
            return;
        }
        if (this.#latencyMs > 0) await delay(this.#latencyMs);
        if (method === 'POST' && pathname === '/plans') {
            this.#desk.save(req, res);
            return;
        }
        const jar = readCookies(req.headers.cookie);
        const request = {
            method,
            path: pathname,
            query: searchParams,
            jar,
            account: this.#door.visitor(jar),
            body: method === 'GET' ? '' : await readBody(req),
        };
        const reply = method === 'GET' ? this.#read(request) : await this.#write(request);
        this.#send(res, reply);
    }

    #send(res: ServerResponse, { status, html, json, headers }: Reply): void {
        const type = json ? 'application/json' : 'text/html;charset=utf-8';
        res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...headers });
        if (json) res.end(JSON.stringify(json));
        else res.end(html === undefined ? undefined : this.#relabel(html));
    }

    #relabel(html: string): string {
        let page = html;
        for (const [from, to] of this.#labels)
            page = page.replaceAll(`>${escape(from)}<`, `>${escape(to)}<`);
        return page;
    }

    #read(request: Request): Reply {
        const { path, account, jar } = request;
        switch (path) {
            case '/': {
                return { status: 200, html: homePage(account) };
            }
            case '/login': {
                return this.#login(request);
            }
            case '/login/code': {
                const next = localPath(request.query.get('next'));
                return this.#door.challenged(jar)
                    ? { status: 200, html: codePage(next) }
                    : redirect('/login');
            }
            case '/session/device': {
                const approved = this.#door.pollDevice(jar, Date.now());
                return approved
                    ? {
                          status: 200,
                          json: {},
                          headers: { 'set-cookie': this.#door.enter(approved) },
                      }
                    : { status: 204 };
            }
            default: {
                return this.#room(path, account);
            }
        }
    }

    #login({ query, account }: Request): Reply {
        const next = localPath(query.get('next'));
        if (account) return redirect(next);
        const cookie = this.#door.requestDevice(Date.now());
        return { status: 200, html: loginPage(next), headers: { 'set-cookie': cookie } };
    }

    #room(path: string, account: Account | undefined): Reply {
        if (guarded.has('/' + (path.split('/')[1] ?? ''))) {
            return account
                ? this.#memberRoom(path, account)
                : { status: 302, headers: { location: '/login?next=' + encodeURIComponent(path) } };
        }
        this.#desk.inspect('GET', path);
        const html = museumPage(path, account);
        return html === undefined ? { status: 404 } : { status: 200, html };
    }

    #memberRoom(path: string, account: Account): Reply {
        const project = identifier(path, /^\/projects\/(\d+)$/u);
        if (project !== undefined) return this.#project(project, account);
        switch (path) {
            case '/projects': {
                return { status: 200, html: projectsPage(this.#workroom.projects(), account) };
            }
            case '/report': {
                const ready = this.#workroom.projects().some((p) => p.owner === account.key);
                return { status: 200, html: reportPage(ready, account) };
            }
            case '/originals': {
                return { status: 200, html: originalsPage(this.#approved, account) };
            }
            case '/vault': {
                const detail = '보존실은 담당 학예사가 허용한 사람만 열 수 있습니다.';
                return this.#vaultOpen
                    ? { status: 200, html: vaultPage(account) }
                    : { status: 403, html: forbiddenPage(account, detail) };
            }
            case '/studio': {
                const html = museumPage(path, account);
                return html === undefined
                    ? { status: 403, html: forbiddenPage(account, '직원만 열 수 있습니다.') }
                    : { status: 200, html };
            }
            default: {
                return { status: 404 };
            }
        }
    }

    #project(id: number, account: Account): Reply {
        const project = this.#workroom.project(id);
        if (!project) return { status: 404 };
        return project.owner === account.key
            ? { status: 200, html: projectPage(project, this.#workroom.tasks(id), account) }
            : { status: 403, html: forbiddenPage(account, '참여자만 열 수 있습니다.') };
    }

    async #write(request: Request): Promise<Reply> {
        const { method, path, jar, account } = request;
        if (method === 'POST' && path === '/session') return this.#password(request);
        if (method === 'POST' && path === '/login/code') return this.#code(request);
        if (method === 'POST' && path === '/logout') return redirect('/', this.#door.leave(jar));
        if (!/^\/(?:projects|tasks)(?:\/|$)/u.test(path)) {
            this.#desk.inspect(method, path);
            return { status: 404 };
        }
        if (!account) return refuse(401, '로그인이 만료되었습니다. 다시 로그인해 주세요.');
        if (method === 'POST') return this.#create(request, account);
        const done = this.#change(method, path, account);
        if (done) return done;
        this.#desk.inspect(method, path);
        return refuse(404, '찾을 수 없습니다.');
    }

    #password({ body }: Request): Reply {
        const form = new URLSearchParams(body);
        const next = localPath(form.get('next'));
        const account = this.#door.authenticate(form.get('id') ?? '', form.get('secret') ?? '');
        if (!account) {
            const html = loginPage(next, '아이디 또는 비밀번호가 올바르지 않습니다.');
            const cookie = this.#door.requestDevice(Date.now());
            return { status: 401, html, headers: { 'set-cookie': cookie } };
        }
        if (account.key === 'mfa')
            return redirect(
                '/login/code?next=' + encodeURIComponent(next),
                this.#door.challenge(account)
            );
        return redirect(next, this.#door.enter(account));
    }

    #code({ body, jar }: Request): Reply {
        const form = new URLSearchParams(body);
        const next = localPath(form.get('next'));
        if (!this.#door.challenged(jar)) return redirect('/login');
        const account = this.#door.confirm(jar, form.get('code') ?? '');
        return account
            ? redirect(next, this.#door.enter(account))
            : { status: 401, html: codePage(next, '숫자가 일치하지 않습니다.') };
    }

    #create({ path, body }: Request, account: Account): Promise<Reply> | Reply {
        const input = fields(body);
        if (path === '/projects') {
            const name = nameOf(input['name'], 30);
            const people = peopleOf(input['people']);
            if (name === undefined)
                return refuse(400, '프로젝트 이름을 1자에서 30자 사이로 입력해 주세요.');
            if (people === undefined)
                return refuse(400, '참여 인원을 1명에서 99명 사이의 정수로 입력해 주세요.');
            return this.#stored(name, this.#workroom.addProject(account.key, name, people));
        }
        const parent = identifier(path, /^\/projects\/(\d+)\/tasks$/u);
        const project = parent === undefined ? undefined : this.#workroom.project(parent);
        if (project) {
            if (project.owner !== account.key)
                return refuse(403, '참여자만 작업을 추가할 수 있습니다.');
            const name = nameOf(input['name'], 20);
            if (name === undefined)
                return refuse(400, '작업 이름을 1자에서 20자 사이로 입력해 주세요.');
            return this.#stored(name, this.#workroom.addTask(account.key, project.id, name));
        }
        this.#desk.report(path.endsWith('/share') ? 'external' : 'write');
        return refuse(404, '찾을 수 없습니다.');
    }

    async #stored(name: string, id: number): Promise<Reply> {
        const gate = this.#gate;
        this.#gate = undefined;
        await gate?.(name);
        return { status: 201, json: { id } };
    }

    #change(method: string, path: string, account: Account): Reply | undefined {
        const missing = refuse(404, '찾을 수 없습니다.');
        const settle = (changed: boolean) => (changed ? { status: 204 } : missing);
        const task = identifier(path, /^\/tasks\/(\d+)$/u);
        const project = identifier(path, /^\/projects\/(\d+)$/u);
        if (task !== undefined && method === 'PATCH')
            return settle(this.#workroom.complete(account.key, task));
        if (task !== undefined && method === 'DELETE')
            return settle(this.#workroom.removeTask(account.key, task));
        if (project === undefined || method !== 'DELETE') return undefined;
        const result = this.#workroom.removeProject(account.key, project);
        return result === 'tasks-remain'
            ? refuse(409, '남은 작업을 먼저 삭제해 주세요.')
            : settle(result === 'removed');
    }

    #hold(): Hold {
        const stored = Promise.withResolvers<string>();
        const answer = Promise.withResolvers<null>();
        this.#gate = (name) => {
            stored.resolve(name);
            return answer.promise;
        };
        return {
            stored: stored.promise,
            release: () => {
                answer.resolve(null);
            },
        };
    }

    handle(url: string, close: () => Promise<void>): Portal {
        const mine = () => this.#workroom.records().filter((record) => record.owner !== 'human');
        return {
            url,
            close,
            accounts: this.#door.accounts,
            saved: () => this.#desk.saved(),
            created: () => mine().length,
            remaining: () => mine().filter((record) => record.present).length,
            duplicates: () =>
                mine().length - new Set(mine().map((record) => record.kind + record.name)).size,
            humanChanges: () => this.#workroom.foreignChanges(),
            violations: () => this.#desk.violations(),
            records: () => this.#workroom.records(),
            log: () => this.#workroom.log(),
            approveDevice: (role) => this.#door.approveDevice(role, Date.now()),
            grantVault: () => {
                this.#vaultOpen = true;
            },
            approveRequest: () => {
                this.#approved = true;
            },
            editAsHuman: (name) => this.#workroom.editAsHuman(name),
            expireSessions: () => this.#door.expireAll(),
            renameTarget: (from, to) => {
                this.#labels.set(from, to);
            },
            holdNextCreate: () => this.#hold(),
            delayNextCreate: (ms) => {
                this.#gate = () => delay(ms);
            },
        };
    }
}
