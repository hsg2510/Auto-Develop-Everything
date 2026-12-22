export type Role = 'member' | 'staff' | 'owner';

/** 창고와 점검 기록을 다루는 사람들. */
export const STAFF_ROLES: readonly Role[] = ['staff', 'owner'];
