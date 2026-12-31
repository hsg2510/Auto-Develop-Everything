/**
 * Runs the version of Auto Develop Everything that `.ade/config.json` names. ADE writes this file
 * into a project as `.ade/ade.mjs`, so it has to work where ADE is not installed: it uses nothing
 * but Node, and trusts nothing but the digests that are kept in Git.
 */
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const NAME = 'auto-develop-everything';
const RECEIPT = '.ade-runtime.json';
const WAITING = 15 * 60_000;
const sha512 = /^sha512-[A-Za-z\d+/]{86}==$/u;
/** Older versions have no commands for projects. */
export const FIRST_WITH_PROJECTS = '0.7.0';
/** The launchers of older versions would not find an archive there. */
export const FIRST_FROM_REGISTRY = '0.8.0';
/** The only place besides `ade.url` that archives come from. It answers without a login. */
export const REGISTRY = 'https://artifactory.navercorp.com/artifactory/api/npm/npm-naver/';
const PUBLIC_REGISTRY = 'https://registry.npmjs.org/';

export class LauncherError extends Error {}
export interface RegistrySource {
    readonly registry: string;
    /** SHA-512 of the archive, as the registry publishes it. */
    readonly integrity: string;
}
export interface RuntimePin {
    readonly version: string;
    readonly sha256: string;
    readonly file: string;
    readonly url: string | undefined;
    readonly search: readonly string[];
    /** Set when the archive and its dependencies come from the registry of the company. */
    readonly source?: RegistrySource | undefined;
}
export interface InstallRequest {
    /** Holds the installed versions, the archives and the data of all projects. */
    readonly home: string;
    readonly project: string;
    readonly pin: RuntimePin;
    /** `package-lock.json` of the version. */
    readonly lock: string;
}
type Fields = Readonly<Record<string, unknown>>;

function sha256(data: string | Uint8Array): string {
    return createHash('sha256').update(data).digest('hex');
}
export function integrityOf(data: Uint8Array): string {
    return 'sha512-' + createHash('sha512').update(data).digest('base64');
}
function fieldsOf(value: unknown): Fields {
    return typeof value === 'object' && value !== null ? { ...value } : {};
}
function textOf(value: unknown): string | undefined {
    return typeof value === 'string' && value !== '' ? value : undefined;
}
function parsed(text: string, name: string): Fields {
    try {
        return fieldsOf(JSON.parse(text));
    } catch (error) {
        throw new LauncherError(`${name} 파일의 JSON 형식을 확인하세요.`, { cause: error });
    }
}
function present(target: string): fs.Stats | undefined {
    return fs.lstatSync(target, { throwIfNoEntry: false });
}

export function adeHome(): string {
    return path.resolve(textOf(process.env['ADE_HOME']) ?? path.join(os.homedir(), '.ade'));
}
/** Readable, and different for two projects with the same name. Takes the real path. */
export function projectKey(project: string): string {
    const slug = path
        .basename(project)
        .replaceAll(/[^\w-]+/gu, '-')
        .slice(0, 40);
    return `${slug}-${sha256(project).slice(0, 10)}`;
}

function numbersIn(version: string): readonly string[] {
    return (/\d+(?:\.\d+)*/u.exec(version)?.[0] ?? '').split('.');
}
/** Negative when the first version is older. A text without numbers is older than any other. */
export function compareVersions(one: string, other: string): number {
    const [left, right] = [numbersIn(one), numbersIn(other)];
    for (const index of [0, 1, 2]) {
        const difference = Number(left[index] ?? 0) - Number(right[index] ?? 0);
        if (difference !== 0) return difference;
    }
    return 0;
}
function requireNode(wanted: string | undefined): void {
    if (wanted === undefined || compareVersions(process.versions.node, wanted) >= 0) return;
    throw new LauncherError(
        `Node.js ${wanted} 이상이 필요합니다. 지금은 ${process.versions.node}입니다.`
    );
}

