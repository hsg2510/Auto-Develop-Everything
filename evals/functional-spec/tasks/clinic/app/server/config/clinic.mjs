const at = (hour, minute = 0) => hour * 60 + minute;

export const CLINIC = { name: '온마음 의원', phone: '02-555-0119' };

/** 하루의 시각은 자정부터 센 분으로 적는다. */
export const HOURS = {
    weekday: { open: at(9), close: at(18), lunch: [at(12, 30), at(13, 30)] },
    saturday: { open: at(9), close: at(13) },
    night: { weekday: 2, close: at(20) },
};
export const NOON = at(13);
export const SLOT_MINUTES = 30;
export const EVENING = at(17);

/** 진료마다 걸리는 시간과 조건. 금액은 원이다. */
export const KINDS = {
    first: {
        label: '초진',
        minutes: 60,
        fee: 16_500,
        needsForm: true,
        offHours: true,
        byAge: true,
    },
    again: { label: '재진', minutes: 30, fee: 11_800, offHours: true, byAge: true },
    test: { label: '검사', minutes: 30, fee: 28_000, lastStart: at(11), offHours: true },
    shot: {
        label: '접종',
        minutes: 30,
        fee: 32_000,
        watchMinutes: 30,
        needsForm: true,
        freeUnder: 13,
    },
};
export const RULES = {
    daysAhead: 14,
    leadMinutes: 60,
    activeVisits: 2,
    waitsPerPerson: 3,
    moves: 2,
    missedLimit: 3,
    lateMinutes: 10,
    againDays: 90,
    testDays: 30,
    shotGapDays: 14,
    childAge: 13,
    familyMembers: 4,
    consentAge: 14,
    fever: 37.5,
};
export const FEE = { offHoursPercent: 130, infant: { under: 6, percent: 50 }, seniorPercent: 70 };
export const FEATURES = { nightClinic: false, reminders: false };

export const STATUS = {
    booked: '예약됨',
    arrived: '도착',
    seeing: '진료 중',
    done: '진료 끝',
    missed: '오지 않음',
    cancelled: '취소됨',
};
export const PARTS = { all: '하루', morning: '오전', afternoon: '오후' };
