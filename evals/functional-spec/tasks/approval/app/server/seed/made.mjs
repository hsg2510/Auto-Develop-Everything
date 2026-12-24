const DECISIONS = ['승인', '반려', '보완 요청', '보류'];

/** 짧게 적은 처리 기록을 신청에 붙인다. line의 앞에서부터 승인한 것으로 채운다. */
function made(request) {
    const { line = [], log = [], status } = request;
    const lastSubmit = log.findLastIndex((entry) => entry[2].endsWith('제출'));
    const signs = log.slice(lastSubmit + 1).filter((entry) => entry[2].startsWith('승인'));
    const approvals = signs.map(([, who], at) => ({ step: line[at], who }));
    return {
        memo: '',
        overReason: '',
        urgent: false,
        over: false,
        counted: request.amount,
        rejections: log.filter((entry) => entry[2] === '반려').length,
        askedAmount: status === 'supplement' ? request.amount : undefined,
        financeBy: approvals.find(({ step }) => step === 'finance')?.who,
        order: request.id,
        version: 1 + log.length,
        ...request,
        line,
        at: approvals.length,
        approvals,
        log: log.map(([on, who, what, why = '']) => ({
            on,
            who,
            what,
            why,
            decision: DECISIONS.some((one) => what.startsWith(one)),
        })),
    };
}
export const expense = (request) =>
    made({ kind: 'expense', category: '비품', receipt: `R-${1000 + request.id}`, ...request });
export const card = (request) => made({ kind: 'card', ...request });
export const trip = (request) => made({ kind: 'trip', ...request });
