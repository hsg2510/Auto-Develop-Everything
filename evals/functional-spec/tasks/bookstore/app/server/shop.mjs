import { Calendar } from './core/calendar.mjs';
import { Events } from './core/events.mjs';
import { Settings } from './core/settings.mjs';
import { Catalog } from './catalog/catalog.mjs';
import { Reviews } from './catalog/reviews.mjs';
import { createBooks } from './data/books.mjs';
import { createPeople } from './data/people.mjs';
import { seed } from './data/seed.mjs';
import { Closing } from './desk/closing.mjs';
import { Ledger } from './desk/ledger.mjs';
import { Alerts } from './members/alerts.mjs';
import { CouponBox } from './members/coupon-box.mjs';
import { Grades } from './members/grade.mjs';
import { Points } from './members/points.mjs';
import { Cart } from './orders/cart.mjs';
import { Delivery } from './orders/delivery.mjs';
import { Orders } from './orders/orders.mjs';
import { Refunds } from './orders/refund.mjs';
import { listen } from './listeners.mjs';

/** 기능을 만들어 서로 잇는다. */
export function createShop(today) {
    const people = createPeople();
    const calendar = new Calendar(today);
    const events = new Events();
    const base = { people, calendar, events };
    const settings = new Settings(calendar);
    const catalog = new Catalog({ ...base, books: createBooks() });
    const points = new Points(base);
    const box = new CouponBox(base);
    const alerts = new Alerts(base);
    const grades = new Grades(base);
    const ledger = new Ledger(base);
    const orders = new Orders({ ...base, settings, box, points });
    const cart = new Cart({ catalog, ordered: (user, book) => orders.ordered(user, book) });
    orders.connect({ cart, catalog });
    const refunds = new Refunds({ ...base, orders, points, box, catalog });
    const delivery = new Delivery({ ...base, orders, refunds });
    const reviews = new Reviews({ calendar, orders, points });
    const closing = new Closing({ calendar, delivery, points, grades, alerts, people });
    const shop = {
        people,
        calendar,
        events,
        settings,
        catalog,
        points,
        box,
        alerts,
        grades,
        ledger,
        orders,
        cart,
        refunds,
        delivery,
        reviews,
        closing,
        person: (id) => people.find((one) => one.id === id),
    };
    listen(shop);
    seed(shop);
    return shop;
}
