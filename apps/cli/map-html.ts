import type { Spec, TestCase } from '@ade/contracts';

function text(value: string): string {
    return value
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');
}
function link(file: string, label = file): string {
    const parts = file.split('/');
    if (parts.includes('..') || file.startsWith('/') || file.includes('\\')) return text(label);
    const url = parts.map((part) => encodeURIComponent(part)).join('/');
    return '<a href="../' + url + '">' + text(label) + '</a>';
}
function feature(spec: Spec, tests: readonly TestCase[], summary: string): string {
    const rows = spec.criteria.map((c) => {
        const evidence = tests
            .filter((t) => t.level === c.check && t.ids.includes(c.id))
            .map((t) => link(t.file, t.file + ':' + String(t.line)));
        return (
            '<li><b>' +
            text(c.id) +
            '</b> ' +
            text(c.title) +
            '<small>' +
            text(c.check) +
            ' · ' +
            (c.check === 'qa' ? 'QA 확인 완료' : evidence.join(', ')) +
            '</small></li>'
        );
    });
    return (
        '<article id="' +
        text(spec.id) +
        '"><header>' +
        link(spec.file, spec.id) +
        '</header><h2>' +
        text(spec.title) +
        '</h2>' +
        (summary ? '<p>AI · ' + text(summary) + '</p>' : '') +
        '<p>' +
        spec.code.map((file) => link(file)).join(' · ') +
        '</p><details open><summary>인수 조건 ' +
        String(rows.length) +
        '</summary><ul>' +
        rows.join('') +
        '</ul></details></article>'
    );
}
export function renderMap(
    specs: readonly Spec[],
    tests: readonly TestCase[],
    summaries: ReadonlyMap<string, string>
): string {
    const nav = specs
        .map((s) => '<a href="#' + text(s.id) + '">' + text(s.title) + '</a>')
        .join('');
    return `<html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'">
<title>ADE · 코드 지도</title><style>
body{background:#f4f6fa;color:#172942;font:16px/1.6 system-ui;max-width:960px;margin:4vw auto;padding:1rem;overflow-wrap:anywhere}
nav{display:flex;gap:12px;flex-wrap:wrap}a{color:#006767;text-underline-offset:3px}
article{background:white;padding:clamp(16px,3vw,32px);margin:24px 0;border:1px solid #dde4ec;border-radius:16px}
article:target{outline:2px solid teal}h2{margin:.3em 0}header,b,small{font:14px/1.6 monospace;color:#4b6379}
li{padding:8px 0}small{display:block}summary{cursor:pointer;font-weight:600}ul{padding-left:1.3em}</style>
<main><header>ADE / DEVELOPMENT</header><h1>코드 지도</h1><p>준비된 기능 ${String(specs.length)}개 · 테스트 링크는 제목에 적힌 ID 기준이며 실행 결과는 별도로 확인하세요.</p>
<nav>${nav}</nav>${specs.map((s) => feature(s, tests, summaries.get(s.id) ?? '')).join('')}</main></html>`;
}
