const AT_ONCE = 20;

/**
 * Asks about a few elements at a time. Every request has a time limit of its own, and with hundreds
 * of them on their way the first would run out before anybody could look at its answer.
 */
export async function inTurns<Item, Answer>(
    items: Iterable<Item>,
    ask: (item: Item) => Promise<Answer>
): Promise<Answer[]> {
    const waiting = [...items].entries();
    const answers: Answer[] = [];
    const work = async () => {
        for (const [index, item] of waiting) answers[index] = await ask(item);
    };
    await Promise.all(Array.from({ length: AT_ONCE }, work));
    return answers;
}
