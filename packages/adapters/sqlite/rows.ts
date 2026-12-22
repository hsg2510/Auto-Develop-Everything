import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import type { RunRef } from '@ade/ports';

export type Row = Record<string, SQLOutputValue>;

export function readText(row: Row, column: string): string {
    const value = row[column];
    if (typeof value !== 'string') throw new Error('Invalid persisted payload');
    return value;
}

export function readNumber(row: Row, column: string): number {
    const value = row[column];
    if (typeof value !== 'number') throw new Error('Invalid persisted payload');
    return value;
}

export function readJson(row: Row, column: string): unknown {
    return JSON.parse(readText(row, column));
}

export function findRun(db: DatabaseSync, ref: RunRef): { revision: number; stopped: boolean } {
    const row = db
        .prepare('SELECT revision,stopped FROM run WHERE service_id=? AND id=?')
        .get(ref.serviceId, ref.runId);
    if (!row) throw new Error('Run not found');
    return { revision: readNumber(row, 'revision'), stopped: row['stopped'] !== 0 };
}
