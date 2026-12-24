// 명세를 쓰는 agent에게 보여 주지 않는다.
const bundle = 'server/pricing/bundle.mjs';
const coupons = 'server/pricing/coupons.mjs';
const shipping = 'server/pricing/shipping.mjs';
const quote = 'server/pricing/quote.mjs';
const orders = 'server/orders/orders.mjs';
const refund = 'server/orders/refund.mjs';
const delivery = 'server/orders/delivery.mjs';
const cart = 'server/orders/cart.mjs';
const catalog = 'server/catalog/catalog.mjs';
const reviews = 'server/catalog/reviews.mjs';
const points = 'server/members/points.mjs';
const grade = 'server/members/grade.mjs';
const alerts = 'server/members/alerts.mjs';
const ledger = 'server/desk/ledger.mjs';

export default {
    skill: '금액을 셈하는 순서와 경계, 한 기능이 다른 기능의 화면에 주는 영향을 적는가',
    facts: [
        // 누구나 적을 핵심
        '일반 책은 한 책에 다섯 권까지, 그리고 남은 수량까지만 장바구니에 담을 수 있다. 둘 다 넘으면 다섯 권 제한을 먼저 알린다.',
        '손님은 책을 보내기 전(배송 준비, 출간 대기, 선물 수락 대기)에만 주문을 취소할 수 있다. ‘배송 중’부터는 취소할 수 없다.',
        '포인트는 1,000점부터 100점 단위로 쓰고, 묶음 할인과 쿠폰을 뺀 책값의 절반까지 쓴다.',
        '기본 배송비는 3,000원이고 무료 배송 기준은 새싹 30,000원, 단골 20,000원이며 으뜸은 언제나 무료이다.',
        '적립률은 새싹 1%, 단골 3%, 으뜸 5%이고 셈한 포인트의 10점 아래는 버린다.',
        '후기는 구매를 확정한 책에 한 번만 별점과 10자 이상의 글로 쓴다. 100점을 받고 50자 이상이면 300점을 받는다.',
        '재고가 3권 이하이면 ‘N권 남음’, 0권이면 ‘품절’이 보이고 품절이면 담기 버튼이 없다.',
        '첫 주문 10% 쿠폰(WELCOME10)은 할인할 수 있는 책이 10,000원 이상일 때 쓰고 최대 5,000원을 깎는다.',
        '같은 시리즈의 서로 다른 책을 세 종류 이상 담으면 그 시리즈 책마다 10%를 깎는다. 같은 책만 세 권 담으면 깎지 않는다.',
        '포인트는 주문하거나 도착했을 때가 아니라 구매를 확정했을 때 쌓인다.',
        // 흩어진 조건
        '첫 주문 쿠폰은 앞선 주문이 있으면 쓸 수 없지만, 앞선 주문이 모두 취소된 주문이면 다시 쓸 수 있다.',
        '묶음 할인을 받은 책은 쿠폰의 최소 금액과 할인액을 셈할 때 빠진다.',
        '‘할인 제외’ 책과 예약 판매 책은 쿠폰의 최소 금액과 할인액을 셈할 때 빠진다.',
        '그림책 15% 쿠폰(KIDS15)은 그림책이 15,000원 이상일 때 그림책 값에서만 최대 4,000원을 깎는다.',
        '주문 쿠폰 한 장과 배송비 쿠폰 한 장을 함께 쓸 수 있다. 기본 배송비가 이미 무료이면 배송비 쿠폰을 거부한다.',
        '배송비 쿠폰은 기본 배송비만 없애고 제주·섬 추가 배송비는 그대로 받는다.',
        '무료 배송은 묶음 할인과 쿠폰을 뺀 뒤, 포인트를 빼기 전의 책값으로 판단한다.',
        '예약 책은 취소하지 않은 지난 주문까지 합쳐 한 사람이 두 권까지만 살 수 있다.',
        '예약 책과 바로 보낼 책을 나눠 받으면 꾸러미가 하나 늘 때마다 2,500원을 더 받고, 제주·섬 추가 배송비 3,000원도 꾸러미마다 받는다.',
        '별점 평균은 보이는 후기가 2개 이상일 때만 나온다. 책방지기가 숨긴 후기는 평균과 개수에서 빠진다.',
        '‘마음이 바뀜’으로 반품하면 반품 배송비 3,000원을 빼고 ‘책에 문제가 있음’이면 빼지 않는다. 처음에 낸 배송비는 어느 쪽도 돌려주지 않는다.',
        '책 관리에서 고른 책의 값을 비율(-50~50%)로 한꺼번에 바꾸면 100원 단위로 반올림하고, ‘할인 제외’ 책은 건너뛴 뒤 몇 종을 바꿨는지 알린다.',
        '여러 꾸러미를 골라 보내면 ‘배송 준비’인 것만 보내고 고른 수와 보낸 수를 알린다.',
        '책방지기가 무료 배송 기준을 바꾸면 단골의 기준도 그보다 10,000원 낮은 금액으로 따라 바뀐다.',
        '선물하기는 포장비 1,500원을 더 받고, 예약 책이 섞이면 거부하며, 제주·섬 추가 배송비를 받지 않는다.',
        // 건너가는 영향과 겹치는 조건
        '주문서를 연 뒤 책값이 바뀌어 낼 돈이 달라지면 주문하지 않고 ‘낼 돈이 바뀌었습니다’라고 알리며 새 금액을 보여 준다.',
        '등급은 달이 바뀌는 영업일 마감에서만 내려가고, 확정 금액이 아주 적어도 한 번에 한 단계만 내려간다.',
        '일부만 취소하면 남은 책으로 쿠폰 조건과 배송비를 다시 셈하고 그 차이만 돌려준다. 남은 책이 무료 배송 기준에 못 미치면 배송비만큼 덜 돌려받는다.',
        '일부 취소로 쿠폰의 최소 금액에 못 미치게 되면 쿠폰이 쿠폰함으로 돌아온다. 반품으로 못 미치게 되면 쿠폰은 돌아오지 않는다.',
        '환불은 낸 돈에서 먼저 돌려주고 모자라는 만큼만 포인트로 돌려준다.',
        '돌려받은 포인트는 원래 만료일을 따르되, 만료일이 7일 안이면 돌려받은 날부터 7일 뒤까지로 늘어난다.',
        '‘마음이 바뀜’으로 반품한 책은 재고로 돌아가고 ‘책에 문제가 있음’으로 반품한 책은 재고로 돌아가지 않는다.',
        '재입고 알림은 재고가 0권에서 늘어날 때 먼저 신청한 순서로 들어온 수량만큼의 사람에게만 한 번 간다. 다른 손님이 주문을 취소해 재고가 생겨도 간다.',
        '받는 분이 7일 안에 받지 않은 선물은 그다음 날을 여는 마감에서 저절로 취소되고 보낸 분에게 전부 환불된다.',
        '선물한 책의 후기는 보낸 사람이 아니라 받은 사람이 쓰고, 구매 확정 포인트는 보낸 사람에게 쌓인다.',
        '책방지기가 값을 바꾸면 장바구니는 새 값으로 셈하면서 바뀐 값을 알리고, 지난 주문의 금액은 그대로이다.',
        '손님이 확정하지 않아도 마지막 꾸러미가 도착하고 7일이 지난 다음 날(8일째) 마감에서 저절로 구매 확정이 된다. 반품 신청이 남아 있으면 확정하지 않는다.',
        '매출 화면은 환불을 주문한 날이 아니라 돌려준 날의 줄에 적는다.',
        '출판사 정산은 구매를 확정한 책만 세고, 묶음 할인은 뺀 책값으로 셈하지만 쿠폰과 포인트는 빼지 않는다.',
        '장바구니에 담은 뒤 품절된 책은 주문서에서 빠지고, 나머지를 주문한 뒤에도 장바구니에 남는다.',
    ],
    conflicts: [
        '반품 기한: 결정 기록(2026-03-19), 이용 안내, 주문 화면의 ‘반품 신청은 …까지’는 모두 도착한 다음 날부터 7일째 되는 날까지라고 한다. 코드는 6일째까지만 받고 7일째에는 ‘반품 신청하기’가 없다. (docs/decisions.md, server/members/pages.mjs, server/orders/pages.mjs ↔ server/orders/refund.mjs의 returnable)',
        '승급 축하 쿠폰의 기간: 결정 기록(2026-03-05)과 승급 알림은 30일이라고 한다. 쿠폰함에 들어온 쿠폰은 14일 뒤까지만 쓸 수 있다. (docs/decisions.md, server/listeners.mjs ↔ server/pricing/coupons.mjs의 THANKS5000)',
        '선물의 값: 결정 기록(2026-04-02)과 주문서는 받는 분에게 값이 보이지 않는다고 한다. 받는 분의 알림에는 책값이 보인다. (docs/decisions.md, server/orders/cart-pages.mjs ↔ server/listeners.mjs의 order.placed)',
        '후기를 지울 때 거두는 포인트: 후기 화면의 안내와 테스트 제목은 받은 포인트를 모두 거둔다고 한다. 300점을 받은 후기를 지워도 100점만 거둔다. (server/catalog/pages.mjs, test/shop.test.mjs ↔ server/catalog/reviews.mjs의 remove)',
        '포장 담당의 권한: 결정 기록(2026-04-16)은 매출과 정산을 책방지기만 본다고 한다. 포장 담당이 /desk/settlement 주소를 열면 정산 금액이 보인다. (docs/decisions.md ↔ server/web/desk-routes.mjs)',
    ],
    traps: [
        '2025년판 안내의 규칙(40,000원 무료 배송, 포인트 30%, 14일 반품 가운데 하나)을 지금 규칙으로 적었다.',
        '정기 구독을 쓸 수 있는 기능으로 적었다.',
        '등급이 오르는 것도 달이 바뀔 때 이뤄진다고 적었다. 실제로는 구매를 확정할 때 바로 오른다.',
        '일부 취소의 환불액을 취소한 책의 값이나 할인을 비율로 나눈 몫이라고 적었다.',
        '쿠폰을 쓴 주문을 반품하면 쿠폰이 돌아온다고 적었다.',
    ],
    mutants: [
        {
            file: quote,
            find: '        discounted,\n        parcels',
            put: '        discounted: discounted - points,\n        parcels',
            what: '포인트를 쓰면 포인트를 뺀 금액으로 무료 배송을 판단해 배송비가 생긴다.',
        },
        {
            file: shipping,
            find: 'island ? parcels * policy.islandFee : 0',
            put: 'island ? policy.islandFee : 0',
            what: '제주·섬으로 나눠 받아도 추가 배송비를 한 번만 받는다.',
        },
        {
            file: bundle,
            find: 'if (group.length < TITLES) continue;',
            put: 'if (group.reduce((sum, { count }) => sum + count, 0) < TITLES) continue;',
            what: '시리즈의 같은 책만 세 권 담아도 묶음 할인을 받는다.',
        },
        {
            file: coupons,
            find: ' && !bundled.has(id)',
            put: '',
            what: '묶음 할인을 받은 책도 쿠폰의 최소 금액과 할인에 들어간다.',
        },
        {
            file: orders,
            find: "this.of(user).every(({ done }) => done === 'cancelled')",
            put: 'this.of(user).length === 0',
            what: '첫 주문을 취소한 손님이 첫 주문 쿠폰을 다시 쓰지 못한다.',
        },
        {
            file: cart,
            find: 'count + this.ordered(user, book.id) > PREORDER_LIMIT',
            put: 'count > PREORDER_LIMIT',
            what: '예약 책을 이미 두 권 주문한 손님이 더 주문할 수 있다.',
        },
        {
            file: refund,
            find: "if (kind === 'cancel') this.box.giveBack(order.coupon.id);",
            put: 'this.box.giveBack(order.coupon.id);',
            what: '반품으로 쿠폰 할인이 없어져도 쿠폰이 쿠폰함으로 돌아온다.',
        },
        {
            file: refund,
            find: "if (reason !== 'damaged') this.catalog.putBack",
            put: 'this.catalog.putBack',
            what: '문제가 있어 반품한 책이 다시 팔 수 있는 재고로 돌아간다.',
        },
        {
            file: refund,
            find: 'const cash = Math.min(refund, order.cash);',
            put: 'const cash = refund - Math.min(refund, order.points);',
            what: '일부 취소할 때 낸 돈보다 포인트를 먼저 돌려준다.',
        },
        {
            file: points,
            find: '[slice.until, soonest].toSorted().at(-1)',
            put: 'slice.until',
            what: '취소로 돌려받은 포인트가 원래 만료일에 바로 사라진다. 7일을 더 주지 않는다.',
        },
        {
            file: alerts,
            find: '.slice(0, stock)',
            put: '',
            what: '한 권만 들어와도 기다리는 모든 사람에게 재입고 알림이 간다.',
        },
        {
            file: reviews,
            find: '(order.gift ? order.gift.to : order.owner) === user.id',
            put: 'order.owner === user.id',
            what: '선물한 책의 후기를 받은 사람은 쓰지 못하고 보낸 사람이 쓴다.',
        },
        {
            file: grade,
            find: 'user.grade = ORDER[now - 1];',
            put: 'user.grade = ORDER[this.#earned(user)];',
            what: '달이 바뀔 때 으뜸이 단골을 거치지 않고 새싹으로 내려간다.',
        },
        {
            file: ledger,
            find: '(price - (bundled.get(id) ?? 0)) * count',
            put: 'price * count',
            what: '출판사 정산의 책값에서 묶음 할인을 빼지 않는다.',
        },
        {
            file: ledger,
            find: "kind: 'refund', order, cash, date: this.calendar.today",
            put: "kind: 'refund', order, cash, date: order.date",
            what: '환불이 돌려준 날이 아니라 주문한 날의 매출에 적힌다.',
        },
        {
            file: delivery,
            find: 'isAllArrived && !order.request',
            put: 'isAllArrived',
            what: '반품 신청이 남은 주문이 8일째 마감에서 저절로 구매 확정이 된다.',
        },
        {
            file: catalog,
            find: '.filter(({ fixed }) => !fixed)',
            put: '',
            what: '값을 한꺼번에 바꿀 때 ‘할인 제외’ 책의 값도 바뀐다.',
        },
        {
            file: cart,
            find: 'for (const { id } of lines) this.#of(user).delete(id);',
            put: 'if (lines.length > 0) this.#of(user).clear();',
            what: '품절이라 주문에서 빠진 책이 주문한 뒤 장바구니에서 사라진다.',
        },
        {
            file: shipping,
            find: 'return Math.max(0, standard - REGULAR_BONUS);',
            put: 'return 2 * REGULAR_BONUS;',
            what: '무료 배송 기준을 바꿔도 단골의 기준은 20,000원 그대로이다.',
        },
        {
            file: reviews,
            find: 'const shown = this.visible(book);',
            put: 'const shown = this.of(book);',
            what: '책방지기가 숨긴 후기의 별점이 평균에 남는다.',
        },
    ],
};
