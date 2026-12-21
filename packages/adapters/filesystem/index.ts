import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import pathsUtil from 'node:path';
import { evidenceSchema, type Evidence, type ReportFile } from '@ade/contracts';
import type { ArtifactStore } from '@ade/ports';

type Capture = Parameters<ArtifactStore['save']>[0];

function digest(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex');
}

function validateId(value: string): void {
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(value)) throw new Error('Invalid artifact scope');
}

function validateFiles(files: readonly ReportFile[]): void {
    const names = new Set<string>();
    for (const { name } of files) {
        if (!/^(?:index\.html|[a-z0-9_-]{1,128}\.json)$/.test(name) || names.has(name)) {
            throw new Error('Invalid report file name');
        }
        names.add(name);
    }
}

async function directory(root: string, parts: readonly string[], create: boolean): Promise<string> {
    if (create) await mkdir(root, { recursive: true, mode: 0o700 });
    let path = root;
    for (const segment of parts) {
        path = pathsUtil.join(path, segment);
        if (create) await mkdir(path, { recursive: true, mode: 0o700 });
        const info = await lstat(path);
        if (!info.isDirectory()) throw new Error('Unsafe artifact path');
    }
    return path;
}

async function intact(path: string, bytes: number, sha256: string): Promise<boolean> {
    const info = await lstat(path);
    return info.isFile() && info.size === bytes && digest(await readFile(path)) === sha256;
}

async function replace(path: string, data: Uint8Array, sha256: string): Promise<void> {
    const temp = `${path}.${randomUUID()}.tmp`;
    try {
        await writeFile(temp, data, { flag: 'wx', mode: 0o600 });
        if (!(await intact(temp, data.byteLength, sha256)))
            throw new Error('Artifact hash mismatch');
        await rename(temp, path);
    } finally {
        await rm(temp, { force: true });
    }
}

function metadata({ serviceId, runId, kind, capturedAt, data }: Capture): Evidence {
    const sha256 = digest(data);
    const extension = kind === 'snapshot' ? 'json' : 'png';
    return evidenceSchema.parse({
        id: `e-${randomUUID()}`,
        serviceId,
        runId,
        kind,
        capturedAt,
        sha256,
        path: `evidence/${sha256}.${extension}`,
        bytes: data.byteLength,
        collector: 'playwright-v1',
        masked: true,
        expiresAt: null,
    });
}

export class FileSystemAdapter implements ArtifactStore {
    readonly #root: string;

    constructor(root: string) {
        this.#root = pathsUtil.resolve(root);
    }

    // The browser removes sensitive material before capture. Only masked bytes cross this port.
    async save(input: Capture): Promise<Evidence> {
        const evidence = metadata(input);
        const run = await directory(this.#root, [input.serviceId, input.runId], true);
        await directory(run, ['evidence'], true);
        const path = pathsUtil.join(run, evidence.path);
        if (!(await intact(path, evidence.bytes, evidence.sha256).catch(() => false))) {
            await replace(path, input.data, evidence.sha256);
        }
        return evidence;
    }

    async check(input: Evidence): Promise<Evidence> {
        const evidence = evidenceSchema.parse(input);
        const { serviceId, runId, path, sha256, bytes, expiresAt } = evidence;
        if (!/^evidence\/[a-f0-9]{64}\.(?:json|png)$/.test(path) || !evidence.masked) {
            throw new Error('Unsafe evidence reference');
        }
        if (expiresAt !== null && expiresAt <= Date.now()) return { ...evidence, missing: true };
        try {
            const dir = await directory(this.#root, [serviceId, runId, 'evidence'], false);
            if (await intact(pathsUtil.join(dir, path.slice('evidence/'.length)), bytes, sha256)) {
                return evidence.missing === true ? { ...evidence, missing: false } : evidence;
            }
        } catch {
            // Unreadable files are missing evidence, never a successful observation.
        }
        return { ...evidence, missing: true };
    }

    async publish(
        serviceId: string,
        runId: string,
        files: readonly ReportFile[]
    ): Promise<readonly string[]> {
        validateId(serviceId);
        validateId(runId);
        validateFiles(files);
        const run = await directory(this.#root, [serviceId, runId], true);
        const paths: string[] = [];
        for (const file of files) {
            const path = pathsUtil.join(run, file.name);
            const data = Buffer.from(file.content);
            await replace(path, data, digest(data));
            paths.push(path);
        }
        return paths;
    }
}
