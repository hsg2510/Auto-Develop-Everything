import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { readSpec } from './spec.js';
import { vagueWords } from './vague.js';

const found = (text: string) =>
    vagueWords({ number: 1, text }).map((message) => /‘(.*?)’/u.exec(message)?.[1]);

describe('vague words', () => {
    it.each([
        ['저장이 잘 된다', ['잘']],
        ['정상적으로 저장되고 정상 동작한다', ['정상적으로', '정상 동작']],
        ['가능하면 다시 시도하고 필요 시 알린다', ['가능하면', '필요 시']],
        ['‘제목’, 본문 등을 입력한다', ['등을']],
        ['목록이 빠르게 열리고 잠시 후 닫힌다', ['빠르게', '잠시']],
        ['적절히 적절히 보인다', ['적절히']],
        ['사진 등에서 고르고 이름 등도 본다', ['등에서', '등도']],
        ['‘제목’등을 바꾸고 본문 등만 고친다', ['등을', '등만']],
        ['필요한 경우 충분하게 정상동작한다', ['정상동작', '필요한 경우', '충분하게']],
    ])('are found in %s', (text, words) => {
        expect(found(text)).toEqual(words);
    });
    it.each([
        '‘잠시 후 다시 시도하세요’가 보인다',
        '`적절히`와 "빨리"를 입력한다',
        '잘못된 값이 잘린다',
        '‘등록’ 버튼과 회원 등급이 보인다',
        '로그인이 필요하면 로그인 화면이 열린다',
        '저장이 가능하면 ‘저장’을 누를 수 있다',
        '버튼이 보이게 되도록 화면을 내린다',
        '최대한도는 100자다',
        '필요 시간은 10분이고 필요시설이 보인다',
        '자주색 버튼이 보인다',
        '합계가 100이 되도록 값을 넣는다',
        '수정과 삭제가 모두 가능하면 버튼이 켜진다',
        '추가 인증까지 필요하면 코드를 묻는다',
        '사진 등록과 회원 등급이 보인다',
        '목록에 곧은 선이 보인다',
    ])('are not seen in %s', (text) => {
        expect(found(text)).toEqual([]);
    });
    it('include every word that the guide of the skill forbids', async () => {
        const guide = await readFile(
            new URL(
                '../../../.agents/skills/ade-develop/references/spec-format.md',
                import.meta.url
            ),
            'utf8'
        );
        const [, chapter = ''] = guide.split('\n## 모호한 표현\n');
        const rows = chapter.split('\n').filter((line) => line.startsWith('| '));
        const words = rows.slice(2, 6).flatMap((row) => (row.split('|')[2] ?? '').split(','));
        expect(words.length).toBeGreaterThan(20);
        for (const word of words)
            expect(found(`목록을 ${word.trim()} 보인다`)).toEqual([word.trim()]);
    });
});

const lines = [
    '---',
    'id: TODO-ADD',
    'title: 할 일 추가',
    'status: draft',
    'route: /todos',
    'roles: [guest]',
    'code: [src/add.ts]',
    '---',
    '## 목적',
    '할 일을 적어 둔다.',
    '## 범위 밖',
    '- 나누지 않는다.',
    '## 선행 조건',
    '- 화면을 볼 수 있다.',
    '## 인수 조건',
    '### TODO-ADD-01 나타난다',
    '- 검증: unit',
    '- 전제: 화면을 연다.',
    '- 조작: 누른다.',
    '- 기대: 보인다.',
    '| 값 | 기대 |',
    '| --- | --- |',
    '| 하나 | 보인다 |',
    '## 입력 규칙',
    '| 입력 | 종류 | 필수 | 허용 | 거부할 때 |',
    '| --- | --- | --- | --- | --- |',
    '| 제목 | 글자 | 예 | 1자 | 막는다 |',
    '## QA 확인 항목',
    '- TODO-ADD-Q01: 하나인가?',
    '## 결정되지 않은 것',
    '- 순서를 정하지 않았다.',
];
/** Lines of the warnings once the text of one line was replaced. */
function warned(line: number, from: string, to: string, status = 'draft'): readonly number[] {
    const text = lines[line - 1] ?? '';
    expect(text).toContain(from);
    const source = lines.with(line - 1, text.replace(from, to)).join('\n');
    const { problems, warnings } = readSpec('a.md', source.replace('draft', status));
    expect(problems).toEqual([]);
    return warnings.map((warning) => warning.line);
}
describe('QA-CHECK-08 the places where a vague word matters', () => {
    it.each<[string, number, string]>([
        ['an exclusion', 12, '나누지'],
        ['a precondition', 14, '화면을'],
        ['the title of a criterion', 16, '나타난다'],
        ['what is given', 18, '화면을'],
        ['a step', 19, '누른다'],
        ['an expectation', 20, '보인다'],
        ['a case', 23, '하나'],
        ['the result of a case', 23, '보인다'],
        ['a rule for an input', 27, '막는다'],
        ['a question', 29, '하나인가'],
    ])('QA-CHECK-08 include %s', (_name, line, word) => {
        expect(warned(line, word, '적절히 ' + word)).toEqual([line]);
    });
    it.each<[string, number, string, string, string?]>([
        ['the purpose', 10, '할 일을', '적절히 할 일을'],
        ['an open question', 31, '순서를', '적절히 순서를'],
        ['a text of the screen', 20, '보인다', '‘적절히’와 `적절히`가 보인다'],
        ['a wrapped text of the screen', 20, '보인다.', '‘조금 뒤\n  적절히’가 보인다.'],
        ['a block of code', 20, '보인다.', '보인다.\n\n```text\n적절히\n```\n'],
        ['a comment', 20, '보인다.', '보인다. <!-- 적절히 -->'],
        ['a removed feature', 20, '보인다', '적절히 보인다', 'retired'],
    ])('QA-CHECK-08 leave out %s', (_name, line, from, to, status) => {
        expect(warned(line, from, to, status)).toEqual([]);
    });
});
