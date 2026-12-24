import { canBePicked, canBeUrgent, repairFee } from './fees.js';
import { byId, forget, post, remember, remembered, won } from './kit.js';

const LAST = 3;
const KEY = 'repair-draft';
const form = byId('repair');
const fields = form.elements;
let step = 1;

function values() {
    const { kind, name, power, blade, size, pickup, address, trouble, parts, urgent } = fields;
    return {
        kind: kind.value,
        name: name.value,
        power: power.value,
        blade: blade.checked,
        size: size.value.trim(),
        pickup: pickup.checked,
        address: address.value,
        trouble: trouble.value,
        parts: parts.checked,
        urgent: urgent.checked,
    };
}
function detailReady({ kind, power, size, pickup, address }) {
    if (kind === 'electric') return power !== '';
    if (kind === 'hand') return true;
    const number = Number(size);
    const measured = Number.isInteger(number) && number >= 1 && number <= 300;
    return measured && (!pickup || address.trim() !== '');
}
function ready(answers) {
    if (step === 1) return answers.name.trim() !== '' && answers.kind !== '';
    if (step === 2) return detailReady(answers);
    return answers.trouble.trim() !== '';
}
function drawDetail() {
    const { kind } = values();
    for (const part of form.querySelectorAll('[data-kind]'))
        part.hidden = part.dataset.kind !== kind;
    byId('pickup').hidden = !canBePicked(values());
    if (byId('pickup').hidden) fields.pickup.checked = false;
    byId('address').hidden = !fields.pickup.checked;
    byId('urgent').hidden = !canBeUrgent(values());
    if (byId('urgent').hidden) fields.urgent.checked = false;
}
function draw() {
    drawDetail();
    const now = values();
    for (const part of form.querySelectorAll('[data-step]')) {
        part.hidden = Number(part.dataset.step) !== step;
    }
    byId('step-label').textContent = `${step} / ${LAST} 단계`;
    byId('room').textContent = `${200 - now.trouble.length}자 남음`;
    byId('fee').textContent = `예상 비용 ${won(repairFee(now))}`;
    byId('back').hidden = step === 1;
    byId('next').hidden = step === LAST;
    byId('next').disabled = !ready(now);
    byId('send').hidden = step !== LAST;
    byId('send').disabled = !ready(now);
}
/** 쓰던 것을 남긴다. 주소는 함께 쓰는 기기에 남기지 않는다. */
function save() {
    remember(KEY, { ...values(), address: '', step });
}
function move(by) {
    step += by;
    draw();
    save();
}
/** 종류를 바꾸면 종류마다 다른 둘째 단계의 답을 비운다. */
function clearDetail() {
    fields.power.value = '';
    fields.blade.checked = false;
    fields.size.value = '';
    fields.pickup.checked = false;
    fields.address.value = '';
}
function restore(draft) {
    for (const [name, value] of Object.entries(draft)) {
        if (name === 'step') step = value;
        else if (typeof value === 'boolean') fields[name].checked = value;
        else fields[name].value = value;
    }
    if (draft.pickup) step = Math.min(step, 2);
}

const draft = remembered(KEY);
byId('draft').hidden = !draft;
form.hidden = Boolean(draft);
byId('draft-load').addEventListener('click', () => {
    restore(draft);
    byId('draft').hidden = true;
    form.hidden = false;
    draw();
});
byId('draft-drop').addEventListener('click', () => {
    forget(KEY);
    byId('draft').hidden = true;
    form.hidden = false;
});
form.addEventListener('input', (event) => {
    if (event.target.name === 'kind') clearDetail();
    draw();
    save();
});
byId('next').addEventListener('click', () => move(1));
byId('back').addEventListener('click', () => move(-1));
form.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.target.matches('textarea, button')) return;
    event.preventDefault();
    if (step < LAST && ready(values())) move(1);
});
form.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
        const { to } = await post('/repairs', values());
        forget(KEY);
        location.assign(to);
    } catch (error) {
        byId('answer').textContent = error.message;
    }
});
draw();
