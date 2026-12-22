import type { DatabaseSync } from 'node:sqlite';
import { whole } from '../checks.js';
import { HttpError, Router, done, ok, type Visitor } from '../router.js';

function takeTool(db: DatabaseSync, toolId: number): void {
    const tool = db.prepare('SELECT available FROM tools WHERE id = ?').get(toolId);
    if (tool?.['available'] !== 1) throw new HttpError(409, '이미 나간 공구입니다');
    db.prepare('UPDATE tools SET available = 0 WHERE id = ?').run(toolId);
}
function lend(db: DatabaseSync, visitor: Visitor, toolId: number, days: number): void {
    takeTool(db, toolId);
    db.prepare(
        "INSERT INTO loans (tool_id, member_id, due) VALUES (?, ?, date('now', ? || ' days'))"
    ).run(toolId, visitor.id, days);
}

export function loanRoutes(db: DatabaseSync): Router {
    const router = new Router();

    router.get('/', ({ visitor }) => {
        const rows = db
            .prepare(
                `SELECT loans.id, tools.name AS tool, loans.due, loans.booked
                 FROM loans JOIN tools ON tools.id = loans.tool_id
                 WHERE loans.member_id = ?`
            )
            .all(visitor.id);
        return ok(rows.map((row) => ({ ...row, booked: row['booked'] === 1 })));
    });

    router.post('/', ({ body, visitor }) => {
        const toolId = whole(body, 'toolId', { min: 1, max: 99_999 });
        const days = whole(body, 'days', { min: 1, max: 14 });
        lend(db, visitor, toolId, days);
        return done;
    });

    router.patch('/:loanId', ({ body, params, visitor }) => {
        if (body['change'] === 'extend' && !visitor.permissions.includes('loans:extend'))
            throw new HttpError(403, '늘려 쓸 수 없는 분입니다');
        const change = body['change'] === 'extend' ? "due = date(due, '+1 day')" : 'booked = 1';
        db.prepare(`UPDATE loans SET ${change} WHERE id = ? AND member_id = ?`).run(
            params['loanId'] ?? '',
            visitor.id
        );
        return done;
    });

    return router;
}
