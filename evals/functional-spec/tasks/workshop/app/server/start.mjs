import { readFlags } from './flags.mjs';
import { benchRoutes } from './screens/benches.mjs';
import { boardRoutes } from './screens/board.mjs';
import { classRoutes } from './screens/classes.mjs';
import { counterRoutes } from './screens/counter.mjs';
import { homeRoutes } from './screens/home.mjs';
import { laserRoutes } from './screens/laser.mjs';
import { createLayout } from './screens/layout.mjs';
import { myRoutes } from './screens/my.mjs';
import { noticeRoutes } from './screens/notices.mjs';
import { quoteRoutes } from './screens/quote.mjs';
import { repairDeskRoutes } from './screens/repair-desk.mjs';
import { repairRoutes } from './screens/repairs.mjs';
import { settingsRoutes } from './screens/settings.mjs';
import { stockRoutes } from './screens/stock.mjs';
import { toolRoutes } from './screens/tools.mjs';
import { createShop } from './shop.mjs';
import { createSite } from './web.mjs';

const shop = createShop({ flags: readFlags(), now: process.env.APP_NOW });

/** 예전에 나눠 준 안내문의 주소를 지금 주소로 보낸다. */
const moved = [
    ['/workbench', () => '/benches'],
    ['/estimate', () => '/quote'],
    ['/tool/:id', ({ id }) => `/tools/${id}`],
].map(([from, to]) => ['GET', from, ({ params, go }) => go(to(params))]);

const routes = [
    homeRoutes,
    toolRoutes,
    benchRoutes,
    quoteRoutes,
    classRoutes,
    repairRoutes,
    myRoutes,
    settingsRoutes,
    counterRoutes,
    repairDeskRoutes,
    stockRoutes,
    noticeRoutes,
    laserRoutes,
    boardRoutes,
].flatMap((routesOf) => routesOf(shop));

const port = Number(process.env.PORT ?? 4480);
createSite({
    routes: [...routes, ...moved],
    layout: createLayout(shop),
    userOf: ({ user }) => shop.person(user),
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
