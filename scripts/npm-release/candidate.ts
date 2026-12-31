import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { checked, ReleaseError, withoutGit, type Run } from './commands.js';
import registries from './registries.json' with { type: 'json' };

export const PACKAGE = 'auto-develop-everything';
const MANIFEST = 'release-manifest.json';

/** What was built, from which commit, and where it may go. */
export interface Manifest {
    readonly schemaVersion: 1;
    readonly revision: string;
    readonly name: string;
    readonly version: string;
    readonly tag: string;
    readonly filename: string;
    readonly size: number;
    readonly sha256: string;
    readonly integrity: string;
    readonly files: readonly string[];
    readonly publishRegistry: string;
    readonly installRegistry: string;
}
export interface Candidate {
    readonly manifest: Manifest;
    readonly data: Buffer;
}

function fieldsOf(text: string, name: string): Readonly<Record<string, unknown>> {
    try {
        const value: unknown = JSON.parse(text);
        if (typeof value === 'object' && value !== null) return { ...value };
    } catch {
        // Told below, together with a value of another kind.
    }
    throw new ReleaseError(`${name}을 읽을 수 없습니다.`);
}
/** The version that a person has chosen, from a workspace that itself is never published. */
export async function chosenVersion(root: string): Promise<string> {
    const text = await readFile(path.join(root, 'package.json'), 'utf8');
    const { name, version, private: closed } = fieldsOf(text, 'package.json');
    if (name !== PACKAGE || closed !== true)
        throw new ReleaseError(`루트 package.json은 이름이 ${PACKAGE}이고 private이어야 합니다.`);
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:-[\w.]+)?$/u.test(version))
        throw new ReleaseError('루트 package.json의 version을 확인하세요.');
    return version;
}
/** The commit that the files belong to. Refuses when there is anything besides it. */
export async function cleanRevision(root: string, run: Run): Promise<string> {
    const status = ['status', '--porcelain', '--untracked-files=all'];
    const here = { cwd: root, env: withoutGit(process.env) };
    const changes = await checked(run, 'git', status, here);
    if (changes !== '')
        throw new ReleaseError(
            '커밋하지 않은 변경이나 미추적 파일이 있습니다. 새 worktree에서 실행하세요.'
        );
    const revision = await checked(run, 'git', ['rev-parse', 'HEAD'], here);
    return revision.trim();
}
export function folderOf(root: string, version: string): string {
    return path.join(root, 'artifacts/npm-release', `${PACKAGE}-${version}`);
}

function tar(data: Buffer, ...args: readonly string[]): string {
    try {
        return execFileSync('tar', args, {
            input: data,
            encoding: 'utf8',
            maxBuffer: 64 * 1024 * 1024,
            stdio: ['pipe', 'pipe', 'ignore'],
        });
    } catch {
        throw new ReleaseError('배포 파일을 읽을 수 없습니다.');
    }
}
function filesIn(data: Buffer): readonly string[] {
    const files = tar(data, '-tzf', '-').trim().split('\n').toSorted();
    const strange = files.find(
        (file) =>
            !file.startsWith('package/') ||
            /(?:^|\/)(?:\.\.|\.npmrc|\.env[^/]*|node_modules|\.ade)(?:\/|$)/u.test(file)
    );
    if (strange === undefined) return files;
    throw new ReleaseError(`배포 파일에 넣으면 안 되는 파일이 있습니다: ${strange}`);
}
/** Describes the bytes, after looking whether they are a package that may be published. */
export function manifestOf(data: Buffer, version: string, revision: string): Manifest {
    const files = filesIn(data);
    const about = fieldsOf(tar(data, '-xzOf', '-', 'package/package.json'), '배포 파일');
    const { publishConfig } = about;
    if (about['name'] !== PACKAGE || about['version'] !== version)
        throw new ReleaseError(`배포 파일의 이름이나 버전이 ${PACKAGE}@${version}이 아닙니다.`);
    if (
        about['private'] !== undefined ||
        !isDeepStrictEqual(publishConfig, { registry: registries.publish })
    )
        throw new ReleaseError('배포 파일의 publishConfig가 사내 게시 registry가 아닙니다.');
    return {
        schemaVersion: 1,
        revision,
        name: PACKAGE,
        version,
        tag: version.includes('-') ? 'next' : 'latest',
        filename: `${PACKAGE}-${version}.tgz`,
        size: data.length,
        sha256: createHash('sha256').update(data).digest('hex'),
        integrity: 'sha512-' + createHash('sha512').update(data).digest('base64'),
        files,
        publishRegistry: registries.publish,
        installRegistry: registries.install,
    };
}
export function writtenManifest(manifest: Manifest): string {
    return JSON.stringify(manifest, null, 4) + '\n';
}
export const manifestName = MANIFEST;

/** Reads the candidate of this commit again. The returned bytes are the ones that were checked. */
export async function verifiedCandidate(root: string, run: Run): Promise<Candidate> {
    const version = await chosenVersion(root);
    const folder = folderOf(root, version);
    const read = (name: string) =>
        readFile(path.join(folder, name)).catch(() => {
            throw new ReleaseError(
                `${path.relative(root, folder)}에 ${name}이 없습니다. pnpm release:npm:prepare를 먼저 실행하세요.`
            );
        });
    const written = await read(MANIFEST);
    const known = fieldsOf(written.toString('utf8'), MANIFEST);
    const data = await read(`${PACKAGE}-${version}.tgz`);
    const manifest = manifestOf(data, version, await cleanRevision(root, run));
    const names = new Set([...Object.keys(manifest), ...Object.keys(known)]);
    const now: Readonly<Record<string, unknown>> = { ...manifest };
    const different = [...names].filter((name) => !isDeepStrictEqual(now[name], known[name]));
    if (different.length > 0)
        throw new ReleaseError(
            `검토한 후보와 지금의 checkout이나 배포 파일이 다릅니다: ${different.join(', ')}`
        );
    return { manifest, data };
}
