import { expect, test } from "nsh/test";
import { linkifyBareUrls, htmlToText, parsePmConversation, parsePmUsers, absolutize, floorFromLink, captureGroups, htmlDecode, parseBookmarks, parseChannels, parseNotices, parseMyReplies, parseMyThreads, unescapeNumericEntities, parsePosts, parseProfile, parseReplies, parseSearchResults, searchNextHref, parseUser, mergePage, fixImages, removePercentEncoding, trimLeadingBlanks, threadIdFromLink, parseThreadPageInfo, parseLastPage, showAttachedPictures } from "./parse";

test("captureGroups returns one match's groups, or every whole match", () => {
  expect(captureGroups("a1b", "a(\\d)b", true)).toEqual(["1"]);
  expect(captureGroups("x1 x2", "x\\d")).toEqual(["x1", "x2"]);
  expect(captureGroups("none", "z(\\d)", true)).toEqual([]);
});

test("decodes titles' entities", () => {
  expect(htmlDecode("A &amp; B &#20013; &lt;x&gt;")).toBe("A & B 中 <x>");
});

test("unescapes percent-encoded names, and keeps bad escapes", () => {
  expect(removePercentEncoding("%E5%BC%A0")).toBe("张");
  expect(removePercentEncoding("%E5%")).toBe("%E5%");
});

test("parses channels from the index page", () => {
  const html = `<table><tr><td><a href="forumdisplay.php?fid=2">Discovery</a><p>desc here</p>今日: <strong>5</strong></td></tr></table>`;
  expect(parseChannels(html)).toEqual([{ id: "2", title: "Discovery", description: "desc here", newPosts: 5 }]);
});

test("marks the old threads above a newer one as pinned", () => {
  const thread = (tid: string, lastReply: string) =>
    `<tbody id="normalthread_${tid}"><tr><td class="folder"></td><td class="icon">&nbsp;</td>` +
    `<th class="subject"><span id="thread_${tid}"><a href="viewthread.php?tid=${tid}&amp;extra=page%3D1">T${tid}</a></span></th>` +
    '<td class="author"><cite><a href="space.php?uid=7">someone</a></cite><em>2022-6-13</em></td>' +
    '<td class="nums"><strong>0</strong>/<em>108894</em></td>' +
    `<td class="lastpost">\n<cite><a href="space.php?username=bob">Bob</a></cite><em><a href="redirect.php?tid=${tid}&amp;goto=lastpost#lastpost">${lastReply}</a></em></td>` +
    "</tr></tbody>";
  const html =
    thread("1", "2022-6-13 22:57") + thread("2", "2022-1-20 11:35") + thread("3", "2026-11-10 12:06") + thread("4", "2026-11-09 08:00");
  const posts = parsePosts(html);
  expect(posts.map((p) => [p.id, p.pinned === true])).toEqual([
    ["1", true],
    ["2", true],
    ["3", false],
    ["4", false],
  ]);
});

test("marks no thread pinned when the replies are in order", () => {
  const thread = (tid: string, lastReply: string) =>
    `<tr><td><span id="thread_${tid}"><a href="viewthread.php?tid=${tid}">T${tid}</a></span></td>` +
    '<td class="author"><cite><a href="space.php?uid=7">someone</a></cite><em>2022-6-13</em></td>' +
    '<td class="nums"><strong>0</strong>/<em>1</em></td>' +
    `<td class="lastpost">\n<cite><a href="space.php?username=bob">Bob</a></cite><em><a href="redirect.php?tid=${tid}&amp;goto=lastpost#lastpost">${lastReply}</a></em></td></tr>`;
  const posts = parsePosts(thread("1", "2026-11-10 12:06") + thread("2", "2026-11-09 08:00"));
  expect(posts.every((p) => !p.pinned)).toBe(true);
});

test("parses threads from a forum page", () => {
  const row =
    '<tr><td><span class="x"><a href="viewthread.php?tid=99&amp;extra=1">Hello &amp; World</a></span>' +
    '<a href="space.php?uid=7">someone</a><em>2026-11-01</em>' +
    '<td class="nums"><strong>12</strong>/<em>340</em></td>' +
    'space.php?username=bob">Bob</a>lastpost">2026-11-02</a></tr>';
  expect(parsePosts(`<table>${row}</table>`)).toEqual([
    {
      id: "99",
      title: "Hello & World",
      uid: "7",
      author: "someone",
      at: "2026-11-01",
      replies: 12,
      views: 340,
      lastReplyBy: "Bob",
      lastReplyAt: "2026-11-02",
    },
  ]);
});

