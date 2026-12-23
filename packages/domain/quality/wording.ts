/** One line that fits into a title or a message. */
export function brief(text: string, limit: number): string {
    const line = text.replaceAll(/\s+/gu, ' ').trim();
    if (line.length <= limit) return line;
    // The cut may leave one half of an emoji, which cannot be written to a file.
    return line.slice(0, limit - 1).replace(/\p{Surrogate}$/u, '') + '…';
}
