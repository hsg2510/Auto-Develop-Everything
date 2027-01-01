import path from 'node:path';
import type { Command } from 'commander';
import { createBrowserQa } from '@ade/bootstrap';
import { browserQaRequestSchema, type ExploreReport } from '@ade/contracts';
import type { ExploreEvent, ExploreReceipt } from '@ade/ports';
import { interruptible } from './interrupt.js';
import { dataDirOf } from './place.js';

interface ExploreOptions {
    readonly project: string;
    readonly isolated?: boolean;
    readonly maxSteps?: number;
    readonly maxDurationMs?: number;
    readonly seed?: number;
    readonly history: boolean;
}
/** A CI tells a bug in the app from a run that could not find out. */
const exitCodes: Readonly<Record<ExploreReport['verdict'], number>> = {
    passed: 0,
    failed: 1,
    incomplete: 2,
};

function log(line: string): void {
    process.stderr.write(line + '\n');
}
function describe(event: ExploreEvent): string {
    switch (event.kind) {
        case 'visit': {
            return `${event.start} 방문`;
        }
        case 'acted': {
            return event.trouble === undefined ? '행동' : `행동 중단: ${event.trouble}`;
        }
        case 'found': {
            return `${event.invariant} ${event.status}`;
        }
    }
}
/** Whatever may come from the page stays in the report, because logs of a CI are kept. */
function summaryOf({ report, files }: ExploreReceipt): Readonly<Record<string, unknown>> {
    const { runId, seed, verdict, stopReason, visits, performed, unavailable } = report;
    let untried = 0;
    for (const screen of report.screens) untried += screen.untried;
    const findings = report.findings.map(({ id, invariant, title, criterion, status }) => ({
        id,
        invariant,
        title,
        criterion,
        status,
    }));
    const counts = { visits, performed, unavailable, untried, screens: report.screens.length };
    const head = { mode: 'explore', runId, seed, verdict, stopReason };
    return { ...head, ...counts, findings, problems: report.problems.length, files };
}
function conclude(receipt: ExploreReceipt): void {
    const { verdict, findings, problems } = receipt.report;
    process.stdout.write(JSON.stringify(summaryOf(receipt)) + '\n');
    for (const { id, title, status } of findings)
        log(`  ${id}  ${status === 'reproduced' ? '재현됨' : '의심'}  ${title}`);
    if (problems.length > 0)
        log(`  확인하지 못한 것 ${String(problems.length)}건. 내용은 보고서에만 있습니다.`);
    log(`ade: 브라우저 자율 탐색 판정: ${verdict}. 자세한 내용: ${receipt.files.at(-1) ?? ''}`);
    process.exitCode = exitCodes[verdict];
}

/** `qa explore`: for a CI that calls it. Nothing else in ADE starts it. */
export function addBrowserQa(qa: Command): void {
    const cli = qa.parent;
    if (!cli) throw new Error('The qa command has to belong to a program');
    const explore = qa
        .command('explore <url>')
        .description('explore a disposable app with the code in .ade/browser-qa; uses no AI')
        .option('--project <folder>', 'folder that holds .ade/browser-qa', '.')
        .option('--isolated', 'confirm that a target on another computer is a disposable test')
        .option('--max-steps <n>', 'cap the explored actions (default: 100)', Number)
        .option('--max-duration-ms <n>', 'cap the time of the run (default: 300000)', Number)
        .option('--seed <n>', 'repeat the choices of an earlier run', Number)
        .option('--no-history', 'neither read nor write what earlier runs have tried');
    explore.action(async (url: string) => {
        const { project, ...options } = explore.opts<ExploreOptions>();
        const request = browserQaRequestSchema.parse({
            ...options,
            project: path.resolve(project),
            url,
        });
        const { progress } = cli.opts<{ progress?: boolean }>();
        const browserQa = createBrowserQa({
            root: dataDirOf(cli, project),
            ...(progress === true
                ? {
                      observe: (event: ExploreEvent) => {
                          log(`[explore] ${describe(event)}`);
                      },
                  }
                : {}),
        });
        try {
            await interruptible(async (signal) => {
                conclude(await browserQa.execute(request, signal));
            });
        } finally {
            await browserQa.close();
        }
    });
}
