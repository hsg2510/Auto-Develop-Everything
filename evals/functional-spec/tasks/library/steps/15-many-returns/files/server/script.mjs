/** 모든 화면에서 쓰는 작은 스크립트 */
export const script = `
for (const input of document.querySelectorAll('[data-count]')) {
    const shown = document.getElementById(input.dataset.count);
    const update = () => { shown.textContent = input.value.length + '/' + input.maxLength; };
    input.addEventListener('input', update);
    update();
}
for (const all of document.querySelectorAll('[data-all]')) {
    const boxes = [...document.getElementsByName(all.dataset.all)];
    const shown = document.querySelector('[data-chosen="' + all.dataset.all + '"]');
    const update = () => { shown.textContent = boxes.filter((box) => box.checked).length + '권 고름'; };
    all.addEventListener('change', () => { for (const box of boxes) box.checked = all.checked; update(); });
    for (const box of boxes) box.addEventListener('change', update);
    update();
}
for (const form of document.querySelectorAll('form[data-ask]')) {
    form.addEventListener('submit', (event) => {
        if (!confirm(form.dataset.ask)) event.preventDefault();
    });
}
`;
