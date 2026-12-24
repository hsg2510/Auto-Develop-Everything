/** 앞말의 받침에 맞는 조사를 붙인다. 예: josa('책', '을', '를') */
export function josa(word, closed, open) {
    const code = word.codePointAt(word.length - 1) - 0xac00;
    const hasFinal = code >= 0 && code < 11_172 && code % 28 > 0;
    return word + (hasFinal ? closed : open);
}
/** 가운데 글자를 가린다. 두 글자이면 뒤 글자를 가린다. */
export function masked(name) {
    return name.length === 2
        ? `${name[0]}○`
        : `${name[0]}${'○'.repeat(name.length - 2)}${name.at(-1)}`;
}
/** 책 제목을 따옴표로 싸고 조사를 붙인다. */
export function titled(title, closed, open) {
    return `‘${title}’${josa(title, closed, open).slice(title.length)}`;
}
