/** 모든 화면에서 쓰는 작은 스크립트 */
export const script = `
for (const input of document.querySelectorAll('[data-count]')) {
    const shown = document.getElementById(input.dataset.count);
    const update = () => { shown.textContent = input.value.length + '/' + input.maxLength; };
    input.addEventListener('input', update);
    update();
}
for (const form of document.querySelectorAll('form[data-ask]')) {
    form.addEventListener('submit', (event) => {
        if (!confirm(form.dataset.ask)) event.preventDefault();
    });
}
`;
