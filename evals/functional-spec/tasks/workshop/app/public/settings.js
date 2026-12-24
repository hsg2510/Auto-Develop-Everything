import { byId, guard, remember, remembered } from './kit.js';

const form = byId('settings');
const large = byId('large');
const sample = byId('sample');

guard(form, (dirty) => {
    byId('unsaved').hidden = !dirty;
});
form.elements.news.addEventListener('change', (event) => {
    byId('sample-open').disabled = !event.target.checked;
});
byId('sample-open').addEventListener('click', () => sample.showModal());
byId('sample-close').addEventListener('click', () => sample.close());

large.checked = remembered('large', false);
large.addEventListener('change', () => {
    remember('large', large.checked);
    document.documentElement.classList.toggle('large', large.checked);
});
