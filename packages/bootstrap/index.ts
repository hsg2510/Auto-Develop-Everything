import { PlaywrightAdapter } from '@ade/playwright-adapter';
import { SQLiteRunStoreAdapter } from '@ade/sqlite';
import { FileSystemAdapter } from '@ade/filesystem';

import { TimedModelDecorator, ValidatedModelProvider } from '@ade/analysis';
import { ReportBundleRenderer } from '@ade/reporting';
import type { ModelProviderPort, RunObserver } from '@ade/ports';
import { FeatureMapAgentFacade } from '@ade/sdk';
import { StartExplorationHandler, BuildReportHandler } from '@ade/use-cases';
import { NetworkTargetGuard } from './target.js';

// No model adapter or credentials are loaded for local-only runs and report exports.
const codex: ModelProviderPort = {
    async propose(input, signal) {
        const { CodexCliAdapter } = await import('@ade/codex-cli');
        return new CodexCliAdapter().propose(input, signal);
    },
};
export interface AgentOptions {
    readonly root?: string;
    readonly model?: ModelProviderPort;
    readonly observers?: readonly RunObserver[];
    readonly onModelTime?: (durationMs: number) => void;
}
export function createAgent(options: AgentOptions = {}): FeatureMapAgentFacade {
    const root = options.root ?? '.ade';
    const store = new SQLiteRunStoreAdapter(root);
    const files = new FileSystemAdapter(root);
    const clock = { now: () => Date.now() };
    const report = new BuildReportHandler(store, files, new ReportBundleRenderer());
    const provider = new ValidatedModelProvider(options.model ?? codex);
    const model = options.onModelTime
        ? new TimedModelDecorator(provider, clock.now, options.onModelTime)
        : provider;
    const start = new StartExplorationHandler(
        {
            store,
            files,
            clock,
            model,
            guard: new NetworkTargetGuard(),
            observers: options.observers ?? [],
            browser: () => new PlaywrightAdapter(),
        },
        report
    );
    return new FeatureMapAgentFacade(start, report, store);
}
