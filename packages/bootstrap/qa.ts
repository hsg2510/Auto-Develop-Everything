import type { CheckQa, QaAdvisorPort, QaEvent, RunQa } from '@ade/ports';
import { CheckQaHandler, RunQaHandler } from '@ade/qa';
import { QaBrowserRuntime } from '@ade/qa-browser';
import { ProjectFiles, QaArchiveFiles } from '@ade/qa-files';
import { EnvironmentAccounts } from './credentials.js';
import { NetworkTargetGuard } from './target.js';

// Loaded only once a question is asked, so that a check of the documents needs no provider.
const loadAdvisor = async (): Promise<QaAdvisorPort> => {
    const { CodexQaAdvisor } = await import('@ade/codex-cli');
    return new CodexQaAdvisor();
};
const codex: QaAdvisorPort = {
    async next(turn, signal) {
        const advisor = await loadAdvisor();
        return advisor.next(turn, signal);
    },
    async review(claim, signal) {
        const advisor = await loadAdvisor();
        return advisor.review(claim, signal);
    },
};
export interface QaAgentOptions {
    readonly root?: string;
    readonly advisor?: QaAdvisorPort;
    readonly observe?: (event: QaEvent) => void;
}
export interface QaAgent {
    readonly run: RunQa;
    readonly check: CheckQa;
    close(): Promise<void>;
}
export function createQaAgent(options: QaAgentOptions = {}): QaAgent {
    const guard = new NetworkTargetGuard();
    const project = new ProjectFiles();
    const browsers = new QaBrowserRuntime({
        accounts: new EnvironmentAccounts(),
        reachable: (url) => guard.check(url, true),
    });
    const run = new RunQaHandler({
        project,
        guard,
        archive: new QaArchiveFiles(options.root ?? '.ade'),
        advisor: options.advisor ?? codex,
        browser: () => browsers.browser(),
        clock: { now: () => Date.now() },
        ...(options.observe === undefined ? {} : { observe: options.observe }),
    });
    return { run, check: new CheckQaHandler(project), close: () => browsers.close() };
}
