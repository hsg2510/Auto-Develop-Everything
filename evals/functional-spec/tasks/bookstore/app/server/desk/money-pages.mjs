import { dateLabel, monthLabel } from '../core/calendar.mjs';
import { FEES } from '../core/settings.mjs';
import { dots, esc, field, list, select, table, won } from '../web/html.mjs';

function monthForm(shop, month) {
    const months = shop.ledger.months().map((one) => [one, monthLabel(one)]);
    return `<form>${select('달', 'month', months, month)}<button>보기</button></form>`;
}

export function salesPage(shop, month) {
    const days = shop.ledger.days(month);
    const rows = days.map(({ date, orders, received, paidBack }) => [
        dateLabel(date),
        `${orders}건`,
        won(received),
        won(paidBack),
        won(received - paidBack),
    ]);
    const total = days.reduce((sum, { received, paidBack }) => sum + received - paidBack, 0);
    const heads = ['날짜', '주문', '받은 돈', '돌려준 돈', '남은 돈'];
    return `<h1>매출</h1>${monthForm(shop, month)}${rows.length > 0 ? table(monthLabel(month), heads, rows) : '<p>이 달에는 받은 돈이 없습니다.</p>'}<p>한 달 합계 ${won(total)}</p><p>환불은 주문한 날이 아니라 돌려준 날에 적습니다.</p><p><a href="/desk/sales.csv?month=${month}">CSV로 내려받기</a></p>`;
}
export function salesCsv(shop, month) {
    const rows = shop.ledger
        .days(month)
        .toReversed()
        .map(({ date, orders, received, paidBack }) =>
            [date, orders, received, paidBack, received - paidBack].join(',')
        );
    const csv = `\uFEFF${['날짜,주문,받은 돈,돌려준 돈,남은 돈', ...rows].join('\r\n')}\r\n`;
    return { csv, name: `sales-${month}.csv` };
}

export function settlementPage(shop, month) {
    const isOpen = month === shop.calendar.today.slice(0, 7);
    const rows = shop.ledger
        .settlement(month)
        .map(({ publisher, rate, count, amount, fee, pay }) => [
            esc(publisher),
            `${count}권`,
            won(amount),
            `${rate}%`,
            won(fee),
            won(pay),
        ]);
    const heads = ['출판사', '확정한 권수', '책값', '수수료율', '수수료', '보낼 돈'];
    return `<h1>출판사 정산</h1>${monthForm(shop, month)}<p>${isOpen ? '아직 쌓이는 중인 달입니다.' : '정산이 끝난 달입니다.'}</p>${table(monthLabel(month), heads, rows)}<p>구매를 확정한 책만 셉니다.</p>`;
}

export function settingsPage(shop) {
    const { values, changes } = shop.settings;
    const fields = Object.entries(FEES).map(([name, { label }]) =>
        field(label, name, values[name])
    );
    const history = changes.map(
        ({ date, by, label, from, to }) =>
            `${dateLabel(date)} · ${by} · ${label} ${won(from)}에서 ${won(to)}으로`
    );
    return `<h1>배송비 설정</h1><form method="post" action="/desk/settings">${fields.join('')}<button>저장하기</button></form><h2>바꾼 이력</h2>${history.length > 0 ? list(history) : '<p>바꾼 적이 없습니다.</p>'}`;
}

export function closingPage(shop) {
    const { calendar, closing, delivery, orders } = shop;
    const parcels = orders.all.flatMap((order) => delivery.parcels(order));
    const ready = parcels.filter(({ state }) => state === 'ready').length;
    const returns = orders.all.filter(({ request }) => request).length;
    const log = closing.log.map(
        (one) =>
            `${dateLabel(one.today)} 시작 · 출간한 꾸러미 ${one.released}개 · 기간이 지난 선물 ${one.expiredGifts}건 · 저절로 확정한 주문 ${one.confirmed}건 · 사라진 포인트 ${dots(one.expiredPoints)} · 등급이 내려간 손님 ${one.lowered}명`
    );
    return `<h1>영업일 마감</h1><p>오늘은 ${dateLabel(calendar.today)}입니다.</p><p>보내지 않은 꾸러미 ${ready}개 · 받지 않은 반품 ${returns}건</p><form method="post" action="/desk/closing">${field('마감할 날 수', 'days', 1, 'type="number" min="1" max="7"')}<p><label><input type="checkbox" name="checked" required> 오늘 할 일을 확인했습니다</label></p><button>마감하기</button></form><p>쉬는 날이 이어지면 7일까지 한꺼번에 마감할 수 있습니다.</p>${log.length > 0 ? `<h2>마감 기록</h2>${list(log)}` : ''}`;
}
