import { byId, forget, post, remember, remembered, won } from './kit.js';
import {
    beamPrice,
    boardPrice,
    COUNT,
    edgeAllowed,
    LENGTH,
    WIDTH,
    within,
    WOODS,
} from './prices.js';

const KEEP = 3;
const board = byId('board');
const beam = byId('beam');

function boardForm() {
    const { wood, width, thickness, count, edge, letters } = board.elements;
    return {
        wood: wood.value,
        width: width.value.trim(),
        thickness: thickness.value,
        count: count.value.trim(),
        edge: edge.checked,
        letters: letters?.checked ?? false,
    };
}
function boardTrouble({ wood, width, count }) {
    if (!wood) return '나무를 고르세요.';
    if (!within(width, WIDTH)) return `너비는 ${WIDTH.min}–${WIDTH.max}cm로 적어 주세요.`;
    if (!within(count, COUNT)) return `장수는 ${COUNT.min}–${COUNT.max}장으로 적어 주세요.`;
    return '';
}
function drawBoard() {
    const { edge } = board.elements;
    edge.disabled = !edgeAllowed(boardForm());
    if (edge.disabled) edge.checked = false;
    const form = boardForm();
    const trouble = boardTrouble(form);
    byId('board-price').textContent = trouble || `견적 ${won(boardPrice(form))}`;
    byId('keep-board').disabled = Boolean(trouble);
    byId('order').disabled = Boolean(trouble);
}
function beamForm() {
    return { length: beam.elements.long.value.trim(), dried: beam.elements.dried.checked };
}
function drawBeam() {
    const form = beamForm();
    const fine = within(form.length, LENGTH);
    byId('beam-price').textContent = fine
        ? `견적 ${won(beamPrice(form))}`
        : `길이는 ${LENGTH.min}–${LENGTH.max}cm로 적어 주세요.`;
    byId('keep-beam').disabled = !fine;
}
function drawKept() {
    const kept = remembered('quotes', []);
    byId('kept').replaceChildren(
        ...kept.map((text) => Object.assign(document.createElement('li'), { textContent: text }))
    );
    byId('kept-clear').hidden = kept.length === 0;
}
function keep(text) {
    remember('quotes', [text, ...remembered('quotes', [])].slice(0, KEEP));
    drawKept();
}
const tabs = [
    { tab: byId('tab-board'), panel: board },
    { tab: byId('tab-beam'), panel: beam },
];
function open(chosen) {
    for (const { tab, panel } of tabs) {
        const on = tab === chosen;
        tab.setAttribute('aria-selected', String(on));
        tab.tabIndex = on ? 0 : -1;
        panel.hidden = !on;
    }
}
for (const [at, { tab }] of tabs.entries()) {
    tab.addEventListener('click', () => open(tab));
    tab.addEventListener('keydown', (event) => {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        const other = tabs[1 - at].tab;
        open(other);
        other.focus();
    });
}
if (location.hash === '#beam') open(byId('tab-beam'));

board.addEventListener('input', drawBoard);
beam.addEventListener('input', drawBeam);
beam.addEventListener('submit', (event) => event.preventDefault());
byId('keep-board').addEventListener('click', () => {
    const form = boardForm();
    const edge = form.edge ? ' 모서리 가공' : '';
    keep(
        `${WOODS[form.wood].name} ${form.width}cm ${form.thickness}mm ${form.count}장${edge} · ${won(boardPrice(form))}`
    );
});
byId('keep-beam').addEventListener('click', () => {
    const form = beamForm();
    keep(`각재 ${form.length}cm${form.dried ? ' 말린 나무' : ''} · ${won(beamPrice(form))}`);
});
byId('kept-clear').addEventListener('click', () => {
    forget('quotes');
    drawKept();
});
board.addEventListener('submit', async (event) => {
    event.preventDefault();
    const { message } = await post('/orders', boardForm()).catch((error) => error);
    byId('answer').textContent = message;
});
drawBoard();
drawBeam();
drawKept();
