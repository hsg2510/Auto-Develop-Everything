import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { measure, type Measurement } from './evidence.js';
import { recoveryScenarios, type RecoveryScenarioId } from './portal-oracle.js';

export interface RecoveryResult {
    readonly id: RecoveryScenarioId;
    readonly passed: boolean;
    readonly reason?: string;
}
export interface RecoveryScore {
    readonly success: Measurement;
    readonly failed: readonly RecoveryResult[];
    /** Scenarios without a result. They count as failures. */
    readonly missing: readonly RecoveryScenarioId[];
}
/** The denominator is always the frozen list. A repeated scenario passes only if every run did. */
export function scoreRecovery(results: readonly RecoveryResult[]): RecoveryScore {
    const ids: readonly string[] = recoveryScenarios.map((scenario) => scenario.id);
    if (results.some((result) => !ids.includes(result.id)))
        throw new Error('Unknown recovery scenario');
    const failed = results.filter((result) => !result.passed);
    const missing = recoveryScenarios
        .map((scenario) => scenario.id)
        .filter((id) => !results.some((result) => result.id === id));
    const unsuccessful = new Set([...failed.map((result) => result.id), ...missing]);
    return { success: measure(ids.length - unsuccessful.size, ids.length), failed, missing };
}

/** SHA-256 of an oracle source file, comparable with `shasum -a 256`. */
export async function oracleSha256(name: 'oracle' | 'portal-oracle'): Promise<string> {
    // The compiled module runs from dist, one level below the source.
    const base = import.meta.url.endsWith('.ts') ? './' : '../';
    const source = await readFile(new URL(base + name + '.ts', import.meta.url));
    return createHash('sha256').update(source).digest('hex');
}
