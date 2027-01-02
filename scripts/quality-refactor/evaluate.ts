import { compare, type Sample, type Observation, type Comparison } from './score.js';
import { faultMessage, type Task } from './tasks.js';

export interface Result {
    id: string;
    status: string;
    reason: string;
}

function record(item: unknown): Record<string, unknown> {
    if (item === null || typeof item !== 'object') throw new Error('Vitest JSON 형식 오류');
    return { ...item };
}

function results(items: unknown): unknown[] {
    if (!Array.isArray(items)) throw new Error('Vitest 결과가 없습니다.');
    return items;
}

function assertion(raw: unknown, file: string): Result {
    const { fullName, status, failureMessages } = record(raw);
    if (typeof fullName !== 'string' || typeof status !== 'string')
        throw new Error('시험 이름 또는 상태가 없습니다.');
    const messages = results(failureMessages);
    if (messages.length !== (status === 'failed' ? 1 : 0))
        throw new Error('판정할 수 없는 복합 시험 오류: ' + fullName);
    const message = messages[0];
    return {
        id: file + '#' + fullName,
        status,
        reason: typeof message === 'string' ? (message.split('\n')[0] ?? '') : '',
    };
}

export function parseReport(text: string, root: string): Result[] {
    const report = record(JSON.parse(text));
    return results(report['testResults']).flatMap((entry) => {
        const { name, assertionResults, status, message } = record(entry);
        if (message !== '' && message !== undefined) throw new Error('시험 파일 또는 훅 오류');
        if (typeof name !== 'string' || !name.startsWith(root + '/'))
            throw new Error('시험 경로를 확인하세요.');
        const rows = results(assertionResults).map((raw) =>
            assertion(raw, name.slice(root.length + 1))
        );
        if (status === 'failed' && !rows.some((row) => row.status === 'failed'))
            throw new Error('시험 환경 오류');
        return rows;
    });
}

function selected(task: Task, rows: Result[], names: readonly string[], status: string): boolean {
    return names.every((name) => {
        const hits = rows.filter((row) => row.id === task.suite + '#' + name);
        return hits.length === 1 && hits[0]?.status === status;
    });
}

export function validate(task: Task, rows: Result[]): void {
    if (
        !selected(task, rows, [...task.target, ...task.control, ...task.collateral], 'passed') ||
        rows.some((row) => row.status === 'failed')
    )
        throw new Error('필수 회귀 또는 대조 과제가 통과하지 않았습니다.');
}

export function detected(task: Task, rows: Result[]): boolean {
    const expected = [...task.target, ...task.collateral];
    const failed = rows.filter((row) => row.status === 'failed');
    return (
        selected(task, rows, task.control, 'passed') &&
        selected(task, rows, expected, 'failed') &&
        failed.length === expected.length &&
        failed.every(
            (row) =>
                row.reason.startsWith('AssertionError:') &&
                row.reason.includes(task.message) &&
                row.reason.includes(faultMessage)
        )
    );
}

export interface Measurement {
    lines: number[];
    passed: number;
    detected: boolean;
}

function observe(item: number, side: Measurement): Observation {
    const value = side.lines.length;
    const locations = '정책 위치 ' + side.lines.join(', ');
    switch (item) {
        case 1:
        case 2: {
            return { status: value === 1 ? 'passed' : 'failed', value, evidence: locations };
        }
        case 3: {
            return { status: 'na', evidence: '신규 기능 추가 과제가 아님' };
        }
        case 4: {
            return { status: 'unmeasured', evidence: '독립 검토자 두 명의 책임 판정 필요' };
        }
        case 5: {
            return { status: 'passed', value: 0, evidence: '보호 파일 변경 없음. 대조 시험 통과' };
        }
        case 6: {
            return value === 1
                ? { status: 'passed', evidence: '직접 구현과 비교해 독립 수정 위치 감소' }
                : { status: 'na', evidence: '공통 메서드 도입 전' };
        }
        case 7: {
            return { status: 'na', evidence: '외부 구현 교체 과제가 아님' };
        }
        default: {
            return {
                status: side.detected ? 'passed' : 'failed',
                evidence: '지정한 예외 변경에 대한 계약 시험 결과',
            };
        }
    }
}

export function evaluate(
    task: Task,
    before: Measurement,
    after: Measurement
): { samples: Sample[]; scores: Comparison } {
    const samples = [1, 2, 3, 4, 5, 6, 7, 8].map((item) => ({
        id: task.id + '-' + String(item),
        item,
        required: item === 5 || item === 8,
        control: item === 5,
        before: observe(item, before),
        after: observe(item, after),
    }));
    const scores = compare(samples);
    if (after.lines.length >= before.lines.length || after.lines.length !== 1)
        scores.blockers.push('목표 비용이 줄지 않았습니다.');
    return { samples, scores };
}
