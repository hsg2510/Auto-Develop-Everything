import { Refusal } from './web.mjs';

const everyone = ['member', 'volunteer', 'librarian'];

/** 보거나 할 수 있는 역할을 함께 적어 화면과 동작을 만든다. */
export function screen(path, roles, show) {
    return {
        method: 'GET',
        path,
        answer: ({ user, params, query }) => {
            if (!roles.includes(user.role)) throw new Refusal('볼 수 없는 화면입니다', 403);
            return show({ user, id: params.id, query });
        },
    };
}
/** 일을 마치면 message를 보여 주고 back 화면으로 간다. work가 글을 돌려주면 그 글을 보여 준다. */
export function action(path, roles, { back, message, work }) {
    return {
        method: 'POST',
        path,
        answer: ({ user, params, form, say, go }) => {
            if (!roles.includes(user.role)) throw new Refusal('할 수 없는 일입니다', 403);
            const said = work({ user, id: params.id, form });
            say(typeof said === 'string' ? said : message);
            go(back.replace(':id', params.id));
        },
    };
}
export { everyone };
