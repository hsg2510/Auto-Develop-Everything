const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(value) {
    return String(value ?? '').replaceAll(/[&<>"']/gu, (sign) => entities[sign]);
}
export function won(value) {
    return `${value.toLocaleString('ko')}원`;
}
function line(cells, tag) {
    return `<tr>${cells.map((one) => `<${tag}>${one}</${tag}>`).join('')}</tr>`;
}
export function table(caption, heads, rows, empty = '없습니다.') {
    if (rows.length === 0) return `<p>${empty}</p>`;
    return `<table><caption>${caption}</caption><thead>${line(heads, 'th')}</thead>
<tbody>${rows.map((cells) => line(cells, 'td')).join('\n')}</tbody></table>`;
}
export function options(entries, chosen) {
    return entries
        .map(
            ([value, label]) =>
                `<option value="${esc(value)}"${value === chosen ? ' selected' : ''}>${esc(label)}</option>`
        )
        .join('');
}
export function select(label, name, entries, chosen, first) {
    const none = first === undefined ? '' : `<option value="">${first}</option>`;
    return `<label>${label} <select name="${name}">${none}${options(entries, chosen)}</select></label>`;
}
export function input(label, name, value = '', attributes = '') {
    return `<label>${label} <input name="${name}" value="${esc(value)}" ${attributes}></label>`;
}
export function hidden(name, value) {
    return `<input type="hidden" name="${name}" value="${esc(value)}">`;
}
/** 단추 하나로 일을 하는 폼. ask가 있으면 누를 때 한 번 더 묻는다. */
export function action(to, label, { fields = '', ask = '' } = {}) {
    const confirm = ask ? ` data-ask="${esc(ask)}"` : '';
    return `<form method="post" action="${to}"${confirm}>${fields}<button>${label}</button></form>`;
}
export function facts(pairs) {
    const lines = pairs.filter(([, value]) => value !== undefined && value !== '');
    return `<dl>${lines.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('')}</dl>`;
}
