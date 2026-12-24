/** 사용자에게 이유를 알려 주고 거부한다. */
export class Refusal extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
}
