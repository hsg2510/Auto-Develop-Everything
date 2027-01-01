import type { Provider } from '@ade/contracts';
import type { CheckQa, QaAdvisorPort, QaEvent, RunQa } from '@ade/ports';
import { CheckQaHandler, RunQaHandler } from '@ade/qa';
import { QaBrowserRuntime } from '@ade/qa-browser';
import { projectWithChecks, type EvidenceOptions } from './qa-agent.js';
import { QaArchiveFiles } from '@ade/qa-files';
import { EnvironmentAccounts } from './credentials.js';
import { advisorOf, DEFAULT_PROVIDER } from './providers.js';
import { NetworkTargetGuard } from './target.js';

export interface QaAgentOptions extends EvidenceOptions {
    readonly root?: string;
    /** Which installed CLI is asked. */
    readonly provider?: Provider;
    /** Used in place of the installed CLIs. */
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
    const project = projectWithChecks(options);
    const browsers = new QaBrowserRuntime({
        accounts: new EnvironmentAccounts(),
        reachable: (url) => guard.check(url, true),
    });
    const run = new RunQaHandler({
        project,
        guard,
        archive: new QaArchiveFiles(options.root ?? '.ade'),
        advisor: options.advisor ?? advisorOf(options.provider ?? DEFAULT_PROVIDER),
        browser: () => browsers.browser(),
        clock: { now: () => Date.now() },
        ...(options.observe === undefined ? {} : { observe: options.observe }),
    });
    return { run, check: new CheckQaHandler(project), close: () => browsers.close() };
}
