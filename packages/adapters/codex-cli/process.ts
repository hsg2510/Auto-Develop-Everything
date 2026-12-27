import path from 'node:path';
import { homedir } from 'node:os';
import { confinable, execute, ModelCli, type Launch, type Question } from '@ade/model-cli';
import { ensureLogin } from './login.js';
import { isolated } from './sandbox.js';
import { finalAnswer } from './stream.js';

const disabled = [
    'apps',
    'browser_use',
    'computer_use',
    'hooks',
    'image_generation',
    'memories',
    'multi_agent',
    'plugins',
    'shell_snapshot',
    'shell_tool',
    'view_image',
];
const fixed = [
    '--no-daemon',
    '-a',
    'never',
    'exec',
    '--ephemeral',
    '--ignore-user-config',
    '--ignore-rules',
    '--skip-git-repo-check',
    '--sandbox',
    'read-only',
    '--json',
    '--output-schema',
    'schema.json',
    ...disabled.flatMap((name) => ['--disable', name]),
    '-c',
    'web_search=disabled',
    '-c',
    'project_doc_max_bytes=0',
];

export function flags(effort: Question['effort']): string[] {
    return [...fixed, '-c', 'model_reasoning_effort=' + effort, '-'];
}

const MINUTE = 60_000;
// Codex renews a token five minutes before its end, and a call may take two.
const CALL_MARGIN = 10 * MINUTE;
const START_MARGIN = 60 * MINUTE;

function loginFile(): string {
    return path.join(process.env['CODEX_HOME'] ?? path.join(homedir(), '.codex'), 'auth.json');
}
export class CodexCli extends ModelCli {
    constructor(private readonly now: () => number = () => Date.now()) {
        super('CODEX');
    }
    async ready(): Promise<void> {
        if (confinable()) await ensureLogin(loginFile(), this.now() + START_MARGIN);
    }
    protected async run(question: Question, signal: AbortSignal): Promise<string> {
        const { input, schema, effort } = question;
        const file = loginFile();
        // Elsewhere the isolation refuses the call, whatever login there is.
        if (confinable()) await ensureLogin(file, this.now() + CALL_MARGIN);
        const start = (launch: Launch) =>
            execute({ ...launch, args: [...launch.args, ...flags(effort)] }, input, signal);
        return isolated(start, schema, file);
    }
    protected answerOf(output: string): unknown {
        return finalAnswer(output);
    }
}
