import { CliAdvisor, CliAnalyst } from '@ade/model-cli';
import { CodexCli } from './process.js';

export class CodexCliAdapter extends CliAnalyst {
    constructor(timeoutMs = 45_000) {
        super(new CodexCli(), timeoutMs);
    }
}
export class CodexQaAdvisor extends CliAdvisor {
    constructor(timeoutMs = 120_000) {
        super(new CodexCli(), timeoutMs);
    }
}
