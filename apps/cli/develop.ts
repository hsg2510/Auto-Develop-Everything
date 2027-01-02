import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { existing, type Change } from './init-files.js';
import type { ProjectTools } from './quality.js';

const file = '.ade/develop.md';
const ignore = '.ade/.gitignore';
const profile = '.ade/quality.json';

function describe(tools: ProjectTools | undefined): string {
    const environment: string[] = [];
    if (tools)
        environment.push((tools.typescript ? 'TypeScript' : 'JavaScript') + ' · ' + tools.manager);
    if (fs.existsSync('pyproject.toml') || fs.existsSync('requirements.txt')) {
        environment.push(fs.existsSync('uv.lock') ? 'Python · uv' : 'Python');
    }
    // Only known task names are safe to copy. Scripts may contain secrets or shell code.
    const commands = [
        'typecheck',
        'lint',
        'format:check',
        'check:deps',
        'check',
        'test',
        'e2e',
        'build',
    ];
    const tasks = tools
        ? commands
              .filter((name) => tools.scripts.includes(name))
              .map((name) => '- `' + tools.manager + ' run ' + name + '`')
        : [];
    return fs
        .readFileSync(new URL('workflow/assets/develop-template.md', import.meta.url), 'utf8')
        .replace('{{environment}}', environment.join(' / ') || '개발 환경 확인 필요')
        .replace('{{commands}}', tasks.join('\n') || '검사 명령 확인 필요');
}

// Never change the visibility of pre-existing project files.
function ignorePlan(extra: string[]): Change[] {
    const before = existing(ignore);
    if (before === undefined) {
        if (fs.existsSync('.ade') && fs.readdirSync('.ade').length > 0) return [];
        // Allow directory traversal for a later project init, but no QA files yet.
        const text = ['*', '!/.gitignore', ...extra, '!/qa/', '!/qa/checks/', '!/qa/lib/', ''].join(
            '\n'
        );
        return [{ file: ignore, action: 'created', text }];
    }
    // A lossy rewrite could change a pattern that protects an unrelated file.
    if (before.includes('\uFFFD')) return [];
    const lines = before.split(/\r?\n/u);
    const additions = extra.filter((rule) => !lines.some((line) => line.includes(rule.slice(2))));
    if (!lines.includes('*') || additions.length === 0) return [];
    const newline = before.includes('\r\n') ? '\r\n' : '\n';
    const text =
        before + (before.endsWith('\n') ? '' : newline) + additions.join(newline) + newline;
    return [{ file: ignore, action: 'updated', text }];
}

export function developPlan(tools: ProjectTools | undefined): Change[] {
    const before = existing(file);
    const extra: string[] = [];
    if (before === undefined) extra.push('!/develop.md');
    if (tools && !fs.existsSync(profile)) extra.push('!/quality.json');
    const changes = extra.length === 0 ? [] : ignorePlan(extra);
    if (before === undefined) changes.push({ file, action: 'created', text: describe(tools) });
    else changes.push({ file, action: 'unchanged', text: before });
    return changes;
}

export function warnIfIgnored(): void {
    for (const name of [file, profile]) {
        if (!fs.existsSync(name)) continue;
        const result = spawnSync('git', ['check-ignore', '-q', '--', name], { stdio: 'ignore' });
        if (result.status === 0)
            console.error(
                'ade: Git에서 ' + name + '가 제외됩니다. 팀에 공유하려면 제외 규칙을 확인하세요.'
            );
    }
}
