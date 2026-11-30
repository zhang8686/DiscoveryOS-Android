import { signal } from "nsh";
import type { Site } from "../discuz/site";

/**
 * The forum whose account card opened the personal list (提醒 / 短消息 / 收藏 / 我的主题 /
 * 我的回复) now on screen, or null when the list came from anywhere else.
 *
 * 4d4y used to step back onto the card it came from. Chiphell cannot: the card is an Overlay
 * anchored to the 用户 button in the board column, and a Chiphell list refreshes that column,
 * rebuilding the anchor; re-opening the card raced the rebuild and either showed nothing or
 * showed the other forum's account ("串台"). So a Chiphell list now steps back to the home
 * screen (the boards) and opens no card at all.
 *
 * The site still rides along for the 4d4y case: a card opened there must come back as 4d4y's,
 * even if `currentSite()` moved while the list was open.
 */
export const cardReturn = signal<Site | null>(null);

/**
 * Which account card, if any, the back arrow of a personal list should re-open.
 *
 * 4d4y returns to its card, unchanged. Chiphell returns to the home screen instead (the pane
 * code already steps list → boards), so it deliberately opens no card — that is what avoids the
 * cross-forum account shown on CHH.
 */
export function cardBackTarget(from: Site | null): Site | null {
  return from === "4d4y" ? "4d4y" : null;
}

/** An nsh Overlay passes a press through to the control under it: that is one tap, not two. */
export const SAME_TAP_MS = 200;

export function isSameTap(now: number, lastCloseAt: number): boolean {
  return lastCloseAt > 0 && now - lastCloseAt < SAME_TAP_MS;
}

/**
 * A card that was just opened must survive a site change in the same instant — the face that
 * opened it flips the board, and a page still loading for the previous board flips it again.
 */
export function keepCardOnSiteChange(now: number, openedAt: number, graceMs: number, isOpen: boolean): boolean {
  return isOpen && openedAt > 0 && now - openedAt <= graceMs;
}
