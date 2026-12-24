import type { QaTarget } from '@ade/contracts';

/** What parts of the page showed when a step asked to remember them. Lasts for one visit. */
export class Memory {
    readonly #contents = new Map<string, string>();
    keep(target: QaTarget, content: string): void {
        this.#contents.set(this.#key(target), content);
    }
    /** False for a part that nobody has remembered. */
    matches(target: QaTarget, content: string | undefined): boolean {
        return content !== undefined && this.#contents.get(this.#key(target)) === content;
    }
    #key({ role, name, inside }: QaTarget): string {
        return JSON.stringify([role, name, inside]);
    }
}
