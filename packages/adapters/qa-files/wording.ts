import type { Bug, BugSeverity, QaCheck, QaResult, QaStep, QaTarget } from '@ade/contracts';
import { code, plain } from './text.js';

const nouns: ReadonlyMap<string, string> = new Map([
    ['button', '버튼'],
    ['link', '링크'],
    ['textbox', '입력란'],
    ['searchbox', '검색란'],
    ['spinbutton', '숫자 입력란'],
    ['checkbox', '체크박스'],
    ['radio', '라디오 버튼'],
    ['switch', '스위치'],
    ['slider', '슬라이더'],
    ['combobox', '선택 상자'],
    ['listbox', '목록 상자'],
    ['option', '선택지'],
    ['tab', '탭'],
    ['menuitem', '메뉴 항목'],
    ['dialog', '대화상자'],
    ['heading', '제목'],
    ['row', '행'],
    ['cell', '칸'],
    ['listitem', '목록 항목'],
    ['img', '그림'],
    ['text', '글자'],
]);
export const statusNames: Readonly<Record<Bug['status'], string>> = {
    open: '열림. 아직 재현된다',
    'needs-test': '테스트 필요. 재현되지 않지만 회귀 테스트가 없다',
    closed: '닫힘. 재현되지 않고 회귀 테스트가 있다',
};
export const severityNames: Readonly<Record<BugSeverity, string>> = {
    critical: '치명적',
    major: '중요',
    minor: '경미',
};
export const oracleNames: Readonly<Record<Bug['oracle'], string>> = {
    spec: '기능 명세와 다르다',
    'page-error': '화면에서 스크립트 오류가 났다',
    'server-error': '서버가 오류로 응답했다',
};
export const resultNames: Readonly<Record<QaResult, string>> = {
    passed: '통과',
    bug: '버그',
    suspected: '의심',
    blocked: '막힘',
    skipped: '확인 안 함',
};
export const screens = {
    phone: { name: '휴대폰', width: 390, height: 844 },
    desktop: { name: '데스크톱', width: 1280, height: 720 },
} as const;

/** The particle depends on whether the word before it ends in a consonant. */
function withParticle(noun: string, closed: string, open: string): string {
    const index = (noun.codePointAt(noun.length - 1) ?? 0) - 0xac_00;
    return noun + (index >= 0 && index < 11_172 && index % 28 > 0 ? closed : open);
}
function named({ role, name, inside }: QaTarget): string {
    const noun = nouns.get(role) ?? `요소(${role})`;
    const place = inside === undefined ? '' : `‘${plain(inside)}’ 항목에 있는 `;
    return place + (name === '' ? '이름 없는 ' : `‘${plain(name)}’ `) + noun;
}
const object = (target: QaTarget): string => withParticle(named(target), '을', '를');

type Use = Extract<QaStep, { target: QaTarget }>;
function sayUse(step: Use): string {
    const { target } = step;
    switch (step.kind) {
        case 'click': {
            return `${object(target)} 누른다`;
        }
        case 'double-click': {
            return `${object(target)} 빠르게 두 번 누른다`;
        }
        case 'hover': {
            return `${named(target)}에 마우스를 올린다`;
        }
        case 'fill': {
            if (step.value === '') return `${object(target)} 비운다`;
            return `${named(target)}에 ‘${plain(step.value)}’라고 입력한다`;
        }
        case 'select': {
            return `${named(target)}에서 ‘${plain(step.option)}’ 항목을 고른다`;
        }
        case 'remember': {
            return `${named(target)}의 내용을 기억해 둔다`;
        }
    }
}
/** One step as a person would say it. */
export function sayStep(step: QaStep): string {
    if ('target' in step) return sayUse(step);
    switch (step.kind) {
        case 'open': {
            return `${code(step.path)} 화면을 연다`;
        }
        case 'reload': {
            return '화면을 새로고침한다';
        }
        case 'back': {
            return '이전 화면으로 돌아간다';
        }
        case 'press': {
            return `${step.key} 키를 누른다`;
        }
        case 'resize': {
            const { name, width, height } = screens[step.screen];
            return `화면을 ${name} 크기(${String(width)}×${String(height)})로 바꾼다`;
        }
    }
}

const states: Readonly<Record<Extract<QaCheck, { kind: 'control' }>['state'], string>> = {
    visible: '보인다',
    hidden: '보이지 않는다',
    enabled: '사용할 수 있는 상태다',
    disabled: '사용할 수 없는 상태다',
    checked: '선택되어 있다',
    unchecked: '선택되어 있지 않다',
};
function sayControl(check: Extract<QaCheck, { target: QaTarget }>): string {
    const { target } = check;
    const subject = withParticle(named(target), '이', '가');
    if (check.kind === 'same')
        return `${named(target)}의 글자, 순서, 입력값, 선택 상태가 기억해 둔 내용과 같다`;
    if (check.kind === 'control') return `${subject} ${states[check.state]}`;
    if (check.value === '') return `${subject} 비어 있다`;
    return `${named(target)}의 값이 ‘${plain(check.value)}’와 같다`;
}
/** The condition that holds as soon as the bug is fixed. */
export function sayCheck(check: QaCheck): string {
    if ('target' in check) return sayControl(check);
    switch (check.kind) {
        case 'text': {
            const seen = check.present ? '보인다' : '보이지 않는다';
            return `‘${plain(check.text)}’라는 글자가 ${seen}`;
        }
        case 'count': {
            return `‘${plain(check.text)}’라는 글자가 정확히 ${String(check.count)}번 보인다`;
        }
        case 'address': {
            return `주소가 ${code(check.path)}와 같다`;
        }
        case 'clean': {
            return check.signal === 'page-error'
                ? '조작하는 동안 화면에서 스크립트 오류가 나지 않는다'
                : '조작하는 동안 서버가 500번대 오류로 응답하지 않는다';
        }
    }
}
