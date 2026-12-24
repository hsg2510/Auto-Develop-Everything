export class Notices {
    constructor(store) {
        this.store = store;
    }
    tell(member, text) {
        this.store.notices.unshift({
            id: this.store.id(),
            member,
            at: this.store.today,
            text,
            read: false,
        });
    }
    of(user) {
        return this.store.notices.filter(({ member }) => member === user.id);
    }
    unread(user) {
        return this.of(user).filter(({ read }) => !read).length;
    }
    /** 화면에 보여 줄 목록을 돌려주고 모두 읽은 것으로 바꾼다. */
    open(user) {
        const all = this.of(user).map((one) => ({ ...one }));
        for (const one of this.of(user)) one.read = true;
        return all;
    }
}
