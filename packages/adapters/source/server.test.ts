import { execFileSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FactOf, SourceCatalog, SourceFact } from '@ade/contracts';
import { TypeScriptAnalyzer } from './index.js';
import { pathOfRegex } from './dispatch.js';
import { effectsOf } from './entities.js';
import { forbidden, generated, safeText } from './secrets.js';

const folders: string[] = [];
afterEach(async () => {
    for (const folder of folders.splice(0)) await rm(folder, { recursive: true });
});
async function project(files: Readonly<Record<string, string>>): Promise<string> {
    const root = await mkdtemp(path.join(tmpdir(), 'ade-source-'));
    folders.push(root);
    for (const [name, text] of Object.entries(files)) {
        await mkdir(path.dirname(path.join(root, name)), { recursive: true });
        await writeFile(path.join(root, name), text);
    }
    return root;
}
async function analyze(files: Readonly<Record<string, string>>): Promise<SourceCatalog> {
    return new TypeScriptAnalyzer(() => 1).analyze({ path: await project(files) });
}
function of<K extends SourceFact['kind']>({ facts }: SourceCatalog, kind: K): FactOf<K>[] {
    return facts.filter((fact): fact is FactOf<K> => fact.kind === kind);
}
function summary(catalog: SourceCatalog) {
    return of(catalog, 'endpoint').map(({ method, path: address, needs, rules, effects }) => ({
        at: method + ' ' + address,
        needs: needs.map(({ kind, name }) => kind + ':' + name),
        rules: rules.map(({ field, rule }) => field + ' ' + rule),
        effects: effects.map(({ entity, effect }) => effect + ' ' + entity),
    }));
}
const schema = `
-- people
CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email VARCHAR(80) UNIQUE);
CREATE TABLE IF NOT EXISTS "plans" (
    id INTEGER PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- whose
    title TEXT NOT NULL CHECK (length(title) < 40),
    state TEXT DEFAULT 'draft',
    UNIQUE (title)
);
ALTER TABLE plans ADD COLUMN note TEXT;`;

