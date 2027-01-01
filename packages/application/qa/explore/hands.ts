import type { CheckCall, Json } from '@ade/contracts';
import type { CheckHands, InspectingBrowserPort } from '@ade/ports';

/** Lets the code of a project look at a page. Only ADE itself carries out actions. */
export class ReadingHands implements CheckHands {
    #looked = false;
    constructor(private readonly browser: InspectingBrowserPort) {}
    /** Code that has read nothing can say nothing about the service. */
    get looked(): boolean {
        return this.#looked;
    }
    async use(call: CheckCall): Promise<Json> {
        switch (call.kind) {
            case 'act': {
                throw new Error('observe는 화면을 읽기만 할 수 있습니다: ' + call.step.kind);
            }
            case 'see': {
                this.#looked = true;
                const elements = await this.browser.see(call.query);
                return elements.map((element) => ({ ...element }));
            }
            case 'data': {
                this.#looked = true;
                const { status, body } = await this.browser.data(call.path);
                return { status, body };
            }
            case 'page': {
                this.#looked = true;
                const { path, title, outline, signals } = await this.browser.read();
                return { path, title, outline, signals: signals.map((signal) => ({ ...signal })) };
            }
        }
    }
}
