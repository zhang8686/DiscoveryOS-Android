import { expect, open, test } from "nsh/test";
import { LOGIN_HEADER_H } from "./src/ui/loginLayout";

// Regression: the page frame must MOVE when the sheet opens.
//
// An nsh component body runs once. The frame's position used to be computed there, from
// `webLoginOpen()` and `windowSize()`, so it froze at its start-up "parked below the window"
// spot: opening the sheet changed nothing but the effect's log line, and the field log showed
// `[view] frame 360x698 at 0,840 hidden` once and never again — while the page itself had
// loaded, laid out and reported a full viewport underneath. The frame is now built by a
// function the JSX calls on every render, so this test watches the layout the engine actually
// applies: off screen (no layout at all) while closed, just under the sheet's header while
// open, and off screen again on close.
test("the page frame sits under the header while the sheet is open, and nowhere while it is closed", async () => {
  const app = await open("./App.tsx");

  // Parked a full window below: the engine reports no layout for it at all.
  expect(app.layout("id:siteViewFrame")).toBeNull();

  await app.press("label:用户");
  await app.press("label:登录 Chiphell");
  await app.press("label:打开站内登录页");

  const shown = app.layout("id:siteViewFrame");
  expect(shown).not.toBeNull();
  expect(shown!.y).toBe(LOGIN_HEADER_H);
  expect(shown!.hidden).toBe(false);
  expect(shown!.width).toBeGreaterThan(0);
  expect(shown!.height).toBeGreaterThan(0);

  await app.press("label:关闭登录页");

  expect(app.layout("id:siteViewFrame")).toBeNull();
});
