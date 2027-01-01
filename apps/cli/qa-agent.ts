import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Command } from 'commander';
import { createQaWorkshop, type QaWorkshop } from '@ade/bootstrap';
import {
    agentPlaceSchema,
    agentRunSchema,
    agentVisitSchema,
    type AgentReport,
    type CheckProblem,
} from '@ade/contracts';
import type {
    AgentChanges,
    AgentEvent,
    AgentFolders,
    OriginalsState,
    ValidationReceipt,
} from '@ade/ports';
import { interruptible } from './interrupt.js';
import { mirrorOf } from './place.js';
import { providerOption, type ProviderOptions } from './provider.js';

export const guide = new URL('workflow/references/qa-agent.md', import.meta.url);
export function log(line: string): void {
    process.stderr.write(line + '\n');
}
export function print(value: unknown): void {
    process.stdout.write(JSON.stringify(value) + '\n');
}
function describe(event: AgentEvent): string {
    switch (event.kind) {
        case 'checking': {
            return event.fault === undefined
                ? `${event.check} 실행`
                : `${event.check} 결함 확인: ${event.fault}`;
        }
        case 'checked': {
            return `${event.check} ${event.result}`;
        }
        case 'writing': {
            return `${event.spec} 검사 작성 ${String(event.round)}회째`;
        }
    }
}

/** Where the agent stands. Options of every command that needs it. */
interface PlaceOptions {
    readonly project: string;
    readonly agentHome?: string;
    readonly agentName?: string;
}
export interface VisitOptions extends PlaceOptions {
    readonly isolated?: boolean;
    readonly workers?: number;
    readonly maxDurationMs?: number;
}
function placeOptions(command: Command): Command {
    return evidenceOptions(
        command.option('--project <folder>', 'folder that holds docs/specs and the code', '.')
    );
}
export function evidenceOptions(command: Command): Command {
    return command
        .option('--agent-home <folder>', 'keeps the agents outside of the projects (ADE_QA_HOME)')
        .option('--agent-name <name>', 'use the agent with this name for any copy of the project');
}
export function visitOptions(command: Command): Command {
    return placeOptions(command)
        .option('--isolated', 'confirm that a target on another computer is a disposable test')
        .option('--workers <n>', 'parallel browsers (1-4)', Number)
        .option('--max-duration-ms <n>', 'cap the time of the command', Number);
}
function placeOf({ project, agentName: name }: PlaceOptions) {
    return { project: path.resolve(project), ...(name === undefined ? {} : { name }) };
}
// Several features with three attempts each take far longer than a run.
const WRITING = 4 * 3_600_000;
export function visitValues(
    options: VisitOptions & { readonly ai?: boolean }
): Readonly<Record<string, unknown>> {
    const { isolated, workers, ai = false } = options;
    const maxDurationMs = options.maxDurationMs ?? (ai ? WRITING : undefined);
    const given = Object.entries({ isolated, workers, maxDurationMs });
    const known = given.filter(([, value]) => value !== undefined);
    return { ...placeOf(options), ...Object.fromEntries(known) };
}
function visitOf(url: string, options: VisitOptions & { readonly ai?: boolean }) {
    return { ...visitValues(options), url };
}

/** Says what protects the work of the user, when that changes what a command does. */
export function describeRestored({ originals, draft, registered }: OriginalsState): void {
    if (originals === null) return;
    if (draft === 'restore') log('ade: .ade/qa의 검사를 작업 폴더로 복원했습니다.');
    if (draft === 'keep') log('ade: 고치던 draft를 그대로 두었습니다. .ade/qa의 원본과 다릅니다.');
    if (registered === 'outdated')
        log(
            'ade: 등록본이 .ade/qa의 원본보다 오래됐습니다. ade project qa <주소>로 다시 등록하세요.'
        );
    if (registered === 'unsaved')
        log('ade: 등록본이 .ade/qa에 없습니다. 확인한 뒤 ade project save로 저장하세요.');
}
/** Checks that were registered with an earlier version after this one had taken over. */
export function describeLeft(folder: string): void {
    log('ade: 이전 버전의 폴더에 여기서 쓰지 않는 검사가 있습니다. 그 폴더는 바꾸지 않았습니다.');
    log(`  ${folder}`);
    log('  필요하면 draft로 옮긴 뒤 ade qa validate <주소>로 등록하세요.');
}
export function follow(event: AgentEvent): void {
    log(`[qa] ${describe(event)}`);
}
async function use(
    cli: Command,
    { project, agentHome: home, provider }: PlaceOptions & Partial<ProviderOptions>,
    work: (workshop: QaWorkshop, signal: AbortSignal) => Promise<void>
): Promise<void> {
    const { progress } = cli.opts<{ progress?: boolean }>();
    const workshop = createQaWorkshop({
        home,
        provider,
        mirror: mirrorOf(cli, project),
        guide: readFileSync(guide, 'utf8'),
        restored: describeRestored,
        left: describeLeft,
        ...(progress === true ? { observe: follow } : {}),
    });
    try {
        await interruptible((signal) => work(workshop, signal));
    } finally {
        await workshop.close();
    }
}

