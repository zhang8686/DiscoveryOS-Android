import { signal, Storage } from "nsh";
import type { Site } from "../discuz/site";

/**
 * The boards the reader chose to keep in the column, per forum. A site with no saved key has not
 * been chosen yet: its heading (with the manage button) is drawn but no board rows are, so the
 * reader is invited to pick. An empty array means the reader deliberately picked none — also no
 * rows. Both cases are "unselected" to the column, but only the first is a first visit.
 *
 * Kept as one record so signing out of a forum never touches the other forum's choice.
 */
export type PickedChannels = Partial<Record<Site, string[]>>;

const STORE = "visual:channel-picked";

export const pickedChannels = signal<PickedChannels>({});

Storage.getItem(STORE).then((v) => {
  if (!v) return;
  try {
    const parsed = JSON.parse(v) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
    const out: PickedChannels = {};
    for (const site of ["4d4y", "chiphell"] as Site[]) {
      const ids = (parsed as Record<string, unknown>)[site];
      if (Array.isArray(ids)) out[site] = ids.filter((x): x is string => typeof x === "string");
    }
    pickedChannels.set(out);
  } catch { /* a stale value simply means nothing has been picked */ }
}).catch(() => undefined);

/** Whether the reader has chosen at least one board on `site`. */
export function hasPicked(site: Site): boolean {
  return (pickedChannels()[site]?.length ?? 0) > 0;
}

/** Saves a forum's picked board ids; an empty list is a real (empty) choice. */
export function savePicked(site: Site, ids: string[]): void {
  pickedChannels.set({ ...pickedChannels(), [site]: [...ids] });
  Storage.setItem(STORE, JSON.stringify(pickedChannels())).catch(() => undefined);
}
