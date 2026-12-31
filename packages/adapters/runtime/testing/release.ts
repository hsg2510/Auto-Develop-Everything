import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface Release {
    readonly file: string;
    readonly version: string;
    readonly sha256: string;
    readonly lock: string;
}
export interface ReleaseOptions {
    readonly note?: string;
    readonly dependencies?: Readonly<Record<string, string>>;
    readonly lock?: string;
}
/** Tells what it was started with, so that a test sees what the launcher has passed on. */
const program = (version: string, note: string) => `#!/usr/bin/env node
// ${note}
const args = process.argv.slice(2);
if (args.at(-1) === '--version') console.log('${version}');
else console.log(JSON.stringify({
    version: '${version}', args, cwd: process.cwd(),
    home: process.env.ADE_HOME, agents: process.env.ADE_QA_HOME ?? null,
}));
`;
export function lockOf(version: string, packages: object = {}, dependencies: object = {}): string {
    const name = 'auto-develop-everything';
    const root = { name, version, dependencies };
    return JSON.stringify({
        name,
        version,
        lockfileVersion: 3,
        requires: true,
        packages: { '': root, ...packages },
    });
}
/** An archive in the form of a release, without anything that would have to be downloaded. */
export async function release(
    folder: string,
    version: string,
    { note = '', dependencies = {}, lock = lockOf(version) }: ReleaseOptions = {}
): Promise<Release> {
    const stage = path.join(folder, 'stage');
    await rm(stage, { recursive: true, force: true });
    await mkdir(path.join(stage, 'package/cli'), { recursive: true });
    await mkdir(path.join(stage, 'package/runtime'), { recursive: true });
    const about = {
        name: 'auto-develop-everything',
        version,
        type: 'module',
        bin: { ade: 'cli/index.js' },
        engines: { node: '>=20.0.0' },
        dependencies,
    };
    await writeFile(path.join(stage, 'package/package.json'), JSON.stringify(about));
    await writeFile(path.join(stage, 'package/cli/index.js'), program(version, note));
    await writeFile(path.join(stage, 'package/runtime/ade.lock.json'), lock);
    const file = path.join(folder, `auto-develop-everything-${version}.tgz`);
    execFileSync('tar', ['-czf', file, '-C', stage, 'package']);
    await rm(stage, { recursive: true });
    const sha256 = createHash('sha256')
        .update(await readFile(file))
        .digest('hex');
    return { file, version, sha256, lock };
}
