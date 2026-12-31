import type { CheckCall, Json, QaStep } from '@ade/contracts';
import type { CheckHands, InspectingBrowserPort } from '@ade/ports';

function named(step: QaStep): string {
    return 'target' in step ? `${step.kind} ${step.target.role} ‘${step.target.name}’` : step.kind;
}
/** Stands before the browser of one visit. It passes on what a check may do and counts what it saw. */
export class Hands implements CheckHands {
    #looked = 0;
    constructor(private readonly browser: InspectingBrowserPort) {}
    /** A check that has seen nothing can say nothing about the service. */
    get looked(): number {
        return this.#looked;
    }
    async use(call: CheckCall): Promise<Json> {
        switch (call.kind) {
            case 'act': {
                return this.#act(call.step);
            }
            case 'see': {
                const elements = await this.browser.see(call.query);
                this.#looked += elements.length;
                return elements.map((element) => ({ ...element }));
            }
            case 'data': {
                const { status, body } = await this.browser.data(call.path);
                return { status, body };
            }
            case 'page': {
                const { path, title, outline, signals } = await this.browser.read();
                if (outline.trim() !== '') this.#looked++;
                return { path, title, outline, signals: signals.map((signal) => ({ ...signal })) };
            }
        }
    }
    async #act(step: QaStep): Promise<Json> {
        const result = await this.browser.act(step);
        if (result.status === 'failed') throw new Error(`${named(step)}: ${result.reason}`);
        return result.content ?? null;
    }
}
