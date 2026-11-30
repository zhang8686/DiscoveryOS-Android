import { expect, test } from "nsh/test";
import { builtinChannels, withTodayCounts } from "./channels";
import { parseChannelsChiphell, parseChannelsChiphellMobile } from "./parse";
import { channelIcon } from "../ui/channelIcon";

// `forum.php` as served (two boards of the 社区 page, one row each).
const PAGE = `
<div class="bm bmw  flg cl">
<div id="category_3" class="bm_c">
<table cellspacing="0" cellpadding="0" class="fl_tb">
<tr><td class="fl_g" width="24.9%">
<div class="fl_icn_g">
<a href="forum-312-1.html" title="自由水世界2024"><svg width="31" height="29"><path fill="#fdc910" d="M31 13z"/></svg></a>
</div>
<dl>
<dt><a href="forum-312-1.html">自由水世界2024</a><em class="xw0 xi1" title="今日"> (561)</em></dt>
<dd><em>主题: <span title="104203">10万</span></em>, <em>帖数: <span title="3390319">339万</span></em></dd><dd>
<a href="forum.php?mod=redirect&amp;tid=2921398&amp;goto=lastpost#lastpost">最后发表: 2026-11-28 13:08</a>
</dd>
</dl>
</td>
<td class="fl_g" width="24.9%">
<div class="fl_icn_g">
<a href="forum-328-1.html" title="交易区"><svg width="31" height="29"><path fill="#fdc910" d="M31 13z"/></svg></a>
</div>
<dl>
<dt><a href="forum-328-1.html">交易区</a><em class="xw0 xi1" title="今日"> (44)</em></dt>
<dd><em>主题: 1877</em>, <em>帖数: <span title="24237">2万</span></em></dd><dd>
<a href="forum.php?mod=redirect&amp;tid=2921615&amp;goto=lastpost#lastpost">最后发表: 2026-11-28 13:10</a>
</dd>
</dl>
</td></tr></table>
</div>
</div>`;

test("Chiphell's index names each board's today count", () => {
  const rows = parseChannelsChiphell(PAGE);
  expect(rows.length).toBe(2);
  expect(rows[0].id).toBe("312");
  // The title is the board's own, cleaned of the year the way every channel title is.
  expect(rows[0].title).toContain("自由水世界");
  expect(rows[0].newPosts).toBe(561);
  expect(rows[1].id).toBe("328");
  expect(rows[1].newPosts).toBe(44);
});

test("those counts reach the `chh:` channels, which are named by fid + prefix", () => {
  // The bug: the page says `312`, the channel is `chh:312`; a plain id comparison matched nothing,
  // so both Chiphell boards showed no number beside their icon.
  const boards = withTodayCounts(builtinChannels("chiphell"), parseChannelsChiphell(PAGE));
  const byId = new Map(boards.map((b) => [b.id, b]));
  expect(byId.get("chh:312")!.newPosts).toBe(561);
  expect(byId.get("chh:328")!.newPosts).toBe(44);
  // 4d4y's ids are bare fids already, so the same call leaves its numbers as before.
  const four = withTodayCounts(builtinChannels("4d4y"), [{ id: "2", title: "Discovery", description: "", newPosts: 7 }]);
  expect(four[0].newPosts).toBe(7);
  expect(four[1].newPosts).toBe(0);
});

test("the board manager offers every board on each forum's home page", () => {
  // The picker used to show only two per forum: the built-in list held two, and the served page
  // was read only for their counts. The lists now mirror the two mobile home pages.
  const four = builtinChannels("4d4y").map((c) => c.id);
  const chh = builtinChannels("chiphell").map((c) => c.id);
  expect(four.length).toBeGreaterThanOrEqual(19);
  expect(chh.length).toBeGreaterThanOrEqual(13);
  for (const id of ["2", "6", "7", "9", "12", "14", "22", "23", "24", "25", "50", "51", "56", "60", "62", "63", "64", "70"]) {
    expect(four).toContain(id);
  }
  for (const fid of ["22", "99", "146", "257", "283", "290", "312", "315", "317", "319", "322", "324", "328"]) {
    expect(chh).toContain(`chh:${fid}`);
  }
});

// The mobile Chiphell home page: `<li><a href="forum.php?mod=forumdisplay&fid=N&mobile=2">
// <span class="num">N</span>Name</a></li>` in each group. The desktop parser sees none of these.
const MOBILE_PAGE = `
<div class="bm bmw fl"><div class="subforum bm_c"><ul>
<li><a href="forum.php?mod=forumdisplay&amp;fid=319&amp;mobile=2"><span class="num">186</span>原创分享(新)</a></li>
<li><a href="forum.php?mod=forumdisplay&amp;fid=322&amp;mobile=2"><span class="num">6</span>家居</a></li>
<li><a href="forum.php?mod=forumdisplay&amp;fid=315&amp;mobile=2">相关讨论</a></li>
</ul></div></div>
<div class="bm bmw fl"><div class="subforum bm_c"><ul>
<li><a href="forum.php?mod=forumdisplay&amp;fid=312&amp;mobile=2"><span class="num">1903</span>自由水世界2024</a></li>
<li><a href="forum.php?mod=forumdisplay&amp;fid=328&amp;mobile=2"><span class="num">100</span>交易区</a></li>
</ul></div></div>`;

test("the mobile Chiphell home page yields every board and its today count", () => {
  const rows = parseChannelsChiphellMobile(MOBILE_PAGE);
  const byId = new Map(rows.map((c) => [c.id, c]));
  expect(byId.get("319")!.newPosts).toBe(186);
  expect(byId.get("322")!.newPosts).toBe(6);
  expect(byId.get("315")!.newPosts).toBe(0);
  expect(byId.get("312")!.newPosts).toBe(1903);
  expect(byId.get("328")!.newPosts).toBe(100);
});

test("Chiphell boards get an icon that matches their name", () => {
  expect(channelIcon("自由水世界2024")).toBe("bubble");
  expect(channelIcon("交易区")).toBe("tag");
  expect(channelIcon("电脑讨论(新)")).toBe("monitor");
  expect(channelIcon('新品"纽斯"')).toBe("news");
  expect(channelIcon("原创分享(新)")).toBe("pencil");
  expect(channelIcon("家居")).toBe("home");
  expect(channelIcon("勋章申请区")).toBe("medal");
  expect(channelIcon("举报专区")).toBe("flag");
  expect(channelIcon("活动区归档")).toBe("archive");
  // 4d4y's own mappings are untouched.
  expect(channelIcon("Discovery")).toBe("telescope");
});
