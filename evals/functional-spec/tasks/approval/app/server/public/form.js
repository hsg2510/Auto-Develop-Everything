// 되돌리기 어려운 단추는 한 번 더 묻는다.
for (const form of document.querySelectorAll('form[data-ask]'))
    form.addEventListener('submit', (event) => {
        if (!confirm(form.dataset.ask)) event.preventDefault();
    });

// 출장은 일비를 더한 합계를 미리 보여 준다.
const trip = document.querySelector('form[data-trip]');
if (trip) {
    const total = trip.querySelector('output');
    const show = () => {
        const { base, startOn, endOn, place } = trip.elements;
        const days = (Date.parse(endOn.value) - Date.parse(startOn.value)) / 86_400_000 + 1;
        const cost = Number(base.value.replaceAll(',', ''));
        const daily = Number(trip.dataset[place.value]);
        total.textContent =
            days > 0 && daily && !Number.isNaN(cost)
                ? `${days}일 일비를 더해 ${(cost + days * daily).toLocaleString('ko')}원`
                : '날짜와 비용을 적으면 보입니다';
    };
    trip.addEventListener('input', show);
    show();
}

// 접대비를 고르면 설명에 적을 것을 알려 준다.
const category = document.querySelector('select[name=category]');
if (category) {
    const help = document.querySelector('#memo-help');
    const show = () => {
        help.hidden = category.value !== '접대비';
    };
    category.addEventListener('change', show);
    show();
}
