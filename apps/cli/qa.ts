import path from 'node:path';
import type { Command } from 'commander';
import { createQaAgent, type QaAgent } from '@ade/bootstrap';
import { qaRequestSchema, type Provider, type QaGate } from '@ade/contracts';
import type { QaEvent, QaReceipt } from '@ade/ports';
import { interruptible } from './interrupt.js';
import { providerOption, type ProviderOptions } from './provider.js';

function log(line: string): void {
    process.stderr.write(line + '\n');
}
function print(value: unknown): void {
    process.stdout.write(JSON.stringify(value) + '\n');
}
function split(value: string): string[] {
    return value.split(',').map((item) => item.trim());
}
function describe(event: QaEvent): string {
    switch (event.kind) {
        case 'planned': {
            return `계획: 확인 ${String(event.charters)}건, 버그 재확인 ${String(event.retests)}건`;
        }
        case 'started': {
            return `${event.id} 시작`;
        }
        case 'signal': {
            return `${event.id} ${event.signal.kind}: ${event.signal.detail}`;
        }
        case 'finished': {
            return `${event.id} ${event.result}`;
        }
    }
}
function observe(event: QaEvent): void {
    log(`[qa] ${describe(event)}`);
}
/** The result without the parts that only the report files need. */
function summary({ report, files, bugFiles }: QaReceipt) {
    const { runId, stopReason, outcomes, bugs, gate } = report;
    const results = { passed: 0, bug: 0, suspected: 0, blocked: 0, skipped: 0 };
    for (const { result } of outcomes) results[result]++;
    return {
        runId,
        stopReason,
        ready: gate.ready,
        results,
        bugs: bugs.map(({ id, status, severity, title }) => ({ id, status, severity, title })),
        bugFiles,
        files,
    };
}
function remind(warnings: QaGate['warnings']): void {
    if (warnings.length === 0) return;
    log(
        `ade: 명세에서 고치면 좋은 문장이 ${String(warnings.length)}건 있습니다. 완료를 막지는 않습니다.`
    );
    for (const { file, line, message } of warnings) log(`  ${file}:${String(line)}  ${message}`);
}
function advise({ ready, blockers, warnings }: QaGate): void {
    remind(warnings);
    if (ready) {
        log('ade: 남은 일이 없습니다.');
        return;
    }
    log(`ade: 끝내기 전에 처리할 일이 ${String(blockers.length)}건 있습니다.`);
    for (const { id, message } of blockers) log(`  ${id}  ${message}`);
}

/** QA of a project under development, driven by its own documents and tests. */
export function addQaCommands(cli: Command): void {
    const qa = cli.command('qa').description('check a project against its feature documents');
    async function use(
        work: (agent: QaAgent, signal: AbortSignal) => Promise<void>,
        provider?: Provider
    ): Promise<void> {
        const { dataDir, progress } = cli.opts<{ dataDir: string; progress?: boolean }>();
        const agent = createQaAgent({
            root: dataDir,
            ...(provider === undefined ? {} : { provider }),
            ...(progress === true ? { observe } : {}),
        });
        try {
            await interruptible((signal) => work(agent, signal));
        } finally {
            await agent.close();
        }
    }
    const run = qa
        .command('run <url>')
        .description('use the running app and report what differs from the documents')
        .option('--project <folder>', 'folder that holds docs/specs and the tests', '.')
        .option('--ai', 'send document texts and page outlines to the configured provider')
        .addOption(providerOption())
        .option('--isolated', 'confirm that a target on another computer is a disposable test')
        .option('--only <ids>', 'features, criteria, questions or bugs, separated by commas', split)
        .option('--all', 'also repeat what a test or an earlier run has proved')
        .option('--workers <n>', 'parallel browsers (1-4)', Number)
        .option('--max-turns <n>', 'cap model calls per item', Number)
        .option('--max-steps <n>', 'cap browser steps per item', Number)
        .option('--max-duration-ms <n>', 'cap the time of the run', Number);
    run.action(async (url: string) => {
        const { provider, ...options } = run.opts<{ project: string } & ProviderOptions>();
        const request = qaRequestSchema.parse({
            ...options,
            project: path.resolve(options.project),
            url,
        });
        await use(async (agent, signal) => {
            const receipt = await agent.run.execute(request, signal);
            const report = summary(receipt);
            print(report);
            advise(receipt.report.gate);
            if (request.ai && (report.stopReason !== null || report.results.skipped > 0)) {
                log(
                    'ade: AI QA가 끝나지 않았습니다. 실행 보고서와 선택한 공급자의 연결 상태를 확인하세요.'
                );
                process.exitCode = 1;
            }
        }, provider);
    });
    const check = qa
        .command('check')
        .description('list missing tests, unverified items and open bugs; opens no browser')
        .option('--project <folder>', 'folder that holds docs/specs and the tests', '.');
    check.action(async () => {
        const { project } = check.opts<{ project: string }>();
        await use(async (agent) => {
            const gate = await agent.check.execute(path.resolve(project));
            print(gate);
            advise(gate);
            // A loop of agents stops only when this command succeeds.
            if (!gate.ready) process.exitCode = 1;
        });
    });
}
