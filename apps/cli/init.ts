import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { existing, InitError, replaceFile, type Change } from './init-files.js';
import { developPlan, warnIfIgnored } from './develop.js';
import { installChromium } from './test-setup.js';
import type { Layout } from './quality-layout.js';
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
    'references/browser-qa.md',
];

// Only exact matches from released archives or known source snapshots are safe to replace.
const previous = new Map([
    [
        'assets/design-template.md',
        [
            '61fc577c39104918e25b7f6d558a0198bf6c32b22366238366ea35965aae9227',
            'a6d701cd13789a0219b0a80cb7644476f35a24b100a97ec3c41f84bad179a519',
            '583203f0f46cc8352f8f934d93f166f77008483b147af8f02a5b8702660406c4',
        ],
    ],
    [
        'assets/develop-template.md',
        ['dec915b7f2d370971f474c1cdaa7a017429228eee9f87c11406eb33f7da01537'],
    ],
    [
        'references/qa-agent.md',
        [
            '8af43abc0cb6fd98f43861a9abf040e785e93cdd393e2b29bc517f8b9c437956',
            '4bd8ec0ea418edbe5706b5ff4dd005289dd1058b5d23e8dc72edd74551e927f7',
            'a579bcce7666b0c745ed8d4458fa9d40d8266120bf0d4abee7da305d7a7ec620',
        ],
    ],
    [
        'SKILL.md',
        [
            '7028a53f4760eae3c96031f9e7d3cd4ba91a23f22b88c514d9771e5959338b10',
            'ec8f5903327022bc76185b3af4c049a170e02fa0173562120f9540dc73e6b896',
            'a95a6e8d501750cb093b35ab90809fa921f3e4752d2f02c9661eeb49f1839b3a',
            '1d5c89dcd19083662e057c34e97e2994edde5f5a27cfc18b59ae0f72032185b3',
            '20895d4fddfa2d9f3026d97a94f1252ef15957bada64b72c6914fcf73413a838',
        ],
    ],
    [
        'references/spec-format.md',
        ['4035316f4821d840e28f59e521d23b9120fab97b28668401c813296ca28e41c4'],
    ],
    [
        'references/quality-review.md',
        [
            '8c7edb48cb60328461d7526dd8c60597ce87f07ddb60394d4a36b7a1c117c1ee',
            'fe999c83dd20bcff6465e8f274dd27140c5d76d08d2710817fcaf52756be27b6',
            'bb4961735c40b220814255eb94ed7bed5a6891343d10fe97fac3d31df2e7497c',
            '317df380e117aad71d380d99a5b53c9bb654dfa90daf1480ea84f0c20e821e70',
            '4eb7b611ab65fa18bacc5fa0ced0684c5d6751ae9d0304e20733fb36140e30ee',
        ],
    ],
    [
        'references/qa.md',
        [
            '2679868986b1c2d87f71c46f9baf540b6fe0a4760ea898205e2fb80770fccb34',
            '922dcff5f60b290cddb7ce99dc50c2074ea512746cf0c4542c2b303a0f11d503',
            '09d5dfb1f8fb4aa16eb3a66f70741f2185c5ca1d7712b3ab3004a4f35e8cc930',
            'f8007453dfb49280d5496a52af481e5b311ae2edd31fb0c65c2479f2374d9a30',
            '889f577c3bdc058e989625f570707c64e8e0b9427fe78ee440dc7156412d7504',
        ],
    ],
]);

const steps = [
    'docs/specs/의 명세 → 인터페이스 설계(IOD)와 GoF 검토 → 인수 조건 ID가 있는 단위 테스트·E2E와 구현 → 품질 검사 → 버그의 회귀 테스트 → 코드 지도 갱신 순으로 진행한다.',
    '프로젝트 테스트를 실행한 뒤 `ade qa check --development`로 남은 일을 확인한다. 브라우저 QA는 개발 중에 실행하지 않고 CI에 맡긴다. docs/qa/ 상태는 손으로 바꾸지 않는다.',
];
const oldCheck =
    '프로젝트 테스트를 실행한 뒤 `ade qa check`로 남은 일을 확인한다. docs/qa/ 상태는 손으로 바꾸지 않는다.';
