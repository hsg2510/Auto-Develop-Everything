import {
    booksPage,
    closePage,
    logPage,
    memberPage,
    membersPage,
    pickupPage,
    reportPage,
    returnsPage,
} from './desk-pages.mjs';
import { won } from './html.mjs';
import { todayRoomsPage } from './request-pages.mjs';
import { lendPage } from './pages/desk/lend.mjs';
import { action, screen } from './routes.mjs';
import { Download } from './web.mjs';

const desk = ['librarian'];
const returning = ['librarian', 'volunteer'];

export function deskRoutes(library) {
    const { store, shelf, loans, holds, fees, reviews, rooms, wishes, closing, report } = library;
    const text = (form, name) => form.get(name) ?? '';
    return [
        screen('/desk', returning, ({ user, query }) => returnsPage(library, user, query)),
        screen('/desk/lend', desk, () => lendPage(library)),
        screen('/desk/pickup', desk, () => pickupPage(library)),
        screen('/desk/members', desk, ({ query }) => membersPage(library, query)),
        screen('/desk/members/:id', desk, ({ id }) => memberPage(library, id)),
        screen('/desk/log', desk, () => logPage(library)),
        screen('/desk/books', desk, () => booksPage(library)),
        screen('/desk/rooms', desk, () => todayRoomsPage(library)),
        screen('/desk/report', desk, () => reportPage(library)),
        screen('/desk/report.csv', desk, () => new Download(report.csv(), 'csv', 'loans.csv')),
        screen('/desk/close', desk, () => closePage(library)),
        action('/loans/:id/return', returning, {
            back: '/desk',
            message: '돌려받았습니다.',
            work: ({ user, id }) => loans.takeBack(user, id),
        }),
        action('/desk/returns', returning, {
            back: '/desk',
            work: ({ user, form }) => loans.takeBackMany(user, form.getAll('loan')),
        }),
        action('/loans/:id/lose', desk, {
            back: '/desk',
            message: '잃어버린 책으로 처리했습니다.',
            work: ({ user, id }) => loans.lose(user, id),
        }),
        action('/desk/lend', desk, {
            back: '/desk/lend',
            work: ({ form }) =>
                loans.lendAtDesk(store.member(text(form, 'member')), text(form, 'book')),
        }),
        action('/desk/pickup/:id/lend', desk, {
            back: '/desk/pickup',
            message: '빌려 주었습니다.',
            work: ({ id }) => {
                const hold = holds.find(id);
                loans.borrow(store.member(hold.member), hold.book);
            },
        }),
        action('/desk/pickup/:id/stop', desk, {
            back: '/desk/pickup',
            message: '예약을 취소했습니다.',
            work: ({ id }) => holds.stop(holds.find(id)),
        }),
        action('/desk/members/:id/pay', desk, {
            back: '/desk/members/:id',
            work: ({ id, form }) =>
                `${won(fees.pay(store.member(id), text(form, 'amount')))}을 받았습니다.`,
        }),
        action('/desk/members/:id/forgive', desk, {
            back: '/desk/members/:id',
            message: '연체료를 없앴습니다.',
            work: ({ user, id, form }) =>
                fees.forgive(user, store.member(id), text(form, 'reason')),
        }),
        action('/desk/members/:id/unblock', desk, {
            back: '/desk/members/:id',
            message: '정지를 풀었습니다.',
            work: ({ user, id }) => fees.unblock(user, store.member(id)),
        }),
        action('/desk/books', desk, {
            back: '/desk/books',
            message: '책을 들였습니다.',
            work: ({ form }) =>
                holds.serve(
                    shelf.add(
                        text(form, 'title'),
                        text(form, 'author'),
                        text(form, 'kind'),
                        form.has('adult')
                    )
                ),
        }),
        action('/desk/books/:id/drop', desk, {
            back: '/desk/books',
            message: '한 권을 뺐습니다.',
            work: ({ id }) => shelf.drop(id),
        }),
        action('/desk/rooms/:id/came', desk, {
            back: '/desk/rooms',
            message: '처리했습니다.',
            work: ({ id }) => rooms.mark(id, true),
        }),
        action('/desk/rooms/:id/missed', desk, {
            back: '/desk/rooms',
            message: '처리했습니다.',
            work: ({ id }) => rooms.mark(id, false),
        }),
        action('/desk/close', desk, { back: '/desk/close', work: () => closing.run() }),
        action('/reviews/:id/toggle', desk, {
            back: '/',
            work: ({ id }) => (reviews.toggle(id) ? '글을 가렸습니다.' : '글을 다시 보입니다.'),
        }),
        action('/wishes/:id/accept', desk, {
            back: '/wishes',
            message: '책을 들여놓았습니다.',
            work: ({ id, form }) => wishes.accept(id, text(form, 'kind')),
        }),
        action('/wishes/:id/refuse', desk, {
            back: '/wishes',
            message: '들여놓지 않기로 했습니다.',
            work: ({ id, form }) => wishes.refuse(id, text(form, 'reason')),
        }),
    ];
}
