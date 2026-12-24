import { createClinic } from './clinic.mjs';
import { deskRoutes } from './routes/desk.mjs';
import { patientRoutes } from './routes/patient.mjs';
import { staffRoutes } from './routes/staff.mjs';
import { layout } from './web/layout.mjs';
import { createSite } from './web/site.mjs';

const now = new Date(process.env.APP_NOW ?? '2026-11-09T10:10').getTime();
if (Number.isNaN(now)) throw new Error('APP_NOW는 2026-11-09T10:10 모양으로 적는다.');
const port = Number(process.env.PORT ?? 4330);
const clinic = createClinic(() => now);
const site = createSite({
    routes: [...patientRoutes(clinic), ...deskRoutes(clinic), ...staffRoutes(clinic)],
    render: (page) => layout({ ...page, unread: page.user ? clinic.notices.unread(page.user) : 0 }),
    userOf: ({ user }) => clinic.store.person(user),
});
site.listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
