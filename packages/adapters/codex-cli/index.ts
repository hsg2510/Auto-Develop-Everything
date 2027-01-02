import { CliAdvisor, CliAnalyst, CliAuthor, CliStructured, CliSummary } from '@ade/model-cli';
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
export class CodexQaAuthor extends CliAuthor {
    constructor(guide: string) {
        super(new CodexCli(), guide);
    }
}
export class CodexSummary extends CliSummary {
    constructor() {
        super(new CodexCli());
    }
}
export class CodexStructured extends CliStructured {
    constructor() {
        super(new CodexCli());
    }
}
