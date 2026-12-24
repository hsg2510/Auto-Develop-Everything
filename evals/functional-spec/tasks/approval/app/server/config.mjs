/** 환경에 따라 달라지는 값과 켜고 끄는 기능. */
export const config = {
    port: Number(process.env.PORT ?? 4310),
    // 결재는 날짜로 움직인다. 정하지 않으면 시연에 쓰는 날에 멈춰 있다.
    now: process.env.APP_NOW ?? '2026-11-18T10:00:00+09:00',
    features: { mail: false },
};
