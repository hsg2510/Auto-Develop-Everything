import { byId, forget, remember, remembered } from './kit.js';

const filter = byId('filter');
const find = byId('find');

function show(form) {
    const chosen = new URLSearchParams([...new FormData(form)].filter(([, value]) => value));
    const search = chosen.size > 0 ? `?${chosen}` : '';
    remember('tools', search);
    location.assign(`/tools${search}`);
}
const last = remembered('tools', '');
if (location.search === '' && last) location.replace(`/tools${last}`);
filter.addEventListener('change', () => show(filter));
byId('filter-clear').addEventListener('click', () => forget('tools'));

find.addEventListener('input', () => {
    const wanted = find.value.trim();
    let count = 0;
    for (const row of document.querySelectorAll('tbody tr')) {
        row.hidden = !row.cells[0].textContent.includes(wanted);
        if (!row.hidden) count += 1;
    }
    byId('shown').textContent = `${count}개`;
});
document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && document.activeElement === find) {
        find.value = '';
        find.dispatchEvent(new Event('input'));
    }
    if (event.key !== '/' || event.target.matches('input, select')) return;
    event.preventDefault();
    find.focus();
});
