import { byId, won } from './kit.js';

const RATES = { wood: 800, acrylic: 1200 };
const form = byId('laser');

form.addEventListener('input', () => {
    const rate = RATES[form.elements.material.value];
    const minutes = Number(form.elements.minutes.value);
    const fine = rate && Number.isInteger(minutes) && minutes >= 1 && minutes <= 60;
    byId('laser-price').textContent = fine
        ? `견적 ${won(rate * minutes)}`
        : '재질과 1–60분을 적으면 값이 보입니다.';
});
form.addEventListener('submit', (event) => event.preventDefault());
