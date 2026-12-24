function laserPage() {
    return {
        title: '레이저 절단',
        scripts: ['laser'],
        body: `<h1>레이저 절단</h1><form id="laser">
<label>재질 <select name="material"><option value="">고르세요</option><option value="wood">나무</option><option value="acrylic">아크릴</option></select></label>
<label>시간(분) <input name="minutes" inputmode="numeric" autocomplete="off"></label>
<p id="laser-price" aria-live="polite">재질과 1–60분을 적으면 값이 보입니다.</p></form>
<p>자를 도안은 카운터로 가져오세요.</p>`,
    };
}
export function laserRoutes({ flags }) {
    return [['GET', '/laser', ({ go }) => (flags.laser ? laserPage() : go('/'))]];
}
