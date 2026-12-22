export class ApiError extends Error {
    constructor(readonly status: number) {
        super('API ' + String(status));
    }
}

async function request(method: string, path: string, body?: unknown): Promise<unknown> {
    const response = await fetch(path, {
        method,
        ...(body === undefined
            ? {}
            : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
    if (!response.ok) throw new ApiError(response.status);
    return response.status === 204 ? undefined : response.json();
}

export const api = {
    get: (path: string): Promise<unknown> => request('GET', path),
    post: (path: string, body?: unknown): Promise<unknown> => request('POST', path, body),
    put: (path: string, body: unknown): Promise<unknown> => request('PUT', path, body),
    patch: (path: string, body: unknown): Promise<unknown> => request('PATCH', path, body),
    remove: (path: string): Promise<unknown> => request('DELETE', path),
};
