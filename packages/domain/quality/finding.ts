import type {
    Bug,
    BugSeverity,
    Charter,
    QaCheck,
    QaSignal,
    QaStep,
    TestLevel,
} from '@ade/contracts';
import { digestOf } from './digest.js';
import { brief } from './wording.js';

/** A failure with everything that is needed to see it again. */
export interface Finding {
    readonly charter: Charter;
    readonly oracle: Bug['oracle'];
    readonly steps: readonly QaStep[];
    readonly check: QaCheck;
    readonly title: string;
    readonly expected: string;
    readonly actual: string;
    readonly severity: BugSeverity;
    readonly testLevel: TestLevel;
    readonly testReason: string;
}
type ErrorOracle = Exclude<Bug['oracle'], 'spec'>;
/** An error by which the browser recognizes the failure when it comes back. */
export type Cause = QaSignal & { readonly kind: ErrorOracle };

const uuid = /(?<![a-z\d])[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}(?![a-z\d])/giu;
// Without a digit it may be an ordinary word, such as `facade`.
const hexadecimal = /(?<![a-z\d])(?=[a-f]*\d)(?:0x)?[a-f\d]{6,}(?![a-z\d])/giu;
/** The same error names another record, port or line in every visit. */
function errorKey(oracle: ErrorOracle, detail: string): readonly string[] {
    const stable = detail
        .replaceAll(uuid, '#')
        .replaceAll(hexadecimal, '#')
        .replaceAll(/\d+/gu, '#');
    return [oracle, stable];
}
/** Undefined for a difference from the document, which its check alone describes. */
export function causeOf({ oracle, actual }: Pick<Finding, 'oracle' | 'actual'>): Cause | undefined {
    return oracle === 'spec' ? undefined : { kind: oracle, detail: actual };
}
/** Whether the browser noticed this error again and not merely another one of its kind. */
export function comesBack({ kind, detail }: Cause, signals: readonly QaSignal[]): boolean {
    const wanted = JSON.stringify(errorKey(kind, detail));
    return signals.some(
        (signal) => signal.kind === kind && JSON.stringify(errorKey(kind, signal.detail)) === wanted
    );
}
/**
 * The same failure has the same ID in every run. An error belongs to the feature instead of the
 * charter, because several charters of a feature can meet it.
 */
export function bugId({ charter, oracle, check, actual }: Finding): string {
    const key =
        oracle === 'spec'
            ? [charter.id, oracle, check]
            : [charter.specId, ...errorKey(oracle, actual)];
    return 'BUG-' + digestOf(key).slice(0, 8).toUpperCase();
}

const errors: Readonly<Record<ErrorOracle, Pick<Finding, 'title' | 'expected'>>> = {
    'page-error': {
        title: '화면 오류',
        expected: '기능을 사용하는 동안 화면에서 스크립트 오류가 발생하지 않아야 합니다.',
    },
    'server-error': {
        title: '서버 오류',
        expected: '기능을 사용하는 동안 서버가 오류로 응답하지 않아야 합니다.',
    },
};
/** Errors that nobody has to look for. They are bugs, whatever the document says. */
export function signalFindings(
    charter: Charter,
    steps: readonly QaStep[],
    signals: readonly QaSignal[]
): readonly Finding[] {
    const seen = new Set<string>();
    return signals.flatMap(({ kind, detail }): readonly Finding[] => {
        if (kind === 'write-blocked') return [];
        const key = JSON.stringify(errorKey(kind, detail));
        if (seen.has(key)) return [];
        seen.add(key);
        const { title, expected } = errors[kind];
        const cause = brief(detail, 120);
        return [
            {
                charter,
                oracle: kind,
                steps,
                check: { kind: 'clean', signal: kind },
                title: cause === '' ? title : `${title}: ${cause}`,
                expected,
                actual: detail,
                severity: 'major',
                testLevel: 'e2e',
                testReason: '브라우저에서 같은 순서로 조작해야 나타나는 오류입니다.',
            },
        ];
    });
}
