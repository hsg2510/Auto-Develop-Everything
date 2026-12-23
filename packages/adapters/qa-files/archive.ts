import { lstat } from 'node:fs/promises';
import pathsUtil from 'node:path';
import { id as runIdSchema, qaReportSchema, type QaReport } from '@ade/contracts';
import type { QaArchivePort } from '@ade/ports';
import { renderRun } from './run-report.js';
import { makeFolder, orMissing, replaceFile } from './store.js';

const privateFolder = 0o700;
const privateFile = 0o600;

// WebP is a RIFF container and names itself after the length. The browser knows no third type.
function pictureType(data: Uint8Array): 'png' | 'webp' {
    return Buffer.from(data.subarray(8, 12)).toString('latin1') === 'WEBP' ? 'webp' : 'png';
}
function fileName(name: string): string {
    const safe = name.replaceAll(/[^\w-]+/gu, '-').replaceAll(/^-+|-+$/gu, '');
    return safe.slice(0, 100) || 'capture';
}

export class QaArchiveFiles implements QaArchivePort {
    readonly #root: string;
    constructor(root: string) {
        this.#root = pathsUtil.resolve(root);
    }
    // The browser masks credentials first. Only masked pictures cross this port.
    async capture(runId: string, name: string, data: Uint8Array): Promise<string> {
        const file = `${fileName(name)}.${pictureType(data)}`;
        await replaceFile(pathsUtil.join(await this.#folder(runId), file), data, privateFile);
        return file;
    }
    async publish(input: QaReport): Promise<readonly string[]> {
        const report = qaReportSchema.parse(input);
        const folder = await this.#folder(report.runId);
        const links = await this.#links(report, folder);
        const files = [
            ['report.json', JSON.stringify(report, null, 4) + '\n'],
            ['report.md', renderRun(report, (id) => links.get(id))],
        ] as const;
        const paths: string[] = [];
        for (const [name, content] of files) {
            const path = pathsUtil.join(folder, name);
            await replaceFile(path, content, privateFile);
            paths.push(path);
        }
        return paths;
    }
    async #folder(runId: string): Promise<string> {
        const own = runIdSchema.parse(runId);
        await makeFolder(
            pathsUtil.dirname(this.#root),
            [pathsUtil.basename(this.#root)],
            privateFolder
        );
        return makeFolder(this.#root, ['qa', own], privateFolder);
    }
    /** The archive usually lies inside of the project. Elsewhere a link would lead nowhere. */
    async #links({ bugs }: QaReport, folder: string): Promise<ReadonlyMap<string, string>> {
        const links = new Map<string, string>();
        for (const { id } of bugs) {
            const path = pathsUtil.join(this.#root, '..', 'docs', 'qa', 'bugs', `${id}.md`);
            const info = await orMissing(lstat(path));
            if (info?.isFile() !== true) continue;
            links.set(id, pathsUtil.relative(folder, path).split(pathsUtil.sep).join('/'));
        }
        return links;
    }
}
