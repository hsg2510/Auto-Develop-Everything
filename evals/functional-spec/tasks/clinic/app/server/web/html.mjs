const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(value) {
    return String(value).replaceAll(/[&<>"']/gu, (sign) => entities[sign]);
}
export function won(value) {
    return `${value.toLocaleString('ko')}원`;
}
export function hidden(values) {
    return Object.entries(values)
        .map(([name, value]) => `<input type="hidden" name="${name}" value="${esc(value)}">`)
        .join('');
}
/** `options`는 [값, 보이는 글자]의 목록이다. */
export function select(label, name, options, chosen) {
    const list = options.map(([value, text]) => {
        const mark = String(value) === String(chosen) ? ' selected' : '';
        return `<option value="${esc(value)}"${mark}>${esc(text)}</option>`;
    });
    return `<p><label>${label} <select name="${name}">${list.join('')}</select></label></p>`;
}
export function input(label, name, value = '', more = '') {
    return `<p><label>${label} <input name="${name}" value="${esc(value)}" ${more}></label></p>`;
}
export function textarea(label, name, value = '', more = '') {
    return `<p><label>${label} <textarea name="${name}" ${more}>${esc(value)}</textarea></label></p>`;
}
export function radios(legend, name, options, chosen) {
    const list = options.map(([value, text]) => {
        const mark = String(value) === String(chosen) ? ' checked' : '';
        return `<li><label><input type="radio" name="${name}" value="${esc(value)}"${mark}> ${esc(text)}</label></li>`;
    });
    return `<fieldset><legend>${legend}</legend><ul>${list.join('')}</ul></fieldset>`;
}
/** 단추 하나짜리 양식. */
export function button(action, label, values = {}) {
    return `<form method="post" action="${action}">${hidden(values)}<button>${label}</button></form>`;
}
export function link(href, text) {
    return `<a href="${href}">${esc(text)}</a>`;
}
/** 칸의 내용은 이미 HTML이다. */
export function table(caption, heads, rows, empty) {
    if (rows.length === 0) return `<p>${empty}</p>`;
    const head = heads.map((text) => `<th scope="col">${text}</th>`).join('');
    const body = rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`);
    return `<table><caption>${caption}</caption><thead><tr>${head}</tr></thead><tbody>${body.join('')}</tbody></table>`;
}
export function list(items, empty) {
    return items.length === 0
        ? `<p>${empty}</p>`
        : `<ul>${items.map((one) => `<li>${one}</li>`).join('')}</ul>`;
}
export function facts(pairs) {
    const rows = pairs.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`);
    return `<dl>${rows.join('')}</dl>`;
}