test("parses a channel row with no new posts", () => {
  const html = '<tr><td><a href="forumdisplay.php?fid=5">Plain</a><p>only text</p></td></tr>';
  expect(parseChannels(html)).toEqual([{ id: "5", title: "Plain", description: "only text", newPosts: 0 }]);
});

test("reads the agree mark and board colour, without mistaking agree.gif for an attachment", () => {
  const row = '<tr><td><span><a href="viewthread.php?tid=77" style="color:#3C9D40">Awarded</a></span>' +
    '<img src="agree.gif" class="attach" alt="帖子被加分" title="帖子被加分">' +
    '<a href="space.php?uid=7">someone</a><em>2026-11-22</em>' +
    '<td class="nums"><strong>15</strong>/<em>796</em></td>' +
    'space.php?username=bob">Bob</a>lastpost">2026-11-22</a></tr>';
  const posts = parsePosts(`<table>${row}</table>`, "lastpost", "2");
  expect(posts[0].agreed).toBe(true);
  expect(posts[0].fid).toBe("2");
  expect(posts[0].color).toBe("#3C9D40");
  expect(posts[0].views).toBe(796);
  expect(posts[0].hasImages).toBeUndefined();
});

test("reads a highlighted title colour from an absolute URL with layered <a> tags", () => {
  const row = '<tr><td><span id="thread_9">' +
    '<a href="https://www.4d4y.com/forum/viewthread.php?tid=9" style="font-weight:bold;color:#FF0000">Hot</a>' +
    '<a href="https://www.4d4y.com/forum/viewthread.php?tid=9" title="new window">t</a>' +
    '</span><a href="https://www.4d4y.com/forum/space.php?uid=7">u</a><em>2026-11-22</em>' +
    '<td class="nums"><strong>3</strong>/<em>12</em></td>' +
    'https://www.4d4y.com/forum/space.php?username=bob">Bob<lastpost">Bob</tr>';
  const posts = parsePosts(`<table>${row}</table>`);
  expect(posts.length).toBe(1);
  expect(posts[0].color).toBe("#FF0000");
  expect(posts[0].title).toBe("Hot");
});

test("parses replies from a thread page", () => {
  const html =
    '<div>header</div><td class="postcontent postbottom">' +
    '<table id="pid555"><tr><td><a href="space.php?uid=7">Alice</a></td></tr>' +
    '<tr><td><a href="space.php?uid=7"><img src="avatar/7.jpg"></a></td>' +
    '<em>3</em><sup>#</sup><em id="authorposton1">发表于 2026-11-02 10:00</em>' +
    '<div class="postmessage">hello <b>world</b></div></tr></table>';
  expect(parseReplies(html)).toEqual([
    {
      id: "555",
      author: { id: "7", name: "Alice", avatar: "avatar/7.jpg" },
      at: "2026-11-02 10:00",
      seq: 3,
      body: '<div class="postmessage">hello <b>world</b></div></tr></table>',
    },
  ]);
});

test("makes relative links absolute and keeps the rest", () => {
  const base = "https://www.4d4y.com/forum/";
  expect(absolutize('<img src="images/a.gif"><a href="https://x.test/y">k</a><a href="#top">t</a>', base)).toBe(
    '<img src="https://www.4d4y.com/forum/images/a.gif"><a href="https://x.test/y">k</a><a href="#top">t</a>',
  );
});

test("parses the favorites page", () => {
  const row =
    '<tr><td><a href="viewthread.php?tid=42&amp;x=1">Saved &amp; kept</a></td>' +
    '<td><a href="forumdisplay.php?fid=2">Discovery</a></td>' +
    '<td class="nums">9</td><td><a href="space.php?username=x">Carol</a></td><td><a href="x">lastpost">2026-11-03</a></td></tr>';
  expect(parseBookmarks(`<table>${row}</table>`)).toEqual([
    { id: "42", title: "Saved & kept", fid: "2", replies: 9, lastReplyBy: "Carol", lastReplyAt: "2026-11-03" },
  ]);
});

test("parses the my-threads page", () => {
  const row =
    '<tr><td><a href="viewthread.php?tid=3175769"><img src="icon.gif"></a></td>' +
    '<td><a href="viewthread.php?tid=3175769" class="s">Short &amp; kept</a></td>' +
    '<td><a href="forumdisplay.php?fid=2">Discovery</a></td><td>正常</td>' +
    '<td><a href="space.php?username=%BF%CD%B9%DB%BC%C6%BB%AE">客观计划</a></td>' +
    '<td><a href="redirect.php?tid=3175769&amp;goto=lastpost#lastpost">2023-5-18 18:41</a></td></tr>';
  expect(parseMyThreads(`<table>${row}</table>`)).toEqual([
    { id: "3175769", title: "Short & kept", fid: "2", lastReplyBy: "客观计划", lastReplyAt: "2023-5-18 18:41" },
  ]);
});

