import { api } from './client.js';

export interface StockItem {
    readonly id: number;
    readonly name: string;
    readonly amount: number;
}

export async function fetchStock(): Promise<readonly StockItem[]> {
    return (await api.get('/api/stock')) as StockItem[];
}
export async function addStock(name: string, amount: number): Promise<string> {
    await api.post('/api/stock', { name, amount });
    return '창고에 넣었습니다.';
}
export async function discardStock(id: number): Promise<string> {
    await api.remove('/api/stock/' + String(id));
    return '창고에서 뺐습니다.';
}

export async function fetchJobs(): Promise<readonly { id: number; title: string }[]> {
    return (await api.get('/api/laser/jobs')) as { id: number; title: string }[];
}
export async function startJob(title: string): Promise<string> {
    await api.post('/api/laser/jobs', { title });
    return '차례가 되면 시작합니다.';
}
export async function fetchBoard(): Promise<readonly string[]> {
    return (await api.get('/api/board')) as string[];
}
