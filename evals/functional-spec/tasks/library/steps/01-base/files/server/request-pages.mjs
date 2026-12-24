import { label } from './clock.mjs';
import { button, choice, esc, field, form, list, table } from './html.mjs';
import { AHEAD, FEWEST, ROOMS, SLOTS } from './rooms.mjs';
import { KINDS } from './seeds/books.mjs';

const roomName = (id) => ROOMS.find((one) => one.id === id).name;

export function roomsPage({ store, rooms }, user) {
    const mine = rooms.of(user).map((one) => {
        const cancel = one.day > store.today ? button(`/rooms/${one.id}/cancel`, '취소하기') : '';
        return `${label(one.day)} ${SLOTS[one.slot]} · ${roomName(one.room)} · ${one.people}명 ${cancel}`;
    });
    const free = rooms
        .days()
        .map((day) => [
            label(day),
            ...ROOMS.map(
                ({ id }) =>
                    SLOTS.filter((_name, slot) => !rooms.taken(id, day, slot)).join(', ') ||
                    '빈 시간 없음'
            ),
        ]);
    const booking = form(
        '/rooms',
        [
            choice(
                '방',
                'room',
                ROOMS.map(({ id, name, seats }) => [id, `${name} (${seats}명까지)`])
            ),
            choice(
                '날짜',
                'day',
                rooms.days().map((day) => [day, label(day)])
            ),
            choice(
                '시간',
                'slot',
                SLOTS.map((name, slot) => [slot, name])
            ),
            field('몇 명', 'people', `type="number" value="${FEWEST}"`),
        ],
        '방 잡기'
    );
    return `<h1>스터디룸</h1><h2>잡아 둔 방</h2>${list(mine, '잡아 둔 방이 없습니다.')}<h2>방 잡기</h2>${booking}<h2>${AHEAD}일 동안 빈 시간</h2>${table(['날짜', ...ROOMS.map(({ name }) => name)], free, '')}`;
}
export function todayRoomsPage({ store, rooms }) {
    const STATES = { came: '왔음', missed: '안 왔음' };
    const rows = rooms
        .today()
        .map((one) => [
            SLOTS[one.slot],
            roomName(one.room),
            esc(store.person(one.member).name),
            `${one.people}명`,
            STATES[one.state] ??
                button(`/desk/rooms/${one.id}/came`, '왔음') +
                    button(`/desk/rooms/${one.id}/missed`, '안 왔음'),
        ]);
    return `<h1>오늘의 스터디룸</h1>${table(['시간', '방', '회원', '인원', '처리'], rows, '오늘 쓰는 방이 없습니다.')}`;
}
export function eventsPage({ store, events }, user) {
    const items = events.all.map((event) => {
        const standing = events.standing(user, event);
        const names = event.people.map((id) => esc(store.person(id).name)).join(', ');
        const more =
            user.role === 'librarian'
                ? `신청한 사람: ${names || '없음'}`
                : `${standing} ${standing ? button(`/events/${event.id}/leave`, '신청 취소') : button(`/events/${event.id}/join`, '신청하기')}`;
        return `${event.title} · ${label(event.day)} · ${event.people.length}/${event.seats}명 · ${more}`;
    });
    return `<h1>행사</h1>${list(items, '')}`;
}
const WISH_STATES = { open: '살펴보는 중', bought: '들여놓음', refused: '들여놓지 않음' };

export function wishesPage({ store, wishes }, user) {
    if (user.role === 'librarian') {
        const rows = wishes.waiting().map((one) => [
            esc(one.title),
            esc(one.author),
            esc(store.person(one.member).name),
            form(
                `/wishes/${one.id}/accept`,
                [
                    choice(
                        '갈래',
                        'kind',
                        KINDS.map((kind) => [kind, kind])
                    ),
                ],
                '들여놓기'
            ) + form(`/wishes/${one.id}/refuse`, [field('까닭', 'reason')], '들여놓지 않기'),
        ]);
        return `<h1>희망 도서</h1>${table(['제목', '지은이', '회원', '처리'], rows, '살펴볼 신청이 없습니다.')}`;
    }
    const mine = wishes
        .of(user)
        .map(
            (one) =>
                `${esc(one.title)} · ${esc(one.author)} · ${WISH_STATES[one.state]}${one.reason ? `: ${esc(one.reason)}` : ''}`
        );
    return `<h1>희망 도서</h1>${form('/wishes', [field('제목', 'title'), field('지은이', 'author')], '신청하기')}<h2>내가 신청한 책</h2>${list(mine, '신청한 책이 없습니다.')}`;
}
