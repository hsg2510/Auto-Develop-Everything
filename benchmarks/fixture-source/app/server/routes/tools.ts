import type { DatabaseSync } from 'node:sqlite';
import { requireRole } from '../guards.js';
import { HttpError, Router, done, ok } from '../router.js';

function toTool(row: Record<string, unknown>) {
    return { ...row, available: row['available'] === 1 };
}

export function toolRoutes(db: DatabaseSync): Router {
    const router = new Router();

    router.get('/', () => {
        const rows = db.prepare('SELECT * FROM tools ORDER BY name').all();
        return ok(rows.map((row) => toTool(row)));
    });

    router.get('/:toolId', ({ params }) => {
        const row = db.prepare('SELECT * FROM tools WHERE id = ?').get(params['toolId'] ?? '');
        if (!row) throw new HttpError(404, '없는 공구입니다');
        return ok(toTool(row));
    });

    router.get('/:toolId/checks', requireRole('staff', 'owner'), ({ params }) =>
        ok(
            db
                .prepare('SELECT note, checked_on FROM tool_checks WHERE tool_id = ?')
                .all(params['toolId'] ?? '')
        )
    );

    router.post('/:toolId/waits', ({ params, visitor }) => {
        db.prepare(
            `INSERT INTO tool_waits (tool_id, member_id, since)
             VALUES (?, ?, date('now'))`
        ).run(params['toolId'] ?? '', visitor.id);
        return done;
    });

    return router;
}
