import { daysBetween, isDate, today } from '../clock.mjs';
import { Refusal } from '../web/refusal.mjs';
import { ALLOWANCE, CATEGORIES } from './kinds.mjs';

const MIN = 1000;
const MAX = 10_000_000;

function check(ok, message) {
    if (!ok) throw new Refusal(message);
}
function trimmed(value) {
    return (value ?? '').trim();
}
/** "1,200,000원"처럼 적어도 받는다. */
export function parseAmount(value) {
    const digits = trimmed(value).replaceAll(',', '').replace(/원$/u, '');
    return /^\d+$/u.test(digits) ? Number(digits) : Number.NaN;
}
function amountIn(value, name, least) {
    const amount = parseAmount(value);
    check(
        amount >= least && amount <= MAX,
        `${name}: ${least.toLocaleString('ko')}원에서 10,000,000원까지 씁니다.`
    );
    check(amount % 10 === 0, `${name}: 10원 단위로 적으세요.`);
    return amount;
}
function spending(form) {
    const vendor = trimmed(form.vendor);
    check(vendor.length >= 2 && vendor.length <= 30, '거래처는 2자에서 30자까지 씁니다.');
    check(isDate(form.usedOn), '쓴 날을 적으세요.');
    check(form.usedOn <= today, '쓴 날은 오늘까지 고를 수 있습니다.');
    return { vendor, usedOn: form.usedOn, amount: amountIn(form.amount, '금액', MIN) };
}
const readers = {
    expense(form, memo) {
        const fields = spending(form);
        check(CATEGORIES.includes(form.category), '분류를 고르세요.');
        check(
            form.category !== '접대비' || memo.length >= 10,
            '접대비는 누구를 만났는지 설명에 10자 이상 적으세요.'
        );
        return { ...fields, category: form.category, receipt: trimmed(form.receipt).slice(0, 20) };
    },
    trip(form) {
        const { startOn, endOn, place } = form;
        check(Object.hasOwn(ALLOWANCE, place ?? ''), '국내와 해외 가운데 고르세요.');
        check(isDate(startOn) && isDate(endOn), '떠나는 날과 돌아오는 날을 적으세요.');
        check(startOn <= endOn, '돌아오는 날이 떠나는 날보다 빠릅니다.');
        const days = daysBetween(startOn, endOn) + 1;
        check(days <= 30, '출장은 30일까지 신청합니다.');
        const base = amountIn(form.base, '교통비와 숙박비', 0);
        return { startOn, endOn, place, base, days, amount: base + days * ALLOWANCE[place] };
    },
    card(form) {
        const fields = spending(form);
        const cardNo = trimmed(form.cardNo);
        check(/^\d{4}$/u.test(cardNo), '카드 번호 뒤 네 자리를 적으세요.');
        return { ...fields, cardNo };
    },
};
/** 신청서에 적은 것을 확인해 저장할 값으로 바꾼다. */
export function readForm(kind, form) {
    const title = trimmed(form.title);
    const memo = trimmed(form.memo);
    check(title.length >= 2 && title.length <= 40, '제목은 2자에서 40자까지 씁니다.');
    check(memo.length <= 200, '설명은 200자까지 씁니다.');
    return {
        title,
        memo,
        ...readers[kind](form, memo),
        overReason: trimmed(form.overReason).slice(0, 100),
        urgent: form.urgent === 'on',
    };
}
/** 반려처럼 까닭이 꼭 있어야 하는 일의 이유. */
export function readReason(value, name) {
    const reason = trimmed(value);
    check(reason.length >= 5, `${name} 이유를 5자 이상 적으세요.`);
    return reason;
}
