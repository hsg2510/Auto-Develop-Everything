import { label } from './clock.mjs';
import { isOpen } from './open-days.mjs';
import { Refusal } from './web.mjs';

export const ROOMS = [
    { id: 'star', name: '별방', seats: 4 },
    { id: 'moon', name: '달방', seats: 8 },
];
export const SLOTS = ['10–12시', '12–14시', '14–16시', '16–18시'];
export const FEWEST = 2;
export const AHEAD = 7;
const MOST = 2;
const MISSES = 2;
const BLOCK_DAYS = 30;

export class Rooms {
    constructor(store) {
        this.store = store;
    }
    days() {
        return Array.from({ length: AHEAD }, (_one, at) => this.store.today + at + 1).filter(
            isOpen
        );
    }
    /** 아직 쓰지 않은 예약 */
    of(user) {
        return this.store.bookings
            .filter((one) => one.member === user.id && one.state === 'booked')
            .toSorted((one, other) => one.day - other.day || one.slot - other.slot);
    }
    today() {
        return this.store.bookings
            .filter(({ day }) => day === this.store.today)
            .toSorted((one, other) => one.slot - other.slot);
    }
    taken(room, day, slot) {
        return this.store.bookings.some(
            (one) => one.room === room && one.day === day && one.slot === slot
        );
    }
    book(user, form) {
        const room = ROOMS.find(({ id }) => id === form.get('room'));
        const day = Number(form.get('day'));
        const slot = Number(form.get('slot'));
        const people = Number(form.get('people'));
        if (user.kid) throw new Refusal('어린이 회원은 방을 잡을 수 없습니다.');
        if (user.roomsBlockedUntil >= this.store.today)
            throw new Refusal(`${label(user.roomsBlockedUntil)}까지 방을 잡을 수 없습니다.`);
        if (!room || !this.days().includes(day) || !SLOTS[slot])
            throw new Refusal('잡을 수 없는 시간입니다.');
        if (!Number.isInteger(people) || people < FEWEST || people > room.seats)
            throw new Refusal(`${room.name}은 ${FEWEST}명부터 ${room.seats}명까지 씁니다.`);
        if (this.of(user).length >= MOST)
            throw new Refusal(`방은 ${MOST}번까지 잡아 둘 수 있습니다.`);
        if (this.taken(room.id, day, slot)) throw new Refusal('다른 사람이 잡은 시간입니다.');
        if (this.of(user).some((one) => one.day === day && one.slot === slot))
            throw new Refusal('같은 시간에 잡은 방이 있습니다.');
        this.store.bookings.push({
            id: this.store.id(),
            room: room.id,
            day,
            slot,
            member: user.id,
            people,
            state: 'booked',
        });
    }
    cancel(user, id) {
        const booking = this.of(user).find((one) => String(one.id) === id);
        if (!booking) throw new Refusal('없는 예약입니다.');
        if (booking.day <= this.store.today)
            throw new Refusal('오늘 쓰는 방은 취소할 수 없습니다.');
        this.store.remove('bookings', booking);
    }
    #miss(booking) {
        booking.state = 'missed';
        const member = this.store.person(booking.member);
        member.missed += 1;
        if (member.missed < MISSES) return;
        member.missed = 0;
        member.roomsBlockedUntil = this.store.today + BLOCK_DAYS;
    }
    mark(id, came) {
        const booking = this.today().find((one) => String(one.id) === id && one.state === 'booked');
        if (!booking) throw new Refusal('이미 처리한 예약입니다.');
        if (came) booking.state = 'came';
        else this.#miss(booking);
    }
    /** 마감할 때까지 처리하지 않은 예약은 오지 않은 것으로 본다. */
    closeDay() {
        for (const one of this.today()) if (one.state === 'booked') this.#miss(one);
    }
}
