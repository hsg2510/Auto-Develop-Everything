import { spawnSync } from 'node:child_process';
import type { HiddenFile } from '@ade/ports';

/** What Git leaves out of these files. Undefined when the folder is in no repository. */
export function hiddenBy(
    folder: string,
    files: readonly string[]
): ReadonlyMap<string, HiddenFile> | undefined {
    const result = spawnSync('git', ['check-ignore', '-v', '-z', '--stdin'], {
        cwd: folder,
        input: files.join('\0'),
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'ignore'],
    });
    if (result.status !== 0 && result.status !== 1) return undefined;
    const fields = result.stdout.split('\0');
    const hidden = new Map<string, HiddenFile>();
    for (let at = 0; at + 3 < fields.length; at += 4) {
        const [source = '', line = '', pattern = '', file = ''] = fields.slice(at, at + 4);
        // The last rule that matches may be the one that lets the file in.
        if (!pattern.startsWith('!'))
            hidden.set(file, { file, rule: `${source}:${line}:${pattern}` });
    }
    return hidden;
}
