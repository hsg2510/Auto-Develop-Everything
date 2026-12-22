import { z } from 'zod';
import type { Page } from 'playwright';
import { markerSchema } from '@ade/contracts';
import type { MarkerReading } from '@ade/ports';
import { clean, within } from './privacy.js';

// Serialized by Playwright. Keep it free of host captures.
function regionsWith(marker: string) {
    // The ordinal must end here: ade-abcdef-1 is not a part of ade-abcdef-12.
    const pattern = new RegExp(`(?<![a-z0-9])${marker}(?![a-z0-9])`);
    const records = 'tr,li,article,[role=row],[role=listitem],[role=article]';
    const fields =
        'input,textarea,select,option,[contenteditable]:not([contenteditable=false]),[role=textbox],script,style,template,noscript';
    const live = '[role=status],[role=alert],[role=log],output,[aria-live]:not([aria-live=off])';
    const visible = { opacityProperty: true, visibilityProperty: true };
    const texts = (root: Node) => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const found: { parent: Element; text: string }[] = [];
        while (walker.nextNode()) {
            const parent = walker.currentNode.parentElement;
            if (parent && !parent.closest(fields) && parent.checkVisibility(visible))
                found.push({ parent, text: walker.currentNode.textContent ?? '' });
        }
        return found;
    };
    const regions = new Set<Element>();
    for (const { parent, text } of texts(document.body)) {
        if (!pattern.test(text)) continue;
        const record = parent.closest(records);
        // An announcement such as "could not save" names the record without being one.
        if (record || !parent.closest(live)) regions.add(record ?? parent);
    }
    return [...regions].map((region) =>
        texts(region)
            .map((item) => item.text)
            .join(' ')
    );
}

export async function locateMarker(
    page: Page,
    origin: string,
    marker: string
): Promise<MarkerReading> {
    const frames = page
        .frames()
        .filter((frame) => frame.url() === 'about:srcdoc' || within(frame.url(), origin));
    const found = await Promise.all(
        frames.map(async (frame) =>
            z.array(z.string()).parse(await frame.evaluate(regionsWith, marker))
        )
    );
    const regions = found.flat().map((region) => clean(region, 400));
    return { matches: regions.length, regions };
}
export function validMarker(marker: string): boolean {
    return markerSchema.safeParse(marker).success;
}
