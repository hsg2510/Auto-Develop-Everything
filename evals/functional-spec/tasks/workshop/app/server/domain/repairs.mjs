import { canBePicked, canBeUrgent, REPAIR_KINDS, repairFee } from '../../public/fees.js';
import { Refusal } from '../web.mjs';

const AT_ONCE = 2;
const AGREED = 20_000;
const STOPPED_FEE = 3000;
export const SHOP = 'shop';
export const REPAIR_STATE = {
    waiting: '차례를 기다립니다',
    working: '고치는 중',
    asking: '부품값을 여쭙니다',
    done: '다 고쳤습니다',
    stopped: '그만두었습니다',
    picked: '찾아갔습니다',
};
const FINISHED = ['picked'];

function checked(form) {
    const name = String(form.name ?? '').trim();
    const trouble = String(form.trouble ?? '').trim();
    if (!REPAIR_KINDS[form.kind] || name.length === 0 || name.length > 40) {
        throw new Refusal('물건 이름과 종류를 적어 주세요.');
    }
    if (trouble.length === 0 || trouble.length > 200) {
        throw new Refusal('고장 난 곳을 200자까지 적어 주세요.');
    }
    const pickup = Boolean(form.pickup) && canBePicked(form);
    const address = pickup ? String(form.address ?? '').trim() : '';
    if (pickup && !address) throw new Refusal('가지러 갈 주소를 적어 주세요.');
    return {
        kind: form.kind,
        name,
        trouble,
        address,
        parts: Boolean(form.parts),
        urgent: Boolean(form.urgent) && canBeUrgent(form),
        cost: repairFee(form),
    };
}

export class Repairs {
    constructor({ data, events }) {
        this.data = data;
        this.events = events;
    }
    find(id) {
        const found = this.data.repairs.find((one) => one.id === Number(id));
        if (!found) throw new Refusal('없는 수리입니다', 404);
        return found;
    }
    receive(user, form) {
        const repair = { id: this.data.next++, who: user.id, state: 'waiting', ...checked(form) };
        this.data.repairs.push(repair);
        return repair;
    }
    receiveTool(tool) {
        this.data.repairs.push({
            id: this.data.next++,
            who: SHOP,
            tool: tool.id,
            state: 'waiting',
            kind: tool.kind === 'power' ? 'electric' : 'hand',
            name: tool.name,
            trouble: '카운터에서 상한 채 받음',
            address: '',
            parts: true,
            urgent: false,
            cost: 0,
        });
    }
    of(user, all) {
        return this.data.repairs.filter(
            (one) => one.who === user.id && (all || !FINISHED.includes(one.state))
        );
    }
    /** 고칠 차례. 급한 수리가 먼저고, 그다음은 접수한 차례다. */
    line() {
        return this.data.repairs
            .filter((one) => one.state === 'waiting')
            .toSorted((a, b) => Number(b.urgent) - Number(a.urgent) || a.id - b.id);
    }
    ahead(repair) {
        return this.line().indexOf(repair);
    }
    open() {
        const active = this.data.repairs.filter(
            (one) => one.state !== 'waiting' && !FINISHED.includes(one.state)
        );
        return [...active, ...this.line()];
    }
    withdraw(user, repair) {
        if (repair.who !== user.id || repair.state !== 'waiting') {
            throw new Refusal('거둘 수 없는 수리입니다.');
        }
        this.data.repairs = this.data.repairs.filter((one) => one !== repair);
    }
    must(repair, ...states) {
        if (!states.includes(repair.state)) throw new Refusal('지금은 할 수 없는 일입니다.');
    }
    take(user, repair) {
        this.must(repair, 'waiting');
        const mine = this.data.repairs.filter(
            (one) => one.by === user.id && ['working', 'asking'].includes(one.state)
        );
        if (mine.length >= AT_ONCE) throw new Refusal(`한 번에 ${AT_ONCE}건까지 맡습니다.`);
        repair.state = 'working';
        repair.by = user.id;
    }
    /** 미리 좋다고 한 사람에게는 정한 금액까지 다시 묻지 않는다. */
    price(repair, amount) {
        this.must(repair, 'working');
        const value = Number(amount);
        if (!Number.isInteger(value) || value < 100 || value > 200_000) {
            throw new Refusal('부품값은 100원부터 200,000원까지 적어 주세요.');
        }
        if (repair.who === SHOP || (repair.parts && value <= AGREED)) repair.cost += value;
        else {
            repair.state = 'asking';
            repair.asked = value;
        }
        return repair.state === 'asking';
    }
    answer(user, repair, yes) {
        this.must(repair, 'asking');
        if (repair.who !== user.id) throw new Refusal('내 수리가 아닙니다.');
        repair.state = yes ? 'working' : 'stopped';
        repair.cost = yes ? repair.cost + repair.asked : STOPPED_FEE;
    }
    finish(repair) {
        this.must(repair, 'working');
        repair.state = repair.who === SHOP ? 'picked' : 'done';
        this.events.emit('repair.done', { repair });
    }
    handOver(repair) {
        this.must(repair, 'done', 'stopped');
        repair.state = 'picked';
    }
}
