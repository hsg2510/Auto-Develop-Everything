import { Closing } from './closing.mjs';
import { Events } from './events.mjs';
import { Fees } from './fees.mjs';
import { Holds } from './holds.mjs';
import { Loans } from './loans.mjs';
import { Notices } from './notices.mjs';
import { Report } from './report.mjs';
import { Reviews } from './reviews.mjs';
import { Rooms } from './rooms.mjs';
import { Shelf } from './shelf.mjs';
import { Store } from './store.mjs';
import { Wishes } from './wishes.mjs';

/** 서로 쓰는 부분을 이어 도서관 하나를 만든다. */
export function createLibrary() {
    const store = new Store();
    const shelf = new Shelf(store);
    const fees = new Fees(store);
    const notices = new Notices(store);
    const rooms = new Rooms(store);
    const reviews = new Reviews(store);
    const holds = new Holds({ store, shelf, fees, notices });
    const loans = new Loans({ store, shelf, fees, holds, notices });
    const events = new Events({ store, notices });
    const wishes = new Wishes({ store, shelf, holds, notices });
    const closing = new Closing({ store, holds, rooms, notices });
    const report = new Report({ store, loans, events });
    return {
        store,
        shelf,
        fees,
        notices,
        rooms,
        reviews,
        holds,
        loans,
        events,
        wishes,
        closing,
        report,
    };
}