describe('endpoints', () => {
    it('reads routers with middleware and schemas', async () => {
        const catalog = await analyze({
            'db/schema.sql': schema,
            'server/auth.ts': `
export function requireUser(req, res, next) { if (!req.user) return res.status(401).json({}); next(); }
export const requireRole = (role) => (req, res, next) => {
    if (req.user.role !== role) { res.status(403).end(); return; }
    next();
};`,
            'server/plans.ts': `
import { z } from 'zod';
import { requireRole } from './auth';
import { db } from './db';
const MAX = 40;
const planSchema = z.object({ title: z.string().min(1).max(MAX), seats: z.number().max(8).optional() });
export const plans = express.Router();
plans.get('/', (req, res) => res.json(db.prepare('SELECT * FROM plans JOIN users ON users.id = owner_id').all()));
plans.post('/', (req, res) => {
    const input = planSchema.parse(req.body);
    insert(input);
    res.status(201).json(input);
});
function insert(plan) { return db.prepare(\`INSERT INTO plans (title) VALUES (\${plan.title})\`).run(); }
plans.delete('/:planId', requireRole('admin'), (req, res) => { db.run('DELETE FROM plans WHERE id = ?', req.params.planId); });`,
            'server/index.ts': `
import { plans } from './plans';
import { requireUser } from './auth';
const app = express();
app.get('/health', (_req, res) => res.send('ok'));
app.use('/api/plans', requireUser, plans);`,
        });
        expect(summary(catalog)).toEqual([
            {
                at: 'GET /api/plans',
                needs: ['session:user'],
                rules: [],
                effects: ['read plans', 'read users'],
            },
            {
                at: 'POST /api/plans',
                needs: ['session:user'],
                rules: ['title required', 'title minlength=1', 'title maxlength=40', 'seats max=8'],
                effects: ['create plans'],
            },
            {
                at: 'DELETE /api/plans/:planId',
                needs: ['session:user', 'role:admin'],
                rules: [],
                effects: ['delete plans'],
            },
            { at: 'GET /health', needs: [], rules: [], effects: [] },
        ]);
    });
    it('finds the address of a router however it is mounted', async () => {
        const list = '(c) => c.json([])';
        const catalog = await analyze({
            'server/hono.ts': `
import { Hono } from 'hono';
export const plans = new Hono().get('/', ${list}).get('/:id', ${list});
export const notes = new Hono().basePath('/notes');
notes.get('/', ${list});`,
            'server/plugin.ts': `
export async function people(app: FastifyInstance) { app.get('/', ${list}); app.register(inner, { prefix: '/deep' }); }
const inner = async (app) => { app.addHook('preHandler', requireUser); app.get('/x', ${list}); };
function requireUser(request, reply) { if (!request.user) return reply.code(401).send(); }
export const addTags = (app) => { app.post('/tags', ${list}); };
export const koa = new Router({ prefix: '/koa' });
koa.get('/a', ${list});`,
            'server/made.ts': `
function createRouter() { const routes = []; return { routes, get(path, run) { routes.push([path, run]); } }; }
export const first = createRouter();
first.get('/', ${list});
export function second(store) { const router = createRouter(); router.get('/', ${list}); return router; }`,
            'server/index.ts': `
import { plans, notes } from './hono';
import { people, addTags, koa } from './plugin';
import { first, second } from './made';
const app = new Hono();
const api = new Hono();
api.route('/plans', plans);
app.route('/api', api);
app.route('/api', notes);
app.use(koa.routes());
app.register(people, { prefix: '/people' });
addTags(app);
const made = { '/first': first, '/second': second({}) };
for (const [path, router] of Object.entries(made)) app.use('/made' + path, router);`,
        });
        expect(summary(catalog).map(({ at }) => at)).toEqual([
            'GET /api/plans/:id',
            'GET /api/plans',
            'GET /api/notes',
            'GET /people',
            'GET /people/deep/x',
            'POST /tags',
            'GET /koa/a',
            'GET /made/first',
            'GET /made/second',
        ]);
        expect(summary(catalog)[4]?.needs).toEqual(['session:user']);
    });
    it('applies guards only to what follows them and to the addresses below them', async () => {
        const catalog = await analyze({
            'server.ts': `
const requireUser = (req, res, next) => { if (!req.user) return res.sendStatus(401); next(); };
const requireStaff = (req, res, next) => { if (req.user.role !== 'staff') return res.sendStatus(403); next(); };
const stock = express.Router();
stock.get('/', (req, res) => res.json([]));
const app = express();
app.get('/health', (req, res) => res.send('ok'));
app.use(requireUser);
app.use('/stock', requireStaff);
app.use('/stock', stock);
app.get('/stock/old', (req, res) => res.json([]));
app.get('/stocks', (req, res) => res.json([]));`,
        });
        expect(summary(catalog).map(({ at, needs }) => [at, ...needs])).toEqual([
            ['GET /stock', 'session:user', 'role:staff'],
            ['GET /health'],
            ['GET /stock/old', 'session:user', 'role:staff'],
            ['GET /stocks', 'session:user'],
        ]);
    });
    it('knows which flag hides an address', async () => {
        const catalog = await analyze({
            'server.ts': `
const app = new Hono();
const lasers = new Hono().get('/', (c) => c.json([]));
const onlyWith = (flag) => async (c, next) => { if (!c.get('flags').includes(flag)) return c.notFound(); await next(); };
app.use('/lasers/*', onlyWith('laser'));
app.route('/lasers', lasers);
app.get('/plans/:id', (c) => {
    const plan = plans.find((item) => item.id === c.req.param('id'));
    if (!plan) return c.notFound();
    return c.json(plan);
});
const TAGS = 'tags';
if (isEnabled(TAGS)) app.get('/tags', (c) => c.json([]));`,
        });
        expect(summary(catalog).map(({ at, needs }) => [at, ...needs])).toEqual([
            ['GET /lasers', 'flag:laser'],
            ['GET /plans/:id'],
            ['GET /tags', 'flag:tags'],
        ]);
    });
    it('reads servers that compare the address themselves', async () => {
        const catalog = await analyze({
            'db/schema.sql': schema,
            'server.ts': String.raw`
const PLAN = /^\/api\/plans\/([^/]+)$/;
createServer(async (request, response) => {
    const { pathname } = new URL(request.url, 'http://x');
    const method = request.method;
    const user = sessionOf(request);
    if (pathname === '/api/login' && method === 'POST') return login(request, response);
    if (!user) return reply(response, 401, {});
    if (pathname === '/api/plans') {
        if (method === 'GET') return reply(response, 200, store.plans);
        if (method === 'POST') {
            const body = await read(request);
            if (!body.title || body.title.length > 40) return reply(response, 400, {});
            store.plans.push({ title: body.title });
            return reply(response, 201, {});
        }
    }
    const match = PLAN.exec(pathname);
    if (match && method === 'PATCH') {
        const plan = store.plans.find((item) => item.id === match[1]);
        if (user.role !== 'admin') return reply(response, 403, {});
        plan.state = 'done';
        return reply(response, 200, plan);
    }
    reply(response, 404, {});
});`,
        });
        expect(summary(catalog)).toEqual([
            { at: 'POST /api/login', needs: [], rules: [], effects: [] },
            { at: 'GET /api/plans', needs: ['session:user'], rules: [], effects: [] },
            {
                at: 'POST /api/plans',
                needs: ['session:user'],
                rules: ['title required', 'title maxlength=40'],
                effects: ['create plans'],
            },
            {
                at: 'PATCH /api/plans/:id',
                needs: ['session:user', 'role:admin'],
                rules: [],
                effects: ['read plans', 'update plans'],
            },
        ]);
    });
    it('reads tables, registrations and files of a framework', async () => {
        const catalog = await analyze({
            'server/table.ts': `
const list = () => [];
export const routes = [
    { method: 'GET', path: '/api/a', handler: list, role: 'admin' },
    { method: 'POST', path: '/api/a', handler: async (request) => request, auth: true },
];
export const keyed = { 'GET /api/b/:id': list };
route('DELETE', '/api/b/:id', list, { permission: 'b:delete' });
const client = { method: 'GET', url: '/api/not-an-endpoint' };`,
            'app/api/c/[id]/route.ts': `export async function GET() { return Response.json(await prisma.plan.findMany()); }`,
            'schema.prisma': `
model Plan {
  id      Int     @id @default(autoincrement())
  title   String  @unique
  note    String?
  ownerId Int
  owner   User    @relation(fields: [ownerId], references: [id])
}
model User { id Int @id
  plans Plan[]
}`,
        });
        expect(summary(catalog)).toMatchObject([
            { at: 'DELETE /api/b/:id', needs: ['permission:b:delete'] },
            { at: 'GET /api/a', needs: ['role:admin'] },
            { at: 'POST /api/a', needs: ['session:user'] },
            { at: 'GET /api/b/:id', needs: [] },
            { at: 'GET /api/c/:id', effects: ['read Plan'] },
        ]);
        expect(of(catalog, 'entity')[0]?.fields).toEqual([
            { name: 'id', type: 'Int', required: true, unique: true, refers: null },
            { name: 'title', type: 'String', required: true, unique: true, refers: null },
            { name: 'note', type: 'String', required: false, unique: false, refers: null },
            { name: 'ownerId', type: 'Int', required: true, unique: false, refers: 'User' },
        ]);
    });
    it('adds what a function puts before every address', async () => {
        const catalog = await analyze({
            'server/api.ts': `
function route(method, path, handle) {
    const pattern = new RegExp(\`^/v1/\${path.replaceAll(':name', '([^/]+)')}$\`);
    return { method, pattern, handle };
}
const add = (method, path, run) => table.push({ method, path: '/api' + path, run });
export const routes = [route('GET', 'runs/:name', () => [])];
add('POST', '/plans', () => []);`,
        });
        expect(summary(catalog).map(({ at }) => at)).toEqual([
            'GET /v1/runs/:name',
            'POST /api/plans',
        ]);
    });
    it('understands addresses that are written as patterns', () => {
        expect(pathOfRegex(String.raw`/^\/api\/plans\/(\d+)\/notes\/(?<noteId>[^/]+)\/?$/u`)).toBe(
            '/api/plans/:id/notes/:noteId'
        );
        expect(pathOfRegex(String.raw`/^\/api\/(plans|notes)$/`)).toBeUndefined();
    });
});

