import { config } from './config.mjs';
import { watchForNotices } from './domain/notices.mjs';
import { absenceRoutes } from './screens/absences.mjs';
import { detailRoutes } from './screens/detail.mjs';
import { formRoutes } from './screens/form.mjs';
import { allow, layout } from './screens/layout.mjs';
import { listRoutes } from './screens/lists.mjs';
import { closingRoutes, limitRoutes } from './screens/money.mjs';
import { officeRoutes, personalRoutes } from './screens/office.mjs';
import { inboxRoutes, paymentRoutes } from './screens/queues.mjs';
import { reportRoutes } from './screens/reports.mjs';
import { createSeed } from './seed/office.mjs';
import { Store } from './store.mjs';
import { createSite } from './web/site.mjs';

/** 화면마다 있는 주소를 하나의 표로 모은다. */
function routes(store) {
    return [
        officeRoutes,
        listRoutes,
        formRoutes,
        detailRoutes,
        inboxRoutes,
        paymentRoutes,
        absenceRoutes,
        limitRoutes,
        closingRoutes,
        personalRoutes,
        reportRoutes,
    ].flatMap((build) => build(store));
}

const store = new Store(createSeed());
watchForNotices(store);

const site = createSite({
    routes: routes(store),
    layout: (page) => layout(store, page),
    userOf: ({ user }) => store.person(user),
    allow,
});
site.listen(config.port, '127.0.0.1', () => console.log(`http://127.0.0.1:${config.port}`));
