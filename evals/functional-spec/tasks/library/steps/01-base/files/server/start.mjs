import { deskRoutes } from './desk-routes.mjs';
import { createLayout } from './layout.mjs';
import { createLibrary } from './library.mjs';
import { memberRoutes } from './member-routes.mjs';
import { aboutPage, loginPage } from './open-pages.mjs';
import { script } from './script.mjs';
import { createSite, Download } from './web.mjs';

const library = createLibrary();
const { store } = library;
const open = ['/login', '/about', '/script.js'];
const routes = [
    { method: 'GET', path: '/script.js', answer: () => new Download(script, 'script') },
    { method: 'GET', path: '/about', answer: () => aboutPage() },
    { method: 'GET', path: '/login', answer: () => loginPage(library) },
    {
        method: 'POST',
        path: '/login',
        answer: ({ form, session, go }) => {
            if (store.person(form.get('id'))) session.user = form.get('id');
            go('/');
        },
    },
    {
        method: 'POST',
        path: '/logout',
        answer: ({ session, go }) => {
            delete session.user;
            go('/login');
        },
    },
    ...memberRoutes(library),
    ...deskRoutes(library),
];
const port = Number(process.env.PORT ?? 4340);
createSite({
    routes,
    layout: createLayout(library),
    userOf: ({ user }) => store.person(user),
    open,
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
