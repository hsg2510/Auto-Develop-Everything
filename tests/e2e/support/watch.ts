import type { Page } from '@playwright/test';

/** Anything that the page should never do: fail, break its policy or leave this computer. */
export function watch(page: Page): string[] {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => {
        const text = message.text();
        // A stopped server is part of the test. Browsers report the failed request on their own.
        const expected = /net::ERR_(?:CONNECTION|INTERNET|INCOMPLETE)|401/u.test(text);
        if (message.type() === 'error' && !expected) problems.push(text);
    });
    page.on('request', (request) => {
        const { protocol, hostname } = new URL(request.url());
        if (protocol === 'http:' && hostname !== '127.0.0.1') problems.push(request.url());
    });
    return problems;
}
