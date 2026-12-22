import type { DatabaseSync } from 'node:sqlite';
import { text } from '../checks.js';
import { HttpError, Router, done, ok, type ApiRequest, type Reply } from '../router.js';

const SEATS = 3;
const SLOTS = new Set(['morning', 'afternoon', 'evening']);

export function benchRoutes(db: DatabaseSync): Router {
    const router = new Router();
    router.get('/free', ({ query }) => {
        const slot = query.get('slot') ?? '';
        if (!SLOTS.has(slot)) throw new HttpError(400, 'slot');
        const row = db
            .prepare('SELECT count(*) AS taken FROM bench_bookings WHERE bench = ? AND slot = ?')
            .get(query.get('bench') ?? '', slot);
        return ok({ free: SEATS - Number(row?.['taken'] ?? 0) });
    });
    router.post('/helpers', ({ body, visitor }) => {
        const slot = text(body, 'slot', { max: 10 });
        db.prepare('INSERT INTO helper_calls (member_id, slot) VALUES (?, ?)').run(
            visitor.id,
            slot
        );
        return done;
    });
    return router;
}

function createRepair(db: DatabaseSync, { body, visitor }: ApiRequest): Reply {
    const { item, kind, symptom } = body;
    if (typeof item !== 'string' || item.trim() === '' || item.length > 40)
        throw new HttpError(400, 'item');
    if (typeof kind !== 'string') throw new HttpError(400, 'kind');
    if (typeof symptom === 'string' && symptom.length > 200) throw new HttpError(400, 'symptom');
    db.prepare('INSERT INTO repairs (member_id, item, kind, symptom) VALUES (?, ?, ?, ?)').run(
        visitor.id,
        item,
        kind,
        typeof symptom === 'string' ? symptom : null
    );
    return { status: 201 };
}
export function repairRoutes(db: DatabaseSync): Router {
    const router = new Router();
    router.get('/', ({ visitor }) =>
        ok(db.prepare('SELECT id, item, status FROM repairs WHERE member_id = ?').all(visitor.id))
    );
    router.post('/', (request) => createRepair(db, request));
    router.delete('/:repairId', ({ params, visitor }) => {
        db.prepare("DELETE FROM repairs WHERE id = ? AND member_id = ? AND status = 'waiting'").run(
            params['repairId'] ?? '',
            visitor.id
        );
        return done;
    });
    return router;
}

export function courseRoutes(db: DatabaseSync): Router {
    const router = new Router();
    router.get('/', () => ok(db.prepare('SELECT * FROM courses').all()));
    router.post('/:courseId/seats', ({ params, visitor }) => {
        const courseId = params['courseId'] ?? '';
        const { changes } = db
            .prepare('UPDATE courses SET seats = seats - 1 WHERE id = ? AND seats > 0')
            .run(courseId);
        if (changes === 0) throw new HttpError(409, '자리가 없습니다');
        db.prepare('INSERT INTO course_seats (course_id, member_id) VALUES (?, ?)').run(
            courseId,
            visitor.id
        );
        return done;
    });
    return router;
}
