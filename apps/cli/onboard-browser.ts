import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inspectBrowserQa } from '@ade/bootstrap';
import { existing, InitError, type Change } from './init-files.js';

const folder = '.ade/browser-qa';
const entry = folder + '/index.mjs';
const marker = 'ade-starter-visible';
const ignore = '.ade/.gitignore';

function starter(routes: string[]): string {
    const starts = JSON.stringify(routes.slice(0, 20));
    return `// ADE starter. Replace the example with project actions and independent observations before CI.
export default {
    version: 1,
    starts: ${starts},
    allow: { steps: ['reload'], paths: ${starts} },
    invariants: [{ id: '${marker}', title: 'The screen still has visible content' }],
    async observe(qa) {
        const rows = await qa.see({ css: 'body', atLeast: 0 });
        return { screen: rows.some(row => row.text.trim()) ? 'content' : 'empty' };
    },
    actions() { return [{ id: 'reload', steps: [{ kind: 'reload' }] }]; },
    judge({ after }) {
        return after.screen === 'content' ? [] : [
            { invariant: '${marker}', expected: 'content', actual: 'empty' },
        ];
    },
};
`;
}

function sourceNames(root: string): string[] {
    if (!fs.lstatSync(root).isDirectory()) throw new InitError('browser-qa 경로를 확인하세요.');
    const names = fs.readdirSync(root);
    if (
        !names.includes('index.mjs') ||
        names.some((name) => name !== 'index.mjs' && name !== 'lib')
    )
        throw new InitError('browser-qa에는 index.mjs와 lib만 지정하세요.');
    if (!names.includes('lib')) return ['index.mjs'];
    const lib = path.join(root, 'lib');
    if (!fs.lstatSync(lib).isDirectory())
        throw new InitError('browser-qa/lib 링크는 허용하지 않습니다.');
    const files = fs.readdirSync(lib).toSorted();
    if (files.length >= 200 || files.some((name) => !/^[a-zA-Z0-9_-]+\.mjs$/u.test(name)))
        throw new InitError('browser-qa/lib의 파일 이름과 개수를 확인하세요.');
    return ['index.mjs', ...files.map((name) => 'lib/' + name)];
}

function fromSource(root: string): Change[] {
    return sourceNames(root).map((name) => {
        const file = folder + '/' + name;
        const source = path.join(root, name);
        const stat = fs.lstatSync(source);
        if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1024 * 1024)
            throw new InitError('browser-qa 파일을 확인하세요: ' + file);
        const text = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(source));
        const before = existing(file);
        if (before !== undefined && before !== text)
            throw new InitError('기존 파일과 충돌합니다: ' + file);
        return { file, action: before === undefined ? 'created' : 'unchanged', text };
    });
}

function modules(routes: string[], source?: string): Change[] {
    const before = existing(entry);
    if (source !== undefined) {
        const plan = fromSource(source);
        if (fs.existsSync(folder) && plan.some((item) => item.action !== 'unchanged'))
            throw new InitError('기존 .ade/browser-qa를 직접 검토하세요.');
        return plan;
    }
    if (before !== undefined) return fromSource(folder);
    if (routes.length === 0 || fs.existsSync(folder)) return [];
    return [{ file: entry, action: 'created', text: starter(routes) }];
}

function canExtend(text: string | undefined): text is string {
    return (
        text !== undefined &&
        !text.includes('\uFFFD') &&
        text.split(/\r?\n/u).includes('*') &&
        !text.includes('browser-qa')
    );
}

/** Open only new names in a new directory. Never expose pre-existing hidden files. */
export function allowBrowser(changes: Change[]): void {
    const created = changes.filter(
        (item) => item.action === 'created' && item.file.startsWith(folder + '/')
    );
    if (created.length === 0) return;
    const planned = changes.find((item) => item.file === ignore);
    const text = planned?.text ?? existing(ignore);
    if (!canExtend(text)) return;
    const lines = ['!/browser-qa/', '/browser-qa/*'];
    if (created.length > 1) lines.push('!/browser-qa/lib/', '/browser-qa/lib/*');
    const nl = text.includes('\r\n') ? '\r\n' : '\n';
    const next =
        text +
        (text.endsWith('\n') ? '' : nl) +
        [...lines, ...created.map((item) => '!' + item.file.slice(4)), ''].join(nl);
    if (planned) planned.text = next;
    else changes.push({ file: ignore, action: 'updated', text: next });
}

async function validate(plan: Change[]) {
    if (plan.every((change) => change.action === 'unchanged'))
        return inspectBrowserQa(process.cwd());
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ade-onboard-'));
    try {
        for (const { file, text } of plan) {
            const target = path.join(root, file);
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, text, { flag: 'wx' });
        }
        return await inspectBrowserQa(root);
    } finally {
        fs.rmSync(root, { force: true, recursive: true });
    }
}

interface BrowserPlan {
    changes: Change[];
    status: 'starter' | 'absent' | 'validated';
    invariants: string[];
    starts: readonly string[];
}
export async function browserPlan(routes: string[], source?: string): Promise<BrowserPlan> {
    const changes = modules(routes, source);
    if (changes.length === 0) return { changes, status: 'absent', invariants: [], starts: [] };
    try {
        const card = await validate(changes);
        const invariants = card.invariants.map((item) => item.id);
        return {
            changes,
            status: invariants.includes(marker) ? 'starter' : 'validated',
            invariants,
            starts: card.starts,
        };
    } catch (error) {
        throw new InitError(
            'browser-qa의 격리 환경과 index.mjs의 observe, actions, judge, allow 및 시작 경로를 확인하세요.',
            { cause: error }
        );
    }
}
