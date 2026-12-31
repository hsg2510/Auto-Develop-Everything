/** The user has to do something before the provider can answer. The code says what. */
export class SetupRequired extends Error {}
/** What the user has to do is to sign in. */
export class LoginRequired extends SetupRequired {}
