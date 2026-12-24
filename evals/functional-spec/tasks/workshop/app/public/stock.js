import { byId, post } from './kit.js';

for (const button of document.querySelectorAll('[data-step]')) {
    button.addEventListener('click', async () => {
        const { id, step } = button.dataset;
        try {
            const { count } = await post(`/staff/stock/${id}/step`, { change: Number(step) });
            byId(`count-${id}`).textContent = String(count);
            document.querySelector(`[data-step="-1"][data-id="${id}"]`).disabled = count === 0;
        } catch (error) {
            byId('answer').textContent = error.message;
        }
    });
}
for (const form of document.querySelectorAll('[data-ask]')) {
    form.addEventListener('submit', (event) => {
        if (!confirm(form.dataset.ask)) event.preventDefault();
    });
}
