import { expect, test } from "nsh/test";
import { siteTag } from "./ThreadRow";

// The history lists both boards' threads in one trail; each row names the forum it came from,
// so the tag has to be the board's own name and nothing at all for a row that has no board.
test("a history row names the forum it came from", () => {
  expect(siteTag("4d4y")).toBe("4D4Y");
  expect(siteTag("chiphell")).toBe("CHH");
});

test("a row that is not from the history carries no tag", () => {
  expect(siteTag(undefined)).toBe("");
});
