export function byId(id) {
    return document.querySelector(`#${id}`);
}
/** 화면을 바꾸지 않고 서버에 보낸다. 거부되면 까닭을 담아 던진다. */
export async function post(url, body) {
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    });
    const answer = await response.json();
    if (!response.ok) throw new Error(answer.error);
    return answer;
}
export function remembered(key, usual) {
    try {
        return JSON.parse(localStorage.getItem(`workshop.${key}`)) ?? usual;
    } catch {
        return usual;
    }
}
export function remember(key, value) {
    localStorage.setItem(`workshop.${key}`, JSON.stringify(value));
}
export function forget(key) {
    localStorage.removeItem(`workshop.${key}`);
}
function snapshot(form) {
    return JSON.stringify([...new FormData(form)]);
}
/** 처음과 달라진 채로 화면을 떠나면 브라우저가 묻게 한다. */
export function guard(form, changed = () => {}) {
    const first = snapshot(form);
    let sending = false;
    const dirty = () => snapshot(form) !== first;
    form.addEventListener('input', () => changed(dirty()));
    form.addEventListener('submit', () => {
        sending = true;
    });
    window.addEventListener('beforeunload', (event) => {
        if (dirty() && !sending) event.preventDefault();
    });
}
export function won(value) {
    return `${value.toLocaleString('ko')}원`;
}
