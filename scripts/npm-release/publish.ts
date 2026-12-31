import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { chosenVersion, verifiedCandidate, type Candidate, type Manifest } from './candidate.js';
import {
    anonymousEnvironment,
    log,
    main,
    npm,
    npmEnvironment,
    ReleaseError,
    run,
    troubleOf,
    type Client,
    type Run,
} from './commands.js';
import { verifyConsumer } from './consumer.js';
import { isPublished, readBack } from './registry.js';
import registries from './registries.json' with { type: 'json' };

const USAGE = '사용법: pnpm release:npm:publish [--publish --approve <사람이 승인한 버전>]';

export interface PublishTools {
    readonly run: Run;
    readonly verify: (candidate: Candidate, run: Run) => Promise<void>;
    readonly wait: (milliseconds: number) => Promise<void>;
    readonly log: (message: string) => void;
}
/** The approved version, or undefined when nothing may be published. */
export function approvedVersion(args: readonly string[]): string | undefined {
    // `pnpm run … -- --publish` hands the separator over as well.
    const given = args[0] === '--' ? args.slice(1) : [...args];
    let values: { publish?: boolean; approve?: string };
    try {
        const options = { publish: { type: 'boolean' }, approve: { type: 'string' } } as const;
        ({ values } = parseArgs({ args: given, options }));
    } catch {
        throw new ReleaseError(USAGE);
    }
    const { publish = false, approve } = values;
    if (publish && approve === undefined)
        throw new ReleaseError(`게시할 버전의 승인이 필요합니다.\n${USAGE}`);
    if (!publish && approve !== undefined) throw new ReleaseError(USAGE);
    return approve;
}

function reportedIntegrity(stdout: string, name: string): unknown {
    try {
        const report = JSON.parse(stdout) as Readonly<Record<string, unknown>>;
        // Newer versions of npm answer for each package by its name.
        const own = (report[name] ?? report) as Readonly<Record<string, unknown>>;
        return own['integrity'];
    } catch {
        return undefined;
    }
}
async function sendArchive(
    client: Client,
    manifest: Manifest,
    file: string,
    dryRun: boolean
): Promise<void> {
    // Settings of the user may ask for a rehearsal as well. This says which one it is.
    const mode = dryRun ? '--dry-run' : '--no-dry-run';
    const flags = [`--tag=${manifest.tag}`, '--ignore-scripts', '--json', mode];
    const outcome = await npm(client, ['publish', file, ...flags]);
    if (outcome.status !== 0)
        throw new ReleaseError(
            [
                dryRun
                    ? 'npm publish --dry-run에 실패했습니다.'
                    : '게시했는지 알 수 없습니다. 같은 명령을 다시 실행하면 게시된 내용을 먼저 확인합니다.',
                troubleOf(outcome),
            ].join('\n')
        );
    if (dryRun && reportedIntegrity(outcome.stdout, manifest.name) !== manifest.integrity)
        throw new ReleaseError('npm이 게시하려는 내용이 검토한 후보와 다릅니다.');
}
async function requireLogin(client: Client): Promise<void> {
    const outcome = await npm(client, ['whoami']);
    if (outcome.status === 0) return;
    if (!/\b(?:ENEEDAUTH|E401|E403)\b/u.test(outcome.stderr))
        throw new ReleaseError(`게시 registry에 연결하지 못했습니다.\n${troubleOf(outcome)}`);
    throw new ReleaseError(
        `게시 registry에 로그인돼 있지 않습니다. 사용자가 직접 실행하세요.\n  npm login --registry=${registries.publish}`
    );
}

/** Goes through everything that can be checked, and publishes only an approved version. */
export async function publishRelease(
    root: string,
    approved: string | undefined,
    tools: PublishTools
): Promise<'checked' | 'published' | 'unchanged'> {
    const version = await chosenVersion(root);
    if (approved !== undefined && approved !== version)
        throw new ReleaseError(`승인한 버전 ${approved}이 후보 ${version}과 다릅니다.`);
    const candidate = await verifiedCandidate(root, tools.run);
    const { manifest, data } = candidate;
    tools.log(`${manifest.name}@${version} ${manifest.integrity}`);
    tools.log('격리된 프로젝트에서 다시 확인합니다.');
    await tools.verify(candidate, tools.run);
    // Outside of the workspace, whose settings are meant for pnpm.
    const cwd = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ade publish ')));
    try {
        const place = { run: tools.run, cwd };
        const own = { ...place, env: npmEnvironment(), registry: registries.publish };
        const env = anonymousEnvironment(cwd);
        const anybody = { ...place, env, registry: registries.install };
        await requireLogin(own);
        const there = await isPublished(own, manifest);
        await isPublished(anybody, manifest);
        if (there) tools.log('같은 내용이 이미 게시돼 있어 건너뜁니다.');
        else {
            const file = path.join(cwd, manifest.filename);
            await writeFile(file, data);
            await sendArchive(own, manifest, file, true);
            if (approved === undefined) return 'checked';
            // Checking took a while. The approval is for this commit and these bytes.
            const now = await verifiedCandidate(root, tools.run);
            const unchanged = isDeepStrictEqual(now.manifest, manifest);
            if (!unchanged || !data.equals(await readFile(file)))
                throw new ReleaseError(
                    '확인하는 동안 후보가 바뀌었습니다. 처음부터 다시 실행하세요.'
                );
            await sendArchive(own, manifest, file, false);
        }
        if (approved === undefined) return 'checked';
        const { wait } = tools;
        const tagged = await readBack(anybody, manifest, { needsTag: !there, wait });
        tools.log(`읽기 registry에서 확인했습니다. ${manifest.tag}: ${tagged}`);
        return there ? 'unchanged' : 'published';
    } finally {
        await rm(cwd, { recursive: true, force: true });
    }
}

await main(import.meta.url, async () => {
    const approved = approvedVersion(process.argv.slice(2));
    const root = process.cwd();
    const tools = { run, log, wait: setTimeout, verify: verifyConsumer };
    const outcome = await publishRelease(root, approved, tools);
    if (outcome !== 'checked') return;
    const version = await chosenVersion(root);
    log('dry-run만 했습니다. 아무것도 게시하지 않았습니다.');
    log(`사람이 승인하면: pnpm release:npm:publish --publish --approve ${version}`);
});
