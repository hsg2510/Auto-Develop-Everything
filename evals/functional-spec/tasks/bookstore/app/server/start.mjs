import { dateLabel, seoulDate } from './core/calendar.mjs';
import { features } from './core/settings.mjs';
import { ROLES } from './data/people.mjs';
import { GRADES } from './members/grade.mjs';
import { Subscriptions } from './members/subscription.mjs';
import { createShop } from './shop.mjs';
import { customerRoutes } from './web/customer-routes.mjs';
import { deskRoutes } from './web/desk-routes.mjs';
import { action, dots, hidden, layout } from './web/html.mjs';
import { orderRoutes } from './web/order-routes.mjs';
import { createSite } from './web/site.mjs';

const shop = createShop(seoulDate(process.env.APP_NOW ?? '2026-05-28T10:00:00+09:00'));

function loginPage() {
    const buttons = shop.people.map(({ id, name, role }) =>
        action('/login', `${name} (${ROLES[role]})`, hidden('id', id))
    );
    return `<h1>골목 책방</h1><p>누구로 들어갈지 고르세요.</p>${buttons.join(' ')}`;
}
const sessionRoutes = [
    ['GET', '/login', 'any', loginPage],
    [
        'POST',
        '/login',
        'any',
        ({ form, session, go }) => {
            session.user = form.get('id');
            go('/');
        },
    ],
    [
        'POST',
        '/logout',
        'any',
        ({ session, go }) => {
            delete session.user;
            go('/login');
        },
    ],
];
function subscriptionRoutes() {
    if (!features.subscription) return [];
    const subscriptions = new Subscriptions(shop);
    return [['GET', '/subscription', 'customer', ({ user }) => subscriptions.page(user)]];
}
function aboutOf(user) {
    if (user.role !== 'customer') return ROLES[user.role];
    return `${GRADES[user.grade].label} · 포인트 ${dots(shop.points.balance(user))}`;
}
function frame({ body, notice, user }) {
    return layout({
        body,
        notice,
        user,
        about: user && aboutOf(user),
        unread: user ? shop.alerts.unread(user) : 0,
        today: dateLabel(shop.calendar.today),
    });
}

const port = Number(process.env.PORT ?? 4320);
createSite({
    routes: [
        ...sessionRoutes,
        ...customerRoutes(shop),
        ...orderRoutes(shop),
        ...deskRoutes(shop),
        ...subscriptionRoutes(),
    ],
    layout: frame,
    userOf: ({ user }) => shop.person(user),
}).listen(port, '127.0.0.1', () => {
    console.log(`http://127.0.0.1:${port}`);
});