function tell(problems: readonly CheckProblem[]): void {
    for (const { check, message } of problems) log(`  ${check}  ${message}`);
}
function todo(changes: AgentChanges): void {
    const lists = [
        ['검사가 없는 조건', changes.uncovered],
        ['다시 작성할 검사', changes.rewrite],
        ['다시 입증할 검사', changes.reprove],
        ['지울 검사', changes.remove],
    ] as const;
    for (const [name, ids] of lists) if (ids.length > 0) log(`  ${name}: ${ids.join(', ')}`);
}
function nextSteps({ brief, draft }: AgentFolders): void {
    log('ade: 코딩 에이전트가 아래 자료를 읽고 검사를 작성해야 합니다.');
    log(`  자료: ${brief}`);
    log(`  지침: ${path.join(path.dirname(brief), 'GUIDE.md')}`);
    log(`  작성할 곳: ${draft}`);
    log('  작성한 뒤 폐기용 앱의 주소로 ade qa validate <주소>를 실행하세요.');
}
export function conclude(receipt: ValidationReceipt, tried: boolean): void {
    const { registered, problems, disputed, coverage } = receipt;
    print(receipt);
    tell(problems);
    if (disputed.length > 0) log(`ade: 앱의 결함으로 등록한 검사: ${disputed.join(', ')}`);
    if (coverage.uncovered.length > 0)
        log(`ade: 아직 검사가 없는 조건: ${coverage.uncovered.join(', ')}`);
    if (registered !== null) log(`ade: 전용 검사를 등록했습니다. 버전 ${registered}`);
    else if (tried) log('ade: 등록하지 않았습니다. 쓰던 검사가 있으면 그대로 사용합니다.');
    else if (problems.length === 0)
        log('ade: 형식과 예시에 문제가 없습니다. 등록하려면 앱의 주소를 주고 다시 실행하세요.');
    if (problems.length > 0 || (tried && registered === null)) process.exitCode = 1;
}

