import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Command } from 'commander';
import { createProjectDesk, managesProjects, type ProjectDesk } from '@ade/bootstrap';
import {
    adeVersionSchema,
    agentPlaceSchema,
    projectRunSchema,
    setupRequestSchema,
} from '@ade/contracts';
import type { HiddenFile, SetupResult } from '@ade/ports';
import { addOnboard, afterPin, onboard } from './onboard.js';
import { interruptible } from './interrupt.js';
import { mirrorOf } from './place.js';
import {
    conclude,
    describeLeft,
    describeRestored,
    follow,
    guide,
    log,
    print,
    showRun,
    summaryOf,
    visitOptions,
    visitValues,
    type VisitOptions,
} from './qa-agent.js';

interface SetupOptions {
    readonly project: string;
    readonly archive?: string;
    readonly registryVersion?: string;
    readonly from?: string;
    readonly replace?: boolean;
    readonly install: boolean;
    readonly onboard?: boolean;
}
interface PlaceOptions {
    readonly project: string;
    readonly agentHome?: string;
    readonly agentName?: string;
}
function placeOf({ project, agentName: name }: PlaceOptions) {
    return agentPlaceSchema.parse({
        project: path.resolve(project),
        ...(name === undefined ? {} : { name }),
    });
}
function placed(command: Command): Command {
    return command
        .option('--project <folder>', 'folder that holds .ade, docs/specs and the code', '.')
        .option('--agent-home <folder>', 'keeps the agents outside of the projects (ADE_QA_HOME)')
        .option('--agent-name <name>', 'use the agent with this name');
}
async function use(
    cli: Command,
    { project, agentHome: home }: PlaceOptions,
    work: (desk: ProjectDesk, signal: AbortSignal) => Promise<void> | void
): Promise<void> {
    const { progress } = cli.opts<{ progress?: boolean }>();
    const desk = createProjectDesk({
        home,
        mirror: mirrorOf(cli, project),
        guide: readFileSync(guide, 'utf8'),
        left: describeLeft,
        ...(progress === true ? { observe: follow } : {}),
    });
    try {
        await interruptible((signal) => work(desk, signal));
    } finally {
        await desk.close();
    }
}
function hiddenFiles(files: readonly HiddenFile[]): void {
    if (files.length === 0) return;
    log('ade: Git이 아래 파일을 제외합니다. 다른 컴퓨터의 clone에는 들어가지 않습니다.');
    for (const { file, rule } of files) log(`  ${file}  (${rule})`);
}
function setUp(result: SetupResult, adoption?: Awaited<ReturnType<typeof onboard>>): void {
    print(adoption ? { ...result, onboarding: adoption } : result);
    hiddenFiles(result.ignored);
    if (result.urlToCheck)
        log('ade: .ade/config.json의 ade.url이 이 버전의 배포 파일을 가리키는지 확인하세요.');
    log(`ade: 이 프로젝트는 ADE ${result.version}을 사용합니다. 아래처럼 실행하세요.`);
    if (managesProjects(result.version)) {
        log('  node .ade/ade.mjs project browser');
        log('  node .ade/ade.mjs project status');
        log(
            'ade: 검사 원본이 있으면 project e2e <폐기용 앱의 주소>를 사용하세요. 이 명령이 없는 버전은 project qa를 사용하세요.'
        );
    } else {
        log('  node .ade/ade.mjs qa run <폐기용 앱의 주소> --agent');
        log(
            `ade: ${result.version}에는 ade project 명령이 없습니다. 원본 복원은 새 버전에서만 됩니다.`
        );
    }
}

function pinRequest(options: SetupOptions) {
    const { archive, registryVersion } = options;
    if (archive !== undefined && registryVersion !== undefined)
        throw new Error('ADE source ambiguous');
    if (registryVersion !== undefined && !adeVersionSchema.safeParse(registryVersion).success)
        throw new Error('ADE registry version inexact');
    const { onboard: apply, ...pin } = options;
    return {
        apply,
        request: setupRequestSchema.parse({
            ...pin,
            project: path.resolve(options.project),
        }),
    };
}

