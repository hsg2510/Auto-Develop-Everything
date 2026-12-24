import { KINDS, RULES } from '../config/clinic.mjs';
import { Refusal } from '../web/refusal.mjs';

const text = (value) => (value ?? '').trim();

/** 문진표의 글자를 답으로 바꾼다. 빠진 답이 있으면 거부한다. */
export function readAnswers(kind, form) {
    const answers = {
        since: text(form.since),
        allergy: form.allergy,
        allergyDetail: form.allergy === 'yes' ? text(form.allergyDetail) : '',
        medicine: text(form.medicine),
    };
    if (kind === 'first' && answers.since === '') throw new Refusal('언제부터 아팠는지 적으세요.');
    if (kind === 'shot') {
        const temperature = Number(text(form.temperature));
        if (!(temperature >= 34 && temperature <= 42))
            throw new Refusal('체온은 34도에서 42도 사이로 적으세요.');
        answers.temperature = temperature;
    }
    if (!['none', 'yes'].includes(answers.allergy))
        throw new Refusal('알레르기가 있는지 고르세요.');
    if (answers.allergy === 'yes' && answers.allergyDetail === '')
        throw new Refusal('어떤 알레르기인지 적으세요.');
    return answers;
}
export function hasFever(answers) {
    return answers?.temperature >= RULES.fever;
}
/** 접수대와 의사가 눈여겨봐야 하는 답인지. */
export function needsCare(answers) {
    return answers?.allergy === 'yes' || hasFever(answers);
}
/** 도착으로 바꾸지 못하는 이유. */
export function arrivalRefusal({ kind, answers }) {
    if (kind === 'shot' && !answers) return '문진표를 먼저 받으세요.';
    if (kind === 'shot' && hasFever(answers))
        return '열이 있어 오늘은 접종할 수 없습니다. 예약을 취소하고 다시 잡아 주세요.';
    return;
}
export function formState({ kind, answers }) {
    if (!KINDS[kind].needsForm) return '필요 없음';
    if (!answers) return '아직 안 냄';
    return needsCare(answers) ? '냄 · 확인 필요' : '냄';
}
