import { isDeepStrictEqual } from 'node:util';
import type { Command } from 'commander';
import { mapSnapshot, saveMap, summaryOf, type EvidenceOptions } from '@ade/bootstrap';
import type { MapSummaryPort } from '@ade/ports';
import { interruptible } from './interrupt.js';
import { providerOption, type ProviderOptions } from './provider.js';
import { evidenceOptions } from './qa-agent.js';
import { renderMap } from './map-html.js';

export async function publishMap(
    root: string,
    signal: AbortSignal,
    model?: MapSummaryPort,
    development = false,
    evidence?: EvidenceOptions
): Promise<void> {
    const snapshot = await mapSnapshot(root, development, evidence);
    const summaries = new Map<string, string>();
    if (model) {
        for (const spec of snapshot.specs) {
            signal.throwIfAborted();
            summaries.set(
                spec.id,
                await model.summarize(
                    spec.title,
                    spec.criteria.map((c) => c.title),
                    signal
                )
            );
        }
    }
    const html = renderMap(snapshot.specs, snapshot.tests, summaries);
    if (!isDeepStrictEqual(snapshot, await mapSnapshot(root, development, evidence)))
        throw new Error('Map changed');
    signal.throwIfAborted();
    await saveMap(root, html);
}

export function addCodeMap(cli: Command): void {
    const map = cli
        .command('code-map')
        .option('--development', 'use development evidence while CI checks are pending')
        .description('link ready specs to code and verification evidence')
        .option('--ai', 'summarize feature and criterion titles with the selected provider')
        .addOption(providerOption());
    evidenceOptions(map);
    map.action(async () => {
        const { provider, ai, development, ...evidence } = map.opts<
            ProviderOptions & EvidenceOptions & { ai?: boolean; development?: boolean }
        >();
        await interruptible(async (signal) => {
            await publishMap(
                process.cwd(),
                signal,
                ai === true ? await summaryOf(provider) : undefined,
                development,
                evidence
            );
            process.stdout.write('docs/code-map.html\n');
        });
    });
}
