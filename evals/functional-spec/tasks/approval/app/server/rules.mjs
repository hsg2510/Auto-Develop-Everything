import { Refusal } from './web.mjs';

export const STATUS = {
    draft: '작성 중',
    submitted: '팀장 검토 중',
    review: '재무 검토 중',
    approved: '지급 대기',
    paid: '지급 완료',
    rejected: '반려됨',
};
export const ROLE = { staff: '직원', lead: '팀장', finance: '재무' };
export const CATEGORIES = ['교통비', '식비', '비품', '접대비'];
/** 이 금액까지는 팀장이 끝낸다. */
export const LEAD_LIMIT = 500_000;
export const REJECTIONS = 3;
// 소액 자동 승인. 2025년 감사 뒤로 쓰지 않는다.
export const AUTO_LIMIT = 30_000;
export function autoApproves({ amount }) {
    return amount <= AUTO_LIMIT;
}

export class Desk {
    constructor(data) {
        this.data = data;
    }
    person(id) {
        return this.data.people.find((one) => one.id === id);
    }
    #leadOf(request) {
        const { team } = this.person(request.owner);
        return this.data.people.find((one) => one.role === 'lead' && one.team === team);
    }
    /** 팀장이 자리를 비우면 재무가 대신 본다. */
    #covered(request) {
        return request.status === 'submitted' && this.#leadOf(request)?.away === true;
    }
    sees(user, request) {
        if (request.owner === user.id) return true;
        if (request.status === 'draft') return false;
        if (user.role === 'lead') return this.person(request.owner).team === user.team;
        if (user.role === 'finance')
            return ['review', 'approved', 'paid'].includes(request.status) || this.#covered(request);
        return false;
    }
    decides(user, request) {
        if (request.owner === user.id) return false;
        if (user.role === 'lead')
            return request.status === 'submitted' && !user.away && this.sees(user, request);
        if (user.role === 'finance') return request.status === 'review' || this.#covered(request);
        return false;
    }
    pays(user, request) {
        return user.role === 'finance' && request.status === 'approved' && request.owner !== user.id;
    }
    edits(user, { owner, status, rejections }) {
        if (owner !== user.id) return false;
        return status === 'draft' || (status === 'rejected' && rejections < REJECTIONS);
    }
    withdraws(user, { owner, status }) {
        return owner === user.id && status === 'submitted';
    }
    removes(user, { owner, status }) {
        return owner === user.id && status === 'draft';
    }

    mine(user) {
        return this.data.requests.filter(({ owner }) => owner === user.id);
    }
    /** 지금 내가 처리할 수 있는 것만 센다. */
    waiting(user) {
        return this.data.requests.filter((one) => this.decides(user, one) || this.pays(user, one));
    }
    team(user) {
        return this.data.requests.filter(
            (one) => one.owner !== user.id && this.sees(user, one)
        );
    }
    find(user, id) {
        const request = this.data.requests.find((one) => String(one.id) === id);
        if (!request || !this.sees(user, request)) throw new Refusal('볼 수 없는 신청입니다', 404);
        return request;
    }

    #note(request, user, what, why = '') {
        request.log.push({ who: user.name, what, why });
    }
    save(user, form, request) {
        const title = (form.title ?? '').trim();
        const memo = (form.memo ?? '').trim();
        const amount = Number(form.amount);
        if (title.length < 2 || title.length > 40) throw new Refusal('제목은 2자에서 40자까지 씁니다.');
        if (!Number.isInteger(amount) || amount < 1000 || amount > 5_000_000)
            throw new Refusal('금액은 1,000원에서 5,000,000원까지 씁니다.');
        if (!CATEGORIES.includes(form.category)) throw new Refusal('분류를 고르세요.');
        if (memo.length > 200) throw new Refusal('설명은 200자까지 씁니다.');
        if (form.category === '접대비' && memo.length < 10)
            throw new Refusal('접대비는 누구를 만났는지 10자 이상 적으세요.');
        const fields = { title, memo, amount, category: form.category };
        if (request) {
            if (!this.edits(user, request)) throw new Refusal('고칠 수 없는 신청입니다.');
            return Object.assign(request, fields);
        }
        const created = {
            id: this.data.next++,
            owner: user.id,
            ...fields,
            status: 'draft',
            rejections: 0,
            log: [],
        };
        this.data.requests.unshift(created);
        return created;
    }
    submit(user, request) {
        if (!this.edits(user, request)) throw new Refusal('제출할 수 없는 신청입니다.');
        const again = request.status === 'rejected';
        request.status = user.role === 'staff' ? 'submitted' : 'review';
        this.#note(request, user, again ? '다시 제출' : '제출');
    }
    approve(user, request) {
        if (!this.decides(user, request)) throw new Refusal('결재할 수 없는 신청입니다.');
        const enough = user.role === 'finance' || request.amount <= LEAD_LIMIT;
        const instead = request.status === 'submitted' && user.role === 'finance';
        request.status = enough ? 'approved' : 'review';
        this.#note(request, user, instead ? '대신 승인' : '승인');
    }
    reject(user, request, reason) {
        if (!this.decides(user, request)) throw new Refusal('결재할 수 없는 신청입니다.');
        const why = (reason ?? '').trim();
        if (why.length < 5) throw new Refusal('반려하는 이유를 5자 이상 적으세요.');
        request.status = 'rejected';
        request.rejections += 1;
        this.#note(request, user, '반려', why);
    }
    withdraw(user, request) {
        if (!this.withdraws(user, request)) throw new Refusal('거둘 수 없는 신청입니다.');
        request.status = 'draft';
        this.#note(request, user, '거두기');
    }
    pay(user, request) {
        if (!this.pays(user, request)) throw new Refusal('지급할 수 없는 신청입니다.');
        request.status = 'paid';
        this.#note(request, user, '지급');
    }
    remove(user, request) {
        if (!this.removes(user, request)) throw new Refusal('지울 수 없는 신청입니다.');
        this.data.requests = this.data.requests.filter((one) => one !== request);
    }
    copy(user, request) {
        if (request.owner !== user.id) throw new Refusal('복사할 수 없는 신청입니다.');
        const { title, amount, category, memo } = request;
        return this.save(user, { title: `${title.slice(0, 35)} (복사)`, amount, category, memo });
    }
    away(user, on) {
        if (user.role !== 'lead') throw new Refusal('팀장만 바꿀 수 있습니다.');
        user.away = on;
    }
}
