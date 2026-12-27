import { Option } from 'commander';
import { DEFAULT_PROVIDER } from '@ade/bootstrap';
import { providerSchema, type Provider } from '@ade/contracts';

export interface ProviderOptions {
    readonly provider: Provider;
}
export function providerOption(): Option {
    return new Option('--provider <name>', 'installed CLI that answers for the AI')
        .choices(providerSchema.options)
        .env('ADE_AI_PROVIDER')
        .default(DEFAULT_PROVIDER);
}
