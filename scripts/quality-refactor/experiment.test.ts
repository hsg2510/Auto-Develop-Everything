import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { it, expect } from 'vitest';
import { detected, evaluate, parseReport, validate, type Result } from './evaluate.js';
import { temporarily } from './experiment.js';
import { plan, selectTask, faultMessage } from './tasks.js';

const task = selectTask('finished-transition');
const source = [
    'export class ExplorationRun {',
    ...task.methods.map((name) => '    ' + name + '(): void {\n        ' + task.guard + '\n    }'),
    ' }',
].join('\n');

it('ADE-REFACTOR-02 extracts only the two approved checks and settles', () => {
    const change = plan(task, source);
    expect(change?.before.lines).toHaveLength(2);
    expect(change?.after.lines).toHaveLength(1);
    expect(change?.after.source.match(/this\.#requireUnfinished\(\);/gu)).toHaveLength(2);
    expect(change?.after.mutant).toContain(faultMessage);
    expect(plan(task, change?.after.source ?? '')).toBeNull();
    expect(() => plan(task, source.replace(task.guard, 'return;'))).toThrow();
    expect(() => selectTask('../other')).toThrow();
});

function rows(): Result[] {
    return [...task.control, ...task.target, ...task.collateral].map((name) => ({
        id: task.suite + '#' + name,
        status: 'passed',
        reason: '',
    }));
}

it('ADE-REFACTOR-03 requires named assertion failures and unchanged controls', () => {
    const normal = rows();
    validate(task, normal);
    expect(() => {
        validate(task, normal.slice(1));
    }).toThrow();
    expect(detected(task, normal)).toBe(false);
    const mutant = rows().map((row, i) =>
        i < task.control.length
            ? row
            : {
                  ...row,
                  status: 'failed',
                  reason: 'AssertionError: ' + task.message + ' ' + faultMessage,
              }
    );
    expect(detected(task, mutant)).toBe(true);
    expect(detected(task, mutant.slice(1))).toBe(false);
    expect(
        detected(
            task,
            mutant.map((row) => ({ ...row, reason: 'Timeout' }))
        )
    ).toBe(false);
    expect(() =>
        parseReport(
            '{"testResults":[{"name":"/test/a.ts","status":"failed","assertionResults":[]}]}',
            '/test'
        )
    ).toThrow();
    const baseline = { lines: [1, 2], passed: 4, detected: true };
    const after = { ...baseline, lines: [4] };
    expect(evaluate(task, baseline, after).scores).toMatchObject({ blockers: [], after: null });
    expect(
        evaluate(task, baseline, { ...after, detected: false }).scores.blockers.length
    ).toBeGreaterThan(0);
    expect(evaluate(task, after, after).scores.blockers.length).toBeGreaterThan(0);
});

it('ADE-REFACTOR-04 restores the original on failure and preserves concurrent edits', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ade-refactor-'));
    const file = path.join(dir, 'file.ts');
    try {
        fs.writeFileSync(file, 'base');
        expect(() =>
            temporarily(file, 'base', 'candidate', () => {
                throw new Error('blocked');
            })
        ).toThrow('blocked');
        expect(fs.readFileSync(file, 'utf8')).toBe('base');
        expect(() => {
            temporarily(file, 'base', 'candidate', () => {
                fs.writeFileSync(file, 'edit');
            });
        }).toThrow();
        expect(fs.readFileSync(file, 'utf8')).toBe('edit');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

function parse(file: unknown) {
    return parseReport(JSON.stringify({ testResults: [file] }), '/repo');
}

it('ADE-REFACTOR-03 rejects both suite errors and multiple causes of a failure', () => {
    const entry = {
        name: '/repo/task.ts',
        status: 'failed',
        assertionResults: [
            { fullName: 'case', status: 'failed', failureMessages: ['AssertionError: expected'] },
        ],
    };
    expect(parse(entry)).toHaveLength(1);
    expect(() => parse({ ...entry, message: 'afterAll failed' })).toThrow();
    expect(() =>
        parse({
            ...entry,
            assertionResults: [
                {
                    fullName: 'case',
                    status: 'failed',
                    failureMessages: ['AssertionError: expected', 'timeout'],
                },
            ],
        })
    ).toThrow();
});

it('ADE-REFACTOR-04 confines CI execution to an explicit request', () => {
    const workflow = fs.readFileSync('.github/workflows/quality-refactor.yml', 'utf8');
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain('workflow_call:');
    expect(workflow).not.toMatch(/^\s*(?:schedule|push|pull_request|pull_request_target):/mu);
    expect(workflow).toContain('contents: read');
    expect(workflow).toContain('persist-credentials: false');
    expect(workflow).toContain('pnpm quality:refactor "$TASK_ID" --full');
});
