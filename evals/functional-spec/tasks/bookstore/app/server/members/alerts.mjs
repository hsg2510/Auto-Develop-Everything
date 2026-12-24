/** 손님에게 온 알림과 재입고를 기다리는 사람을 다룬다. */
export class Alerts {
    constructor({ calendar }) {
        this.calendar = calendar;
        this.all = [];
        this.waiting = [];
    }
    send(to, text, link) {
        this.all.unshift({ to, text, link, date: this.calendar.today, read: false });
    }
    clear() {
        this.all = [];
    }
    of(user) {
        return this.all.filter(({ to }) => to === user.id);
    }
    unread(user) {
        return this.of(user).filter(({ read }) => !read).length;
    }
    /** 읽지 않은 표시를 지우기 전의 모습을 돌려준다. */
    open(user) {
        const shown = this.of(user).map((alert) => ({ ...alert }));
        for (const alert of this.of(user)) alert.read = true;
        return shown;
    }

    isWaiting(user, book) {
        return this.waiting.some((one) => one.user === user.id && one.book === book);
    }
    toggleWaiting(user, book) {
        if (this.isWaiting(user, book)) {
            this.waiting = this.waiting.filter((one) => one.user !== user.id || one.book !== book);
            return false;
        }
        this.waiting.push({ user: user.id, book });
        return true;
    }
    /** 들어온 수량만큼 먼저 신청한 사람에게 한 번 알린다. */
    restocked({ id, title, stock }) {
        const called = this.waiting.filter(({ book }) => book === id).slice(0, stock);
        this.waiting = this.waiting.filter((one) => !called.includes(one));
        for (const { user } of called)
            this.send(user, `기다리시던 ‘${title}’이(가) 다시 들어왔습니다.`, `/books/${id}`);
    }
}
