/** 어린이 회원은 kid로 구분한다. */
export function people() {
    const member = (id, name, more = {}) => ({
        id,
        name,
        role: 'member',
        kid: false,
        fee: 0,
        blockedUntil: 0,
        missed: 0,
        roomsBlockedUntil: 0,
        remind: true,
        keepHistory: true,
        ...more,
    });
    return [
        member('gaon', '정가온'),
        member('narin', '문나린'),
        member('haru', '배하루', { missed: 1 }),
        member('dodam', '서도담'),
        member('seojin', '윤서진', { fee: 1500 }),
        member('byeol', '한별', { kid: true }),
        member('ian', '최이안', { kid: true }),
        { id: 'serim', name: '오세림', role: 'volunteer' },
        { id: 'haram', name: '유하람', role: 'librarian' },
    ];
}
