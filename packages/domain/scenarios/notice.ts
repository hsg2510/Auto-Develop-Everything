import type { ActionSpec, UIState } from '@ade/contracts';
import { formsOf, walled } from './controls.js';
import {
    creation,
    leadingSubject,
    plain,
    sameSubject,
    subjectOf,
    wholeSubject,
} from './wording.js';

export interface RequirementSignal {
    readonly key: string;
    // A record can be created. An approval has to come from another person.
    readonly need: 'record' | 'approval';
    readonly role: string;
    readonly stateId: string;
    readonly actionId: string | null;
    readonly subject: string;
    readonly basis: string;
    readonly evidenceIds: readonly string[];
}
interface Rule {
    readonly pattern: RegExp;
    readonly subject: (phrase: string) => string | undefined;
    // An empty list proves absence by itself. Other wording may describe an empty field.
    readonly empty?: boolean;
}

const make = '(?:만들|만드|생성|추가|등록|작성)';
const made = '(?:만든|생성한|추가한|등록한|작성한|생성|추가|등록|작성)';
const korean: readonly Rule[] = [
    String.raw`먼저\s+(.{1,60}?)(?:을|를)\s*${make}`,
    String.raw`(.{0,60}?\S)(?:을|를)\s+먼저\s+${make}`,
    String.raw`(.{0,60}?\S)(?:을|를)?\s+(?:만들어야|생성해야|추가해야|등록해야|작성해야)`,
    String.raw`(?:^|\s)첫\s*(?:번째\s*)?(.{0,40}?\S)(?:을|를)\s+${make}`,
    String.raw`(.{0,60}?\S)(?:을|를)\s+(?:만들면|생성하면|추가하면|등록하면).{0,40}(?:수 있|가능|활성)`,
    String.raw`(.{0,60}?\S)(?:을|를)?\s+${made}\s+(?:후|뒤|다음)(?:에|\s|$)`,
    String.raw`(.{0,60}?\S)(?:이|가)\s+(?:먼저\s+|하나\s+이상\s+)?(?:필요(?:합|해|하|[^가-힣]*$)|있어야)`,
    String.raw`^(.{0,60}?\S)(?:이|가)\s+(?:아직\s+)?없(?:어서|으면|기 때문)`,
].map((source) => ({ pattern: new RegExp(source, 'u'), subject: subjectOf }));
const koreanEmpty: readonly Rule[] = [
    String.raw`^(.{0,60}?\S)(?:이|가|은|는|도)?\s+(?:아직\s+|하나도\s+)?(?:없습니다|없어요|없음|없네요)$`,
    String.raw`^(.{0,60}?\S)\s*목록이\s+비어`,
].map((source) => ({ pattern: new RegExp(source, 'u'), subject: subjectOf, empty: true }));

const urgent =
    /\bfirst\b|\bbefore\b|\bget started\b|\b(?:must|needs? to|have to|has to|required to)\b/iu;
const english: readonly Rule[] = [
    { pattern: /\b(?:create|add|register|set up)\s+(.{1,80})$/iu, subject: leadingSubject },
    { pattern: /\b(?:needs?|requires?)\s+(.{1,60})$/iu, subject: leadingSubject },
    { pattern: /^(.{1,60}?)\s+(?:is|are)\s+(?:required|needed)\b/iu, subject: subjectOf },
];
const englishEmpty: readonly Rule[] = [
    /^(?:(?:there (?:are|is)|you have)\s+)?(?:currently\s+|still\s+)?no\s+((?:[\p{L}-]+\s+){0,2}?[\p{L}-]+)(?:\s+(?:yet|found|available|here|exists?|created|added|so far|right now|at the moment|to (?:show|display)|ha(?:s|ve) been|in (?:this|your)|for this)\b.*)?$/iu,
    /\b(?:don't|do not|doesn't|does not) (?:yet )?have any (.{1,60})$/iu,
    /\b(?:haven't|have not|hasn't|has not) (?:created|added|registered) (?:any|an?) (.{1,60})$/iu,
    /^(.{1,40}?) list is empty$/iu,
].map((pattern, i) => ({
    pattern,
    // "no refunds after purchase" is a rule, not an empty list.
    subject: i === 0 ? wholeSubject : leadingSubject,
    empty: true,
}));

