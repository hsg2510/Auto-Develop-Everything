import type { Provider } from '@ade/contracts';
import type { ModelProviderPort, QaAdvisorPort } from '@ade/ports';

export const DEFAULT_PROVIDER: Provider = 'claude';

// No model adapter or credentials are loaded for local-only runs, checks and report exports.
const analysts: Readonly<Record<Provider, () => Promise<ModelProviderPort>>> = {
    async claude() {
        const { ClaudeCliAdapter } = await import('@ade/claude-cli');
        return new ClaudeCliAdapter();
    },
    async codex() {
        const { CodexCliAdapter } = await import('@ade/codex-cli');
        return new CodexCliAdapter();
    },
};
const advisors: Readonly<Record<Provider, () => Promise<QaAdvisorPort>>> = {
    async claude() {
        const { ClaudeQaAdvisor } = await import('@ade/claude-cli');
        return new ClaudeQaAdvisor();
    },
    async codex() {
        const { CodexQaAdvisor } = await import('@ade/codex-cli');
        return new CodexQaAdvisor();
    },
};
function refuse(): Promise<never> {
    return Promise.reject(new Error('MODEL_REQUIRED'));
}
/** Stands for a model that only the program that started the run can bring. */
export const missing: ModelProviderPort = { ready: refuse, propose: refuse };
export function analystOf(provider: Provider): ModelProviderPort {
    const load = analysts[provider];
    return {
        async ready() {
            const analyst = await load();
            await analyst.ready?.();
        },
        async propose(input, signal) {
            const analyst = await load();
            return analyst.propose(input, signal);
        },
    };
}
export function advisorOf(provider: Provider): QaAdvisorPort {
    const load = advisors[provider];
    return {
        async ready() {
            const advisor = await load();
            await advisor.ready?.();
        },
        async next(turn, signal) {
            const advisor = await load();
            return advisor.next(turn, signal);
        },
        async review(claim, signal) {
            const advisor = await load();
            return advisor.review(claim, signal);
        },
    };
}