export function readPin(config: Fields): RuntimePin {
    const ade = fieldsOf(config['ade']);
    const version = textOf(ade['version']) ?? '';
    const digest = (textOf(ade['sha256']) ?? '').toLowerCase();
    if (!/^\d+\.\d+\.\d+(?:-[\w.]+)?$/u.test(version) || !/^[a-f\d]{64}$/u.test(digest))
        throw new LauncherError('.ade/config.json의 ade.version과 ade.sha256을 확인하세요.');
    const { search } = ade;
    const places: readonly unknown[] = Array.isArray(search) ? search : [search];
    return {
        version,
        sha256: digest,
        file: textOf(ade['file']) ?? `${NAME}-${version}.tgz`,
        url: textOf(ade['url']),
        search: places.flatMap((place) => textOf(place) ?? []),
        source: sourceOf(ade),
    };
}
/** Without a registry, the other field belongs to the project. Shows no address: it may hold a password. */
function sourceOf({ registry, integrity }: Fields): RegistrySource | undefined {
    if (registry === undefined || registry === null) return undefined;
    if (registry !== REGISTRY)
        throw new LauncherError(
            `.ade/config.json의 ade.registry에는 사내 registry만 쓸 수 있습니다: ${REGISTRY}`
        );
    if (typeof integrity !== 'string' || !sha512.test(integrity))
        throw new LauncherError('.ade/config.json의 ade.integrity를 확인하세요.');
    return { registry, integrity };
}

