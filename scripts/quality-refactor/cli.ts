import fs from 'node:fs';
import path from 'node:path';
import { experiment, save } from './experiment.js';
import { selectTask } from './tasks.js';

const parent = 'artifacts/quality-refactor';
fs.mkdirSync(parent, { recursive: true });
const dir = fs.mkdtempSync(parent + '/run-');
const output = process.env['GITHUB_OUTPUT'];
if (output !== undefined) fs.appendFileSync(output, 'directory=' + dir + '\n');
console.log('리팩토링 실험 결과 ' + dir);
const [id = 'finished-transition', option, ...extra] = process.argv.slice(2);
try {
    if (extra.length > 0 || (option !== undefined && option !== '--full'))
        throw new Error('사용법: pnpm quality:refactor <과제 ID> [--full]');
    const task = selectTask(id);
    experiment(task, dir, option === '--full');
    console.log(
        fs.existsSync(path.join(dir, 'candidate.patch'))
            ? '검토할 패치 생성 완료'
            : '이미 적용한 과제입니다.'
    );
} catch (error) {
    const reason = error instanceof Error ? error.message : '과제 실행 오류';
    save(dir, { status: 'blocked', reason });
    console.error(reason);
    process.exitCode = 1;
}