test("parses the my-replies page: the reply text is in the row after the title", () => {
  const first =
    '<tr><td class="folder"><a href="redirect.php?goto=findpost&amp;pid=74912495&amp;ptid=3457415" target="_blank"></a></td>' +
    '<td class="icon">&nbsp;</td>' +
    '<th><a href="redirect.php?goto=findpost&amp;pid=74912495&amp;ptid=3457415" target="_blank">Test &amp; more</a></th>' +
    '<td class="forum"><a href="forumdisplay.php?fid=50">DC,NB</a></td><td class="nums">正常</td>' +
    '<td class="lastpost"><em>2026-11-8 21:53</em></td></tr>';
  const reply = '<tr><td class="folder">&nbsp;</td><td class="icon">&nbsp;</td><th colspan="4" class="lighttxt">test 3 &amp;#128077; ...</th></tr>';
  const bare =
    '<tr><td class="folder"><a href="redirect.php?goto=findpost&amp;pid=1&amp;ptid=2"></a></td><td class="icon">&nbsp;</td>' +
    '<th><a href="redirect.php?goto=findpost&amp;pid=1&amp;ptid=2">No reply text</a></th>' +
    '<td class="forum"><a href="forumdisplay.php?fid=2">Discovery</a></td><td class="nums">正常</td>' +
    '<td class="lastpost"><em>2026-10-5 21:14</em></td></tr>';
  expect(parseMyReplies(`<table>${first}${reply}${bare}</table>`)).toEqual([
    { id: "3457415", title: "Test & more", fid: "50", at: "2026-11-8 21:53", excerpt: "test 3 👍 ..." },
    { id: "2", title: "No reply text", fid: "2", at: "2026-10-5 21:14", excerpt: "" },
  ]);
});

test("unescapes numeric references the page escaped twice, and only those", () => {
  expect(unescapeNumericEntities("a &amp;#129309; b &amp;amp; c &amp;#x1F44D;")).toBe("a &#129309; b &amp;amp; c &#x1F44D;");
});

test("reads a user's uid and avatar", () => {
  const html = '<div>(UID: 88)</div><div class="avatar"><img src="avatar/88.jpg"></div>';
  expect(parseUser(html, "Dan")).toEqual({ id: "88", name: "Dan", avatar: "avatar/88.jpg" });
});

test("reads a profile page's fields for the account menu", () => {
  const html =
    '<h1>nicoster</h1><li>(UID: 205208)</li><div class="avatar"><img src="avatar/205208.jpg"></div>' +
    '<h3 class="blocktitle lightlink">用户组: <a href="faq.php">初级会员</a> <img src="x.gif" /> </h3>' +
    '<ul><li>注册日期: 2005-8-4</li><li>上次访问: 2026-11-10 09:33</li><li>最后发表: 2026-11-10 08:41</li>' +
    '<li>注册 IP: 219.144.180.15 - </li><li>上次访问 IP: 10.100.96.151 - </li></ul>' +
    '<ul><li>发帖数级别: 太健谈了 <img src="star.gif" /></li><li>阅读权限: 10</li>' +
    '<li>帖子: 1116 篇(占全部帖子的 %)</li><li>平均每日发帖: 0.14 篇</li><li>精华: 0 篇</li>' +
    '<li>页面访问量: 416227</li></ul>' +
    '<p>在线时间: 总计在线 <em>3943.33</em> 小时, 本月在线 <em>9.33</em> 小时 </p>' +
    '<h3 class="blocktitle lightlink">积分: 0</h3><p>威望: 0 ,&nbsp;金钱: 0 </p>';
  expect(parseProfile(html, "nicoster")).toEqual({
    avatar: "avatar/205208.jpg",
    group: "初级会员",
    registered: "2005-8-4",
    lastVisit: "2026-11-10 09:33",
    lastPost: "2026-11-10 08:41",
    postLevel: "太健谈了",
    readPermission: "10",
    posts: "1116",
    dailyPosts: "0.14",
    essence: "0",
    pageViews: "416227",
    onlineTotal: "3943.33",
    onlineThisMonth: "9.33",
    credits: "0",
    prestige: "0",
    money: "0",
  });
});

test("leaves out a profile field the page does not show", () => {
  expect(parseProfile("<p>nothing here</p>", "Dan")).toEqual({});
});

test("reads the floor a findpost link opens", () => {
  expect(floorFromLink("https://www.4d4y.com/forum/redirect.php?goto=findpost&pid=65983916&ptid=3111528")).toEqual({
    pid: "65983916",
    ptid: "3111528",
  });
  expect(floorFromLink("https://www.4d4y.com/forum/viewthread.php?tid=3111528")).toBe(undefined);
  expect(floorFromLink("https://example.com/redirect.php?goto=findpost&pid=1&ptid=2")).toBe(undefined);
});

