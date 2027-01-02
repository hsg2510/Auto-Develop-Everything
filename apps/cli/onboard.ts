import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { inspectOriginalChecks, onboardingState } from '@ade/bootstrap';
import type { Spec } from '@ade/contracts';
import type { Command } from 'commander';
import { developPlan } from './develop.js';
import { existing, InitError, type Change } from './init-files.js';
import { migrateQuality, skillPlan, writeChanges } from './init.js';
import { browserPlan, allowBrowser } from './onboard-browser.js';
import { declarationFile, offlineScreens, safeRoute } from './onboard-offline.js';
import { inspectQuality } from './onboard-quality.js';
import { print } from './qa-agent.js';

interface Options {
    project: string;
    check?: boolean;
    browserSource?: string;
}

function screens(specs: readonly Spec[], offline: ReadonlySet<string>) {
    return specs
        .filter((s) => s.status === 'ready' && s.route !== null)
        .map((spec) => ({
            id: spec.id,
            file: spec.file,
            code: spec.code,
            route: safeRoute(spec.route),
            offline: offline.has(spec.id),
            criteria: spec.criteria.map(({ id, check, risk }) => ({ id, check, risk })),
            questions: spec.probes.map(({ id }) => id),
        }));
}

function testsInProject(): string[] {
    const dir = '.ade/qa/checks';
    existing(dir + '/.ade-probe');
    if (!fs.existsSync(dir)) return [];
    return fs
        .readdirSync(dir)
        .filter(
            (name) => name.endsWith('.mjs') && (existing(dir + '/' + name)?.trim().length ?? 0) > 0
        )
        .toSorted();
}

function ignored(files: string[]): string[] | null {
    const result = spawnSync('git', ['check-ignore', '-z', '--stdin'], {
        input: files.join('\0') + '\0',
        encoding: 'utf8',
    });
    if (result.status !== 0 && result.status !== 1) return null;
    return result.stdout.split('\0').filter(Boolean);
}

async function inventory() {
    const quality = inspectQuality('.');
    const { specs, problems, tests } = await onboardingState('.');
    const offline = offlineScreens(specs, tests);
    const features = screens(specs, new Set(offline.map((s) => s.id)));
    const hosted = features.filter((f) => !f.offline);
    const routes = [
        ...new Set(hosted.flatMap((item) => (item.route === null ? [] : [item.route]))),
    ];
    const e2e = testsInProject();
    return {
        quality,
        ordinaryE2e: tests
            .filter((test) => test.active && test.level === 'e2e')
            .flatMap((test) => test.ids),
        features,
        offlineScreens: offline,
        routes,
        problems: problems.length,
        e2e,
        tested: [
            ...new Set(tests.filter((test) => test.active).flatMap((test) => test.ids)),
        ].toSorted(),
    };
}

function pending(
    info: Awaited<ReturnType<typeof inventory>>,
    status: string,
    starts: readonly string[]
) {
    const tasks: string[] = [];
    if (info.problems > 0) tasks.push('repair-specs');
    if (
        info.features.length === 0 &&
        info.quality.frameworks.some(({ name }) =>
            ['react', 'next', 'vue', 'nuxt', 'svelte', 'angular'].includes(name)
        )
    )
        tasks.push('document-screens');
    const hosted = info.features.filter((f) => !f.offline);
    if (hosted.length > 0) {
        if (info.e2e.length === 0) tasks.push('author-e2e');
        if (status !== 'validated') tasks.push('author-browser-qa');
        if (hosted.some((f) => f.route === null || !starts.includes(f.route)))
            tasks.push('review-routes');
    }
    return tasks;
}

function verifyUnchanged(
    plan: Change[],
    before: Map<string, string | undefined>,
    fingerprint: string
): void {
    if (inspectQuality('.').fingerprint !== fingerprint)
        throw new InitError('점검 중 품질 설정이 변경되었습니다.');
    for (const { file } of plan)
        if (before.get(file) !== existing(file))
            throw new InitError('점검 중 파일이 변경되었습니다: ' + file);
}

type Inventory = Awaited<ReturnType<typeof inventory>>;

async function prepare(info: Inventory, options: Options) {
    const plan = [...skillPlan(), ...developPlan()];
    const before = new Map(plan.map(({ file }) => [file, existing(file)]));
    before.set('.ade/.gitignore', existing('.ade/.gitignore'));
    const { changes, ...browser } = await browserPlan(info.routes, options.browserSource);
    for (const change of changes)
        before.set(change.file, change.action === 'created' ? undefined : change.text);
    plan.push(...changes);
    allowBrowser(plan);
    const files = plan.filter((change) => change.action !== 'unchanged');
    if (options.check !== true) {
        verifyUnchanged(plan, before, info.quality.fingerprint);
        writeChanges(files);
    }
    return { plan, browser, files: files.map((item) => item.file) };
}

