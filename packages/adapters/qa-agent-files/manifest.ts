import {
    agentManifestSchema,
    registrationSchema,
    type AgentManifest,
    type Registration,
} from '@ade/contracts';
import type { Enclosure, Files } from './files.js';

export const MANIFEST = 'agent.json';

export function json(value: unknown): string {
    return JSON.stringify(value, null, 4) + '\n';
}
export function manifestOf(files: Files): AgentManifest {
    try {
        return agentManifestSchema.parse(JSON.parse(files.get(MANIFEST) ?? ''));
    } catch {
        throw new Error('Agent manifest invalid');
    }
}
/** Undefined when nothing has been registered. */
export async function registrationIn(own: Enclosure): Promise<Registration | undefined> {
    const text = await own.text('current.json');
    if (text === undefined) return undefined;
    try {
        return registrationSchema.parse(JSON.parse(text));
    } catch {
        throw new Error('QA agent files changed');
    }
}
/** Without what an editor, a formatter or a checkout may change on its own. */
export function plainFiles(files: Files): Files {
    const texts = [...files].map(([name, text]): [string, string] => {
        const plain = text.replaceAll('\r\n', '\n');
        if (name !== MANIFEST) return [name, plain];
        try {
            return [name, json(manifestOf(files))];
        } catch {
            // Somebody is still writing it. Whoever wants to use it will be told.
            return [name, plain];
        }
    });
    return new Map(texts);
}
