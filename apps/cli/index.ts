#!/usr/bin/env node
import { Command, Option } from 'commander';
import { createAgent } from '@ade/bootstrap';
import {
    requestSchema,
    resumeSchema,
    type Decision,
    type Format,
    type Provider,
    type Receipt,
    type RunEvent,
    type RunSummary,
} from '@ade/contracts';
import type { RunObserver } from '@ade/ports';
import { startServer } from '@ade/server';
import { interruptible } from './interrupt.js';
import { afterPause, describeRun, explain, nextSteps } from './messages.js';
import { initialize, migrateQuality } from './init.js';
import { InitError } from './init-files.js';
import { providerOption, type ProviderOptions } from './provider.js';
import { addCodeMap } from './code-map.js';
import { dataDirOf } from './place.js';
import { addProjectCommands } from './project.js';
import { addQaCommands } from './qa.js';

type Agent = ReturnType<typeof createAgent>;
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
function log(line: string): void {
    process.stderr.write(line + '\n');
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
function print(value: unknown): void {
    process.stdout.write(JSON.stringify(value) + '\n');
}
function output(client: Agent, result: Receipt): void {
    print(result);
    if (result.stopReason === 'Failed') process.exitCode = 1;
    if (result.status === 'Paused')
        for (const line of afterPause(result.runId)) log('ade: ' + line);
    if ((result.openRequests ?? 0) === 0) return;
    for (const line of nextSteps(client.requests(result.runId))) log('ade: ' + line);
}
function show(summary: RunSummary): void {
    print(describeRun(summary));
}
const cli = new Command()
    .name('ade')
    .version('1.2.0')
    .description('Discover and document a web service');
cli.option('--data-dir <path>', 'directory for SQLite and reports', '.ade').option(
    '--progress',
    'print committed events to stderr'
);
/** Runs one use case. An interrupt lets it store its state before the process ends. */
async function run(
    work: (client: Agent, signal: AbortSignal) => Promise<void> | void,
    provider?: Provider
) {
    const options = cli.opts<{ progress?: boolean }>();
    const client = createAgent({
        root: dataDirOf(cli),
        ...(provider === undefined ? {} : { provider }),
        observers: options.progress === true ? [new ProgressObserver()] : [],
    });
    try {
        await interruptible((signal) => work(client, signal));
    } finally {
        client.close();
    }
}
const mode = () =>
    new Option(
        '--mode <mode>',
        'interactive keeps the process open while it waits for the user'
    ).choices(['autonomous', 'interactive']);

const explore = cli
    .command('explore <url>')
    .description('explore a service and write its reports')
    .addOption(
        new Option('--profile <profile>')
            .choices(['quick', 'standard', 'deep', 'test'])
            .default('deep')
    )
    .addOption(
        new Option('--strategy <strategy>').choices(['bfs', 'dfs', 'mixed']).default('mixed')
    )
    .addOption(mode())
    .addOption(
        new Option('--environment <type>')
            .choices(['production', 'unknown', 'sandbox', 'staging'])
            .default('unknown')
    )
    .option('--service-id <id>', 'bind service to an origin')
    .option('--role <name>', 'scope label for the anonymous session')
    .option('--login-role <name>', 'explore protected screens with this role after signing in')
    .option('--account <name>', 'label of the stored session (never an account name)')
    .option('--account-label <text>', 'text the signed-in page shows for the expected account')
    .option('--no-login', 'never ask for or restore a signed-in session')
    .option('--workers <n>', 'parallel browser workers (1-4)', Number)
    .option('--pace-ms <n>', 'shortest time between opened pages (0-2500)', Number)
    .option('--since <run-id>', 'skip what an earlier run confirmed (a run id or "latest")')
    .option('--no-cleanup', 'keep test data that this run created')
    .option('--source <folder>', 'also read the code of the service in this folder (never sent)')
    .option('--source-build <commit>', 'commit that the explored service was built from')
    .option('--allow-local', 'permit an explicit loopback seed')
    .option(
        '--live-changes',
        'also use controls that change data on the real service; payments are asked first'
    )
    .option('--design-host <hosts>', 'other hosts whose styles, fonts and images may load', split)
    .option('--script-host <hosts>', 'other hosts whose scripts the service needs to work', split)
    .option('--isolated', 'confirm sandbox isolation, test data ownership and disposable changes')
    .option('--allow <actions>', 'sandbox capabilities (input,unknown,create,update,delete)', split)
    .option('--ai', 'allow minimized UI data to the configured provider')
    .option('--no-ai', 'disable model calls')
    .addOption(providerOption())
    .option('--screenshots', 'show masked captures of the screens in the report', true)
    .option('--no-screenshots', 'keep no pictures of the service')
    .option('--max-actions <n>', 'cap all browser attempts including restores', Number)
    .option('--max-ai <n>', 'cap model invocations', Number)
    .option('--max-depth <n>', 'cap path depth', Number)
    .option('--max-duration-ms <n>', 'cap active time', Number)
    .option('--stagnation <n>', 'stop after attempts without a new feature', Number)
    .option('--unlimited', 'no limit on time, attempts and model calls; stops without new work');
interface HostOptions {
    readonly designHost?: readonly string[];
    readonly scriptHost?: readonly string[];
}
interface SourceOptions {
    readonly source?: string;
    readonly sourceBuild?: string;
}
function sourcePlan({ source, sourceBuild }: SourceOptions) {
    if (source === undefined) {
        if (sourceBuild !== undefined) throw new Error('Source folder missing');
        return {};
    }
    return {
        source: { path: source, ...(sourceBuild === undefined ? {} : { build: sourceBuild }) },
    };
}
interface LoginOptions {
    readonly login: boolean;
    readonly loginRole?: string;
    readonly account?: string;
    readonly accountLabel?: string;
}
/** Without any login option the run asks for a session only when it meets a protected screen. */
function loginPlan({ login, loginRole, account, accountLabel }: LoginOptions) {
    if (login && [loginRole, account, accountLabel].every((value) => value === undefined))
        return {};
    return {
        login: {
            role: loginRole ?? 'member',
            policy: login ? 'auto' : 'never',
            ...(account === undefined ? {} : { account }),
            ...(accountLabel === undefined ? {} : { label: accountLabel }),
        },
    };
}
explore.action(async (url: string) => {
    const {
        login,
        loginRole,
        account,
        accountLabel,
        source,
        sourceBuild,
        designHost: designHosts,
        scriptHost: scriptHosts,
        provider,
        ...options
    } = explore.opts<LoginOptions & SourceOptions & HostOptions & ProviderOptions>();
    const plan = loginPlan({
        login,
        ...(loginRole === undefined ? {} : { loginRole }),
        ...(account === undefined ? {} : { account }),
        ...(accountLabel === undefined ? {} : { accountLabel }),
    });
    const project = sourcePlan({
        ...(source === undefined ? {} : { source }),
        ...(sourceBuild === undefined ? {} : { sourceBuild }),
    });
    const request = requestSchema.parse({
        ...options,
        designHosts,
        scriptHosts,
        ...plan,
        ...project,
        url,
    });
    await run(async (client, signal) => {
        output(client, await client.explore(request, signal));
    }, provider);
});
const resume = cli
    .command('resume <run-id>')
    .description('continue a paused, waiting or interrupted run')
    .addOption(mode())
    .option('--allow <actions>', 'replace the sandbox capabilities of the run', split);
resume.action(async (runId: string) => {
    const request = resumeSchema.parse({ ...resume.opts(), runId });
    await run(async (client, signal) => {
        output(client, await client.resume(request, signal));
    });
});
cli.command('pause <run-id>')
    .description('stop a run so that it can be resumed')
    .action(async (runId: string) => {
        await run(async (client, signal) => {
            show(await client.pause(runId, signal));
        });
    });
cli.command('cancel <run-id>')
    .description('end a run and keep what it has found')
    .action(async (runId: string) => {
        await run(async (client, signal) => {
            show(await client.cancel(runId, signal));
        });
    });
cli.command('requests <run-id>')
    .description('list what a run needs from the user')
    .action(async (runId: string) => {
        await run((client) => {
            show(client.requests(runId));
        });
    });
const decisions = ['recheck', 'login', 'approve', 'defer', 'cancel'] as const;
const resolve = cli
    .command('resolve <request-id>')
    .description('answer a request; its condition is always checked in the browser')
    .option('--recheck', 'check the condition again')
    .option('--login', 'open a login window and check the session afterwards')
    .option('--approve', 'agree to a payment, or permit the effect in an isolated sandbox')
    .option('--defer', 'leave the affected features unexplored for now')
    .option('--cancel', 'decline the request');
function decision(options: Readonly<Record<string, unknown>>): Decision {
    const [chosen, ...others] = decisions.filter((name) => options[name] === true);
    if (chosen === undefined || others.length > 0) throw new Error('Invalid decision');
    return chosen;
}
resolve.action(async (requestId: string) => {
    const chosen = decision(resolve.opts());
    if (
        chosen === 'login' &&
        process.platform === 'linux' &&
        (process.env['DISPLAY'] ?? '').trim() === ''
    )
        throw new Error('Login display missing');
    await run(async (client, signal) => {
        show(await client.resolve(requestId, chosen, signal));
    });
});
const report = cli
    .command('report <service-id>')
    .description('write the stored state of a run as HTML and JSON')
    .requiredOption('--run <id>')
    .option('--format <formats>', 'html,json', 'html,json');
report.action(async (serviceId: string) => {
    const { run: runId, format } = report.opts<{ run: string; format: string }>();
    await run(async (client) => {
        output(client, await client.report(serviceId, runId, formats(format)));
    });
});
cli.command('runs')
    .description('list stored runs, newest first')
    .action(async () => {
        await run((client) => {
            print(client.list());
        });
    });
const compare = cli
    .command('compare <service-id>')
    .description('show what a later run saw differently')
    .requiredOption('--head <run-id>', 'the later run')
    .option('--base <run-id>', 'the earlier run (default: the previous one with the same target)');
compare.action(async (serviceId: string) => {
    const { head, base } = compare.opts<{ head: string; base?: string }>();
    await run((client) => {
        print(client.compare(serviceId, head, base));
    });
});
const serve = cli
    .command('serve')
    .description('open the management page for this computer only')
    .option('--port <n>', 'port on 127.0.0.1 (default: a free one)', Number, 0)
    .addOption(providerOption());
serve.action(async () => {
    const { port, provider } = serve.opts<{ port: number } & ProviderOptions>();
    if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error('Invalid port');
    await run(async (agent, signal) => {
        const server = await startServer({ agent, port, log });
        print({ url: server.entry });
        log('ade: 이 주소는 접속 권한을 포함하므로 공유하지 마세요. Ctrl+C로 끝냅니다.');
        await new Promise<void>((resolve) => {
            signal.addEventListener('abort', () => {
                resolve();
            });
        });
        log('ade: 진행 중인 탐색을 일시정지하고 저장합니다.');
        await server.close();
    }, provider);
});
cli.command('init')
    .description('install ADE skills, quality tools, Vitest and Playwright')
    .option(
        '--skip-install',
        'write settings and dependencies without installing packages or Chromium'
    )
    .option('--skip-browser', 'install packages without downloading Chromium')
    .action((options: { skipInstall?: boolean; skipBrowser?: boolean }) => {
        print(initialize(options));
        log(
            'ade: ade project onboard --check로 기존 화면과 검사, 품질 설정을 확인하세요. 고급 E2E 초안은 ade qa setup으로 준비합니다.'
        );
    });
const quality = cli.command('quality').description('inspect and migrate managed project settings');
for (const name of ['check', 'sync']) {
    quality
        .command(name)
        .description(
            name === 'check'
                ? 'report settings drift without writing'
                : 'update unmodified ADE settings without installing'
        )
        .action(() => {
            try {
                const report = migrateQuality(name === 'sync');
                print(report);
                if (!report.current) process.exitCode = 1;
            } catch (error) {
                print({
                    current: false,
                    error: error instanceof InitError ? error.message : explain(error),
                });
                process.exitCode = 1;
            }
        });
}
addQaCommands(cli);
addProjectCommands(cli);
addCodeMap(cli);
try {
    await cli.parseAsync();
} catch (error) {
    process.stderr.write(
        'ade: ' + (error instanceof InitError ? error.message : explain(error)) + '\n'
    );
    process.exitCode = 1;
}