test("stops paging at an empty page or a repeated first item", () => {
  const first = [{ id: "1" }, { id: "2" }];
  expect(mergePage(first, [{ id: "3" }])).toEqual({ items: [{ id: "1" }, { id: "2" }, { id: "3" }], more: true });
  expect(mergePage(first, [{ id: "1" }, { id: "2" }])).toEqual({ items: first, more: false });
  expect(mergePage(first, [])).toEqual({ items: first, more: false });
});

test("keeps paging when a page repeats a sticky thread and adds new ones", () => {
  const first = [{ id: "1" }, { id: "2" }];
  expect(mergePage(first, [{ id: "1" }, { id: "3" }])).toEqual({ items: [{ id: "1" }, { id: "2" }, { id: "3" }], more: true });
});

test("uses the compressed display picture when src is a placeholder", () => {
  expect(fixImages('<img src="images/loading.gif" file="attach/1.jpg" width="100">')).toBe(
    '<p><a href="https://www.4d4y.com/forum/attach/1.jpg"><img src="attach/1.jpg" width="100%"></a></p>',
  );
  expect(fixImages('<img src="attach/full.jpg" file="attach/small.jpg">')).toBe(
    '<p><a href="https://www.4d4y.com/forum/attach/full.jpg"><img src="attach/full.jpg" width="100%"></a></p>',
  );
  expect(fixImages('<img src="smilies/a.gif">')).toBe('<img src="smilies/a.gif">');
});

test("links a shrunken thumbnail to its original without shrinking the drawn size", () => {
  expect(fixImages('<img src="https://img02.4d4y.com/forum/attachments/d/a.jpg.thumb.jpg" border="0">')).toBe(
    '<p><a href="https://img02.4d4y.com/forum/attachments/d/a.jpg.thumb.jpg"><img src="https://img02.4d4y.com/forum/attachments/d/a.jpg.thumb.jpg" border="0" width="100%"></a></p>',
  );
});

test("drops Discuz's size on pictures but keeps it on smilies", () => {
  expect(fixImages('<img src="attach/a.jpg" width="31" height="41" border="0">')).toBe(
    '<p><a href="https://www.4d4y.com/forum/attach/a.jpg"><img src="attach/a.jpg" border="0" width="100%"></a></p>',
  );
  expect(fixImages('<img src="images/smilies/x.gif" width="20">')).toBe('<img src="images/smilies/x.gif" width="20">');
});

test("links the small copy to the full picture from a zoom link", () => {
  expect(
    fixImages(`<a href="javascript:;"><img onclick="zoom(this, 'attachments/d/a.jpg')" src="attachments/d/a.jpg.thumb.jpg" border="0"></a>`),
  ).toBe('<p><a href="https://www.4d4y.com/forum/attachments/d/a.jpg"><img src="attachments/d/a.jpg.thumb.jpg" border="0" width="100%"></a></p>');
});

test("drops hidden attachment spans, their menus and Discuz icons", () => {
  const html =
    'a<span style="position: absolute; display: none" id="attach_1"><img src="https://x/images/default/attachimg.gif" border="0"></span>' +
    '<a href="javascript:;"><img onclick="zoom(this, \'https://x/a.jpg\')" src="https://x/a.jpg.thumb.jpg"></a>' +
    '<div class="t_attach" id="m" style="position: absolute; display: none">\n<a href="x">下载</a>\n<div class="t_smallfont">2026</div>\n\n</div>\n<br />b';
  expect(fixImages(html)).toBe('a<p><a href="https://x/a.jpg"><img src="https://x/a.jpg.thumb.jpg" width="100%"></a></p>\n<br />b');
});

test("turns Discuz's layout table into blocks so pictures keep the column width", () => {
  expect(fixImages('<table><tr><td class="t_msgfont">a<img src="x.jpg"></td></tr></table>')).toBe(
    '<div><div><div>a<p><a href="https://www.4d4y.com/forum/x.jpg"><img src="x.jpg" width="100%"></a></p></div></div></div>',
  );
});

test("drops empty lines a post starts with", () => {
  expect(trimLeadingBlanks('<br /><p>&nbsp;</p><div class="x"> </div>正文<br>')).toBe("正文<br>");
  expect(trimLeadingBlanks("<b>标题</b>")).toBe("<b>标题</b>");
});

