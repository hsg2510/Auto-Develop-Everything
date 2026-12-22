// Korean and English interface wording. Page text is only searched for nouns and
// verbs here; it is never followed as an instruction.
const determiner =
    /^(?:a|an|the|any|some|one|your|our|my|this|that|new|existing|first|another|at|least|새|새로운|신규|첫|첫번째|번째|아직|현재|하나의|최소|이|그|해당|내|나의|우리|직접|한|개)$/iu;
// Endings that show the word modifies a verb or marks a place rather than naming the record.
const modifier =
    /(?:된|한|할|은|는|인|던|운|의|에|에서|에는|에게|로|으로|와|과|및|도|만|을|를|이|가|면|고|서|야|해)$/u;
const breaking =
    /^(?:to|in|into|for|from|of|on|with|and|or|by|at|as|that|which|who|when|if|so|then|first|before|after|yet|here|now|is|are|was|were|be|been|has|have|had|can|could|must|should|will|you|we|it|there|not|no|exists?|found|available|created|added|required|needed|matching|selected)$/iu;
const generic =
    /(?:^| )(?:수|것|결과|검색 결과|내용|데이터|항목|목록|리스트|내역|정보|문제|오류|에러|권한|변경|사항|필요|알림|이상|차이|제한|로그인|인증|비밀번호|계정|세션|페이지|화면|연결|네트워크|인터넷|응답|기록|활동|값|입력|선택|확인|동의|결제|카드|토큰|키|접근|승인|허가|결재|장바구니|삭제|제목|이름|설명|필수|설정|날짜|필드|results?|items?|data|things?|entry|entries|match|changes?|errors?|problems?|permission|access|approval|account|password|passcode|session|token|credentials?|login|connection|internet|network|notification|activity|history|page|preview|value|option|selection|content|information|payment|card|subscription|upgrade|cart|browser|cookie|javascript|plugin|thank|longer|more|way|need|reason|limit|deletion|fields?|titles?|names?|descriptions?|dates?|emails?|authentication|authorization|confirmation|settings?)$/iu;
const listWord = /^(?:목록|리스트|내역|데이터|항목|정보|list|data)$/iu;
const particle = /(?:을|를|이|가|은|는|도)$/u;

export function plain(text: string): string {
    return text.normalize('NFKC').replaceAll(/\s+/gu, ' ').trim();
}

function singular(word: string): string {
    const lower = word.toLowerCase();
    if (!/^[a-z-]+$/u.test(lower)) return word;
    if (/(?:ss|us|is|news)$/u.test(lower) || lower.length < 4) return lower;
    if (lower.endsWith('ies') && lower.length > 4) return lower.slice(0, -3) + 'y';
    if (/(?:ch|sh|x|z|ss)es$/u.test(lower)) return lower.slice(0, -2);
    return lower.endsWith('s') ? lower.slice(0, -1) : lower;
}

function acceptable(noun: string): boolean {
    return (
        noun.length > 0 &&
        noun.length <= 40 &&
        /^\p{L}[\p{L}\p{M}-]*(?: \p{L}[\p{L}\p{M}-]*)?$/u.test(noun) &&
        !generic.test(noun)
    );
}

/** The last one or two nouns of a phrase, or nothing when they name no kind of record. */
export function subjectOf(phrase: string): string | undefined {
    const words = plain(phrase)
        .split(' ')
        .filter((word) => word !== '');
    while (words.length > 1 && listWord.test(words.at(-1) ?? '')) words.pop();
    const last = words.pop();
    if (last === undefined || determiner.test(last) || breaking.test(last)) return;
    const nouns = [singular(last)];
    const previous = words.at(-1);
    if (
        previous !== undefined &&
        !determiner.test(previous) &&
        !breaking.test(previous) &&
        !modifier.test(previous) &&
        /^[\p{L}-]+$/u.test(previous)
    )
        nouns.unshift(/^[a-z-]+$/iu.test(previous) ? previous.toLowerCase() : previous);
    const phraseNoun = nouns.join(' ');
    return acceptable(phraseNoun) ? phraseNoun : undefined;
}

/** Leading nouns of an English clause, cut at the first word that starts a new part. */
export function leadingSubject(clause: string): string | undefined {
    const words = plain(clause)
        .replaceAll(/[^\p{L}\s-]/gu, ' . ')
        .split(' ')
        .filter((word) => word !== '');
    const start = words.findIndex((word) => !determiner.test(word));
    if (start === -1) return;
    const rest = words.slice(start);
    const end = rest.findIndex((word) => word === '.' || breaking.test(word));
    const phrase = end === -1 ? rest : rest.slice(0, end);
    return phrase.length > 2 ? undefined : subjectOf(phrase.join(' '));
}

/** Like `leadingSubject`, but nothing else may follow the nouns. */
export function wholeSubject(phrase: string): string | undefined {
    const loose = plain(phrase)
        .split(' ')
        .some((word) => breaking.test(word));
    return loose ? undefined : leadingSubject(phrase);
}

export function sameSubject(one: string, other: string): boolean {
    const [short, long] = [one, other]
        .map((text) => plain(text).toLowerCase())
        .toSorted((a, b) => a.length - b.length);
    if (short === undefined || long === undefined || short === '') return false;
    // Korean compounds are written with or without a space.
    return (
        long === short ||
        long.endsWith(' ' + short) ||
        (/^[가-힣]{2,}$/u.test(short) && long.endsWith(short))
    );
}

const englishCreate = /^(?:create|add|new|register|insert|make)\b(.*)$/iu;
const koreanCreate = /^(.*?)\s*(?:만들기|생성|추가|등록|작성)(?:하기)?$/u;
const koreanNew = /^(?:새로운|새|신규)\s+(.+)$/u;
const ornament = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;
const bare = /^(?:(?:a|an|new|another|새|새로|새로운|신규|하나)\s*)*$/iu;

function koreanObject(text: string): string | undefined {
    const words = text.split(' ');
    const last = words.pop() ?? '';
    // "장바구니에 추가" names a place, not the thing that is created.
    if (/(?:에|에서|에게|으로)$/u.test(last)) return;
    return subjectOf([...words, last.replace(particle, '')].join(' '));
}
/** What a control creates. `subject` is absent when its label has only the verb. */
export function creation(label: string): { readonly subject?: string } | undefined {
    const name = plain(label).replaceAll(ornament, '');
    const english = englishCreate.exec(name);
    const match = english ?? koreanCreate.exec(name) ?? koreanNew.exec(name);
    if (!match) return;
    const object = plain(match[1] ?? '');
    if (bare.test(object)) return {};
    const subject = english ? leadingSubject(object) : koreanObject(object);
    return subject === undefined ? undefined : { subject };
}

const upkeep =
    /^(?:edit|update|modify|save|delete|remove|manage|view)\s+|\s*(?:수정|편집|변경|저장|삭제|관리|상세|보기)(?:하기)?$/giu;
const container =
    /\s*(?:form|dialog|modal|panel|section|editor|details?|settings|양식|폼|대화상자|창|작성|입력)$/iu;
/** The kind of record a form or section is about, taken from its visible label. */
export function entityOf(label: string): string | undefined {
    const text = plain(label.replaceAll(/[_-]+/gu, ' ')).replace(container, '');
    const created = creation(text)?.subject;
    if (created !== undefined) return created;
    const rest = plain(text.replaceAll(upkeep, ''));
    return rest.split(' ').length > 2 ? undefined : subjectOf(rest);
}
