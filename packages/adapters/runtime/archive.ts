import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { projectConfigSchema, type ProjectConfig } from '@ade/contracts';
import type { AdeArchive, AdeArchivePort, RuntimeState } from '@ade/ports';
import {
    archivePlace,
    askRegistry,
    compareVersions,
    ensureRuntime,
    findArchive,
    FIRST_FROM_REGISTRY,
    integrityOf,
    readPin,
    REGISTRY,
    runtimeFolder,
    runtimeStanding,
    type RuntimePin,
} from './launcher.js';

const NAME = 'auto-develop-everything';
const LOCK = 'ade.lock.json';
const stamp = /^\/\/ ade-launcher ([a-f\d]{64})\n/u;

function digest(data: string | Uint8Array): string {
    return createHash('sha256').update(data).digest('hex');
}
/** Lets a later version tell its own file from one that somebody has edited. */
function stamped(launcher: string): string {
    return `// ade-launcher ${digest(launcher)}\n${launcher}`;
}
function own(name: string): Promise<string> {
    return readFile(new URL('./' + name, import.meta.url), 'utf8');
}
function member(data: Uint8Array, name: string): string | undefined {
    const result = spawnSync('tar', ['-xzOf', '-', 'package/' + name], {
        input: data,
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
        stdio: ['pipe', 'pipe', 'ignore'],
    });
    return result.status === 0 ? result.stdout : undefined;
}
interface PackageFile {
    readonly name?: unknown;
    readonly version?: unknown;
    readonly dependencies?: object;
}
function fieldOf(value: unknown, name: string): unknown {
    return typeof value === 'object' && value !== null
        ? (Object.getOwnPropertyDescriptor(value, name)?.value as unknown)
        : undefined;
}
/** What the registry has recorded for a version when it was published. */
function publishedIntegrity(about: Uint8Array, version: string): string {
    let known: unknown;
    try {
        known = JSON.parse(Buffer.from(about).toString('utf8'));
    } catch {
        throw new Error('ADE registry answer invalid');
    }
    const release = fieldOf(fieldOf(known, 'versions'), version);
    if (release === undefined) throw new Error('ADE registry version not found');
    const integrity = fieldOf(fieldOf(release, 'dist'), 'integrity');
    if (typeof integrity !== 'string') throw new Error('ADE registry answer invalid');
    return integrity;
}
function packageFile(text: string | undefined): PackageFile {
    try {
        const value: unknown = JSON.parse(text ?? '');
        if (typeof value === 'object' && value !== null) return value;
    } catch {
        // Told below, together with every other way in which it may be wrong.
    }
    throw new Error('ADE archive invalid');
}
function sorted(value: object = {}): string {
    return JSON.stringify(Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : 1)));
}

/** Archives and installed versions on this computer. */
export class AdeArchives implements AdeArchivePort {
    readonly #fetched = new Map<string, Promise<AdeArchive>>();
    constructor(private readonly home: string) {}

    async inspect(file: string): Promise<AdeArchive> {
        const data = await readFile(path.resolve(file)).catch(() => {
            throw new Error('ADE archive not found');
        });
        return this.#read(path.resolve(file), data);
    }
    fetch(version: string): Promise<AdeArchive> {
        const known = this.#fetched.get(version) ?? this.#fetch(version);
        this.#fetched.set(version, known);
        return known;
    }
    async #fetch(version: string): Promise<AdeArchive> {
        if (compareVersions(version, FIRST_FROM_REGISTRY) < 0)
            throw new Error('ADE registry version unsupported');
        const integrity = publishedIntegrity(await askRegistry(NAME), version);
        const data = await askRegistry(archivePlace(version));
        if (integrityOf(data) !== integrity) throw new Error('ADE registry archive differs');
        const about = packageFile(member(data, 'package.json'));
        if (about.name !== NAME || about.version !== version)
            throw new Error('ADE registry archive differs');
        const file = path.join(this.home, 'archives', digest(data) + '.tgz');
        const archive = await this.#read(file, data);
        return { ...archive, source: { registry: REGISTRY, integrity } };
    }
    async locate(project: string, config: ProjectConfig): Promise<AdeArchive> {
        const pin = readPin(config);
        const { file, data } = await findArchive({ home: this.home, project, pin });
        const archive = await this.#read(file, data);
        return pin.source === undefined ? archive : { ...archive, source: pin.source };
    }
    async install(archive: AdeArchive): Promise<string> {
        const { version, sha256, file, lock, source } = archive;
        const pin: RuntimePin = { version, sha256, file, url: undefined, search: [], source };
        return ensureRuntime({ home: this.home, project: path.dirname(file), pin, lock });
    }
    state(config: ProjectConfig, lock?: string): Promise<RuntimeState> {
        const pin = readPin(projectConfigSchema.parse(config));
        const folder = runtimeFolder(this.home, pin.version);
        return Promise.resolve({ folder, state: runtimeStanding(folder, pin, lock) });
    }
    generated(launcher: string): boolean {
        const [, known] = stamp.exec(launcher) ?? [];
        return known === digest(launcher.replace(stamp, ''));
    }

    async #read(file: string, data: Uint8Array): Promise<AdeArchive> {
        const { name, version, dependencies } = packageFile(member(data, 'package.json'));
        if (name !== NAME || typeof version !== 'string') throw new Error('ADE archive invalid');
        const sha256 = digest(data);
        // Versions before 0.7.0 bring neither. Their dependencies are the ones of this version.
        const launcher = member(data, 'runtime/launcher.js') ?? (await own('launcher.js'));
        const lock = member(data, 'runtime/' + LOCK) ?? (await own(LOCK));
        const { packages } = JSON.parse(lock) as { packages?: Record<string, PackageFile> };
        if (sorted(packages?.['']?.dependencies) !== sorted(dependencies))
            throw new Error('ADE archive unsupported');
        await this.#keep(sha256, data);
        return { file, version, sha256, launcher: stamped(launcher), lock };
    }
    /** Other copies of the project on this computer find it here. */
    async #keep(sha256: string, data: Uint8Array): Promise<void> {
        const target = path.join(this.home, 'archives', sha256 + '.tgz');
        const known = await stat(target).catch(() => null);
        if (known && digest(await readFile(target)) === sha256) return;
        await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
        const temp = `${target}.${randomUUID()}.tmp`;
        try {
            await writeFile(temp, data, { flag: 'wx', mode: 0o600 });
            await rename(temp, target);
        } finally {
            await rm(temp, { force: true });
        }
    }
}
