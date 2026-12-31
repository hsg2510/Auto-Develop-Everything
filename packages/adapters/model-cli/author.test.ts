import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AuthorTask } from '@ade/ports';
import { authorPrompt, CliAuthor } from './author.js';
import { ModelCli } from './cli.js';
import { MAX_BYTES, type Question } from './question.js';

const answer = {
    files: [{ path: 'checks/entry-shown.mjs', content: 'export default {};' }],
    excluded: [{ id: 'TODO-02', reason: '브라우저로 볼 수 없다' }],
    defects: [],
};
// The scripted CLI needs no isolation, so these tests run without bwrap as well.
beforeEach(() => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin');
});
afterEach(() => {
    vi.restoreAllMocks();
});
class ScriptedCli extends ModelCli {
    readonly questions: Question[] = [];
    constructor(private readonly printed: unknown) {
        super('CLAUDE');
    }
    protected signedIn(): Promise<void> {
        return Promise.resolve();
    }
    protected run(question: Question): Promise<string> {
        this.questions.push(question);
        return Promise.resolve(JSON.stringify(this.printed));
    }
    protected answerOf(output: string): unknown {
        return JSON.parse(output);
    }
}
const task: AuthorTask = {
    spec: {
        id: 'TODO',
        title: '할 일',
        status: 'ready',
        file: 'docs/specs/todo.md',
        route: '/todos',
        roles: ['guest'],
        code: ['src/todos.ts'],
        codeDigest: 'c'.repeat(24),
        purpose: '할 일을 기억한다',
        exclusions: [],
        preconditions: [],
        criteria: [],
        fields: [],
        probes: [],
        unknowns: [],
    },
    wanted: ['TODO-01'],
    facts: [],
    sources: [],
    files: new Map([['lib/time.mjs', 'export const now = 1;']]),
    objections: [{ check: 'entry-shown', message: '결함을 놓쳤습니다' }],
};
const source = (file: string, text: string, test = false) => ({
    file,
    text,
    test,
    digest: 'd'.repeat(24),
});
function dataOf(prompt: string): Record<string, unknown> {
    return JSON.parse(prompt.split('\n').at(-1) ?? '') as Record<string, unknown>;
}

it('QA-AGENT-19 gives the author the guide, the earlier files and the reasons of a refusal', async () => {
    const cli = new ScriptedCli(answer);
    await expect(new CliAuthor(cli, '# 작성 지침').write(task)).resolves.toEqual(answer);
    const [question] = cli.questions;
    expect(question?.input).toContain('# 작성 지침');
    expect(dataOf(question!.input)).toMatchObject({
        wanted: ['TODO-01'],
        files: { 'lib/time.mjs': 'export const now = 1;' },
        objections: task.objections,
    });
    expect(question?.schema).toMatchObject({ required: ['files', 'excluded', 'defects'] });
});
it.each([
    ['a path out of the draft', { files: [{ path: '../src/app.ts', content: 'x' }] }],
    ['another kind of file', { files: [{ path: 'checks/a.sh', content: 'x' }] }],
    ['the manifest', { files: [{ path: 'agent.json', content: '{}' }] }],
    ['a reason that says nothing', { excluded: [{ id: 'TODO-02', reason: '-' }] }],
    ['something else', { files: 'none' }],
])('QA-AGENT-19 refuses an answer with %s', async (_name, patch) => {
    const author = new CliAuthor(new ScriptedCli({ ...answer, ...patch }), '# 지침');
    await expect(author.write(task)).rejects.toThrow(/^CLAUDE_MALFORMED_RESPONSE$/u);
});
it('QA-AGENT-19 leaves out sources that do not fit, and those that say least first', () => {
    const large = 'x'.repeat(11_000);
    const others = Array.from({ length: 8 }, (_, index) =>
        source(`tests/other-${String(index)}.py`, large, true)
    );
    const own = source('tests/todo.py', 'TODO-01 ' + large, true);
    const code = source('src/todos.ts', large);
    const prompt = authorPrompt('# 지침', { ...task, sources: [...others, code, own] });
    expect(Buffer.byteLength(prompt)).toBeLessThanOrEqual(MAX_BYTES);
    const kept = dataOf(prompt)['sources'] as readonly { file: string }[];
    expect(kept.slice(0, 2).map(({ file }) => file)).toEqual(['tests/todo.py', 'src/todos.ts']);
    expect(kept.length).toBeLessThan(10);
});
it('QA-AGENT-19 says so when the document alone is too long', () => {
    const spec = { ...task.spec, purpose: 'x'.repeat(MAX_BYTES) };
    expect(() => authorPrompt('# 지침', { ...task, spec })).toThrow('MODEL_INPUT_TOO_LARGE');
});
