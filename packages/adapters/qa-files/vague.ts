import type { Line } from './markdown.js';

/** Words that two readers understand differently, with what to write instead. */
interface Kind {
    readonly words: RegExp;
    readonly advice: string;
}
// Hangul has no `\b`. Most words stand at the start of a word and may carry an ending.
const start = '(?<![가-힣])';
const end = '(?![가-힣])';
// ‘로그인이 필요하면’ names a condition, while ‘필요하면’ alone leaves it open.
const alone = '(?<!(?:[이가은는도만]|까지|모두) )';
function wordsOf(...parts: readonly string[]): RegExp {
    return new RegExp(start + `(?:${parts.join('|')})`, 'gu');
}
const kinds: readonly Kind[] = [
    {
        words: wordsOf(
            '적절(?:히|한|하게)',
            '적당(?:히|한|하게)',
            '알맞(?:게|은)',
            `잘${end}`,
            '제대로',
            '올바르게',
            '올바로',
            '정상적(?:으로|인)',
            '정상(?:으로 | )?(?:동작|작동|처리)',
            '원활(?:히|한|하게)',
            '매끄럽게',
            '자연스럽게',
            '깔끔하게',
            '편리하게',
            '쉽게',
            '직관적(?:으로|인)'
        ),
        advice: '화면에서 확인할 수 있는 글자, 개수, 상태로 바꾸세요.',
    },
    {
        words: wordsOf(
            `${alone}가능(?:하면|한 경우)`,
            '가능한 한',
            '(?<![이가게] )되도록',
            '웬만하면',
            `최대한${end}`,
            `${alone}필요(?:하면|한 경우)`,
            `필요 ?시(?:에|에는|에만)?${end}`,
            '필요에 따라',
            '경우에 따라',
            '상황에 따라'
        ),
        advice: '언제 그렇게 하는지 조건을 적으세요.',
    },
    {
        words: wordsOf(
            String.raw`(?<=[\s□])등(?:등|[을의이은과도만]|이[나다]|에[서는도]?|에서[는도]?|으로|까지|부터)?${end}`,
            String.raw`기타(?=\s)`,
            '다양한'
        ),
        advice: '해당하는 것을 모두 적으세요.',
    },
    {
        words: wordsOf(
            '빠르게',
            '빨리',
            '충분(?:히|한|하게)',
            '잠시',
            '잠깐',
            '금방',
            `곧${end}`,
            '어느 정도',
            '대략',
            '거의',
            '대부분',
            '대체로',
            '일반적으로',
            '가끔',
            '때때로',
            `자주${end}`
        ),
        advice: '개수, 횟수, 시간을 숫자로 적으세요.',
    },
];
/** Names and messages of the screen are what they are, and nobody may reword them here. */
const quoted = /(`+).*?\1|‘[^’]*’|“[^”]*”|"[^"]*"|'[^']*'/gu;

export function vagueWords({ text }: Line): readonly string[] {
    const own = text.replaceAll(quoted, '□');
    return kinds.flatMap(({ words, advice }) =>
        [...new Set(own.match(words))].map((word) => `모호한 표현이 있습니다: ‘${word}’. ${advice}`)
    );
}
