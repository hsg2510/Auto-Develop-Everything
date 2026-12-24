import { byId, post } from './kit.js';

const form = byId('bench-form');
const cells = JSON.parse(byId('cells').textContent);
const names = ['date', 'bench', 'slot'];
const { helper } = form.elements;
const button = form.querySelector('button');

function chosen() {
    return Object.fromEntries(names.map((name) => [name, form.elements[name].value]));
}
function keyOf({ date, bench, slot }) {
    return `${date}/${bench}/${slot}`;
}
function sentence({ left, closed }) {
    if (closed) return closed;
    return left > 0 ? `남은 자리 ${left}곳` : '남은 자리가 없습니다';
}
function draw() {
    const cell = cells[keyOf(chosen())];
    const usable = cell && !cell.closed && cell.left > 0;
    byId('seats').textContent = cell
        ? sentence(cell)
        : '날짜와 작업대와 시간대를 고르면 남은 자리가 보입니다.';
    byId('helper').hidden = !usable || cell.helper === 'none';
    byId('helper-busy').hidden = cell?.helper !== 'busy';
    helper.disabled = cell?.helper !== 'free';
    if (helper.disabled) helper.checked = false;
    button.disabled = !usable;
}
/** 고른 값을 주소에 남겨 다시 열어도 그대로 둔다. */
function writeAddress() {
    const query = new URLSearchParams(Object.entries(chosen()).filter(([, value]) => value));
    history.replaceState(null, '', query.size > 0 ? `?${query}` : location.pathname);
}
const query = new URLSearchParams(location.search);
for (const name of names) {
    const { options } = form.elements[name];
    const wanted = [...options].find((one) => one.value === query.get(name) && !one.disabled);
    if (wanted) wanted.selected = true;
}
draw();
form.addEventListener('change', (event) => {
    if (event.target !== helper) byId('answer').textContent = '';
    writeAddress();
    draw();
});
form.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
        const { message, cell } = await post('/benches', { ...chosen(), helper: helper.checked });
        cells[keyOf(chosen())] = cell;
        byId('answer').textContent = message;
        draw();
    } catch (error) {
        byId('answer').textContent = error.message;
    }
});
