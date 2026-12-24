import { byId } from './kit.js';

const EVERY = 20_000;
const box = byId('panels');
let current = 0;

function draw() {
    for (const [at, panel] of [...box.children].entries()) {
        panel.classList.toggle('current', at === current);
    }
}
function turn(by) {
    current = (current + by + box.children.length) % box.children.length;
    draw();
}
document.addEventListener('keydown', ({ key }) => {
    if (key === 'ArrowRight') turn(1);
    if (key === 'ArrowLeft') turn(-1);
});
setInterval(async () => {
    const response = await fetch('/board/panels').catch(() => {});
    if (!response?.ok) return;
    box.innerHTML = await response.text();
    draw();
}, EVERY);
draw();
