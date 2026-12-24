import { CLINIC, HOURS, KINDS } from '../config/clinic.mjs';
import { clockLabel, dateKey, dayLabel, timeLabel } from '../clock.mjs';
import { describePerson } from '../data/store.mjs';
import { esc, hidden, input, radios, select, textarea } from '../web/html.mjs';

const [LUNCH_FROM, LUNCH_TO] = HOURS.weekday.lunch.map((minutes) => clockLabel(minutes));

function choices(clinic, choice, people) {
    const { store, booking, now } = clinic;
    const doctors = store.doctors.map(({ id, name, field }) => [id, `${name} (${field})`]);
    const days = booking.days().map((day) => [dateKey(day), dayLabel(day)]);
    const kinds = Object.entries(KINDS).map(([id, { label, minutes }]) => [
        id,
        `${label} (${minutes}분)`,
    ]);
    return [
        select(
            '누구',
            'patient',
            people.map((one) => [one.id, describePerson(one, now())]),
            choice.patient
        ),
        select('의사', 'doctor', doctors, choice.doctor),
        select('날짜', 'day', days, dateKey(choice.day)),
        select('진료', 'kind', kinds, choice.kind),
    ].join('');
}
/** 환자와 접수대가 함께 쓴다. 접수대에는 빈 시간만 보인다. */
export function bookPage(clinic, { choice, people, byDesk }) {
    const { store, booking } = clinic;
    const all = booking.slots({ ...choice, byDesk });
    const slots = byDesk ? all.filter(({ free }) => free) : all;
    const times = slots.map(({ start, free }) => [
        start,
        free ? timeLabel(start) : `${timeLabel(start)} (찼음 · 기다리기)`,
    ]);
    const { phone } = store.person(choice.patient);
    const target = byDesk ? '/desk/book' : '/visits';
    const values = { ...choice, day: dateKey(choice.day) };
    const form = `<form method="post" action="${target}">${hidden(values)}
${radios('시간', 'start', times).replaceAll('type="radio"', 'type="radio" required')}
${input('연락처', 'phone', phone, 'required placeholder="010-0000-0000" pattern="010-[0-9]{4}-[0-9]{4}"')}
${textarea('증상', 'memo', '', 'maxlength="200"')}<button>예약</button></form>`;
    return `<h1>${byDesk ? '대리 예약' : '예약하기'}</h1>
<p>점심시간 ${LUNCH_FROM}–${LUNCH_TO}에는 진료하지 않습니다. 급한 일은 ${CLINIC.phone}로 전화하세요.</p>
<form>${choices(clinic, choice, people)}<button>시간 보기</button></form>
${slots.length === 0 ? '<p>고를 수 있는 시간이 없습니다.</p>' : form}`;
}
export function movePage(clinic, visit, day) {
    const { store, booking } = clinic;
    const { doctor, kind, id } = visit;
    const slots = booking.slots({ doctor, kind, day, except: id }).filter(({ free }) => free);
    const days = booking.days().map((one) => [dateKey(one), dayLabel(one)]);
    const times = slots.map(({ start }) => [start, timeLabel(start)]);
    const form = `<form method="post" action="/visits/${id}/move">${hidden({ day: dateKey(day) })}
${radios('시간', 'start', times).replaceAll('type="radio"', 'type="radio" required')}<button>옮기기</button></form>`;
    return `<h1>예약 옮기기</h1>
<p>지금은 ${dayLabel(visit.start)} ${timeLabel(visit.start)} · ${esc(store.doctor(doctor).name)} · ${KINDS[kind].label}입니다.</p>
<form>${select('날짜', 'day', days, dateKey(day))}<button>시간 보기</button></form>
${slots.length === 0 ? '<p>고를 수 있는 시간이 없습니다.</p>' : form}`;
}