// An empty search says nothing about whether the data exists.
const narrowed = /검색|조건에|일치하|필터|\b(?:match|search|filter|result)/iu;
const approvalNoun = /승인|허가|결재|\bapprov(?:al|ed?|es)\b/iu;
const pendingApproval =
    /필요(?:합|해|하[면며]|[^가-힣]*$)|기다|대기|받아야|받은|있어야|승인해야|허가해야|결재해야|(?:승인|허가|결재)\s*(?:후|이후|뒤|전)|\b(?:wait|waiting|awaiting|pending|requires?|required|needs?|needed|must|until|before|after|once)\b/iu;
const grant =
    /권한.{0,12}(?:부여|요청|허용|받)|\b(?:grant|request|ask).{0,40}\b(?:access|permission)\b/iu;
const waived =
    /필요(?:하지|\s*없|가 없)|(?:승인|허가|결재)\s*(?:되었|됐|완료|이 없|요청이 없)|\b(?:no|without) approval\b|\b(?:not|n't) (?:require|need)|\bhas been approved\b/iu;
const people: readonly (readonly [RegExp, string])[] = [
    [/관리자/u, '관리자'],
    [/소유자/u, '소유자'],
    [/담당자/u, '담당자'],
    [/운영자/u, '운영자'],
    [/책임자/u, '책임자'],
    [/매니저/u, '매니저'],
    [/팀장/u, '팀장'],
    [/\badmin(?:istrator)?s?\b/iu, 'administrator'],
    [/\bowners?\b/iu, 'owner'],
    [/\bmanagers?\b/iu, 'manager'],
    [/\bmoderators?\b/iu, 'moderator'],
    [/\breviewers?\b/iu, 'reviewer'],
    [/\bsupervisors?\b/iu, 'supervisor'],
];

/** Subjects of missing records never end in these words, see `recordSubject`. */
export function isApprovalSubject(subject: string): boolean {
    return /(?:승인|허가|결재|권한|\bapproval|\bpermission)$/iu.test(subject);
}

function approvalSubject(sentence: string): string | undefined {
    if (waived.test(sentence)) return;
    const person = people.find(([pattern]) => pattern.test(sentence))?.[1];
    const local = /[가-힣]/u.test(sentence);
    if (approvalNoun.test(sentence) && pendingApproval.test(sentence)) {
        const noun = local ? (/승인|허가|결재/u.exec(sentence)?.[0] ?? '승인') : 'approval';
        return person === undefined ? noun : person + ' ' + noun;
    }
    // Asking somebody for access counts only when the page names that person.
    if (person === undefined || !grant.test(sentence)) return;
    return person + ' ' + (local ? '권한' : 'permission');
}

function recordSubject(sentence: string, fields: readonly string[]): string | undefined {
    if (narrowed.test(sentence)) return;
    const clauses = sentence.split(/[,;]\s*/u);
    const direct = [...korean, ...(urgent.test(sentence) ? english : english.slice(1))];
    const attempts = [
        ...direct.map((rule) => ({ rule, text: sentence })),
        ...[...koreanEmpty, ...englishEmpty].flatMap((rule) =>
            clauses.map((text) => ({ rule, text }))
        ),
    ];
    for (const { rule, text } of attempts) {
        const phrase = rule.pattern.exec(text)?.[1];
        const subject = phrase === undefined ? undefined : rule.subject(phrase);
        if (subject === undefined || isApprovalSubject(subject)) continue;
        if (rule.empty !== true && fields.some((field) => sameSubject(field, subject))) continue;
        return subject;
    }
    return undefined;
}

function sentences(text: string): readonly string[] {
    return text
        .replaceAll('’', "'")
        .split(/[.!?。|\n]+/u)
        .map((part) => plain(part))
        .filter((part) => part.length > 0 && part.length <= 200)
        .slice(0, 12);
}

// These are routinely disabled at the edge of a list or without any history.
const navigation =
    /^(?:previous|prev|next|first|last|undo|redo|back|이전|다음|처음|마지막|실행 취소|다시 실행)(?:$|[^\p{L}])/iu;
/** Disabled controls that empty form fields do not already explain. */
function unexplained(state: UIState): readonly ActionSpec[] {
    const waiting = new Set(
        formsOf(state)
            .filter((form) => form.fields.some((field) => !field.complete))
            .flatMap((form) => form.submits.map((action) => action.id))
    );
    return state.observation.actions.filter(
        (action) =>
            action.kind === 'click' &&
            action.disabled &&
            !action.sensitive &&
            !action.ambiguous &&
            !waiting.has(action.id) &&
            !navigation.test(action.name)
    );
}

interface Finding {
    readonly need: RequirementSignal['need'];
    readonly subject: string;
    readonly text: string;
    readonly control: ActionSpec | undefined;
}
interface Spoken {
    readonly text: string;
    readonly control: ActionSpec | undefined;
}
function blockedBy(finding: Finding, disabled: readonly ActionSpec[]): string | null {
    if (finding.control) return finding.control.id;
    // The control that creates the missing record is its supplier, not its dependent.
    const others = disabled.filter((action) => {
        const created = creation(action.name)?.subject;
        return created === undefined || !sameSubject(created, finding.subject);
    });
    if (others.length === 1) return others[0]?.id ?? null;
    const named = others.filter((action) => {
        const subject = creation(action.name)?.subject;
        return subject !== undefined && finding.text.toLowerCase().includes(subject);
    });
    return named.length === 1 ? (named[0]?.id ?? null) : null;
}
function find(
    need: Finding['need'],
    sources: readonly Spoken[],
    read: (sentence: string) => string | undefined
): readonly Finding[] {
    return sources.flatMap(({ text, control }) =>
        sentences(text).flatMap((part) => {
            const subject = read(part);
            return subject === undefined ? [] : [{ need, subject, text: part, control }];
        })
    );
}
function silent(text: string): Spoken {
    return { text, control: undefined };
}
function findings(state: UIState, disabled: readonly ActionSpec[]): readonly Finding[] {
    const { notices = [], headings, dialogs, summary, actions } = state.observation;
    const fields = actions.filter((a) => a.kind === 'fill').map((a) => a.name);
    const spoken = [
        ...notices.map((text) => silent(text)),
        ...disabled.map((control) => ({ text: control.name, control })),
    ];
    const visible = [summary, ...headings, ...dialogs].map((text) => silent(text));
    return [
        ...find('approval', spoken, approvalSubject),
        ...find('record', [...spoken, ...visible], (part) => recordSubject(part, fields)),
    ];
}

/** Derivable from a stored record, so replay finds the same requirement again. */
export function requirementKey(item: {
    readonly role: string;
    readonly actionId: string | null;
    readonly subject: string;
}): string {
    return JSON.stringify([item.role, item.actionId, item.subject.toLowerCase()]);
}

/** Visible explanations that data or an approval has to exist before going on. */
export function findRequirements(state: UIState, role: string): readonly RequirementSignal[] {
    // Login and permission walls are handled as session problems.
    if (walled(state) || !state.observation.stable) return [];
    const disabled = unexplained(state);
    const signals = new Map<string, RequirementSignal>();
    for (const finding of findings(state, disabled)) {
        const { need, subject, text } = finding;
        const actionId = blockedBy(finding, disabled);
        const key = requirementKey({ role, actionId, subject });
        if (signals.has(key)) continue;
        signals.set(key, {
            key,
            need,
            role,
            stateId: state.id,
            actionId,
            subject,
            basis: '화면 안내: ' + text,
            evidenceIds: [...state.evidenceIds],
        });
    }
    return [...signals.values()];
}
