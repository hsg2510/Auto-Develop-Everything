const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(value) {
    return String(value).replaceAll(/[&<>"']/gu, (sign) => entities[sign]);
}
export function won(value) {
    return value.toLocaleString('ko') + '원';
}
/** 누르면 바로 보내는 버튼 하나짜리 양식 */
export function button(action, label, hidden = {}) {
    const inputs = Object.entries(hidden).map(
        ([name, value]) => `<input type="hidden" name="${name}" value="${esc(value)}">`
    );
    return `<form method="post" action="${action}">${inputs.join('')}<button>${label}</button></form>`;
}
export function form(action, fields, label) {
    return `<form method="post" action="${action}">${fields.join(' ')} <button>${label}</button></form>`;
}
export function field(label, name, more = '') {
    return `<label>${label} <input name="${name}"${more ? ` ${more}` : ''}></label>`;
}
export function choice(label, name, options, chosen) {
    const items = options.map(
        ([value, text]) =>
            `<option value="${esc(value)}"${String(value) === String(chosen) ? ' selected' : ''}>${esc(text)}</option>`
    );
    return `<label>${label} <select name="${name}">${items.join('')}</select></label>`;
}
export function check(label, name, checked, value = 'on') {
    return `<label><input type="checkbox" name="${name}" value="${esc(value)}"${checked ? ' checked' : ''}> ${label}</label>`;
}
/** 줄이 없으면 표 대신 문장을 보여 준다. */
export function table(heads, rows, empty) {
    if (rows.length === 0) return `<p>${empty}</p>`;
    const head = heads.map((one) => `<th scope="col">${one}</th>`).join('');
    const body = rows
        .map((cells) => `<tr>${cells.map((one) => `<td>${one}</td>`).join('')}</tr>`)
        .join('');
    return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}
export function list(items, empty) {
    return items.length > 0
        ? `<ul>${items.map((one) => `<li>${one}</li>`).join('')}</ul>`
        : `<p>${empty}</p>`;
}