function review(info: Inventory, prepared: Awaited<ReturnType<typeof prepare>>) {
    const { plan, browser } = prepared;
    const tasks = pending(info, browser.status, browser.starts);
    if (info.quality.links.length > 0) tasks.push('review-quality-links');
    if (
        plan.some(
            (item) =>
                item.file === '.ade/develop.md' &&
                item.text.replaceAll('`확인 필요`', '').includes('확인 필요')
        )
    )
        tasks.push('complete-develop');
    const hidden = ignored([
        ...plan.map((item) => item.file),
        ...(info.offlineScreens.length > 0 ? [declarationFile] : []),
        ...info.offlineScreens.flatMap((s) => [s.document, s.test]),
        ...info.e2e.map((name) => '.ade/qa/checks/' + name),
    ]);
    if (hidden === null) tasks.push('verify-git');
    else if (hidden.length > 0) tasks.push('review-ignored');
    return { tasks, ignored: hidden };
}

async function coverage(info: Inventory) {
    const { checks, invalid } =
        info.e2e.length === 0
            ? { checks: [], invalid: false }
            : await inspectOriginalChecks(process.cwd());
    const covered = new Set([...info.ordinaryE2e, ...checks.flatMap((card) => card.covers)]);
    const missing = info.features.flatMap((feature) =>
        feature.criteria.filter((c) => c.check === 'e2e' && !covered.has(c.id)).map((c) => c.id)
    );
    return { checks, missing, invalid: invalid || checks.length !== info.e2e.length };
}

function outstanding(
    result: ReturnType<typeof review>,
    migration: ReturnType<typeof migrateQuality> | null,
    evidence: Awaited<ReturnType<typeof coverage>>
) {
    if (migration && (!migration.current || migration.manual.length > 0))
        result.tasks.push('review-quality');
    if (evidence.invalid) result.tasks.push('repair-e2e');
    if (evidence.missing.length > 0) result.tasks.push('cover-e2e');
    return result;
}

async function apply(options: Options) {
    const info = await inventory();
    const migration = info.quality.managed ? migrateQuality(false) : null;
    const evidence = await coverage(info);
    const prepared = await prepare(info, options);
    const { browser, files } = prepared;
    const after = inspectQuality('.').fingerprint;
    if (after !== info.quality.fingerprint)
        throw new InitError('도입 전후 품질 설정이 달라졌습니다.');
    const result = outstanding(review(info, prepared), migration, evidence);
    return {
        evidence,
        ...info,
        migration,
        after,
        browser,
        ...result,
        files,
        check: options.check === true,
        configured: result.tasks.length === 0 && (options.check !== true || files.length === 0),
        execution: { e2e: 'not-run', browser: 'ci-only' },
    };
}

// The CLI handles one invocation. Legacy init helpers resolve paths from its working directory.
async function within<T>(root: string, work: () => Promise<T>): Promise<T> {
    const cwd = process.cwd();
    try {
        process.chdir(root);
        return await work();
    } finally {
        process.chdir(cwd);
    }
}

export async function onboard(options: Options): ReturnType<typeof apply> {
    const source =
        options.browserSource === undefined
            ? {}
            : { browserSource: path.resolve(options.browserSource) };
    return within(options.project, () => apply({ ...options, ...source }));
}

/** Pinning alone never executes project modules or changes files outside its original contract. */
export async function afterPin(root: string): Promise<void> {
    try {
        const info = await within(root, inventory);
        console.error(
            'ade: 화면 ' +
                String(info.features.length) +
                '개, 고급 E2E 원본 ' +
                String(info.e2e.length) +
                '개, 품질 파일 ' +
                String(info.quality.files.length) +
                '개. ade project onboard --check로 스킬과 브라우저 QA를 확인하고 project onboard로 적용하세요.'
        );
    } catch {
        console.error(
            'ade: 버전 고정 후 도입 점검이 미완료입니다. ade project onboard --check로 확인하세요.'
        );
    }
}

export function addOnboard(project: Command): void {
    project
        .command('onboard')
        .description('prepare common skills and project QA without changing quality settings')
        .option('--project <folder>', 'project root', '.')
        .option('--check', 'report pending setup without writing')
        .option(
            '--browser-source <folder>',
            'install reviewed index.mjs and lib modules into an empty project slot'
        )
        .action(async (options: Options) => {
            const report = await onboard(options);
            print(report);
            if (options.check === true && !report.configured) process.exitCode = 1;
        });
}
