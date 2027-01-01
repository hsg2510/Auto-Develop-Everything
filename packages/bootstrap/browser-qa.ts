import type { ExploreApp, ExploreEvent } from '@ade/ports';
import { ExploreAppHandler } from '@ade/qa';
import { QaBrowserRuntime } from '@ade/qa-browser';
import { BrowserQaFiles } from '@ade/qa-files';
import { SandboxedChecks, SandboxedExplorer } from '@ade/qa-sandbox';
import { EnvironmentAccounts } from './credentials.js';
import { NetworkTargetGuard } from './target.js';

export interface BrowserQaOptions {
    /** Holds reports and the history, outside of version control. */
    readonly root: string;
    readonly observe?: (event: ExploreEvent) => void;
}
export interface BrowserQa extends ExploreApp {
    close(): Promise<void>;
}
/** Explores a service with the code in `.ade/browser-qa` of its project. */
export function createBrowserQa({ root, observe }: BrowserQaOptions): BrowserQa {
    const guard = new NetworkTargetGuard();
    const browsers = new QaBrowserRuntime({
        accounts: new EnvironmentAccounts(),
        reachable: (url) => guard.check(url, true),
    });
    const sandbox = new SandboxedChecks();
    const handler = new ExploreAppHandler({
        guard,
        files: new BrowserQaFiles(root),
        host: new SandboxedExplorer(() => sandbox.ready()),
        browser: () => browsers.browser(),
        clock: { now: () => Date.now() },
        ...(observe === undefined ? {} : { observe }),
    });
    return {
        execute: (request, signal) => handler.execute(request, signal),
        close: () => browsers.close(),
    };
}
