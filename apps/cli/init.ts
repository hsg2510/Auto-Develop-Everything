import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { existing, InitError, replaceFile, type Change } from './init-files.js';
import { developPlan, warnIfIgnored } from './develop.js';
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
    'assets/design-template.md',
    'assets/develop-template.md',
    'references/gof.md',
    'references/example-map.md',
    'references/spec-format.md',
    'references/quality-review.md',
    'references/qa.md',
    'references/qa-agent.md',
];

// Only exact matches from released archives or the 0e62fd4 checkout are safe to replace.
const previous = new Map([
    [
        'assets/design-template.md',
        ['a6d701cd13789a0219b0a80cb7644476f35a24b100a97ec3c41f84bad179a519'],
    ],
    [
        'references/qa-agent.md',
        [
            '8af43abc0cb6fd98f43861a9abf040e785e93cdd393e2b29bc517f8b9c437956',
            '4bd8ec0ea418edbe5706b5ff4dd005289dd1058b5d23e8dc72edd74551e927f7',
        ],
    ],
    [
        'SKILL.md',
        [
            'a95a6e8d501750cb093b35ab90809fa921f3e4752d2f02c9661eeb49f1839b3a',
            '1d5c89dcd19083662e057c34e97e2994edde5f5a27cfc18b59ae0f72032185b3',
        ],
    ],
    [
        'references/quality-review.md',
        [
            'fe999c83dd20bcff6465e8f274dd27140c5d76d08d2710817fcaf52756be27b6',
            'bb4961735c40b220814255eb94ed7bed5a6891343d10fe97fac3d31df2e7497c',
        ],
    ],
    [
        'references/qa.md',
        [
            '2679868986b1c2d87f71c46f9baf540b6fe0a4760ea898205e2fb80770fccb34',
            '922dcff5f60b290cddb7ce99dc50c2074ea512746cf0c4542c2b303a0f11d503',
            '09d5dfb1f8fb4aa16eb3a66f70741f2185c5ca1d7712b3ab3004a4f35e8cc930',
            'f8007453dfb49280d5496a52af481e5b311ae2edd31fb0c65c2479f2374d9a30',
        ],
    ],
]);

function instructions(skill: string, legacy = false): string {
    return [
        '## ADE 개발 절차',
        '',
        '기능을 추가하거나 동작을 바꾸거나 버그를 고칠 때 [ade-develop](' +
            skill +
            '/SKILL.md)을 따른다.',
        legacy
            ? 'docs/specs/의 명세를 먼저 확인하고 인수 조건 ID가 있는 테스트, 구현, 품질 검사, QA와 회귀 테스트 순으로 진행한다.'
            : 'docs/specs/의 명세 → 인터페이스 설계(IOD)와 GoF 검토 → 인수 조건 ID가 있는 테스트와 구현 → 품질 검사 → QA → 회귀 테스트 → 코드 지도 갱신 순으로 진행한다.',
        '프로젝트 테스트를 실행한 뒤 `ade qa check`로 남은 일을 확인한다. docs/qa/ 상태는 손으로 바꾸지 않는다.',
        '',
    ].join('\n');
}

function resourceChange(file: string, text: string, resource?: string): Change {
    const before = existing(file);
    if (before === undefined) return { file, action: 'created', text };
    const actual = before.replaceAll('\r\n', '\n');
    const expected = text.replaceAll('\r\n', '\n');
    if (actual === expected) return { file, action: 'unchanged', text };
    if (
        resource === undefined ||
        previous.get(resource)?.includes(createHash('sha256').update(actual).digest('hex')) !== true
    )
        throw new InitError('기존 파일과 내용이 다릅니다: ' + file);
    return {
        file,
        action: 'updated',
        text: before.includes('\r\n') ? expected.replaceAll('\n', '\r\n') : expected,
    };
}

function guideChange(file: string, skill: string): Change {
    const before = existing(file);
    const text = instructions(skill);
    if (before === undefined) return { file, action: 'created', text };
    if (before.replaceAll('\r\n', '\n').includes(text.trim()))
        return { file, action: 'unchanged', text };
    const newline = before.includes('\r\n') ? '\r\n' : '\n';
    const legacy = instructions(skill, true).trim().replaceAll('\n', newline);
    const next = text.replaceAll('\n', newline);
    const offset = before.indexOf(legacy);
    if (
        offset !== -1 &&
        (offset === 0 || before[offset - 1] === '\n') &&
        (offset + legacy.length === before.length ||
            before.startsWith(newline, offset + legacy.length))
    ) {
        return { file, action: 'updated', text: before.replace(legacy, next.trim()) };
    }
    if (before.includes('## ADE 개발 절차') && before.includes(skill + '/SKILL.md'))
        throw new InitError('기존 파일과 내용이 다릅니다: ' + file);
    return {
        file,
        action: 'updated',
        text: before + (before === '' ? '' : newline + newline) + next,
    };
}

// Claude Code ignores AGENTS.md once a CLAUDE.md exists, so a new one has to import its rules.
function importRules(claude: Change): Change {
    // A project with .claude/CLAUDE.md already had AGENTS.md ignored.
    if (claude.action !== 'created' || fs.existsSync('.claude/CLAUDE.md')) return claude;
    const [[guide, skill]] = skills;
    const text = existing(guide)?.replaceAll('\r\n', '\n') ?? '';
    const rules = text
        .replace(instructions(skill).trim(), '')
        .replace(instructions(skill, true).trim(), '')
        .trim();
    return rules === '' ? claude : { ...claude, text: '@' + guide + '\n\n' + claude.text };
}

function changes(): Change[] {
    const files = new Map<string, string>();
    for (const file of resources) {
        files.set(file, fs.readFileSync(new URL('./workflow/' + file, import.meta.url), 'utf8'));
    }
    const result: Change[] = [];
    for (const [guide, skill] of skills) {
        for (const [file, text] of files)
            result.push(resourceChange(skill + '/' + file, text, file));
        const change = guideChange(guide, skill);
        result.push(guide === 'CLAUDE.md' ? importRules(change) : change);
    }
    const sample = files.get(template);
    if (sample === undefined) throw new InitError('명세 템플릿이 없습니다.');
    result.push(resourceChange('docs/specs/_template.md', sample));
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
    const rules = developPlan(quality.project);
    for (const { file, action, text } of [...workflow, ...quality.changes, ...rules]) {
        if (action === 'created') {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, text, { flag: 'wx' });
        } else if (action === 'updated') {
            replaceFile(file, text);
        }
        result[action].push(file);
    }
    warnIfIgnored();
    if (!skipInstall && quality.installer) installTools(quality.installer);
    if (!skipInstall && !skipBrowser && quality.browser) installChromium();
    return result;
}
