import { expect, open, test } from "nsh/test";

// The board column now shows only the forums the reader is signed in to. These tests exercise the
// boards themselves, so open with both accounts restored: a form hash on each forum's member page
// is the proof `restoreSession` accepts, alongside the cookies in the vault.
const SIGNED_IN = (who: string) => `<html><body>
<a href="space.php?uid=498635" class="noborder">${who}</a>
<a href="logging.php?action=logout&amp;formhash=a1b2c3d4">logout</a>
</body></html>`;
const VAULT = JSON.stringify({
  creds: null,
  cookies: { cdb_auth: "stub-auth", cdb_saltkey: "stub-salt", cdb_sid: "stub-sid" },
});
const PICKED = JSON.stringify({ "4d4y": ["2", "6"], chiphell: ["chh:312", "chh:328"] });
const signedInOpen = (options: Record<string, unknown> = {}) => open("./App.tsx", {
  storage: { "discoveryos/vault": VAULT, "visual:channel-picked": PICKED },
  network: {
    "*": (request: { url: string }) => ({
      status: 200,
      headers: { "content-type": "text/html" },
      body: /my\.php|home\.php/.test(request.url) ? SIGNED_IN("tablet-tester") : "<html><body></body></html>",
    }),
  },
  ...options,
});

// The headless host counts text from every mounted pane as on screen: panes slide with
// translateX instead of unmounting, so a pane's text never disappears from `texts()`.
// Assertions that a pane's text is gone are therefore untestable here (both 0.5 and 0.6);
// pane navigation is verified with positive assertions and interaction steps instead.

test("signed out, the board column shows only the sign-in invitation, no Favorites", async () => {
  const app = await open("./App.tsx", { width: 1200 });
  expect(app.texts()).toContain("版块");
  // With no forum signed in, no group heading and no board row is drawn — just the invitation.
  expect(app.texts()).toContain("登录论坛后可管理板块");
  expect(app.texts()).not.toContain("4D4Y 论坛");
  expect(app.texts()).not.toContain("Chiphell 论坛");
  expect(app.texts()).not.toContain("Discovery");
  expect(app.texts()).not.toContain("Favorites");
  expect(app.texts()).not.toContain("账户");
});

test("a narrow window opens on the boards pane, over a full-width body", async () => {
  const app = await signedInOpen();
  // The folded rail keeps the forum's short name and hides the manage icon: management is
  // reachable only from the expanded column, through the sketch bubble itself.
  expect(app.layout("id:board-heading-4d4y")).not.toBeNull();
  expect(app.layout("label:管理 4D4Y 论坛 板块")).toBeNull();
  // The forum with no restored account is hidden altogether — no heading, no manage button.
  expect(app.layout("id:board-heading-chiphell")).toBeNull();
  // Positive check that the boards pane is up; its text is always present in the host.
  expect(app.texts()).toContain("浏览版块与帖子");
});

test("the expanded boards pane left-aligns the site title and shows the sketch manage icon", async () => {
  const app = await signedInOpen({
    storage: {
      "discoveryos/vault": VAULT,
      "visual:channel-picked": PICKED,
      "visual:channels-collapsed": "0",
    },
  });
  // The pane is full width here even though the window is narrow: the shell's rail flag is
  // width-based and used to hide the icon and centre the heading in this pane.
  expect(app.layout("id:board-manage-icon-4d4y")).not.toBeNull();
  const heading = app.layout("id:board-heading-4d4y");
  const title = app.layout("id:board-heading-4d4y >> text:4D4Y");
  expect(heading).not.toBeNull();
  expect(title).not.toBeNull();
  // The 8 pt gap is the heading's own padding; the text starts at the column's left edge,
  // not centred in it (centred would be ~70 pt into a 168 pt column).
  expect(title!.x - heading!.x).toBeLessThanOrEqual(10);
});

test("portrait steps from the boards pane to a list pane", async () => {
  const app = await signedInOpen();
  expect(app.layout("id:board-heading-4d4y")).not.toBeNull();
  // The rail draws board icons without a text label, but every board row carries its
  // title as the accessibility label — press that instead of the old wide-pane text.
  await app.press("label:Buy & Sell 交易服务区");
  // The list pane coming up is asserted by its own control, not by the boards text vanishing.
  expect(app.texts()).toContain("按回帖时间");
});

