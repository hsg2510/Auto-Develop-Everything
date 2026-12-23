import type { ActionSpec } from '@ade/contracts';

const roles: ReadonlySet<string> = new Set([
    'generic',
    'link',
    'button',
    'listitem',
    'img',
    'image',
    'menuitem',
    'dialog',
    'disclosure',
]);
/** Logos often repeat their text once for every size of the page. */
function once(name: string): string {
    const words = name.split(/\s+/u);
    for (const times of [3, 2]) {
        const length = words.length / times;
        const part = words.slice(0, length).join(' ');
        const whole = Array.from({ length: times }, () => part).join(' ');
        if (Number.isInteger(length) && whole === words.join(' ')) return part;
    }
    return words.join(' ');
}
/** The words on a control without arrows, counters and icons. Empty when nothing is left. */
export function cleanName(name: string): string {
    const bare = name.replaceAll(/\p{Co}|\[private\]/gu, ' ').trim();
    const words = once(bare)
        .replace(/\s*[→›»↗+−–▾▼▲]+$/u, '')
        .replace(/\s*\(\d+\)$/u, '')
        .replace(/^\[(.+)\]$/u, '$1')
        .trim();
    return /[\p{L}\p{N}]/u.test(words) && !roles.has(words.toLowerCase()) ? words : '';
}

const doing =
    /(?:신청|접수|등록|저장|삭제|제거|추가|작성|발송|전송|결제|구매|주문|예약|로그인|로그아웃|가입|탈퇴|업로드|다운로드|공유|처리|생성|수정|편집|변경|인쇄|문의|상담|검색|적용|제출|발급|시작|취소|초대|참여|구독)$/u;
const command =
    /^(?:add|create|delete|remove|save|submit|send|buy|pay|check ?out|book|reserve|upload|download|share|edit|update|register|subscribe|search|apply|print|export|import|invite|start|sign|log)\b/iu;
const looking = /(?:보기|열기|펼치기|접기|닫기|읽기|찾기|가기|넘기기)$/u;
/** Whether the words name something that gets done, rather than something to look at. */
export function isDeed(name: string): boolean {
    if (looking.test(name)) return false;
    return doing.test(name) || command.test(name) || /..기$/u.test(name);
}
/** The deed as a person would say it: 결제 becomes 결제하기. */
export function deed(name: string): string {
    return doing.test(name) ? name + '하기' : name;
}
export const isUndo = (name: string): boolean =>
    /(?:접기|닫기|되돌리기|돌아가기|지우기)$|^(?:취소|이전 단계|다시 시도|close|cancel|back|collapse|retry)$/iu.test(
        name
    );
export const isAccount = (name: string): boolean =>
    /로그인|로그아웃|회원 ?가입|회원 ?탈퇴|마이 ?페이지|\b(?:log|sign) ?(?:in|out|up)\b/iu.test(
        name
    );
export const isPayment = (name: string): boolean =>
    /결제|구매하기|주문하기|장바구니|바로 ?구매|^구매$|\b(?:buy|checkout|cart|pay)\b/iu.test(name);
export const isPager = (name: string): boolean =>
    /^(?:\d+|이전|다음|처음|마지막|prev(?:ious)?|next|first|last)$/iu.test(name);
export const isChoice = (name: string): boolean =>
    /(?:순|만|만 보기|필터|정렬)$/u.test(name) || isPager(name);
const isAddress = (name: string): boolean =>
    /^[\w-]+(?:\.[\w-]+)+(?:\/\S*)?(?: 열기)?$/u.test(name);

/** The nearest named part of the page around a control. */
export function placeOf({ context }: ActionSpec): string {
    const parts = context.split(' / ').toReversed();
    for (const part of parts) {
        const [, name = ''] = /^(?:section|form|article|menu|aside|table) (.+)$/u.exec(part) ?? [];
        if (cleanName(name) !== '') return cleanName(name);
    }
    return '';
}
/** An address says little. The title of the part around it says what is behind it. */
export function titleOf(action: ActionSpec): string {
    const name = cleanName(action.name);
    const place = placeOf(action);
    return isAddress(name) && place !== '' ? place : name;
}

/** Puts what is meant before a bare word: 삭제하기 becomes 작업 삭제하기. */
export function withObject(name: string, object: string): string {
    const noun = object.replace(/ ?(?:목록|리스트|화면|페이지|list)$/iu, '');
    const short = !/\s/u.test(name) && doing.test(name.replace(/하기$/u, ''));
    const known = name.includes(noun) || noun.length > 16;
    if (!short || noun === '' || known) return deed(name);
    const bare = name.replace(/하기$/u, '');
    return (noun.endsWith(bare) ? noun : noun + ' ' + bare) + '하기';
}
function joined(names: readonly string[], ending: string): string {
    const parts = names.map((name) =>
        name.replace(/ ?(?:펼치기|펼쳐 보기|보기|열기|고르기)$/u, '')
    );
    const all = parts.join('·');
    const [first = ''] = parts;
    if (parts.length === 1 || (parts.length <= 4 && all.length <= 24)) return all + ' ' + ending;
    return first + ' 등 ' + String(parts.length) + '가지 ' + ending;
}
/** One name for several controls that do the same kind of thing. */
export function together(names: readonly string[], ending: string): string {
    const own = [...new Set(names)];
    const [only = ''] = own;
    const said = ending === '고르기' ? /만 보기$/u : looking;
    if (own.length === 1 && said.test(only)) return only.replace(/펼치기$/u, '펼쳐 보기');
    const asked = own.every((name) => name.endsWith('?') || /\? .+[.?]$/u.test(name));
    if (asked && own.length > 1) return '질문 ' + String(own.length) + '개 ' + ending;
    return joined(own, ending);
}
