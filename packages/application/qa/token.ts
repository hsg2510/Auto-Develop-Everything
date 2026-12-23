import { randomUUID } from 'node:crypto';

/** Short enough for a narrow field. Starts with letters, so that no field reads it as a number. */
export function uniqueToken(): string {
    return 'qa' + randomUUID().slice(0, 6);
}
