import { byId } from './kit.js';

const form = byId('borrow');
form?.addEventListener('change', () => {
    const chosen = form.querySelector('[name=days]:checked');
    byId('due').textContent = chosen ? `돌려줄 날: ${chosen.dataset.due}` : '';
    form.querySelector('button').disabled = !chosen || !form.elements.read.checked;
});