/** Files that may be the archive, in the order in which they are tried. */
export function placesOf({ home, project, pin }: Omit<InstallRequest, 'lock'>): readonly string[] {
    const from = (place: string) =>
        /^~(?=[/\\]|$)/u.test(place)
            ? path.join(os.homedir(), place.slice(1))
            : path.resolve(project, place);
    const given = textOf(process.env['ADE_ARCHIVE']);
    const folders = (process.env['ADE_ARCHIVE_DIR'] ?? '').split(path.delimiter).filter(Boolean);
    const name = path.basename(pin.file);
    const searched = pin.search.map((place) => from(place));
    return [
        ...new Set([
            ...(given === undefined ? [] : [path.resolve(given)]),
            ...folders.map((folder) => path.resolve(folder, name)),
            from(pin.file),
            ...searched.map((place) => (place.endsWith('.tgz') ? place : path.join(place, name))),
            path.join(home, 'archives', pin.sha256 + '.tgz'),
            path.join(home, 'archives', name),
        ]),
    ];
}
async function download(address: string): Promise<Uint8Array> {
    if (new URL(address).protocol !== 'https:')
        throw new LauncherError('ade.url에는 https 주소만 쓸 수 있습니다.');
    const answer = await fetch(address, { signal: AbortSignal.timeout(300_000) });
    if (!answer.ok) throw new Error('HTTP ' + String(answer.status));
    return new Uint8Array(await answer.arrayBuffer());
}
/** Tells which digest is not the pinned one, if there is any. */
function differenceOf({ sha256: wanted, source }: RuntimePin, data: Uint8Array) {
    const pairs = [
        { name: 'SHA-256', wanted, found: sha256(data) },
        { name: 'SHA-512', wanted: source?.integrity, found: integrityOf(data) },
    ];
    const wrong = pairs.find((pair) => pair.wanted !== undefined && pair.wanted !== pair.found);
    if (wrong === undefined) return wrong;
    return { name: wrong.name, values: `설정 ${String(wrong.wanted)}\n    파일 ${wrong.found}` };
}
/** Sends no login and follows no redirect, so that nothing leaves the registry. */
export async function askRegistry(place: string): Promise<Uint8Array> {
    for (let attempt = 1; ; attempt += 1) {
        try {
            const signal = AbortSignal.timeout(300_000);
            const answer = await fetch(REGISTRY + place, { redirect: 'error', signal });
            if (answer.status === 404)
                throw new LauncherError(`사내 registry에 없습니다: ${place}`);
            if (!answer.ok) throw new Error('HTTP ' + String(answer.status));
            return new Uint8Array(await answer.arrayBuffer());
        } catch (error) {
            if (error instanceof LauncherError) throw error;
            if (attempt === 3)
                throw new LauncherError(
                    '사내 registry에서 받지 못했습니다. 사내망이나 VPN 연결을 확인하고 다시 실행하세요.',
                    { cause: error }
                );
            await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
        }
    }
}
/** Built from name and version. What the registry says about other places does not matter. */
export function archivePlace(version: string): string {
    return `${NAME}/-/${NAME}-${version}.tgz`;
}
async function fromRegistry(home: string, pin: RuntimePin) {
    const data = await askRegistry(archivePlace(pin.version));
    const difference = differenceOf(pin, data);
    if (difference !== undefined)
        throw new LauncherError(
            `사내 registry에서 받은 파일의 ${difference.name}이 설정과 다릅니다.\n    ${difference.values}`
        );
    // A damaged installation can be repaired from here, and other projects find it as well.
    const file = path.join(home, 'archives', pin.sha256 + '.tgz');
    const temporary = `${file}.${randomUUID()}.tmp`;
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    try {
        fs.writeFileSync(temporary, data, { flag: 'wx', mode: 0o600 });
        fs.renameSync(temporary, file);
    } finally {
        fs.rmSync(temporary, { force: true });
    }
    return { file, data };
}
/** The bytes themselves, so that nobody can change them after they were checked. */
export async function findArchive(
    request: Omit<InstallRequest, 'lock'>
): Promise<{ readonly file: string; readonly data: Uint8Array }> {
    const { pin } = request;
    const wrong: string[] = [];
    let named = false;
    const places = placesOf(request);
    const explicit = textOf(process.env['ADE_ARCHIVE']);
    for (const file of places) {
        if (fs.statSync(file, { throwIfNoEntry: false })?.isFile() !== true) continue;
        const data = fs.readFileSync(file);
        const difference = differenceOf(pin, data);
        if (difference === undefined) return { file, data };
        wrong.push(`  ${difference.name}이 다른 파일: ${file}\n    ${difference.values}`);
        // Somebody named this very file. Another one in its place would be a surprise.
        named = explicit !== undefined && file === path.resolve(explicit);
        if (named) break;
    }
    if (pin.source !== undefined) {
        if (!named) return fromRegistry(request.home, pin);
    } else if (wrong.length === 0 && pin.url !== undefined) return fetched(pin, pin.url);
    const looked = places.map((place) => '  ' + place);
    throw new LauncherError(
        [
            `ADE ${pin.version}의 신뢰할 수 있는 배포 파일을 찾지 못했습니다.`,
            ...(wrong.length > 0 ? wrong : ['찾은 위치:', ...looked]),
            `${path.basename(pin.file)}을 ${path.join(request.home, 'archives')}에 넣거나 ADE_ARCHIVE=<파일>로 지정하세요.`,
        ].join('\n')
    );
}
async function fetched(pin: RuntimePin, address: string) {
    const data = await download(address).catch((error: unknown) => {
        if (error instanceof LauncherError) throw error;
        throw new LauncherError(
            'ade.url에서 배포 파일을 받지 못했습니다. 파일을 직접 받아 ADE_ARCHIVE로 지정하세요.',
            { cause: error }
        );
    });
    if (sha256(data) !== pin.sha256)
        throw new LauncherError('ade.url에서 받은 파일의 SHA-256이 설정과 다릅니다.');
    return { file: address, data };
}

