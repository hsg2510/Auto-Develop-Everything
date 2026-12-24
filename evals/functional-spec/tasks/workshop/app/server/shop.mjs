import { createData } from './data.mjs';
import { Benches } from './domain/benches.mjs';
import { Calendar } from './domain/calendar.mjs';
import { Classes } from './domain/classes.mjs';
import { Loans } from './domain/loans.mjs';
import { Notices } from './domain/notices.mjs';
import { Repairs } from './domain/repairs.mjs';
import { Stock } from './domain/stock.mjs';
import { createEvents } from './events.mjs';
import { connect } from './reactions.mjs';

const NOW = '2026-05-15T11:00:00';

/** 공방의 기능을 한데 묶는다. */
export function createShop({ flags, now = NOW }) {
    const data = createData();
    const events = createEvents();
    const calendar = new Calendar(data, events, now);
    const parts = { data, events, calendar, flags };
    const shop = {
        ...parts,
        loans: new Loans(parts),
        benches: new Benches(parts),
        classes: new Classes(parts),
        repairs: new Repairs(parts),
        stock: new Stock(parts),
        notices: new Notices(parts),
        person: (id) => data.people.find((one) => one.id === id),
        heldFor: (user) => data.tools.filter((one) => one.heldFor === user.id),
        /** 메뉴의 ‘내 공방’ 옆에 붙는 수. */
        calls: (user) =>
            user.messages.length +
            shop.heldFor(user).length +
            shop.repairs.of(user).filter((one) => one.state === 'asking').length,
    };
    connect(shop);
    return shop;
}