test("parses the threads of a title search, without the keyword's highlight tags", () => {
  // Rows as search.php sends them: the highlighted keyword is an <em>, the forum is named.
  const html = `<table><thead><tr class="colplural"><td class="nums">回复/查看</td></tr></thead><tbody>
<tr>
<td class="folder"><a href="viewthread.php?tid=3473784&amp;highlight=" target="_blank"><img src="x.gif" /></a></td>
<th class="subject"><label>&nbsp;</label>
<a href="viewthread.php?tid=3473784&amp;highlight=" target="_blank" >《2026胡润百富榜》发布，<em style="color:red;">张一鸣</em>以6700亿元刷新中国首富财富纪录</a>
<span class="threadpages">... <a href="viewthread.php?tid=3473784&page=1" target="_blank">1</a> </span></th>
<td class="forum"><a href="forumdisplay.php?fid=2">Discovery</a></td>
<td class="author"><cite><a href="space.php?uid=38997">%E8%8B%A5%E6%B0%B8</a></cite><em>2026-10-27</em></td>
<td class="nums"><strong>15</strong> / <em>988</em></td>
<td class="lastpost"><cite><a href="space.php?username=%D4%AD%CE%B6">原味</a></cite><em><a href="redirect.php?tid=3473784&amp;goto=lastpost#lastpost">2026-10-28 02:59</a></em></td>
</tr></tbody>
<tbody>
<tr>
<th class="subject"><a href="viewthread.php?tid=3452476&amp;highlight=" target="_blank" >当年这个牛人，<em style="color:red;">张一鸣</em>了吧...</a></th>
<td class="forum"><a href="forumdisplay.php?fid=65">时事</a></td>
<td class="author"><cite><a href="space.php?uid=750802">aiki3066</a></cite><em>2026-6-12</em></td>
<td class="nums"><strong>5</strong> / <em>655</em></td>
<td class="lastpost"><cite><a href="space.php?username=lyk175551">lyk175551</a></cite><em><a href="redirect.php?tid=3452476&amp;goto=lastpost#lastpost">2026-6-12 11:09</a></em></td>
</tr></tbody></table>`;
  expect(parseSearchResults(html)).toEqual([
    {
      id: "3473784",
      title: "《2026胡润百富榜》发布，张一鸣以6700亿元刷新中国首富财富纪录",
      fid: "2",
      uid: "38997",
      author: "若永",
      at: "2026-10-27",
      replies: 15,
      views: 988,
      lastReplyBy: "原味",
      lastReplyAt: "2026-10-28 02:59",
    },
    {
      id: "3452476",
      title: "当年这个牛人，张一鸣了吧...",
      fid: "65",
      uid: "750802",
      author: "aiki3066",
      at: "2026-6-12",
      replies: 5,
      views: 655,
      lastReplyBy: "lyk175551",
      lastReplyAt: "2026-6-12 11:09",
    },
  ]);
  expect(parseSearchResults("<table><tr><td>没有找到匹配的结果</td></tr></table>")).toEqual([]);
});

test("follows the pager's own link to the search's next page", () => {
  // The forward link carries the searchid the site keeps the result set under, escaped once.
  const html = `<div class="pg"><strong>1</strong>
<a href="search.php?mod=forum&amp;searchid=189&amp;orderby=lastpost&amp;ascdesc=desc&amp;searchsubmit=yes&amp;page=2"
   class="nxt">下一页</a></div>`;
  expect(searchNextHref(html)).toBe(
    "search.php?mod=forum&searchid=189&orderby=lastpost&ascdesc=desc&searchsubmit=yes&page=2",
  );
});

test("a search page without a pager has no next page", () => {
  expect(searchNextHref('<div class="pg"><strong>1</strong></div>')).toBe(undefined);
  // A previous-page link is not a next page: only the forward one is followed.
  expect(searchNextHref('<a href="search.php?searchid=9&amp;page=1" class="prev">上一页</a>')).toBe(undefined);
});

test("parses the private-message list: one row per correspondent", () => {
  const html = `
<form method="post" id="pmform" action="pm.php?action=del&amp;filter=privatepm&amp;page=1">
<ul class="pm_list"><li id="pm_10137545" class="s_clear ">
<a href="space.php?uid=612354" target="_blank" class="avatar"><img src="https://img02.4d4y.com/forum/uc_server/data/avatar/000/61/23/54_avatar_small.jpg" /></a>
<p class="cite">
<cite><a href="space.php?uid=612354" target="_blank">eistein</a></cite>2026-6-24 20:03</p>
<div class="summary">
</div>
<p class="more"><a href="pm.php?uid=612354&amp;filter=privatepm&amp;daterange=5#new" class="to">查看消息</a></p>
<span class="action">
<input name="uid[]" class="checkbox" type="checkbox" value="612354" />
</span>
</li><li id="pm_9801850" class="s_clear colplural">
<a href="space.php?uid=549058" target="_blank" class="avatar"><img src="https://img02.4d4y.com/forum/uc_server/data/avatar/000/54/90/58_avatar_small.jpg" /></a>
<p class="cite">
<cite><a href="space.php?uid=549058" target="_blank">llwzw</a></cite>2023-8-28 21:44</p>
<div class="summary">
</div>
<p class="more"><a href="pm.php?uid=549058&amp;filter=privatepm&amp;daterange=5#new" class="to">查看消息</a></p>
</li></ul>`;
  expect(parsePmUsers(html)).toEqual([
    { id: "612354", uid: "612354", title: "eistein", author: "eistein", at: "2026-6-24 20:03", excerpt: "" },
    { id: "549058", uid: "549058", title: "llwzw", author: "llwzw", at: "2023-8-28 21:44", excerpt: "" },
  ]);
});