describe('rules of a request', () => {
    const refused = `
class HttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }
const bad = (message: string) => new HttpError(400, message);`;
    const cases: Readonly<Record<string, readonly [body: string, helpers: string]>> = {
        'where the request is handled': [
            `const title = typeof body.title === 'string' ? body.title.trim() : '';
            if (title === '' || title.length > 40) return c.json({}, 400);`,
            '',
        ],
        'only for what is accepted': [
            `if (body.title && body.title.length <= 40) { store.add(body.title); return c.json({}, 201); }
            return c.json({}, 422);`,
            '',
        ],
        'as an expression': [
            `const title = String(body.title).trim();
            return title !== '' && [...title].length < 41 ? c.json({}, 201) : c.json({}, 400);`,
            '',
        ],
        'in a function that throws': [
            `store.add(text(body, 'title', 40));`,
            `function text(from: Record<string, unknown>, key: string, max: number): string {
                const value = from[key];
                if (typeof value !== 'string' || value.trim() === '' || value.length > max) throw bad(key);
                return value;
            }`,
        ],
        'in a function that returns nothing': [
            `const title = text(body.title, 40);
            if (title === null) throw new Refused();`,
            `class Refused extends HttpError { constructor() { super(400, 'refused'); } }
            const text = (value: unknown, max: number) =>
                typeof value === 'string' && value !== '' && value.length <= max ? value : null;`,
        ],
        'in a function that names the problem': [
            `const problem = check(body.title);
            if (problem) return c.json({ problem }, Status.wrong);`,
            `const Status = { wrong: 400 } as const;
            function check(title: string) {
                if (title.trim() === '') return 'empty';
                if (title.length > 40) return 'long';
                return null;
            }`,
        ],
        'in a class': [
            `const title = new Reader(body).text('title', 40);`,
            `class Reader {
                constructor(private readonly body: Record<string, string>) {}
                text(key: string, max: number) {
                    const value = this.body[key];
                    if (!value || value.length > max) throw bad(key);
                    return value;
                }
            }`,
        ],
        'field by field': [
            `const input = read(body, { title: text(40) });`,
            `const text = (max: number) => (value: string) => {
                if (!value || value.length > max) throw bad('text');
                return value;
            };
            const read = (from, readers) =>
                Object.fromEntries(Object.entries(readers).map(([key, run]) => [key, run(from[key])]));`,
        ],
        'for an error that another place answers': [
            `if (!body.title || body.title.length > 40) throw new Unusable();`,
            `class Unusable extends Error {}
            app.onError((error, c) => error instanceof Unusable ? c.json({}, 400) : c.json({}, 500));`,
        ],
    };
    it.each(Object.entries(cases))('are read %s', async (_, [body, helpers]) => {
        const catalog = await analyze({
            'server.ts': `const app = new Hono();${refused}\n${helpers}
app.post('/plans', async (c) => { const body = await c.req.json(); ${body} return c.json({}, 201); });`,
        });
        expect(summary(catalog)[0]?.rules).toEqual(['title required', 'title maxlength=40']);
    });
    it('are kept as they are written', async () => {
        const catalog = await analyze({
            'server.ts': `const app = new Hono();${refused}
const between = (value: unknown, limits: { min?: number; max: number }) => {
    if (typeof value !== 'string') throw bad('type');
    const { length } = value.trim();
    if (length < (limits.min ?? 1) || length > limits.max) throw bad('length');
    return value;
};
app.post('/plans', async (c) => {
    const body = await c.req.json();
    const input = { title: between(body.title, { max: 40 }), code: between(body.code, { min: 3, max: 9 }) };
    if (body.note !== undefined && body.note.length > 200) throw bad('note');
    if (!Number.isInteger(body.seats) || body.seats < 1 || body.seats > 8) throw bad('seats');
    if (!['draft', 'open'].includes(body.state)) throw bad('state');
    if (input.title === stored.title) throw new HttpError(409, 'known');
    return c.json(input, 201);
});`,
        });
        expect(summary(catalog)[0]?.rules).toEqual([
            'title required',
            'title minlength=1',
            'title maxlength=40',
            'code required',
            'code minlength=3',
            'code maxlength=9',
            'note maxlength=200',
            'seats int',
            'seats min=1',
            'seats max=8',
            'state enum=draft|open',
        ]);
    });
    it('are not made up from other checks', async () => {
        const catalog = await analyze({
            'server.ts': `const app = new Hono();${refused}
app.post('/plans', async (c) => {
    const body = await c.req.json();
    const plan = store.find(body.planId);
    if (!plan) throw new HttpError(404, 'plan');
    if (plan.seats > 8) throw new HttpError(409, 'full');
    if (plan.title.length > 40) throw bad('stored');
    if (body.title.length > 40) console.warn('long');
    const limit = body.limit || 400;
    if (!body.quick) await sleep(400);
    const width = body.wide ? 100 : 400;
    return c.json({}, 201);
});`,
        });
        expect(summary(catalog)[0]?.rules).toEqual([]);
    });
});

