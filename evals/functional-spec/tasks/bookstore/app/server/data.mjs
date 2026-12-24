/** 다시 띄우면 처음 자료로 돌아간다. */
export function createData() {
    return {
        people: [
            { id: 'narae', name: '이나래', role: 'customer', points: 3200, coupons: [] },
            { id: 'eunbyeol', name: '고은별', role: 'customer', points: 0, coupons: [] },
            { id: 'clerk', name: '책방지기', role: 'clerk' },
        ],
        books: [
            { id: 1, title: '고양이의 하루', price: 12_000, stock: 10, fixed: false },
            { id: 2, title: '바다를 읽는 법', price: 18_000, stock: 3, fixed: false },
            { id: 3, title: '오늘 나온 소설', price: 16_000, stock: 8, fixed: true },
            { id: 4, title: '작은 엽서책', price: 4500, stock: 20, fixed: false },
            { id: 5, title: '별자리 도감', price: 32_000, stock: 1, fixed: false },
            { id: 6, title: '절판된 시집', price: 9000, stock: 0, fixed: false },
        ],
        carts: {},
        orders: [],
        reviews: [],
        next: 1001,
    };
}
