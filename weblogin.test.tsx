import { expect, open, test } from "nsh/test";

// Regression: the sign-in page and the native card screen must never be on screen together.
// The cards are a full-screen opaque layer; while the page sheet is up they were stacked behind
// it and, on the field runtime, the page never appeared above them at all. The sheet replaces
// them, and closing the sheet brings them back.
test("the page sheet replaces the native cards, and closing it brings them back", async () => {
  const app = await open("./App.tsx");
  // The two faces now live in the 用户 button's popover: open it, then pick Chiphell's.
  await app.press("label:用户");
  await app.press("label:登录 Chiphell");
  expect(app.texts()).toContain("在 App 内登录（推荐）");
  await app.press("label:打开站内登录页");
  // The sheet is up: its header controls exist and the opaque card page has stepped aside.
  expect(app.texts()).toContain("已完成登录");
  expect(app.texts()).not.toContain("在 App 内登录（推荐）");
  await app.press("label:关闭登录页");
  expect(app.texts()).toContain("在 App 内登录（推荐）");
});
