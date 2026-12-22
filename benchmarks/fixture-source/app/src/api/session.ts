import type { Session } from '../session/session.js';
import { api } from './client.js';

export async function loadSession(): Promise<Session> {
    return (await api.get('/api/me')) as Session;
}
