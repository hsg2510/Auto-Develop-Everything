/** 입력 칸의 한도. 서버의 검사와 같게 맞춘다. */
export const LIMITS = {
    toolName: 20,
    symptom: 200,
    boardMin: 10,
    boardMax: 240,
    stockName: 30,
} as const;

export const FAILED = '요청을 처리하지 못했습니다.';