// Wording of earlier releases, which is safe to replace.
const previousSteps = [
    [
        'docs/specs/의 명세를 먼저 확인하고 인수 조건 ID가 있는 테스트, 구현, 품질 검사, QA와 회귀 테스트 순으로 진행한다.',
        oldCheck,
    ],
    [
        'docs/specs/의 명세 → 인터페이스 설계(IOD)와 GoF 검토 → 인수 조건 ID가 있는 테스트와 구현 → 품질 검사 → QA → 회귀 테스트 → 코드 지도 갱신 순으로 진행한다.',
        oldCheck,
    ],
];

function instructions(skill: string, lines: readonly string[] = steps): string {
    return [
        '## ADE 개발 절차',
        '',
        '기능을 추가하거나 동작을 바꾸거나 버그를 고칠 때 [ade-develop](' +
            skill +
            '/SKILL.md)을 따른다.',
        ...lines,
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

/** Replaces a block only when it stands on lines of its own. */
function replaceBlock(text: string, old: string, next: string): string | undefined {
    const offset = text.indexOf(old);
    if (offset === -1) return undefined;
    const end = offset + old.length;
    const whole =
        (offset === 0 || text[offset - 1] === '\n') &&
        (end === text.length || /^\r?\n/u.test(text.slice(end, end + 2)));
    return whole ? text.slice(0, offset) + next + text.slice(end) : undefined;
}

function guideChange(file: string, skill: string): Change {
    const before = existing(file);
    const text = instructions(skill);
    if (before === undefined) return { file, action: 'created', text };
    if (before.replaceAll('\r\n', '\n').includes(text.trim()))
        return { file, action: 'unchanged', text };
    const newline = before.includes('\r\n') ? '\r\n' : '\n';
    const next = text.replaceAll('\n', newline);
    for (const lines of previousSteps) {
        const old = instructions(skill, lines).trim().replaceAll('\n', newline);
        const updated = replaceBlock(before, old, next.trim());
        if (updated !== undefined) return { file, action: 'updated', text: updated };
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
    let rules = existing(guide)?.replaceAll('\r\n', '\n') ?? '';
    for (const lines of [steps, ...previousSteps])
        rules = rules.replace(instructions(skill, lines).trim(), '');
    rules = rules.trim();
    return rules === '' ? claude : { ...claude, text: '@' + guide + '\n\n' + claude.text };
}

// Do not write through links, including a link in a parent directory.
function sameSkill(folder: string): boolean {
    if (folder !== skills[1][1]) return false;
    existing('.claude/skills/.ade-probe');
    const stat = fs.lstatSync(folder, { throwIfNoEntry: false });
    return (
        stat?.isSymbolicLink() === true &&
        path.resolve(path.dirname(folder), fs.readlinkSync(folder)) === path.resolve(skills[0][1])
    );
}

export function skillPlan(): Change[] {
    return skills.flatMap(([, folder]) =>
        sameSkill(folder)
            ? []
            : resources.map((resource) => {
                  const text = fs.readFileSync(
                      new URL('./workflow/' + resource, import.meta.url),
                      'utf8'
                  );
                  return resourceChange(folder + '/' + resource, text, resource);
              })
    );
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

export function writeChanges(plan: Change[]): InitResult {
    const result: InitResult = { created: [], updated: [], unchanged: [] };
    for (const { file, action, text } of plan) {
        if (action === 'created') {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, text, { flag: 'wx' });
        } else if (action === 'updated') {
            replaceFile(file, text);
        }
        result[action].push(file);
    }
    return result;
}

function install({ skipInstall = false, skipBrowser = false }: InitOptions): InitResult {
    // Validate the entire tree before creating even the first directory.
    const workflow = changes();
    const quality = qualityPlan();
    const rules = developPlan(quality.project);
    const result = writeChanges([...workflow, ...quality.changes, ...rules]);
    warnIfIgnored();
    if (!skipInstall && quality.installer) installTools(quality.installer);
    if (!skipInstall && !skipBrowser && quality.browser) installChromium();
    return result;
}

export interface QualityReport {
    current: boolean;
    files: string[];
    manual: string[];
    installRequired: boolean;
    detected: Layout;
    layout: Layout;
}

export function migrateQuality(sync: boolean): QualityReport {
    const quality = qualityPlan(false);
    if (!quality.analysis) throw new InitError('품질 검사 대상 프로젝트를 확인하세요.');
    const pending = quality.changes.filter((change) => change.action !== 'unchanged');
    if (sync) writeChanges(pending);
    return {
        current: sync || pending.length === 0,
        files: pending.map((change) => change.file),
        manual: quality.manual ?? [],
        detected: quality.analysis.detected,
        layout: quality.analysis.layout,
        installRequired: quality.installer !== undefined,
    };
}