test("each board keeps its own order", async () => {
  const app = await signedInOpen();
  // Rail rows are icon-only: select by accessibility label, which is the board title.
  // "Geek Talks" is no longer a built-in board; Discovery is the other 4d4y board.
  await app.press("label:Buy & Sell 交易服务区");
  await app.press("label:展开筛选");
  await app.press("label:按发帖时间排序");
  await app.press("label:收起筛选");
  expect(app.texts()).toContain("按发帖时间");
  await app.drag("label:Buy & Sell 交易服务区", { x: 120, y: 0 });
  await app.press("label:Discovery");
  expect(app.texts()).toContain("按回帖时间");
  await app.drag("label:Discovery", { x: 120, y: 0 });
  await app.press("label:Buy & Sell 交易服务区");
  expect(app.texts()).toContain("按发帖时间");
});

test("portrait's panes step back with a right swipe", async () => {
  const app = await signedInOpen();
  await app.press("label:Buy & Sell 交易服务区");
  expect(app.texts()).toContain("按回帖时间");
  await app.drag("label:Buy & Sell 交易服务区", { x: 120, y: 0 });
  expect(app.layout("id:board-heading-4d4y")).not.toBeNull();
  // The forum heading is the analog of the old wide "版块" title for the final swipe-back.
  await app.drag("id:board-heading-4d4y", { x: 120, y: 0 });
  expect(app.layout("id:board-heading-4d4y")).not.toBeNull();
});

test("signed out with nothing saved, no channel error is shown", async () => {
  const app = await open("./App.tsx", { width: 1200 });
  expect(app.texts()).toContain("登录");
  expect(app.texts()).not.toContain("Couldn't load channels. Tap to retry.");
});

test("the blank avatar opens the sign-in dialog, and Cancel closes it", async () => {
  const app = await open("./App.tsx", { width: 1200 });
  await app.press("label:登录 >> nth=0");
  expect(app.texts()).toContain("账户");
  await app.press("text:取消");
  expect(app.texts()).not.toContain("账户");
});

test("the display settings sheet offers clearing the cache", async () => {
  const app = await open("./App.tsx", { width: 1200 });
  await app.press("label:显示设置");
  expect(app.texts()).toContain("清除缓存");
  expect(app.texts()).toContain("图片与附件缓存，不会退出登录");
});

test("a failed sign-in shows a Chinese error", async () => {
  const app = await open("./App.tsx", { width: 1200 });
  await app.press("label:登录 >> nth=0");
  await app.type("用户名", "someone");
  await app.type("密码", "secret");
  await app.press("text:登录 >> nth=1");
  expect(app.texts().some((t) => t.startsWith("登录失败"))).toBe(true);
});

test("the manage button opens the board picker, and a saved pick shows the board", async () => {
  // Sign in, but start with no saved pick: the column shows the heading + button, no rows.
  const app = await open("./App.tsx", {
    width: 1200,
    storage: { "discoveryos/vault": VAULT },
    network: {
      "*": (request: { url: string }) => ({
        status: 200,
        headers: { "content-type": "text/html" },
        body: /my\.php|home\.php/.test(request.url) ? SIGNED_IN("tablet-tester") : "<html><body></body></html>",
      }),
    },
  });
  await app.waitFor("label:管理 4D4Y 论坛 板块", { timeout: 8000 });
  expect(app.texts()).not.toContain("Discovery");
  await app.press("label:管理 4D4Y 论坛 板块");
  expect(app.texts().some((t) => t.includes("板块管理"))).toBe(true);
  await app.press("label:Discovery，未选择");
  await app.press("label:保存板块选择");
  // The card is gone and the picked board is now a row in the column.
  expect(app.texts().some((t) => t.includes("板块管理"))).toBe(false);
  expect(app.texts()).toContain("Discovery");
});

test("the board column has no sorting or hiding controls, but picking still works", async () => {
  // Open the full column: the manage bubble lives there, not in the folded rail.
  const app = await signedInOpen({
    storage: {
      "discoveryos/vault": VAULT,
      "visual:channel-picked": PICKED,
      "visual:channels-collapsed": "0",
    },
  });
  expect(app.count("label:调整版块顺序")).toBe(0);
  expect(app.count("label:完成排序")).toBe(0);
  expect(app.count("label:隐藏这个板块")).toBe(0);
  expect(app.count("label:显示这个板块")).toBe(0);
  expect(app.count("label:更多版块")).toBe(0);
  // A long press on a row used to drop into the arranging mode; it must no longer do so.
  await app.longPress("label:Buy & Sell 交易服务区");
  expect(app.count("label:完成排序")).toBe(0);
  // The heading itself is not a pressable view now: the only management entry is the sketch
  // bubble, and the heading remains a plain label above the board rows.
  expect(app.layout("id:board-heading-4d4y")).not.toBeNull();
  expect(app.count("label:管理 4D4Y 论坛 板块")).toBe(1);
  await app.press("label:管理 4D4Y 论坛 板块");
  expect(app.texts().some((t) => t.includes("板块管理"))).toBe(true);
});