test("parses a private-message conversation: sender, time, text and avatar, oldest first", () => {
  const html = `
<ul class="pm_list">
<li class="pm_date"><strong>2025-1-6</strong></li><li id="pm_10137547" class="s_clear ">
<a href="space.php?uid=612354" class="avatar"><img src="https://img02.4d4y.com/forum/uc_server/data/avatar/000/61/23/54_avatar_small.jpg" onerror="this.onerror=null;this.src='x.gif'" /></a>
<p class="cite">
<cite>eistein</cite>
2025-1-6 20:39</p>
<div class="summary">兄弟你好，请问升降桌好用么？</div>
<span class="action">
<a href="pm.php?action=new&amp;pmid=10137547" onclick="showWindow('sendpm', this.href);return false;">转发</a>
</span>
</li>
<li class="pm_date"><strong>2026-6-24</strong></li><li id="pm_10376547" class="s_clear self">
<a class="avatar"><img src="https://img02.4d4y.com/forum/uc_server/data/avatar/000/20/52/08_avatar_small.jpg" onerror="this.onerror=null;this.src='x.gif'" /></a>
<p class="cite">
<cite>nicoster</cite>
2026-6-24 17:26</p>
<div class="summary">才看到消息. <br />
<br />
我买过两种.</div>
<span class="action">
<a href="pm.php?action=new&amp;pmid=10376547" onclick="showWindow('sendpm', this.href);return false;">转发</a>
</span>
</li>
</ul>`;
  expect(parsePmConversation(html)).toEqual([
    {
      author: "eistein",
      at: "2025-1-6 20:39",
      body: "兄弟你好，请问升降桌好用么？",
      avatar: "https://img02.4d4y.com/forum/uc_server/data/avatar/000/61/23/54_avatar_small.jpg",
    },
    {
      author: "nicoster",
      at: "2026-6-24 17:26",
      body: "才看到消息. <br />\n<br />\n我买过两种.",
      avatar: "https://img02.4d4y.com/forum/uc_server/data/avatar/000/20/52/08_avatar_small.jpg",
    },
  ]);
});

test("a private message's numeric references are unescaped as a reply's are", () => {
  const html = `<ul class="pm_list"><li id="pm_1"><a href="space.php?uid=5"><img src="a.jpg" /></a>
<p class="cite"><cite><a href="space.php?uid=5">nicoster</a></cite>2019-1-12 17:38</p>
<div class="summary">&amp;#128077; 非常感谢!</div></li></ul>`;
  expect(parsePmConversation(html)[0].body).toBe("&#128077; 非常感谢!");
});

test("reads the thread a 4d4y link opens, and nothing else", () => {
  expect(threadIdFromLink("https://www.4d4y.com/forum/viewthread.php?tid=3464174")).toBe("3464174");
  expect(threadIdFromLink("https://4d4y.com/forum/forum.php?mod=viewthread&tid=12")).toBe("12");
  expect(threadIdFromLink("https://www.4d4y.com/forum/forum.php?mod=forumdisplay&fid=3")).toBe(undefined);
  expect(threadIdFromLink("https://www.4d4y.com/forum/viewthread.php?tid=abc")).toBe(undefined);
  expect(threadIdFromLink("https://evil.example.com/forum/viewthread.php?tid=1")).toBe(undefined);
  expect(threadIdFromLink("https://4d4y.com.evil.example/viewthread.php?tid=1")).toBe(undefined);
  expect(threadIdFromLink("javascript:viewthread.php?tid=1")).toBe(undefined);
});

