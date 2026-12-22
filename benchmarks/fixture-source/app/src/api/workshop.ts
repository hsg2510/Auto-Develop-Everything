import { MAP_KEY } from '../config/keys.js';
import { api } from './client.js';

export interface Repair {
    readonly id: number;
    readonly item: string;
    readonly status: 'waiting' | 'working' | 'done';
}
export interface RepairDraft {
    readonly item: string;
    readonly kind: string;
    readonly symptom: string;
    readonly agreed: boolean;
}
export interface Course {
    readonly id: number;
    readonly title: string;
    readonly level: 'first' | 'next';
    readonly about: string;
    readonly seats: number;
}
export interface NoticeSettings {
    readonly beforeDue: boolean;
    readonly courseNews: boolean;
    readonly way: string;
}

export async function findSeats(bench: string, slot: string): Promise<string> {
    const query = new URLSearchParams({ bench, slot });
    const { free } = (await api.get(`/api/benches/free?${query.toString()}`)) as { free: number };
    return `남은 자리 ${String(free)}곳`;
}
export async function callHelper(slot: string): Promise<string> {
    await api.post('/api/benches/helpers', { slot });
    return '도우미가 작업대로 갑니다.';
}

export async function fetchRepairs(): Promise<readonly Repair[]> {
    return (await api.get('/api/repairs')) as Repair[];
}
export async function createRepair(draft: RepairDraft): Promise<void> {
    await api.post('/api/repairs', draft);
}
export async function cancelRepair(id: number): Promise<string> {
    await api.remove(`/api/repairs/${String(id)}`);
    return '접수를 거두었습니다.';
}

export async function quoteBoard(wood: string, width: number): Promise<string> {
    const query = `wood=${wood}&width=${String(width)}`;
    const { won } = (await api.get('/api/cutting/quote?' + query)) as { won: number };
    return `예상 비용 ${won.toLocaleString('ko')}원`;
}

export async function fetchCourses(): Promise<readonly Course[]> {
    return (await api.get('/api/courses')) as Course[];
}
export async function takeSeat(courseId: number): Promise<string> {
    await api.post(`/api/courses/${String(courseId)}/seats`);
    return '자리를 잡았습니다.';
}
export async function findRoom(): Promise<string> {
    const { room } = (await api.get(`/api/places/room?key=${MAP_KEY}`)) as { room: string };
    return room;
}

export async function fetchNotices(): Promise<NoticeSettings> {
    return (await api.get('/api/notices')) as NoticeSettings;
}
export async function saveNotices(settings: NoticeSettings): Promise<string> {
    await api.put('/api/notices', settings);
    return '그대로 해 두겠습니다.';
}
