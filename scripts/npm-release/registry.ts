import { isDeepStrictEqual } from 'node:util';
import type { Manifest } from './candidate.js';
import { npm, ReleaseError, troubleOf, type Client, type Outcome } from './commands.js';

/** The registry for reading learns about a new version a few seconds later. */
export const ATTEMPTS = 6;
export const DELAY_MS = 5000;

interface Known {
    readonly integrity: string;
    readonly tags: Readonly<Record<string, unknown>>;
}
function parsed({ stdout }: Outcome): unknown {
    try {
        return JSON.parse(stdout);
    } catch {
        return undefined;
    }
}
function fieldsOf(value: unknown): Readonly<Record<string, unknown>> {
    return typeof value === 'object' && value !== null ? { ...value } : {};
}
/** Undefined when the registry does not have the version. Rejects when it gives no clear answer. */
async function lookUp(client: Client, { name, version }: Manifest): Promise<Known | undefined> {
    const { registry } = client;
    const wanted = ['name', 'version', 'dist.integrity', 'dist-tags'];
    const outcome = await npm(client, ['view', `${name}@${version}`, ...wanted, '--json']);
    const answer = fieldsOf(parsed(outcome));
    if (outcome.status !== 0) {
        if (fieldsOf(answer['error'])['code'] === 'E404') return undefined;
        throw new ReleaseError(`${registry}를 조회하지 못했습니다.\n${troubleOf(outcome)}`);
    }
    if (outcome.stdout.trim() === '') return undefined;
    const integrity = answer['dist.integrity'];
    const same = isDeepStrictEqual([answer['name'], answer['version']], [name, version]);
    if (!same || typeof integrity !== 'string')
        throw new ReleaseError(`${registry}의 응답을 읽을 수 없습니다.`);
    return { integrity, tags: fieldsOf(answer['dist-tags']) };
}
/** Rejects when somebody has published other bytes under this version. */
function requireSame(known: Known, manifest: Manifest, registry: string): void {
    if (known.integrity === manifest.integrity) return;
    throw new ReleaseError(
        [
            `${registry}에 내용이 다른 ${manifest.version}이 이미 있습니다. 새 버전을 고르세요.`,
            `  후보     ${manifest.integrity}`,
            `  registry ${known.integrity}`,
        ].join('\n')
    );
}
/** Whether the very same bytes are there already. */
export async function isPublished(client: Client, manifest: Manifest): Promise<boolean> {
    const known = await lookUp(client, manifest);
    if (known !== undefined) requireSame(known, manifest, client.registry);
    return known !== undefined;
}
export interface ReadBack {
    /** A version that was there before may have lost its tag to a later one. */
    readonly needsTag: boolean;
    readonly wait: (milliseconds: number) => Promise<void>;
}
/** Waits until everybody can install the version. Returns what the tag points to. */
export async function readBack(
    client: Client,
    manifest: Manifest,
    { needsTag, wait }: ReadBack
): Promise<string> {
    for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
        if (attempt > 1) await wait(DELAY_MS);
        // One answer decides about both, so that nothing changes in between.
        const known = await lookUp(client, manifest);
        if (known === undefined) continue;
        requireSame(known, manifest, client.registry);
        const tagged = known.tags[manifest.tag];
        if (tagged === manifest.version || !needsTag) return String(tagged);
    }
    throw new ReleaseError(
        `게시는 했지만 ${client.registry}에서 ${manifest.version}과 ${manifest.tag} 태그를 확인하지 못했습니다. 잠시 뒤 같은 명령을 다시 실행하세요.`
    );
}