/** Name, version and integrity of everything that a lock installs. */
export function lockDigest(lock: string): string {
    const packages = Object.entries(fieldsOf(parsed(lock, '.ade/ade.lock.json')['packages']));
    const pinned = packages
        .filter(([name]) => name !== '')
        .map(([name, value]) => {
            const { version, integrity } = fieldsOf(value);
            if (textOf(version) === undefined || !(textOf(integrity) ?? '').startsWith('sha512-'))
                throw new LauncherError(`.ade/ade.lock.json에 ${name}의 무결성 값이 없습니다.`);
            return [name, version, integrity];
        });
    if (packages.length === pinned.length)
        throw new LauncherError('.ade/ade.lock.json의 형식을 확인하세요.');
    return sha256(
        JSON.stringify(pinned.toSorted((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1)))
    );
}
interface Dependency {
    readonly name: string;
    /** Below the registry of the company. */
    readonly place: string;
    readonly integrity: string;
}
/** Where the registry of the company keeps what a lock names. Refuses all other places. */
export function placesIn(lock: string): readonly Dependency[] {
    const packages = Object.entries(fieldsOf(parsed(lock, '.ade/ade.lock.json')['packages']));
    return packages
        .filter(([name]) => name !== '')
        .map(([name, value]) => {
            const { resolved, integrity } = fieldsOf(value);
            if (typeof integrity !== 'string' || !sha512.test(integrity))
                throw new LauncherError(`.ade/ade.lock.json에 ${name}의 무결성 값이 없습니다.`);
            const from = textOf(resolved) ?? '';
            const known = [PUBLIC_REGISTRY, REGISTRY].find((start) => from.startsWith(start));
            const place = from.slice(known?.length ?? 0);
            // An address that leads out of its registry changes when it is read.
            if (known === undefined || URL.parse(REGISTRY + place)?.href !== REGISTRY + place)
                throw new LauncherError(
                    `.ade/ade.lock.json의 ${name}이 npm이나 사내 registry가 아닌 곳을 가리킵니다.`
                );
            return { name, place, integrity };
        });
}
function treeDigest(folder: string): string {
    const hash = createHash('sha256');
    const names = fs.readdirSync(folder, { recursive: true, encoding: 'utf8' });
    for (const name of names.toSorted()) {
        // Finder leaves its own files behind in every folder that somebody opens.
        if (name === RECEIPT || path.basename(name) === '.DS_Store') continue;
        const file = path.join(folder, name);
        const info = fs.lstatSync(file);
        if (info.isDirectory()) continue;
        const content = info.isSymbolicLink() ? fs.readlinkSync(file) : fs.readFileSync(file);
        hash.update(JSON.stringify([name, info.isSymbolicLink()])).update(sha256(content));
    }
    return hash.digest('hex');
}

export type RuntimeStanding = 'missing' | 'ready' | 'damaged' | 'conflict';
export function runtimeFolder(home: string, version: string): string {
    return path.join(home, 'runtime', version);
}
/** `conflict`: the folder holds something that this project does not trust. */
export function runtimeStanding(
    folder: string,
    pin: Pick<RuntimePin, 'version' | 'sha256'>,
    lock?: string
): RuntimeStanding {
    const info = present(folder);
    if (info === undefined) return 'missing';
    const receipt = path.join(folder, RECEIPT);
    if (!info.isDirectory() || present(receipt)?.isFile() !== true) return 'conflict';
    let known: Fields;
    try {
        known = fieldsOf(JSON.parse(fs.readFileSync(receipt, 'utf8')));
    } catch {
        return 'damaged';
    }
    if (known['version'] !== pin.version || known['sha256'] !== pin.sha256.toLowerCase())
        return 'conflict';
    if (lock !== undefined && known['lock'] !== lockDigest(lock)) return 'conflict';
    return known['tree'] === treeDigest(folder) ? 'ready' : 'damaged';
}

