#!/usr/bin/env node
import { Command, Option } from 'commander';
import { createAgent } from '@ade/bootstrap';
import { requestSchema, type Format, type Receipt, type RunEvent } from '@ade/contracts';
import type { RunObserver } from '@ade/ports';
class ProgressObserver implements RunObserver {
    #seq = 0;
    onEvent(event: RunEvent): Promise<void> {
        if (event.seq > this.#seq) {
            this.#seq = event.seq;
            process.stderr.write(`[${event.runId} #${String(event.seq)}] ${event.kind}\n`);
        }
        return Promise.resolve();
    }
}
function split(value: string): string[] {
    return value.split(',').map((v) => v.trim());
}
function formats(value: string): Format[] {
    return split(value).map((item) => {
        if (item === 'html' || item === 'json') return item;
        throw new Error('Invalid format');
    });
}
function output(result: Receipt): void {
    process.stdout.write(JSON.stringify(result) + '\n');
    if (result.stopReason === 'Failed') process.exitCode = 1;
}
const cli = new Command()
    .name('ade')
    .version('0.1.0')
    .description('Discover and document a web service');
cli.option('--data-dir <path>', 'directory for SQLite and reports', '.ade').option(
    '--progress',
    'print committed events to stderr'
);
function agent(): ReturnType<typeof createAgent> {
    const options = cli.opts<{ dataDir: string; progress?: boolean }>();
    return createAgent({
        root: options.dataDir,
        observers: options.progress === true ? [new ProgressObserver()] : [],
    });
}
const explore = cli
    .command('explore <url>')
    .addOption(
        new Option('--profile <profile>')
            .choices(['quick', 'standard', 'deep', 'test'])
            .default('deep')
    )
    .addOption(
        new Option('--strategy <strategy>').choices(['bfs', 'dfs', 'mixed']).default('mixed')
    )
    .addOption(
        new Option('--environment <type>')
            .choices(['production', 'unknown', 'sandbox', 'staging'])
            .default('unknown')
    )
    .option('--service-id <id>', 'bind service to an origin')
    .option('--role <name>', 'scope label for the current anonymous session')
    .option('--allow-local', 'permit an explicit loopback seed')
    .option('--isolated', 'confirm sandbox isolation, test data ownership and disposable changes')
    .option('--allow <actions>', 'sandbox capabilities (input,unknown,create,update,delete)', split)
    .option('--ai', 'allow minimized UI data to the configured provider')
    .option('--no-ai', 'disable model calls')
    .option('--screenshots', 'save masked screenshots with evidence')
    .option('--max-actions <n>', 'cap all browser attempts including restores', Number)
    .option('--max-ai <n>', 'cap model invocations', Number)
    .option('--max-depth <n>', 'cap path depth', Number)
    .option('--max-duration-ms <n>', 'cap active time', Number)
    .option('--stagnation <n>', 'stop after attempts without a new feature', Number);
explore.action(async (url: string) => {
    const request = requestSchema.parse({ ...explore.opts(), url });
    const client = agent();
    const abort = new AbortController();
    const cancel = () => {
        abort.abort();
    };
    process.once('SIGINT', cancel);
    process.once('SIGTERM', cancel);
    try {
        output(await client.explore(request, abort.signal));
    } finally {
        process.off('SIGINT', cancel);
        process.off('SIGTERM', cancel);
        client.close();
    }
});
const report = cli
    .command('report <service-id>')
    .requiredOption('--run <id>')
    .option('--format <formats>', 'html,json', 'html,json');
report.action(async (serviceId: string) => {
    const { run, format } = report.opts<{ run: string; format: string }>();
    const client = agent();
    try {
        output(await client.report(serviceId, run, formats(format)));
    } finally {
        client.close();
    }
});
try {
    await cli.parseAsync();
} catch (error) {
    // Only emit mapped messages. Validation failures can contain raw user input.
    const errors = new Map(
        Object.entries({
            'Local or private target':
                '내부 주소 접근을 차단했습니다. 승인된 루프백 테스트에는 --allow-local을 사용하세요.',
            'Sensitive URL': '인증·개인정보가 포함되지 않은 시작 주소가 필요합니다.',
            'Invalid or restricted start URL': '조회용 HTTP(S) 주소를 입력하세요.',
            'Expected sandbox': '--isolated는 승인된 sandbox에서만 사용할 수 있습니다.',
            'Restricted capability': '요청한 실행 권한은 이 환경에서 사용할 수 없습니다.',
            'Service origin mismatch': '등록된 서비스의 출처와 일치하지 않습니다.',
            'Invalid format': 'html 또는 json 형식을 사용하세요.',
            'Run not found': '실행 기록을 찾을 수 없습니다. --data-dir과 두 ID를 확인하세요.',
        })
    );
    const explanation = error instanceof Error ? errors.get(error.message) : undefined;
    process.stderr.write(
        'ade: ' +
            (explanation ?? '실행할 수 없습니다. URL, 정책, 실행 ID, 저장 경로를 확인하세요.') +
            '\n'
    );
    process.exitCode = 1;
}
