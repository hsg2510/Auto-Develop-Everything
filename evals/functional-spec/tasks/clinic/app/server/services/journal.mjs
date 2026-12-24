export const JOURNAL_KINDS = {
    order: '순서 바꾸기',
    cancel: '예약 취소',
    release: '제한 풀기',
    closing: '마감',
    dayoff: '휴진',
};

/** 직원이 한 일을 남긴다. 고치거나 지울 수 없다. */
export class Journal {
    constructor(store) {
        this.store = store;
    }
    write(actor, kind, text) {
        this.store.log.unshift({ by: actor.name, kind, text });
    }
    entries(kind) {
        return this.store.log.filter((one) => !kind || one.kind === kind);
    }
}
