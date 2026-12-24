const KNOWN = ['laser', 'waitlist', 'night'];

/** WORKSHOP_FLAGS에 쉼표로 적은 기능만 켠다. */
export function readFlags(text = process.env.WORKSHOP_FLAGS ?? '') {
    const chosen = new Set(text.split(',').map((name) => name.trim()));
    return Object.fromEntries(KNOWN.map((name) => [name, chosen.has(name)]));
}