describe('tables', () => {
    it('reads columns and their references', async () => {
        const catalog = await analyze({ 'db/schema.sql': schema });
        const [users, plans] = of(catalog, 'entity');
        expect(users?.fields.map(({ name, type, unique }) => [name, type, unique])).toEqual([
            ['id', 'integer', true],
            ['name', 'text', false],
            ['email', 'varchar(80)', true],
        ]);
        expect(plans).toMatchObject({ name: 'plans', place: { line: 4 } });
        expect(plans?.fields.map(({ name, required, refers }) => [name, required, refers])).toEqual(
            [
                ['id', true, null],
                ['owner_id', true, 'users'],
                ['title', true, null],
                ['state', false, null],
                ['note', false, null],
            ]
        );
    });
    it('tells what a statement does', () => {
        expect(effectsOf('INSERT INTO a SELECT * FROM b')).toEqual([
            { entity: 'a', effect: 'create' },
            { entity: 'b', effect: 'read' },
        ]);
        expect(effectsOf('DELETE FROM a WHERE id IN (SELECT id FROM b)')).toEqual([
            { entity: 'a', effect: 'delete' },
            { entity: 'b', effect: 'read' },
        ]);
    });
});

it('reads tests with their pages, names and state', async () => {
    const catalog = await analyze({
        'e2e/plans.spec.ts': `
const HOME = '/plans';
async function open(page) { await page.goto(HOME); }
test.describe('계획', () => {
    test.beforeEach(async ({ page }) => open(page));
    test('저장한다', async ({ page }) => {
        await page.getByLabel('제목').fill('봄');
        await page.getByRole('button', { name: '저장' }).click();
        await expect(page.getByText(/저장됨/)).toBeVisible();
    });
    test.skip('지운다', async ({ page }) => { await page.goto('http://localhost:3000/plans/3'); });
});
test('나중에', async () => { test.skip(); });`,
    });
    expect(
        of(catalog, 'test').map(({ title, status, pages, names }) => ({
            title,
            status,
            pages,
            names,
        }))
    ).toEqual([
        {
            title: '저장한다',
            status: 'active',
            pages: ['/plans'],
            names: ['제목', '저장', '저장됨'],
        },
        { title: '지운다', status: 'skipped', pages: ['/plans', '/plans/3'], names: [] },
        { title: '나중에', status: 'skipped', pages: [], names: [] },
    ]);
});

