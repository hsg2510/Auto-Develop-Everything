import { CliAdvisor, CliAnalyst, CliSummary } from '@ade/model-cli';
import { ClaudeCli } from './process.js';

/** The token may be written in a file of the folder in which the user works. */
export class ClaudeCliAdapter extends CliAnalyst {
    constructor(folder = process.cwd(), timeoutMs = 45_000) {
        super(new ClaudeCli(folder), timeoutMs);
    }
}
export class ClaudeQaAdvisor extends CliAdvisor {
    constructor(folder = process.cwd(), timeoutMs = 120_000) {
        super(new ClaudeCli(folder), timeoutMs);
    }
}
export class ClaudeSummary extends CliSummary {
    constructor() {
        super(new ClaudeCli(process.cwd()));
    }
}
