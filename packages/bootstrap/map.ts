import type { Provider, Spec, TestCase } from '@ade/contracts';
import type { MapSummaryPort } from '@ade/ports';
import { checkedMap } from '@ade/qa';
import { ProjectFiles } from '@ade/qa-files';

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
    root: string
): Promise<{ specs: readonly Spec[]; tests: readonly TestCase[] }> {
    return checkedMap(new ProjectFiles(), root);
}