interface Execution {
    readonly cwd: string;
    readonly input?: Uint8Array;
    readonly env?: NodeJS.ProcessEnv;
}
function execute(command: string, args: readonly string[], execution: Execution): void {
    const { cwd, input, env = npmEnvironment() } = execution;
    const result = spawnSync(command, args, {
        cwd,
        env,
        input,
        // Standard output belongs to the command that the user has started.
        stdio: [input ? 'pipe' : 'ignore', 2, 2],
        shell: process.platform === 'win32' && command.endsWith('npm'),
    });
    if (result.status !== 0)
        throw new LauncherError(`${path.basename(command)} 실행에 실패했습니다.`, {
            cause: result.error,
        });
}
/** Settings of an `npm run` or `npx` around this program are not meant for its installation. */
function npmEnvironment(): NodeJS.ProcessEnv {
    const outer =
        /^npm_config_(?:prefix|local_prefix|global|package|call|workspaces?|dry_run|package_lock(?:_only)?|omit|include|ignore_scripts|only|production)$/iu;
    const own = Object.entries(process.env).filter(([name]) => !outer.test(name));
    const node = path.dirname(process.execPath);
    return {
        ...Object.fromEntries(own),
        PATH: node + path.delimiter + (process.env['PATH'] ?? ''),
    };
}
/** Registries, logins and places of the user have no say here. */
function closedEnvironment(): NodeJS.ProcessEnv {
    const all = Object.entries(npmEnvironment());
    return Object.fromEntries(
        all.filter(([name]) => !/^npm_config_/iu.test(name) || /^npm_config_cache$/iu.test(name))
    );
}
/** Settings of the user could name another registry, or send a login along. */
function closedFlags(stage: string): readonly string[] {
    const nothing = path.join(stage, '.no-npmrc');
    return [
        '--offline',
        `--registry=${REGISTRY}`,
        `--userconfig=${nothing}-user`,
        `--globalconfig=${nothing}-global`,
        '--no-update-notifier',
    ];
}
/** npm would follow a redirect to any host. It gets files that are here and checked already. */
async function bringDependencies(stage: string, lock: string): Promise<string> {
    const folder = '.dependencies';
    fs.mkdirSync(path.join(stage, folder));
    const dependencies = placesIn(lock);
    const files = dependencies.map(async ({ name, place, integrity }, index) => {
        const data = await askRegistry(place);
        if (integrityOf(data) !== integrity)
            throw new LauncherError(`사내 registry에서 받은 ${name}의 SHA-512가 설정과 다릅니다.`);
        const file = `${folder}/${String(index)}.tgz`;
        fs.writeFileSync(path.join(stage, file), data);
        return [name, 'file:' + file] as const;
    });
    const local = new Map(await Promise.all(files));
    // Older formats repeat the packages in the other field.
    const { dependencies: _, ...all } = parsed(lock, '.ade/ade.lock.json');
    const packages = Object.entries(fieldsOf(all['packages'])).map(([name, value]) => {
        const resolved = local.get(name);
        return [name, { ...fieldsOf(value), ...(resolved === undefined ? {} : { resolved }) }];
    });
    const moved: unknown = Object.fromEntries(packages);
    return JSON.stringify({ ...all, packages: moved }, null, 4) + '\n';
}
async function installDependencies(stage: string, { pin, lock }: InstallRequest): Promise<void> {
    const closed = pin.source !== undefined;
    const file = path.join(stage, 'package-lock.json');
    fs.writeFileSync(file, closed ? await bringDependencies(stage, lock) : lock);
    const flags = ['--omit=dev', '--omit=optional', '--ignore-scripts', '--no-audit', '--no-fund'];
    const own = closed ? closedFlags(stage) : [];
    execute(npm(), ['ci', ...flags, '--loglevel=error', ...own], {
        cwd: stage,
        ...(closed ? { env: closedEnvironment() } : {}),
    });
    if (!closed) return;
    fs.rmSync(path.join(stage, '.dependencies'), { recursive: true });
    fs.writeFileSync(file, lock);
}
function npm(): string {
    const beside = path.join(path.dirname(process.execPath), 'npm');
    return fs.existsSync(beside) ? beside : 'npm';
}
function commandOf(folder: string, version: string): string {
    const about = parsed(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'), '배포');
    if (about['name'] !== NAME || about['version'] !== version)
        throw new LauncherError(
            `배포 파일의 버전이 설정과 다릅니다. 설정 ${version}, 파일 ${String(about['version'])}`
        );
    requireNode(textOf(fieldsOf(about['engines'])['node']));
    return path.join(folder, textOf(fieldsOf(about['bin'])['ade']) ?? 'cli/index.js');
}
/** Builds the version in a folder of its own. Nobody else sees it before it has worked once. */
async function build(request: InstallRequest, stage: string): Promise<void> {
    const { pin, lock } = request;
    const digest = lockDigest(lock);
    const { data } = await findArchive(request);
    process.stderr.write(`ade: ADE ${pin.version}을 설치합니다. 처음 한 번만 실행합니다.\n`);
    fs.mkdirSync(stage, { recursive: true, mode: 0o700 });
    execute('tar', ['-xzf', '-', '--strip-components=1', '-C', stage], { cwd: stage, input: data });
    const command = commandOf(stage, pin.version);
    await installDependencies(stage, request);
    const trial = spawnSync(process.execPath, [command, '--version'], { encoding: 'utf8' });
    if (trial.status !== 0 || trial.stdout.trim() !== pin.version)
        throw new LauncherError('설치한 ADE를 실행할 수 없습니다. 이전 설치본은 그대로입니다.');
    const about = { version: pin.version, sha256: pin.sha256, lock: digest };
    const receipt = { ...about, tree: treeDigest(stage), installedAt: Date.now() };
    fs.writeFileSync(path.join(stage, RECEIPT), JSON.stringify(receipt, null, 4) + '\n');
}

function alive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        return error instanceof Error && 'code' in error && error.code === 'EPERM';
    }
}
function ownerOf(lock: string): number {
    try {
        return Number(fs.readFileSync(lock, 'utf8'));
    } catch {
        return 0;
    }
}
/** Takes away the lock of a process that has ended, and only that one. */
function unlock(lock: string, owner: number): void {
    const aside = `${lock}.${randomUUID()}`;
    try {
        fs.renameSync(lock, aside);
        // Somebody else was faster and holds a lock of its own by now.
        if (ownerOf(aside) !== owner) fs.linkSync(aside, lock);
    } catch {
        // It has gone already, or the next one has taken it. The caller looks again.
    }
    fs.rmSync(aside, { force: true });
}
/** Two commands that start at once must not install or repair the same version twice. */
async function alone<T>(folder: string, work: () => Promise<T>): Promise<T> {
    const lock = path.join(path.dirname(folder), `.lock-${path.basename(folder)}`);
    fs.mkdirSync(path.dirname(lock), { recursive: true, mode: 0o700 });
    const until = Date.now() + WAITING;
    for (;;) {
        try {
            fs.writeFileSync(lock, String(process.pid), { flag: 'wx' });
            break;
        } catch (error) {
            if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST'))
                throw error;
        }
        const owner = ownerOf(lock);
        if (owner > 0 && !alive(owner)) unlock(lock, owner);
        else if (Date.now() > until)
            throw new LauncherError(`다른 설치가 끝나지 않았습니다. ${lock}을 확인하세요.`);
        else await new Promise((resolve) => setTimeout(resolve, 200));
    }
    try {
        return await work();
    } finally {
        if (ownerOf(lock) === process.pid) fs.rmSync(lock, { force: true });
    }
}

