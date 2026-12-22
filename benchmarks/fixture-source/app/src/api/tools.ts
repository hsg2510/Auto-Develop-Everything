import { api } from './client.js';

export interface Tool {
    readonly id: number;
    readonly name: string;
    readonly kind: string;
    readonly about: string;
    readonly available: boolean;
}
export interface Loan {
    readonly id: number;
    readonly tool: string;
    readonly due: string;
    readonly booked: boolean;
}

export async function fetchTools(): Promise<readonly Tool[]> {
    return (await api.get('/api/tools')) as Tool[];
}
export async function fetchTool(id: string): Promise<Tool> {
    return (await api.get(`/api/tools/${id}`)) as Tool;
}
export async function fetchChecks(toolId: number): Promise<string> {
    const checks = (await api.get(`/api/tools/${String(toolId)}/checks`)) as { note: string }[];
    return checks.map(({ note }) => note).join(', ');
}
export async function requestLoan(toolId: number, days: number): Promise<string> {
    await api.post('/api/loans', { toolId, days });
    return '안내대에서 받아 가시면 됩니다.';
}
export async function joinWaitlist(toolId: number): Promise<string> {
    await api.post(`/api/tools/${String(toolId)}/waits`);
    return '돌아오면 알려 드립니다.';
}

export async function fetchLoans(): Promise<readonly Loan[]> {
    return (await api.get('/api/loans')) as Loan[];
}
export async function changeLoan(id: number, change: 'book' | 'extend'): Promise<string> {
    await api.patch(`/api/loans/${String(id)}`, { change });
    return change === 'book' ? '반납 시간을 잡았습니다.' : '하루 늘렸습니다.';
}
