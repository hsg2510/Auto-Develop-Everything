import { byId } from './kit.js';

const form = byId('returns');
const all = byId('all');
const receive = byId('receive');
const tools = [...form.querySelectorAll('[name=tool]')];

function draw() {
    const chosen = tools.filter((one) => one.checked);
    for (const tool of tools) {
        const damaged = form.querySelector(`[name=damaged][value="${tool.value}"]`);
        damaged.disabled = !tool.checked;
        if (damaged.disabled) damaged.checked = false;
    }
    receive.textContent = `고른 ${chosen.length}건 받기`;
    receive.disabled = chosen.length === 0;
    all.checked = chosen.length === tools.length;
}
all?.addEventListener('change', () => {
    for (const tool of tools) tool.checked = all.checked;
});
if (receive) form.addEventListener('change', draw);
