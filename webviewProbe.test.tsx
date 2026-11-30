import { expect, open, test } from "nsh/test";
import { seen } from "./src/ui/webviewProbe";

// The sign-in page was blank for twenty builds because the shared web view had no height of its
// own: `[view] webview 360x0` inside a `360x718` frame, so the page laid itself out in a viewport
// zero points tall. This pins the rule down without a phone: a child of a sized parent does not
// inherit that height, and giving the web view its own size is what makes it fill the frame.
test("a web view fills the frame only when it is given a size", async () => {
  await open("./src/ui/webviewProbe.tsx");
  expect(seen.unsized).not.toBeNull();
  expect(seen.sized).not.toBeNull();
  expect(seen.unsized?.h).toBe(0);
  expect(seen.sized?.h).toBe(300);
  expect(seen.sized?.w).toBe(360);
});
