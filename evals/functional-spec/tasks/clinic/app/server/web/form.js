// 문진표를 쓰다가 다른 화면에 다녀와도 쓰던 글이 남게 한다. 탭을 닫으면 사라진다.
const form = document.querySelector('form[data-draft]');
const key = `draft:${form.dataset.draft}`;
const detail = form.querySelector('[data-detail]');

function showDetail() {
    const chosen = form.querySelector('[name=allergy]:checked')?.value;
    detail.hidden = chosen !== 'yes';
}
const saved = JSON.parse(sessionStorage.getItem(key) ?? '{}');
for (const [name, value] of Object.entries(saved)) {
    const field = form.elements[name];
    if (field) field.value = value;
}
showDetail();
form.addEventListener('input', () => {
    showDetail();
    sessionStorage.setItem(key, JSON.stringify(Object.fromEntries(new FormData(form))));
});
form.addEventListener('submit', () => sessionStorage.removeItem(key));
