import { expect, open, test } from "nsh/test";

// A cold start opens on the board column with nothing picked: the first screen is the column
// itself, and the thread column keeps its empty-state mark until the reader taps a board. Opening
// a board at launch is deliberately not done — the column is the landing screen.
test("a cold start stays on the board column, nothing picked", async () => {
  const app = await open("./App.tsx", { width: 1200 });
  // Signed out, the column invites sign-in instead of listing boards; no forum has been picked.
  expect(app.texts()).toContain("登录论坛后可管理板块");
  expect(app.texts()).not.toContain("Discovery");
  // Nothing is open: the thread column shows the empty-state mark, and no board's order/filter
  // controls are drawn above it.
  expect(app.texts()).toContain("选择一个版块以查看帖子。");
  expect(app.texts()).not.toContain("按回帖时间");
});

// The two forums' faces live in one 用户 button now: the popover is the only way to either account.
test("the 用户 button collects both forums' faces in one popover", async () => {
  const app = await open("./App.tsx", { width: 1200 });
  // Signed out, both faces are that forum's sign-in entry.
  expect(app.layout("label:登录 Chiphell")).toBeNull();
  await app.press("label:用户");
  expect(app.layout("label:登录 Chiphell")).not.toBeNull();
});
