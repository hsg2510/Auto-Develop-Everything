import type { DatabaseSync } from 'node:sqlite';
import { text, whole } from '../checks.js';
import { HttpError, Router, done, ok } from '../router.js';

export function stockRoutes(db: DatabaseSync): Router {
    const router = new Router();
    router.get('/', () => ok(db.prepare('SELECT * FROM stock_items ORDER BY name').all()));
    router.post('/', ({ body }) => {
        const name = text(body, 'name', { min: 1, max: 30 });
        const amount = whole(body, 'amount', { min: 1, max: 500 });
        db.prepare('INSERT INTO stock_items (name, amount) VALUES (?, ?)').run(name, amount);
        return done;
    });
    router.delete('/:itemId', ({ params, visitor }) => {
        if (!visitor.permissions.includes('stock:discard'))
            throw new HttpError(403, '창고지기만 버릴 수 있습니다');
        db.prepare('DELETE FROM stock_items WHERE id = ?').run(params['itemId'] ?? '');
        return done;
    });
    return router;
}

export function laserRoutes(db: DatabaseSync): Router {
    const router = new Router();
    router.get('/jobs', () => ok(db.prepare('SELECT id, title FROM laser_jobs').all()));
    router.post('/jobs', ({ body, visitor }) => {
        db.prepare('INSERT INTO laser_jobs (member_id, title) VALUES (?, ?)').run(
            visitor.id,
            text(body, 'title', { min: 1, max: 60 })
        );
        return done;
    });
    return router;
}
