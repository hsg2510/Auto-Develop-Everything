import { CliAdvisor, CliAnalyst, CliAuthor, CliStructured, CliSummary } from '@ade/model-cli';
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
export class ClaudeQaAuthor extends CliAuthor {
    constructor(guide: string) {
        super(new ClaudeCli(process.cwd()), guide);
    }
}
export class ClaudeSummary extends CliSummary {
    constructor() {
        super(new ClaudeCli(process.cwd()));
    }
}
export class ClaudeStructured extends CliStructured {
    constructor() {
        super(new ClaudeCli(process.cwd()));
    }
}
