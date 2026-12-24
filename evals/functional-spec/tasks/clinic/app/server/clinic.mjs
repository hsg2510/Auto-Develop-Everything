import { Store } from './data/store.mjs';
import { Events } from './events.mjs';
import { Timetable } from './policy/timetable.mjs';
import { Booking } from './services/booking.mjs';
import { Closing } from './services/closing.mjs';
import { DaysOff } from './services/days-off.mjs';
import { Family } from './services/family.mjs';
import { Journal } from './services/journal.mjs';
import { Notices } from './services/notices.mjs';
import { Queue } from './services/queue.mjs';
import { Reception } from './services/reception.mjs';
import { Waiting } from './services/waiting.mjs';

/** 기능들을 서로 이어 하나의 의원으로 만든다. */
export function createClinic(now) {
    const base = { store: new Store(), events: new Events(), now };
    const journal = new Journal(base.store);
    const timetable = new Timetable(base.store);
    const waiting = new Waiting({ ...base, timetable });
    const booking = new Booking({ ...base, timetable, waiting, journal });
    const queue = new Queue({ ...base, journal });
    return {
        ...base,
        journal,
        timetable,
        waiting,
        booking,
        queue,
        notices: new Notices(base.store, base.events),
        reception: new Reception({ ...base, queue }),
        closing: new Closing({ ...base, timetable, journal }),
        daysOff: new DaysOff({ ...base, timetable, waiting, journal }),
        family: new Family({ ...base, booking, waiting }),
    };
}
