import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { anonymousEnvironment, checked, ReleaseError, withoutGit, type Run } from './commands.js';
import { PACKAGE, type Candidate } from './candidate.js';

/** Nothing of the caller decides which repository, which version or which login is used. */
export function isolatedEnvironment(base: string): NodeJS.ProcessEnv {
    const all = Object.entries(withoutGit(anonymousEnvironment(base)));
    return {
        ...Object.fromEntries(all.filter(([name]) => !/^ADE_/iu.test(name))),
        npm_config_cache: path.join(base, 'cache'),
        GIT_CONFIG_GLOBAL: os.devNull,
        GIT_CONFIG_SYSTEM: os.devNull,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_TERMINAL_PROMPT: '0',
    };
}
/** Uses the package as somebody would who has nothing but Node, npm and Git. */
export async function verifyConsumer({ manifest, data }: Candidate, run: Run): Promise<void> {
    const { version, filename } = manifest;
    const base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ade release ')));
    const env = isolatedEnvironment(base);
    const [project, clone] = [path.join(base, 'project'), path.join(base, 'clone')];
    const node = (cwd: string, args: readonly string[], more: NodeJS.ProcessEnv = {}) =>
        checked(run, process.execPath, args, { cwd, env: { ...env, ...more } });
    const git = (...args: readonly string[]) => checked(run, 'git', args, { cwd: project, env });
    const answers = async (what: string, answer: Promise<string>) => {
        const found = await answer;
        if (found.trim() !== version)
            throw new ReleaseError(`격리된 프로젝트에서 ${what}의 버전이 ${version}이 아닙니다.`);
    };
    try {
        const file = path.join(base, filename);
        await writeFile(file, data);
        await mkdir(project);
        await writeFile(path.join(project, 'package.json'), '{"private":true}\n');
        const flags = ['--ignore-scripts', '--omit=optional', '--no-audit', '--no-fund'];
        await checked(run, 'npm', ['install', ...flags, file], { cwd: project, env });
        const cli = path.join(project, 'node_modules', PACKAGE, 'cli/index.js');
        await answers('CLI', node(project, [cli, '--version']));
        const use = `const { createAgent, createQaAgent } = await import('${PACKAGE}');
            if (typeof createAgent !== 'function' || typeof createQaAgent !== 'function') process.exit(1);`;
        await node(project, ['--input-type=module', '--eval', use]);

        await git('init', '-q');
        const setup = [cli, 'project', 'init', '--archive', file];
        await node(project, setup, { ADE_HOME: path.join(base, 'home') });
        await git('add', '.ade');
        const who = [
            '-c',
            'commit.gpgsign=false',
            '-c',
            'user.name=release',
            '-c',
            'user.email=release@example.test',
        ];
        await git(...who, 'commit', '-qm', 'ade');
        await git('clone', '-q', project, clone);
        const other = { ADE_HOME: path.join(base, 'other home'), ADE_ARCHIVE: file };
        const launcher = path.join(clone, '.ade/ade.mjs');
        await answers('새 clone의 실행기', node(clone, [launcher, '--version'], other));
    } finally {
        await rm(base, { recursive: true, force: true });
    }
}