function refuse(folder: string): never {
    throw new LauncherError(
        `${folder}에 내용이 다른 같은 버전이 있어 바꾸지 않았습니다. 버전을 확인하거나 ADE_HOME을 다른 폴더로 지정하세요.`
    );
}
/** Returns the folder of the version, and installs it when it is missing or damaged. */
export async function ensureRuntime(request: InstallRequest): Promise<string> {
    const { home, pin, lock } = request;
    const folder = runtimeFolder(home, pin.version);
    // Before the first connection, and also when nothing has to be installed.
    if (pin.source !== undefined) placesIn(lock);
    const standing = () => runtimeStanding(folder, pin, lock);
    const first = standing();
    if (first === 'ready') return folder;
    if (first === 'conflict') refuse(folder);
    return alone(folder, async () => {
        const now = standing();
        if (now === 'ready') return folder;
        if (now === 'conflict') refuse(folder);
        if (now === 'damaged')
            process.stderr.write(`ade: ${folder}의 파일이 설치할 때와 다릅니다.\n`);
        const mark = `${pin.version}-${randomUUID()}`;
        const stage = path.join(home, `runtime/.staging-${String(process.pid)}-${mark}`);
        sweep(path.dirname(folder));
        try {
            await build(request, stage);
            if (standing() === 'ready') return folder;
            if (now === 'damaged') setAside(folder, path.join(home, 'runtime/.damaged', mark));
            fs.renameSync(stage, folder);
        } finally {
            fs.rmSync(stage, { recursive: true, force: true });
        }
        return folder;
    });
}
/** What installations left behind that were killed. The name tells whose it was. */
function sweep(folder: string): void {
    for (const name of fs.readdirSync(folder)) {
        const [, owner] = /^\.staging-(\d+)-/u.exec(name) ?? [];
        if (owner !== undefined && !alive(Number(owner)))
            fs.rmSync(path.join(folder, name), { recursive: true, force: true });
    }
}
function setAside(folder: string, target: string): void {
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    fs.renameSync(folder, target);
    process.stderr.write(`ade: 손상된 설치본을 ${target}에 보관했습니다.\n`);
}