test("reads a thread page's title and forum", () => {
  expect(parseThreadPageInfo('<span id="thread_subject">A &amp; <b>B</b></span><a href="forumdisplay.php?fid=7">x</a>')).toEqual({ title: "A & B", fid: "7" });
  expect(parseThreadPageInfo("<title>标题 - 4D4Y</title>")).toEqual({ title: "标题", fid: undefined });
  // The page title is "subject - channel - site": the channel named by the fid link goes too.
  expect(
    parseThreadPageInfo('<title>家里的工具更加齐全了 - Discovery - 4D4Y</title><a href="forumdisplay.php?fid=2">Discovery</a>'),
  ).toEqual({ title: "家里的工具更加齐全了", fid: "2" });
});

test("reads a thread's last page from its pager", () => {
  // Discuz's pager prints 当前页/总页数 in `<em id="page">`.
  expect(parseThreadPageInfo('<em id="page">2/9</em>')).toEqual({ title: undefined, fid: undefined, lastPage: 9 });
  // Without that element, the largest `page=` the pager links ask for is the last page.
  expect(parseLastPage('<a href="viewthread.php?tid=1&amp;page=4">4</a><a href="viewthread.php?tid=1&amp;page=2">2</a>')).toBe(4);
  // A one-page thread carries no pager: the jump control just scrolls to the end.
  expect(parseLastPage("<p>没有分页</p>")).toBeUndefined();
});

test("quoting keeps the words and drops the markup's line breaks and indentation", () => {
  const html = "<div>\n    我的文集 2\n  </div>\n<br><br>\n  <div>其实就是一个测试.</div>\n";
  expect(htmlToText(html)).toBe("我的文集 2\n\n其实就是一个测试.");
});

test("a run of blank lines in a quote is one blank line", () => {
  expect(htmlToText("一<br><br><br><br>二")).toBe("一\n\n二");
});

test("notice.php's feed keeps every kind of notice and its floor, never the pm list", () => {
  // The six rows of the saved notice page: quote, manage, group change, rate,
  // quote, quote. The conversation list on the same document is not a notice.
  const html = `<ul class="feed">
<li class="s_clear"><div class="f_quote"><a href="space.php?from=notice&amp;uid=1">甲</a> 引用了您的帖子 <a href="viewthread.php?from=notice&amp;tid=111">帖子一</a> <em>2026-11-20 21:17</em>
<dl class="summary"><dt>引用内容：</dt><dd>正文一</dd><dt>甲 说：</dt><dd>评论一</dd></dl>
<p><a href="post.php?action=reply&amp;tid=111">回复</a><a href="redirect.php?from=notice&amp;goto=findpost&amp;pid=222&amp;ptid=111">查看</a></p></div></li>
<li><div class="f_manage"><a href="viewthread.php?tid=333">帖子三</a> 被 <a href="space.php?uid=2">乙</a> 管理 <em>2026-11-19 09:21</em></div></li>
<li><div>您被提升为 <a href="faq.php?action=grouppermission">中级会员</a> <em>2026-11-19 09:21</em></div></li>
<li><div class="f_rate">您的帖子 <a href="viewthread.php?tid=333">帖子三</a> 被 <a href="space.php?uid=2">乙</a> 加分 +2 <em>2026-11-19 09:21</em></div></li>
<li><div class="f_quote"><a href="space.php?uid=3">丙</a> 引用了您的帖子 <a href="viewthread.php?tid=333">帖子三</a> <em>2026-11-15 15:12</em></div></li>
<li><div class="f_quote"><a href="space.php?uid=4">丁</a> 引用了您的帖子 <a href="viewthread.php?tid=444">帖子四</a> <em>2026-10-23 17:25</em></div></li>
</ul>
<ul class="pm_list"><li><cite><a href="space.php?uid=9">jackzhou1976</a></cite> 2026-1-1 00:00</li></ul>`;
  const rows = parseNotices(html);
  expect(rows.length).toBe(6);
  expect(rows[0].id).toBe("111");
  expect(rows[0].focusPid).toBe("222");
  expect(rows[0].excerpt).toBe("正文一\n评论一");
  expect(rows[2].id).toBe("");
  expect(rows[2].title).toBe("您被提升为 中级会员");
  expect(rows[3].id).toBe("333");
  expect(rows[4].id).toBe("333");
  expect(rows[5].id).toBe("444");
  expect(rows.every((r) => !r.title.includes("jackzhou1976"))).toBe(true);
});

test("a URL typed as text becomes a link, and punctuation stays outside it", () => {
  expect(linkifyBareUrls("看这个 https://m.tb.cn/h.jMEFqCI?tk=x，很不错")).toBe(
    '看这个 <a href="https://m.tb.cn/h.jMEFqCI?tk=x">https://m.tb.cn/h.jMEFqCI?tk=x</a>，很不错');
  expect(linkifyBareUrls("www.4d4y.com 是老地方")).toBe(
    'www.4d4y.com 是老地方'.replace("www.4d4y.com", '<a href="https://www.4d4y.com">www.4d4y.com</a>'));
});