function git(root: string, ...args: readonly string[]): string {
    const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.test'];
    return execFileSync('git', [...identity, ...args], { cwd: root, encoding: 'utf8' }).trim();
}

describe('project', () => {
    const app = `import { createRoot } from 'react-dom/client';\ncreateRoot(document.body).render(<button>저장</button>);\n`;
    it('knows its commits without running anything of the repository', async () => {
        const root = await project({
            'src/main.tsx': app,
            'src/old.sql': 'CREATE TABLE a (id INT);',
        });
        const marker = path.join(root, 'marker');
        git(root, 'init', '-q');
        git(root, 'add', '.');
        git(root, 'commit', '-qm', 'one');
        const build = git(root, 'rev-parse', 'HEAD');
        await writeFile(path.join(root, 'src/old.sql'), 'CREATE TABLE a (id INT, b INT);');
        git(root, 'commit', '-qam', 'two');
        const script = path.join(root, '.git', 'run.sh');
        await writeFile(script, `#!/bin/sh\ntouch ${marker}\ncat\n`);
        await chmod(script, 0o755);
        for (const [name, value] of [
            ['core.fsmonitor', script],
            ['diff.external', script],
            ['filter.x.clean', script],
            ['diff.x.textconv', script],
        ] as const)
            git(root, 'config', name, value);
        await writeFile(path.join(root, '.gitattributes'), '*.sql filter=x diff=x\n');
        const analyzer = new TypeScriptAnalyzer(() => 1);
        await rm(marker, { force: true });
        const catalog = await analyzer.analyze({ path: root, build });
        expect(await readdir(root)).not.toContain('marker');
        expect(catalog).toMatchObject({
            revision: git(root, '-c', 'core.fsmonitor=false', 'rev-parse', 'HEAD'),
            build: { revision: build, relation: 'different' },
            changes: [
                { file: 'src/main.tsx', commit: build, sinceBuild: false },
                { file: 'src/old.sql', sinceBuild: true },
            ],
        });
        const missing = await analyzer.analyze({ path: root, build: 'nowhere' });
        expect(missing).toMatchObject({
            build: { revision: 'nowhere', relation: 'unknown' },
            warnings: ['source-build-unknown'],
        });
        expect(missing.changes.every(({ sinceBuild }) => sinceBuild === null)).toBe(true);
    });
    it('stays inside of the folder and leaves secrets alone', async () => {
        const outside = await project({ 'secret.ts': `export const title = 'OUTSIDE-VALUE';` });
        const key = ['sk', 'live', 'a1b2c3d4e5f6g7h8'].join('_');
        const root = await project({
            'src/main.tsx': app.replace('저장', `저장 ${key}`),
            'src/link.tsx': '',
            '.env': 'TOKEN=abc',
            'node_modules/x/index.ts': app,
            'dist/main.tsx': app,
            'src/big.min.js': app,
            'src/view.vue': '<template />',
        });
        await rm(path.join(root, 'src/link.tsx'));
        await symlink(path.join(outside, 'secret.ts'), path.join(root, 'src/link.tsx'));
        await symlink(outside, path.join(root, 'src/folder'));
        const catalog = await new TypeScriptAnalyzer(() => 1).analyze({ path: root });
        const text = JSON.stringify(catalog);
        expect(text).not.toContain(key);
        expect(text).not.toContain('OUTSIDE');
        expect(text).not.toContain(root);
        expect(catalog.files).toMatchObject({ read: 1, unsupported: 1 });
        expect(of(catalog, 'control').map(({ name }) => name)).toEqual(['저장 [private]']);
        await expect(
            new TypeScriptAnalyzer(() => 1).analyze({ path: path.join(root, 'nowhere') })
        ).rejects.toThrow('Source folder not found');
    });
    it('recognizes what nobody should read', () => {
        expect(
            ['.env.local', 'config/id_rsa', 'a/server.pem', '.git/config', 'a.d.ts'].every((file) =>
                forbidden(file)
            )
        ).toBe(true);
        expect(
            ['src/app.tsx', 'src/keys.ts', 'db/schema.sql'].some((file) => forbidden(file))
        ).toBe(false);
        expect(generated('/* @generated */\nx')).toBe(true);
        expect(generated('const a = 1;\n'.repeat(50))).toBe(false);
        expect(safeText('문의 kim@example.com')).toBe('문의 [private]');
        expect(safeText('src/components/plan-editor-dialog-2')).toBe(
            'src/components/plan-editor-dialog-2'
        );
        expect(safeText('/api/plans/{}/members')).toBe('/api/plans/{}/members');
    });
});
