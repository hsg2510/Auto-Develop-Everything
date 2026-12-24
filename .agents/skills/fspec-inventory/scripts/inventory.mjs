#!/usr/bin/env node
// 앱의 코드에서 명세서가 다뤄야 할 후보를 글자로 찾는다. 코드를 실행하지 않는다.
// node inventory.mjs <앱 폴더> [--check <명세서 폴더>]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const skipped = new Set([
    'node_modules',
    'dist',
    'build',
    'release',
    'coverage',
    'vendor',
    'docs',
    'out',
]);
const code = /\.(?:[cm]?[jt]sx?|vue|svelte|html?|py|rb|php|java|kt|go|erb|ejs|hbs)$/u;
const test = /(?:\.(?:test|spec)\.|(?:^|\/)(?:tests?|__tests__|e2e)\/)/u;
const [root = '.', flag, docs] = process.argv.slice(2);

function walk(folder, wanted) {
    return readdirSync(folder)
        .filter((name) => !name.startsWith('.') && !skipped.has(name))
        .flatMap((name) => {
            const file = path.join(folder, name);
            if (statSync(file).isDirectory()) return walk(file, wanted);
            return wanted(path.relative(root, file)) ? [file] : [];
        });
}
const patterns = {
    주소: [/['"`](\/[\w\-/:.*[\]{}$]*)['"`]/gu, /\bpath=["']([^"']+)["']/gu],
    조건: [/((?:role|permission|flag|feature|status|can[A-Z]\w*|disabled|hidden)\b[^;\n]{0,90})/gu],
    한도: [
        /\b((?:const|let|final|static)?\s*[A-Z][A-Z_]{2,}\s*[:=]\s*[\d_.]+)/gu,
        /\b((?:min|max|minLength|maxLength|limit)\w*\s*[:=]\s*[{"']?[\d_.]+)/giu,
        /([\w.()]+\s*(?:<=|>=|<|>|%)\s*[\d_.]{1,12})/gu,
    ],
};
/** 사람이 읽는 글자. 한글이 들어 있거나, 태그 사이나 이름표로 쓴 말이다. */
function wordsOf(line) {
    const found = [];
    const add = (text) => {
        for (const part of text.split(/\$\{[^}]*\}?|\{[^}]*\}|<[^>]*>/u)) {
            const clean = part.replaceAll(/\s+/gu, ' ').trim();
            if (
                /[가-힣]{2}|[A-Za-z]{3,} [A-Za-z]{2,}/u.test(clean) &&
                !/[;={}]|=>|^(?:SELECT|INSERT|UPDATE|DELETE)\b/u.test(clean)
            )
                found.push(clean);
        }
    };
    const own = line.replace(/(^|\s)(?:\/\/|\*|\/\*|#|<!--).*$/u, '$1');
    for (const [, text] of own.matchAll(/>([^<>]+)</gu)) add(text);
    for (const [, , text] of own.matchAll(/(['"`])((?:(?!\1).)+)\1/gu)) add(text);
    if (/^\s*[가-힣][^;=]*$/u.test(own)) add(own);
    return found;
}

const files = walk(root, (file) => code.test(file) && !test.test(file));
const table = { 주소: new Map(), 글자: new Map(), 한도: new Map(), 조건: new Map() };
const note = (kind, text, place) => {
    if (!table[kind].has(text)) table[kind].set(text, place);
};
for (const file of files)
    for (const [index, line] of readFileSync(file, 'utf8').split('\n').entries()) {
        const place = `${path.relative(root, file)}:${index + 1}`;
        if (line.length > 5000) continue;
        for (const [kind, list] of Object.entries(patterns))
            for (const expression of list)
                for (const [, text] of line.matchAll(expression)) note(kind, text.trim(), place);
        for (const text of wordsOf(line)) note('글자', text, place);
    }

if (flag === '--check') {
    const plain = (text) => text.replaceAll(/[\s‘’“”'"`*_|\\]/gu, '');
    const known = plain(
        walk(docs, (file) => file.endsWith('.md'))
            .map((file) => readFileSync(file, 'utf8'))
            .join('\n')
    );
    const missing = [...table.글자].filter(([text]) => !known.includes(plain(text)));
    for (const [text, place] of missing) console.log(`- ${text}  (${place})`);
    console.log(`\n글자 ${table.글자.size}개 가운데 ${missing.length}개가 문서에 없습니다.`);
    process.exitCode = missing.length > 0 ? 1 : 0;
} else {
    console.log(
        `읽은 파일 ${files.length}개\n${files.map((file) => `- ${path.relative(root, file)}`).join('\n')}`
    );
    for (const [kind, found] of Object.entries(table)) {
        console.log(`\n## ${kind} (${found.size})`);
        for (const [text, place] of found) console.log(`- ${text}  (${place})`);
    }
}
