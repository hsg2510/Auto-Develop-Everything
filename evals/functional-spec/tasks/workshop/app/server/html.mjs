const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function esc(value) {
    return String(value).replaceAll(/[&<>"']/gu, (sign) => entities[sign]);
}
export function won(value) {
    return value.toLocaleString('ko') + '원';
}
/** 누르면 주소로 보내는 버튼 하나. */
export function button(action, label, hidden = {}) {
    const inputs = Object.entries(hidden).map(
        ([name, value]) => `<input type="hidden" name="${name}" value="${esc(value)}">`
    );
    return `<form method="post" action="${action}" class="inline">${inputs.join('')}<button>${label}</button></form>`;
}
/** 브라우저 모듈이 읽을 값을 화면에 싣는다. */
export function embed(id, value) {
    const text = JSON.stringify(value).replaceAll('<', String.raw`\u003c`);
    return `<script type="application/json" id="${id}">${text}</script>`;
}
export function script(name) {
    return `<script type="module" src="/public/${name}.js"></script>`;
}
export function options(entries, chosen) {
    return entries
        .map(
            ([value, label]) =>
                `<option value="${value}"${value === chosen ? ' selected' : ''}>${label}</option>`
        )
        .join('');
}
export function table(caption, heads, rows, empty) {
    if (rows.length === 0) return `<p>${empty}</p>`;
    return `<table><caption>${caption}</caption><thead><tr>${heads
        .map((head) => `<th scope="col">${head}</th>`)
        .join('')}</tr></thead><tbody>${rows
        .map((cells) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`)
        .join('')}</tbody></table>`;
}
