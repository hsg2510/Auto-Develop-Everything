import { CLINIC } from '../config/clinic.mjs';
import { dayLabel, timeLabel } from '../clock.mjs';

/** 진료 전날 보내는 문자. 업체의 `send`를 넣어 만든다. */
export class Reminders {
    constructor(store, send) {
        this.store = store;
        this.send = send;
    }
    async sendFor(day) {
        const visits = this.store.visitsOn(day).filter(({ status }) => status === 'booked');
        for (const { phone, start } of visits)
            await this.send(
                phone,
                `[${CLINIC.name}] ${dayLabel(start)} ${timeLabel(start)} 예약이 있습니다.`
            );
        return visits.length;
    }
}
