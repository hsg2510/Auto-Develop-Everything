import type { DatabaseSync } from 'node:sqlite';
import { HttpError, type Visitor } from './router.js';

const GRANTS: Readonly<Record<string, readonly string[]>> = {
    member: [],
    staff: ['loans:extend'],
    owner: ['loans:extend', 'stock:discard'],
};

/** 앞단에서 확인한 회원 번호로 사람을 찾는다. */
export function findVisitor(db: DatabaseSync, code: string, flags: readonly string[]): Visitor {
    const row = db.prepare('SELECT id, name, role FROM members WHERE code = ?').get(code);
    if (!row) throw new HttpError(401, '모르는 회원 번호입니다');
    const role = String(row['role']);
    return {
        id: Number(row['id']),
        name: String(row['name']),
        role,
        permissions: GRANTS[role] ?? [],
        flags,
    };
}