function addSetup(cli: Command, project: Command, kind: 'init' | 'update'): void {
    const about = {
        init: 'pin a version of ADE in .ade and share it through Git; changes nothing else',
        update: 'pin another version, or write the files of the pinned one again',
    };
    const command = project
        .command(kind)
        .description(about[kind])
        .option('--project <folder>', 'folder that gets .ade', '.')
        .option('--archive <tgz>', 'archive of the version')
        .option('--registry-version <version>', 'exact version in the npm registry of the company')
        .option('--from <folder>', 'agent folder whose checks become .ade/qa')
        .option('--replace', 'replace an edited .ade/ade.mjs and keep a copy of it')
        .option('--onboard', 'also prepare the common skill and project QA')
        .option('--no-install', 'write the files without installing the version');
    command.action(async () => {
        const options = command.opts<SetupOptions>();
        const { apply, request } = pinRequest(options);
        await use(cli, options, async (desk) => {
            const result = await desk[kind](request);
            if (apply === true) {
                log('ade: 버전 고정 완료. 공통 설정을 준비합니다.');
                setUp(result, await onboard({ project: request.project }));
            } else {
                setUp(result);
                await afterPin(request.project);
            }
        });
    });
}
function addChecks(cli: Command, project: Command): void {
    const restore = placed(project.command('restore'))
        .description('copy the checks in .ade/qa into the work folder')
        .option('--discard-draft', 'replace an edited draft and keep a copy of it');
    restore.action(async () => {
        const options = restore.opts<PlaceOptions & { discardDraft?: boolean }>();
        await use(cli, options, async (desk) => {
            const result = await desk.restore(placeOf(options), options.discardDraft);
            print(result);
            describeRestored(result);
        });
    });
    const save = placed(project.command('save'))
        .description('put the registered checks into .ade/qa')
        .option('--replace', 'replace originals that have changed and keep a copy of them');
    save.action(async () => {
        const options = save.opts<PlaceOptions & { replace?: boolean }>();
        await use(cli, options, async (desk) => {
            const result = await desk.save(placeOf(options), options.replace);
            print(result);
            hiddenFiles(result.ignored);
            log('ade: 등록한 검사를 .ade/qa에 저장했습니다. 변경 내용을 확인하고 커밋하세요.');
        });
    });
}
function addRun(cli: Command, project: Command, name: 'e2e' | 'qa'): void {
    const qa = visitOptions(project.command(`${name} [url]`))
        .description(
            name === 'e2e'
                ? 'prove and run project E2E tests without autonomous exploration'
                : 'legacy project checks including coverage of browser QA questions'
        )
        .option('--only <ids>', 'checks, features or criteria, separated by commas', (value) =>
            value.split(',').map((item) => item.trim())
        );
    qa.action(async (url: string | undefined) => {
        const options = qa.opts<VisitOptions & { only?: readonly string[] }>();
        const { only = [] } = options;
        const request = projectRunSchema.parse({
            ...visitValues(options),
            only,
            ...(name === 'e2e' ? { e2e: true } : {}),
            ...(url === undefined ? {} : { url }),
        });
        await use(cli, options, async (desk, signal) => {
            const { restored, enrolled, run } = await desk.qa(request, signal);
            describeRestored({ ...restored, registered: 'same' });
            if (run === null) {
                if (enrolled !== null) conclude(enrolled, true);
                return;
            }
            const { report, files } = run;
            print({
                enrolled: enrolled?.registered ?? null,
                ...summaryOf(report, files),
                ...(name === 'e2e' ? { mode: 'e2e' } : {}),
            });
            if (enrolled !== null) log('ade: .ade/qa의 검사를 이 앱에서 확인하고 등록했습니다.');
            showRun(report);
        });
    });
}
/** Shares a version of ADE and the checks of a project through Git. */
export function addProjectCommands(cli: Command): void {
    const project = cli
        .command('project')
        .description('share the version of ADE and the QA checks of a project through Git');
    addSetup(cli, project, 'init');
    addSetup(cli, project, 'update');
    addOnboard(project);
    addChecks(cli, project);
    addRun(cli, project, 'e2e');
    addRun(cli, project, 'qa');
    addStatus(cli, project);
    project
        .command('browser')
        .description('download the Chromium that this version uses')
        .option(
            '--with-deps',
            'also install Linux system libraries (may request administrator access)'
        )
        .action(async ({ withDeps }: { withDeps?: boolean }) => {
            await use(cli, { project: '.' }, (desk) => {
                desk.installBrowser(withDeps);
                log('ade: Chromium을 사용할 수 있습니다.');
            });
        });
}

function addStatus(cli: Command, project: Command): void {
    const status = placed(project.command('status')).description(
        'show the version, the state of the checks and where results are kept'
    );
    status.action(async () => {
        const options = status.opts<PlaceOptions>();
        await use(cli, options, async (desk) => {
            const found = await desk.status(placeOf(options));
            print({ version: cli.version(), ...found });
            describeRestored({ ...found.checks, draft: 'same' });
        });
    });
}
