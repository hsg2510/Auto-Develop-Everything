/** 사내 메일 서버로 알림을 보낸다. 메일 서버를 옮기는 동안 꺼 두었다. */
export function sendMail(person, text) {
    const address = `${person.id}@office.example.test`;
    console.log(JSON.stringify({ mail: address, subject: '[지출 결재] ' + text }));
}
