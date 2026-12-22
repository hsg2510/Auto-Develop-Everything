import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { requireFlag, requireRole } from './guards.js';
import { findVisitor } from './people.js';
import { HttpError, Router, done, ok, type Reply } from './router.js';
import { loanRoutes } from './routes/loans.js';
import { laserRoutes, stockRoutes } from './routes/staff.js';
import { toolRoutes } from './routes/tools.js';
import { benchRoutes, courseRoutes, repairRoutes } from './routes/workshop.js';

function openDatabase(): DatabaseSync {
    const db = new DatabaseSync(':memory:');
    for (const file of ['schema.sql', 'seed.sql'])
        db.exec(readFileSync(new URL('../db/' + file, import.meta.url), 'utf8'));
    return db;
}
function routes(db: DatabaseSync): Router {
    const app = new Router();
    app.get('/api/me', ({ visitor }) => ok(visitor));
    app.use('/api/tools', toolRoutes(db));
    app.use('/api/loans', loanRoutes(db));
    app.use('/api/benches', benchRoutes(db));
    app.use('/api/repairs', repairRoutes(db));
    app.use('/api/courses', courseRoutes(db));
    app.get('/api/cutting/quote', ({ query }) => {
        const price = db
            .prepare('SELECT won_per_cm FROM wood_prices WHERE wood = ?')
            .get(query.get('wood') ?? '');
        if (!price) throw new HttpError(400, 'wood');
        return ok({ won: Number(price['won_per_cm']) * Number(query.get('width') ?? 0) });
    });
    app.get('/api/places/room', () => ok({ room: '이층 안쪽 방입니다.' }));
    app.get('/api/notices', ({ visitor }) => {
        const row = db.prepare('SELECT * FROM notice_settings WHERE member_id = ?').get(visitor.id);
        return ok({
            beforeDue: row?.['before_due'] === 1,
            courseNews: row?.['course_news'] === 1,
            way: row?.['way'],
        });
    });
    app.put('/api/notices', ({ body, visitor }) => {
        db.prepare(
            'UPDATE notice_settings SET before_due = ?, course_news = ?, way = ? WHERE member_id = ?'
        ).run(
            Number(body['beforeDue'] === true),
            Number(body['courseNews'] === true),
            body['way'] === 'card' ? 'card' : 'app',
            visitor.id
        );
        return done;
    });
    app.use('/api/stock', requireRole('staff', 'owner'), stockRoutes(db));
    app.use('/api/laser', requireFlag('laser-cutting'), laserRoutes(db));
    app.get('/api/board', () => {
        const rows = db.prepare('SELECT bench, slot FROM bench_bookings').all();
        return ok(rows.map((row) => `${String(row['bench'])} · ${String(row['slot'])}`));
    });
    return app;
}

export interface Question {
    readonly method: string;
    readonly url: string;
    readonly body: Readonly<Record<string, unknown>>;
    /** 앞단이 확인한 회원 번호. */
    readonly member: string;
}
export type Api = (question: Question) => Reply;

/** 자료는 메모리에만 두므로 다시 띄우면 처음으로 돌아간다. */
export function createApi(options: { readonly flags: readonly string[] }): Api {
    const db = openDatabase();
    const router = routes(db);
    return ({ method, url, body, member }) => {
        const { pathname, searchParams } = new URL(url, 'http://localhost');
        try {
            const visitor = findVisitor(db, member, options.flags);
            const request = { method, path: pathname, query: searchParams, body, visitor };
            return router.handle({ ...request, params: {} }) ?? { status: 404 };
        } catch (error) {
            if (error instanceof HttpError)
                return { status: error.status, data: { error: error.message } };
            throw error;
        }
    };
}
