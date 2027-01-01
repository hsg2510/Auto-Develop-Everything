import type { Provider, Spec, TestCase } from '@ade/contracts';
import type { MapSummaryPort } from '@ade/ports';
import { checkedMap, developmentGate } from '@ade/qa';
import { projectWithChecks, type EvidenceOptions } from './qa-agent.js';

const summaries: Record<Provider, () => Promise<MapSummaryPort>> = {
    async claude() {
        const { ClaudeSummary } = await import('@ade/claude-cli');
        return new ClaudeSummary();
    },
    async codex() {
        const { CodexSummary } = await import('@ade/codex-cli');
        return new CodexSummary();
    },
};
export function summaryOf(provider: Provider): Promise<MapSummaryPort> {
    return summaries[provider]();
}
export function mapSnapshot(
    root: string,
    development = false,
    options?: EvidenceOptions
): Promise<{ specs: readonly Spec[]; tests: readonly TestCase[] }> {
    return checkedMap(projectWithChecks(options), root, development);
}

export async function checkDevelopment(
    root: string,
    options?: EvidenceOptions
): Promise<ReturnType<typeof developmentGate>> {
    return developmentGate(await projectWithChecks(options).load(root));
}
