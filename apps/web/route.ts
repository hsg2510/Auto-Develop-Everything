import { useSyncExternalStore } from 'react';

export type Route =
    | { readonly page: 'runs' }
    | { readonly page: 'run'; readonly runId: string }
    | {
          readonly page: 'compare';
          readonly serviceId: string;
          readonly head: string;
          readonly base: string | undefined;
      };

export function parseRoute(hash: string): Route {
    const [page, first, head, base] = hash.replace(/^#\/?/u, '').split('/');
    if (page === 'runs' && first !== undefined) return { page: 'run', runId: first };
    if (page === 'compare' && first !== undefined && head !== undefined)
        return { page: 'compare', serviceId: first, head, base };
    return { page: 'runs' };
}
export const links = {
    runs: '#/',
    run: (runId: string): string => '#/runs/' + runId,
    compare: (serviceId: string, head: string, base?: string): string =>
        ['#/compare', serviceId, head, ...(base === undefined ? [] : [base])].join('/'),
};
function subscribe(listener: () => void): () => void {
    globalThis.addEventListener('hashchange', listener);
    return () => {
        globalThis.removeEventListener('hashchange', listener);
    };
}
export function useHash(): string {
    return useSyncExternalStore(subscribe, () => location.hash);
}