export function summaryOf(
    report: AgentReport,
    files: readonly string[]
): Readonly<Record<string, unknown>> {
    const { runId, agent, verdict, partial, stopReason, outcomes, coverage } = report;
    const results = { passed: 0, failed: 0, stale: 0, unverified: 0, blocked: 0, skipped: 0 };
    for (const { result } of outcomes) results[result]++;
    const checks = outcomes.map(({ check, covers, result, reason, violations }) => ({
        check,
        covers,
        result,
        reason,
        violations,
    }));
    const ready = verdict === 'passed' && !partial;
    const head = { mode: 'agent', runId, agent, verdict, ready, partial, stopReason };
    return { ...head, results, checks, coverage, files };
}
/** What did not pass, and the verdict as the exit code. */
export function showRun(report: AgentReport): void {
    for (const { check, result, reason, violations } of report.outcomes) {
        if (result === 'passed') continue;
        const what = violations.map(
            ({ criterion, expected, actual }) => `${criterion} 기대 ${expected} / 실제 ${actual}`
        );
        log(`  ${check}  ${result}  ${[reason, ...what].filter(Boolean).join(' ')}`);
    }
    const { uncovered } = report.coverage;
    if (uncovered.length > 0) log(`ade: 아무도 확인하지 않는 조건: ${uncovered.join(', ')}`);
    const { deferred } = report.coverage;
    if (deferred !== undefined && deferred.length > 0)
        log(`ade: CI 확인 대기: ${deferred.join(', ')}`);
    log(`ade: ${deferred ? '고급 E2E' : '전용 검사'} 판정: ${report.verdict}`);
    if (report.verdict !== 'passed') process.exitCode = 1;
}
/** `qa run --agent`: runs what is registered for the project. No model takes part. */
export async function runAgent(
    cli: Command,
    url: string,
    options: VisitOptions & { readonly only?: readonly string[] }
): Promise<void> {
    const { only = [] } = options;
    const request = agentRunSchema.parse({ ...visitOf(url, options), only });
    await use(cli, options, async (workshop, signal) => {
        const { report, files } = await workshop.run(request, signal);
        print(summaryOf(report, files));
        showRun(report);
    });
}
/** Building and keeping the QA agent of one project. Its code never enters the project. */
export function addAgentCommands(cli: Command, qa: Command): void {
    const setup = visitOptions(qa.command('setup [url]'))
        .description('read the project and prepare a QA agent of its own outside of it')
        .option('--ai', 'let the provider write the checks; sends documents and code to it')
        .addOption(providerOption());
    setup.action(async (url: string | undefined) => {
        const options = setup.opts<VisitOptions & ProviderOptions & { ai?: boolean }>();
        if (options.ai === true && url === undefined) throw new Error('Agent address missing');
        await use(cli, options, async (workshop, signal) => {
            if (options.ai === true && url !== undefined) {
                const visit = agentVisitSchema.parse(visitOf(url, options));
                conclude(await workshop.write(visit, signal), true);
                return;
            }
            const receipt = await workshop.setup(agentPlaceSchema.parse(placeOf(options)));
            print(receipt);
            todo(receipt.changes);
            nextSteps(receipt.folders);
        });
    });
    const validate = visitOptions(qa.command('validate [url]')).description(
        'prove the drafted checks in a disposable app and register them'
    );
    validate.action(async (url: string | undefined) => {
        const options = validate.opts<VisitOptions>();
        await use(cli, options, async (workshop, signal) => {
            if (url === undefined)
                conclude(await workshop.inspect(agentPlaceSchema.parse(placeOf(options))), false);
            else {
                const visit = agentVisitSchema.parse(visitOf(url, options));
                conclude(await workshop.validate(visit, signal), true);
            }
        });
    });
    const sync = visitOptions(qa.command('sync [url]'))
        .option('--e2e', 'report outstanding browser QA separately from E2E work')
        .description('tell what has changed since the checks were proven; an address proves again')
        .option('--ai', 'let the provider rewrite outdated checks; sends documents and code to it')
        .addOption(providerOption());
    sync.action(async (url: string | undefined) => {
        const options = sync.opts<
            VisitOptions & ProviderOptions & { ai?: boolean; e2e?: boolean }
        >();
        if (options.e2e === true && options.ai === true) throw new Error('Agent runs without AI');
        if (options.ai === true && url === undefined) throw new Error('Agent address missing');
        const visit = url === undefined ? undefined : agentVisitSchema.parse(visitOf(url, options));
        const request = visit ?? agentPlaceSchema.parse(placeOf(options));
        await use(cli, options, async (workshop, signal) => {
            const receipt = await workshop.sync(request, signal, options.e2e);
            const { uncovered, rewrite, remove } = receipt.changes;
            const work = [uncovered, rewrite, remove].some((ids) => ids.length > 0);
            if (options.ai === true && visit !== undefined && work) {
                conclude(await workshop.write(visit, signal), true);
                return;
            }
            print(receipt);
            tell(receipt.problems);
            todo(receipt.changes);
            if (receipt.current) log('ade: 전용 검사가 지금 명세와 코드에 맞습니다.');
            else {
                if (receipt.problems.some(({ check }) => check === '.ade/qa')) {
                    process.exitCode = 1;
                    return;
                }
                if (work || visit !== undefined) nextSteps(receipt.folders);
                else log('ade: 앱의 주소를 주고 다시 실행하면 AI 없이 다시 입증합니다.');
                process.exitCode = 1;
            }
        });
    });
}
