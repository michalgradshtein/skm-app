/** Two POI names count as the same when they match after trimming, collapsing spaces and ignoring case. */
export const normName = (s: string | undefined | null) => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();
export const sameName = (a: string | undefined | null, b: string | undefined | null) => !!normName(a) && normName(a) === normName(b);
