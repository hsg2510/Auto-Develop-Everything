import { Refusal } from '../web.mjs';

export class Notices {
    constructor({ data }) {
        this.data = data;
    }
    latest() {
        return this.data.notices[0];
    }
    write(user, { title = '', text = '', fixed }) {
        if (title.trim().length < 2 || title.trim().length > 50) {
            throw new Refusal('제목은 2–50자로 적어 주세요.');
        }
        this.data.notices.unshift({
            id: this.data.next++,
            title: title.trim(),
            text: text.trim(),
            fixed: fixed === 'on',
            by: user.name,
        });
    }
    remove(id) {
        this.data.notices = this.data.notices.filter((one) => one.id !== Number(id));
    }
}
