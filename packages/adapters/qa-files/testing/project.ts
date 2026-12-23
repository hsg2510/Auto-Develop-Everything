import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Bug } from '@ade/contracts';

/** A project in a temporary folder. */
export class TemporaryProject {
    private constructor(readonly root: string) {}
    static async create(): Promise<TemporaryProject> {
        const root = await mkdtemp(path.join(os.tmpdir(), 'ade-qa-'));
        return new TemporaryProject(await realpath(root));
    }
    at(file: string): string {
        return path.join(this.root, file);
    }
    async write(file: string, content: string): Promise<void> {
        await mkdir(path.dirname(this.at(file)), { recursive: true });
        await writeFile(this.at(file), content);
    }
    async remove(): Promise<void> {
        await rm(this.root, { recursive: true, force: true });
    }
}

export const bug: Bug = {
    version: 1,
    id: 'BUG-3F9A1C2E',
    status: 'open',
    severity: 'major',
    title: '같은 할 일이 두 번 저장된다',
    specId: 'TODO-ADD',
    subjectId: 'TODO-ADD-Q01',
    oracle: 'spec',
    role: 'member',
    start: '/todos',
    steps: [
        {
            kind: 'fill',
            target: { role: 'textbox', name: '제목' },
            value: '우유 {{unique}}',
        },
        { kind: 'double-click', target: { role: 'button', name: '추가' } },
    ],
    check: { kind: 'count', text: '우유 {{unique}}', count: 1 },
    expected: '목록에 한 번만 보인다',
    actual: '목록에 두 번 보인다',
    testLevel: 'e2e',
    testReason: '화면과 서버가 함께 움직여야 나타난다',
    firstSeenAt: 1,
    lastSeenAt: 2,
    seen: 2,
    reopened: 0,
};
/** Tries to leave the line, the literal, the comment, the code block and the page. */
export const hostile = [
    '끝 `code` ``` ',
    '```',
    '# 제목',
    '## 재현 데이터',
    '```json',
    '{"id":"BUG-00000000"}',
    '```',
    String.raw`<img src=x onerror=alert(1)> [눌러](https://evil.example) */ '; "\ ${'$'}{process.exit()} | 칸`,
    '- [ ] 끝\u2028process.exit()\u202E\uD800 --> <!--',
].join('\n');