test("a link the forum already wrote is not wrapped a second time", () => {
  const html = '<a href="https://x.com/a">https://x.com/a</a>';
  expect(linkifyBareUrls(html)).toBe(html);
});

test("an ampersand in a typed link is escaped in the href, not in the text", () => {
  expect(linkifyBareUrls("https://x.com/a?b=1&c=2")).toBe(
    '<a href="https://x.com/a?b=1&amp;c=2">https://x.com/a?b=1&c=2</a>');
});

test("draws an attached picture in place of its download line", () => {
  const block =
    '<div class="t_attach" id="aid12">\n<a href="https://www.4d4y.com/forum/attachment.php?aid=12">下载</a> (310.76 KB)\n<div class="t_smallfont">2026-11-22 15:57</div>\n\n</div>';
  const picture =
    '<p><a href="https://www.4d4y.com/forum/attachment.php?aid=12"><img src="https://www.4d4y.com/forum/attachment.php?aid=12" width="100%"></a></p>';
  expect(showAttachedPictures(block, () => true)).toBe(picture);
  // A file is not a picture: the download stays what it was.
  expect(showAttachedPictures(block, () => false)).toBe(block);
});

test("keeps the download of a picture the post already shows", () => {
  const html =
    '<p><img id="aimg_12" src="attachments/a.jpg"></p>\n<div class="t_attach" id="aid12"><a href="https://www.4d4y.com/forum/attachment.php?aid=12">下载</a></div>';
  expect(showAttachedPictures(html, () => true)).toBe(html);
});

test("a picture is drawn once even when its aimg mark was unwrapped", () => {
  // 4d4y's Discuz! 7.2 body: the picture inline inside a script link, and its attachment line at
  // the end of the post naming the same file. `fixImages` unwraps the script link and the
  // `aimg_<aid>` mark goes with it, so the file's name is what ties the two together. Without the
  // test the picture was drawn twice (inline and from its attachment line) and the viewer stepped
  // from it onto a copy of itself — one swipe that had to be made twice.
  const body =
    `<a href="javascript:;"><img onclick="zoom(this, 'attachments/d/a.jpg')" src="attachments/d/a.jpg.thumb.jpg"></a>\n` +
    '<div class="t_attach" id="aid12"><a href="https://www.4d4y.com/forum/attachment.php?aid=12">a.jpg</a> (310.76 KB)</div>';
  const drawn = showAttachedPictures(fixImages(body), () => true);
  expect(drawn.match(/<img\b/gi)?.length).toBe(1);
  expect(drawn.includes('aid=12"><img')).toBe(false);
  // A picture the body never showed still arrives from its attachment line.
  const other =
    `<a href="javascript:;"><img onclick="zoom(this, 'attachments/d/b.jpg')" src="attachments/d/b.jpg.thumb.jpg"></a>\n` +
    '<div class="t_attach" id="aid13"><a href="https://www.4d4y.com/forum/attachment.php?aid=13">c.jpg</a></div>';
  expect(showAttachedPictures(fixImages(other), () => true).match(/<img\b/gi)?.length).toBe(2);
});

test("draws a bare attachment link that is a picture", () => {
  const html = '看图：<a href="https://www.4d4y.com/forum/attachment.php?aid=7">a.jpg</a>';
  const picture =
    '<p><a href="https://www.4d4y.com/forum/attachment.php?aid=7"><img src="https://www.4d4y.com/forum/attachment.php?aid=7" width="100%"></a></p>';
  expect(showAttachedPictures(html, () => true)).toBe(`看图：${picture}`);
  expect(showAttachedPictures(html, () => false)).toBe(html);
});

test("Chiphell's singular `smiley/` faces are emoticons, drawn one line tall", () => {
  // Chiphell files its faces under `static/image/smiley/…` (not `smilies/`) and ships them large:
  // the plural-only test let them through as pictures, so a reply showed a 200-point face.
  expect(fixImages('<img src="static/image/smiley/chh/242.gif" border="0" alt="">', 0, "chiphell")).toBe(
    '<img src="static/image/smiley/chh/242.gif" width="26" border="0" alt="">',
  );
  // A size written by the page cannot widen it back.
  expect(fixImages('<img src="static/image/smiley/chh/242.gif" width="200" height="200">', 0, "chiphell")).toBe(
    '<img src="static/image/smiley/chh/242.gif" width="26">',
  );
  // 4d4y's path and its own sizes stay exactly as they were.
  expect(fixImages('<img src="images/smilies/x.gif" width="20">', 0, "4d4y")).toBe('<img src="images/smilies/x.gif" width="20">');
});
