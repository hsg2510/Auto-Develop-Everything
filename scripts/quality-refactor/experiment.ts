import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
    detected,
    evaluate,
    parseReport,
    validate,
    type Measurement,
    type Result,
} from './evaluate.js';
import { plan, type Task, type Version } from './tasks.js';

const hash = (text: string) => createHash('sha256').update(text).digest('hex');
function git(...args: string[]): string {
    const result = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    if (result.status !== 0) throw new Error('Git 검사 실패 ' + (args[0] ?? 'git'));
    return result.stdout;
}

function otherFiles(task: Task): string {
    return hash(
        git(
            'diff',
            '--no-ext-diff',
            '--no-textconv',
            '--binary',
            'HEAD',
            '--',
            '.',
            ':!' + task.file
        ) + git('ls-files', '--others', '--exclude-standard', '-z')
    );
}

function command(args: string[]): number {
    const result = spawnSync('pnpm', args, { stdio: 'inherit', timeout: 900_000 });
    if (result.error || result.status === null)
        throw new Error('명령 실행 실패: pnpm ' + args.join(' '));
    return result.status;
}

function run(args: string[]): void {
    if (command(args) !== 0) throw new Error('명령 결과 확인 필요: pnpm ' + args.join(' '));
}

function swap(file: string, original: string, replacement: string): () => void {
    const backup = file + '.' + randomUUID() + '.original';
    const temp = file + '.' + randomUUID() + '.tmp';
    const mode = fs.statSync(file).mode;
    try {
        fs.writeFileSync(backup, original, { flag: 'wx', mode });
        fs.writeFileSync(temp, replacement, { flag: 'wx', mode });
        if (fs.readFileSync(file, 'utf8') !== original) throw new Error('동시 수정 감지');
        fs.renameSync(temp, file);
    } catch (error) {
        fs.rmSync(temp, { force: true });
        fs.rmSync(backup, { force: true });
        throw error;
    }
    return () => {
        fs.renameSync(backup, file);
        const now = new Date();
        fs.utimesSync(file, now, now);
    };
}

export function temporarily<T>(
    file: string,
    original: string,
    replacement: string,
    action: () => T
): T {
    const check = (expected: string) => {
        const stat = fs.lstatSync(file);
        if (!stat.isFile() || stat.nlink !== 1 || fs.readFileSync(file, 'utf8') !== expected)
            throw new Error('대상 파일이 달라져 덮어쓰기를 중단했습니다.');
    };
    check(original);
    const restore = swap(file, original, replacement);
    try {
        return action();
    } finally {
        check(replacement);
        restore();
    }
}

function readRows(file: string, exit: number): Result[] {
    try {
        const rows = parseReport(fs.readFileSync(file, 'utf8'), process.cwd());
        fs.unlinkSync(file);
        return rows;
    } catch (error) {
        fs.writeFileSync(
            file + '.tests.json',
            JSON.stringify({
                exit,
                status: 'unmeasured',
                reason: '시험 환경 오류 또는 보고서 형식 오류',
            })
        );
        throw error;
    }
}

function test(task: Task, output: string, mutation: boolean, full: boolean): Result[] {
    const selection = mutation ? [task.suite] : full ? [] : [path.dirname(task.suite)];
    const file = output + '.json';
    const exit = command([
        'exec',
        'vitest',
        'run',
        ...selection,
        '--reporter=json',
        '--outputFile=' + file,
    ]);
    const rows = readRows(file, exit);
    const failures = rows.filter((row) => row.status === 'failed');
    fs.writeFileSync(
        output + '.tests.json',
        JSON.stringify({ exit, mutation, total: rows.length, failures }, null, 2)
    );
    if (exit !== (mutation ? 1 : 0))
        throw new Error(
            mutation && exit === 0
                ? '주입한 오류를 검출하지 못했습니다.'
                : '시험 실행 실패: ' + path.basename(output)
        );
    return rows;
}

function measure(task: Task, version: Version, output: string, full: boolean) {
    run(['check']);
    const normal = test(task, output, false, full);
    validate(task, normal);
    const fault = temporarily(task.file, version.source, version.mutant, () =>
        test(task, output + '-fault', true, false)
    );
    const seen = detected(task, fault);
    const passed = normal.filter((row) => row.status === 'passed').length;
    const measurement: Measurement = { lines: version.lines, passed, detected: seen };
    const cases = normal.map((row) => row.id + ':' + row.status).toSorted();
    const failures = fault.filter((row) => row.status === 'failed');
    const detail = { ...measurement, sourceSha256: hash(version.source), cases, failures };
    fs.writeFileSync(output + '.evidence.json', JSON.stringify(detail, null, 2));
    if (!seen) throw new Error('오류 검출 또는 대조 시험 결과가 예상과 다릅니다.');
    return { measurement, tests: hash(JSON.stringify(cases)) };
}

function baseline(task: Task) {
    const revision = git('rev-parse', 'HEAD').trim();
    const source = git('show', 'HEAD:' + task.file);
    if (
        fs.realpathSync(task.file) !== path.resolve(task.file) ||
        fs.readFileSync(task.file, 'utf8') !== source ||
        git('status', '--porcelain', '--', task.file) !== ''
    )
        throw new Error('대상은 수정되지 않은 Git 원본이어야 합니다.');
    return { revision, source, protectedFiles: otherFiles(task) };
}

function candidate(task: Task, source: string, changed: Version, dir: string, full: boolean) {
    try {
        return temporarily(task.file, source, changed.source, () => {
            const after = measure(task, changed, path.join(dir, 'after'), full);
            const patch = git(
                'diff',
                '--no-ext-diff',
                '--no-textconv',
                '--full-index',
                'HEAD',
                '--',
                task.file
            );
            return { after, patch };
        });
    } finally {
        if (fs.readFileSync(task.file, 'utf8') === source) run(['typecheck']);
    }
}

export function experiment(task: Task, dir: string, full: boolean): void {
    const { source, revision, protectedFiles } = baseline(task);
    const changes = plan(task, source);
    const info = { task, revision, full, node: process.version };
    if (!changes) {
        save(dir, { ...info, status: 'unchanged' });
        return;
    }
    const before = measure(task, changes.before, path.join(dir, 'before'), full);
    const { after, patch } = candidate(task, source, changes.after, dir, full);
    const result = evaluate(task, before.measurement, after.measurement);
    const { blockers } = result.scores;
    if (before.tests !== after.tests) blockers.push('시험 목록 또는 결과가 달라졌습니다.');
    if (
        !patch ||
        otherFiles(task) !== protectedFiles ||
        git('rev-parse', 'HEAD').trim() !== revision
    )
        blockers.push('대상 외 변경 또는 기준 커밋 변경');
    if (blockers.length > 0) throw new Error(blockers.join(', '));
    save(dir, { ...info, status: 'review', patchSha256: hash(patch), ...result });
    fs.writeFileSync(path.join(dir, 'candidate.patch'), patch, { flag: 'wx' });
}

export function save(dir: string, report: object): void {
    fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
