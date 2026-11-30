import { expect, test } from "nsh/test";
import { cardBackTarget, isSameTap, keepCardOnSiteChange } from "./cardReturn";

test("a 4d4y card list still steps back onto the 4d4y account card", () => {
  expect(cardBackTarget("4d4y")).toBe("4d4y");
});

test("a Chiphell card list steps back to the home screen, opening no card", () => {
  // Re-opening CHH's card raced the board-column rebuild its own list triggers and showed the
  // other forum's account. The back arrow now stops on the boards instead.
  expect(cardBackTarget("chiphell")).toBe(null);
});

test("a list not opened from a card opens no card either", () => {
  expect(cardBackTarget(null)).toBe(null);
});

test("a pass-through press in the same tap stands down, a later press does not", () => {
  expect(isSameTap(1000, 900)).toBe(true);
  expect(isSameTap(1200, 900)).toBe(false);
  expect(isSameTap(1000, 0)).toBe(false);
});

test("a freshly opened card survives a site change, an older one does not", () => {
  expect(keepCardOnSiteChange(1000, 900, 600, true)).toBe(true);
  expect(keepCardOnSiteChange(1700, 900, 600, true)).toBe(false);
  expect(keepCardOnSiteChange(1000, 900, 600, false)).toBe(false);
});
