import fs from 'node:fs';
import path from 'node:path';
import { existing, InitError, replaceManifest, type Change } from './init-files.js';
import { installChromium } from './test-setup.js';
import { qualityPlan, installTools } from './quality.js';

const skills = [
    ['AGENTS.md', '.agents/skills/ade-develop'],
    ['CLAUDE.md', '.claude/skills/ade-develop'],
] as const;
const template = 'assets/spec-template.md';
const resources = [
    'SKILL.md',
    template,
    'references/example-map.md',
    'references/spec-format.md',
    'references/quality-review.md',
    'references/qa.md',
];

function instructions(skill: string): string {
    return [
        '## ADE 개발 절차',
        '',
        '기능을 추가하거나 동작을 바꾸거나 버그를 고칠 때 [ade-develop](' +
            skill +
            '/SKILL.md)을 따른다.',
        'docs/specs/의 명세를 먼저 확인하고 인수 조건 ID가 있는 테스트, 구현, 품질 검사, QA와 회귀 테스트 순으로 진행한다.',
        '프로젝트 테스트를 실행한 뒤 `ade qa check`로 남은 일을 확인한다. docs/qa/ 상태는 손으로 바꾸지 않는다.',
        '',
    ].join('\n');
}

function plan(file: string, text: string, guide = false): Change {
    const before = existing(file);
    if (before === undefined) return { file, action: 'created', text };
    const actual = before.replaceAll('\r\n', '\n');
    const expected = text.replaceAll('\r\n', '\n');
    if (guide ? actual.includes(expected.trim()) : actual === expected)
        return { file, action: 'unchanged', text };
    if (!guide) throw new InitError('기존 파일과 내용이 다릅니다: ' + file);
    const newline = before.includes('\r\n') ? '\r\n' : '\n';
    const suffix = (before === '' ? '' : '\n\n') + text;
    return { file, action: 'updated', text: suffix.replaceAll('\n', newline) };
}

// Claude Code ignores AGENTS.md once a CLAUDE.md exists, so a new one has to import its rules.
function importRules(claude: Change): Change {
    // A project with .claude/CLAUDE.md already had AGENTS.md ignored.
    if (claude.action !== 'created' || fs.existsSync('.claude/CLAUDE.md')) return claude;
    const [[guide, skill]] = skills;
    const text = existing(guide)?.replaceAll('\r\n', '\n') ?? '';
    const rules = text.replace(instructions(skill).trim(), '').trim();
    return rules === '' ? claude : { ...claude, text: '@' + guide + '\n\n' + claude.text };
}

function changes(): Change[] {
    const files = new Map<string, string>();
    for (const file of resources) {
        files.set(file, fs.readFileSync(new URL('./workflow/' + file, import.meta.url), 'utf8'));
    }
    const result: Change[] = [];
    for (const [guide, skill] of skills) {
        for (const [file, text] of files) result.push(plan(skill + '/' + file, text));
        const change = plan(guide, instructions(skill), true);
        result.push(guide === 'CLAUDE.md' ? importRules(change) : change);
    }
    const sample = files.get(template);
    if (sample === undefined) throw new InitError('명세 템플릿이 없습니다.');
    result.push(plan('docs/specs/_template.md', sample));
    return result;
}

type InitResult = Record<Change['action'], string[]>;

interface InitOptions {
    skipInstall?: boolean;
    skipBrowser?: boolean;
}

export function initialize(options: InitOptions): InitResult {
    try {
        return install(options);
    } catch (error) {
        if (error instanceof InitError) throw error;
        const file =
            error instanceof Error && 'path' in error && typeof error.path === 'string'
                ? error.path
                : '.';
        throw new InitError(file + ' 파일과 권한을 확인하고 ade init을 다시 실행하세요.', {
            cause: error,
        });
    }
}

function install({ skipInstall = false, skipBrowser = false }: InitOptions): InitResult {
    const result: InitResult = { created: [], updated: [], unchanged: [] };
    // Validate the entire tree before creating even the first directory.
    const workflow = changes();
    const quality = qualityPlan();
    for (const { file, action, text } of [...workflow, ...quality.changes]) {
        if (action === 'created') {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, text, { flag: 'wx' });
        } else if (action === 'updated') {
            if (file === 'package.json') replaceManifest(text);
            else fs.appendFileSync(file, text);
        }
        result[action].push(file);
    }
    if (!skipInstall && quality.installer) installTools(quality.installer);
    if (!skipInstall && !skipBrowser && quality.browser) installChromium();
    return result;
}
