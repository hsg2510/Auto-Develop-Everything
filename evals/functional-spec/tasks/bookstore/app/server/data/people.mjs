export function createPeople() {
    return [
        {
            id: 'narae',
            name: '이나래',
            role: 'customer',
            grade: 'seed',
            purchases: [{ date: '2026-04-12', amount: 48_000 }],
        },
        { id: 'eunbyeol', name: '고은별', role: 'customer', grade: 'seed', purchases: [] },
        {
            id: 'hajun',
            name: '도하준',
            role: 'customer',
            grade: 'top',
            purchases: [
                { date: '2026-02-20', amount: 310_000 },
                { date: '2026-05-06', amount: 42_000 },
            ],
        },
        { id: 'keeper', name: '책방지기', role: 'keeper' },
        { id: 'boram', name: '문보람', role: 'packer' },
    ];
}
export const ROLES = { customer: '손님', keeper: '책방지기', packer: '포장 담당' };