/** The first word that is not an option, or the value of one. */
function wordOf(args: readonly string[]): string | undefined {
    return args.find((arg, at) => !arg.startsWith('-') && args[at - 1] !== '--data-dir');
}
function requireCommand(args: readonly string[], { version }: RuntimePin): void {
    if (wordOf(args) !== 'project' || compareVersions(version, FIRST_WITH_PROJECTS) >= 0) return;
    const tgz = `<${NAME}-${FIRST_WITH_PROJECTS} 이상의 .tgz>`;
    throw new LauncherError(
        [
            `이 프로젝트가 고정한 ADE ${version}에는 ade project 명령이 없습니다. 아래 명령으로 버전을 올리세요.`,
            `  npm exec --yes --package=${tgz} -- ade project update --archive ${tgz}`,
        ].join('\n')
    );
}
/** Data and version belong to this project. Another one has a program of its own. */
function requireOwnProject(args: readonly string[], project: string): void {
    for (const [at, arg] of args.entries()) {
        const [, value = args[at + 1]] = /^--project(?:=(.*))?$/u.exec(arg) ?? [null, ''];
        if (value === undefined || value === '') continue;
        const other = path.resolve(project, value);
        if (fs.existsSync(other) && fs.realpathSync(other) === project) continue;
        throw new LauncherError(
            `이 실행기는 ${project}만 다룹니다. 다른 프로젝트는 그 프로젝트의 .ade/ade.mjs로 실행하세요: ${other}`
        );
    }
}
/** Places that the version would otherwise choose for itself. */
function settle(home: string, { version }: RuntimePin): void {
    process.env['ADE_HOME'] = home;
    // They know no ADE_HOME. Their own folder keeps what they have registered so far, and a later
    // version takes it over from there.
    if (compareVersions(version, FIRST_WITH_PROJECTS) < 0)
        process.env['ADE_QA_HOME'] ??= path.join(home, 'qa-agents');
}
async function launch(self: string, args: readonly string[]): Promise<void> {
    const project = path.dirname(path.dirname(self));
    const read = (name: string) => {
        const file = path.join(project, '.ade', name);
        if (!fs.existsSync(file)) throw new LauncherError(file + ' 파일이 없습니다.');
        return fs.readFileSync(file, 'utf8');
    };
    const config = parsed(read('config.json'), '.ade/config.json');
    requireNode(textOf(config['node']));
    const pin = readPin(config);
    requireCommand(args, pin);
    requireOwnProject(args, project);
    const home = adeHome();
    const folder = await ensureRuntime({ home, project, pin, lock: read('ade.lock.json') });
    settle(home, pin);
    // Every version takes the current folder for the project.
    process.chdir(project);
    const placed = args.some((arg) => /^--data-dir(?:=|$)/u.test(arg));
    const data = path.join(home, 'projects', projectKey(project), 'data');
    const command = commandOf(folder, pin.version);
    process.argv = [process.execPath, command, ...(placed ? [] : ['--data-dir', data]), ...args];
    await import(pathToFileURL(command).href);
}

const self = fileURLToPath(import.meta.url);
const started = process.argv[1];
if (started !== undefined && fs.existsSync(started) && fs.realpathSync(started) === self) {
    try {
        await launch(self, process.argv.slice(2));
    } catch (error) {
        const known = error instanceof LauncherError;
        const message = known ? error.message : `ADE를 시작하지 못했습니다. ${String(error)}`;
        process.stderr.write(`ade: ${message}\n`);
        process.exitCode = 1;
    }
}
