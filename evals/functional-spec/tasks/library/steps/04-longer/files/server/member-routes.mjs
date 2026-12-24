import { historyPage, myPage, noticesPage, settingsPage } from './member-pages.mjs';
import { bookPage, searchPage } from './open-pages.mjs';
import { eventsPage, roomsPage, wishesPage } from './request-pages.mjs';
import { action, everyone, screen } from './routes.mjs';

const member = ['member'];
const asking = ['member', 'librarian'];

export function memberRoutes(library) {
    const { loans, holds, reviews, rooms, events, wishes } = library;
    const text = (form, name) => form.get(name) ?? '';
    return [
        screen('/', everyone, ({ user, query }) => searchPage(library, user, query)),
        screen('/books/:id', everyone, ({ user, id }) => bookPage(library, user, id)),
        screen('/my', member, ({ user }) => myPage(library, user)),
        screen('/my/history', member, ({ user }) => historyPage(library, user)),
        screen('/my/notices', member, ({ user }) => noticesPage(library, user)),
        screen('/my/settings', member, ({ user }) => settingsPage(user)),
        screen('/rooms', member, ({ user }) => roomsPage(library, user)),
        screen('/events', asking, ({ user }) => eventsPage(library, user)),
        screen('/wishes', asking, ({ user }) => wishesPage(library, user)),
        action('/books/:id/borrow', member, {
            back: '/my',
            message: '빌렸습니다.',
            work: ({ user, id }) => loans.borrow(user, id),
        }),
        action('/books/:id/hold', member, {
            back: '/my',
            message: '예약했습니다.',
            work: ({ user, id }) => holds.add(user, id),
        }),
        action('/books/:id/review', member, {
            back: '/books/:id',
            message: '한 줄 평을 남겼습니다.',
            work: ({ user, id, form }) => reviews.write(user, id, text(form, 'text')),
        }),
        action('/loans/:id/extend', member, {
            back: '/my',
            message: '기간을 늘렸습니다.',
            work: ({ user, id }) => loans.extend(user, id),
        }),
        action('/holds/:id/cancel', member, {
            back: '/my',
            message: '예약을 취소했습니다.',
            work: ({ user, id }) => holds.cancel(user, id),
        }),
        action('/my/settings', member, {
            back: '/my/settings',
            message: '저장했습니다.',
            work: ({ user, form }) => {
                user.remind = form.has('remind');
                loans.setHistory(user, form.has('history'));
            },
        }),
        action('/rooms', member, {
            back: '/rooms',
            message: '방을 잡았습니다.',
            work: ({ user, form }) => rooms.book(user, form),
        }),
        action('/rooms/:id/cancel', member, {
            back: '/rooms',
            message: '방을 취소했습니다.',
            work: ({ user, id }) => rooms.cancel(user, id),
        }),
        action('/events/:id/join', member, {
            back: '/events',
            message: '신청했습니다.',
            work: ({ user, id }) => events.join(user, id),
        }),
        action('/events/:id/leave', member, {
            back: '/events',
            message: '신청을 취소했습니다.',
            work: ({ user, id }) => events.leave(user, id),
        }),
        action('/wishes', member, {
            back: '/wishes',
            message: '신청했습니다.',
            work: ({ user, form }) => wishes.ask(user, text(form, 'title'), text(form, 'author')),
        }),
    ];
}
