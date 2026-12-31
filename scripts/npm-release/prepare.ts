import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
    chosenVersion,
    cleanRevision,
    folderOf,
    manifestName,
    manifestOf,
    writtenManifest,
    type Candidate,
    type Manifest,
} from './candidate.js';
import { checked, log, main, ReleaseError, run, type Run } from './commands.js';
import { verifyConsumer } from './consumer.js';

export interface PrepareTools {
    readonly run: Run;
    readonly verify: (candidate: Candidate, run: Run) => Promise<void>;
    readonly log: (message: string) => void;
}
/** Leaves a candidate behind that belongs to one commit, or nothing at all. */
export async function prepareRelease(root: string, tools: PrepareTools): Promise<Manifest> {
    const version = await chosenVersion(root);
    const revision = await cleanRevision(root, tools.run);
    const folder = folderOf(root, version);
    if (existsSync(folder))
        throw new ReleaseError(
            `${path.relative(root, folder)}가 이미 있어 덮어쓰지 않았습니다. 확인한 뒤 직접 지우세요.`
        );
    await mkdir(path.dirname(folder), { recursive: true });
    const stage = await mkdtemp(path.join(path.dirname(folder), '.staging-'));
    try {
        tools.log('빌드합니다.');
        // Compiled files are not in Git. Those of an earlier state must not get into the package.
        await checked(tools.run, 'pnpm', ['exec', 'tsc', '-b', '--force'], { cwd: root });
        await checked(tools.run, 'pnpm', ['build'], { cwd: root });
        await checked(tools.run, process.execPath, ['scripts/pack.ts', stage], { cwd: root });
        const data = await readFile(path.join(stage, path.basename(folder) + '.tgz'));
        const manifest = manifestOf(data, version, revision);
        tools.log('격리된 프로젝트에서 사내 읽기 registry로 설치하고 실행합니다.');
        await tools.verify({ manifest, data }, tools.run);
        if ((await cleanRevision(root, tools.run)) !== revision)
            throw new ReleaseError('빌드하는 동안 HEAD가 바뀌었습니다. 다시 실행하세요.');
        await writeFile(path.join(stage, manifestName), writtenManifest(manifest));
        await rename(stage, folder);
        return manifest;
    } finally {
        await rm(stage, { recursive: true, force: true });
    }
}

await main(import.meta.url, async () => {
    const root = process.cwd();
    const { files, ...manifest } = await prepareRelease(root, { run, log, verify: verifyConsumer });
    console.log(JSON.stringify({ ...manifest, files: files.length }, null, 4));
    log(`후보를 ${path.relative(root, folderOf(root, manifest.version))}에 만들었습니다.`);
    log('다음: pnpm release:npm:publish (게시하지 않는 dry-run)');
});
