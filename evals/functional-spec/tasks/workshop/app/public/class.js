import { byId, post } from './kit.js';

const join = byId('join');
join?.addEventListener('click', async () => {
    try {
        const { message } = await post(join.dataset.url, {});
        byId('answer').textContent = message;
        join.remove();
    } catch (error) {
        byId('answer').textContent = error.message;
    }
});
