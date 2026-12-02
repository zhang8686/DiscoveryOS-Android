import { expect, test } from "nsh/test";
import { absoluteAvatar, avatarPath, fixImages, parseChiphellSearch, parseChiphellSpaceList, parsePmConversation, parsePmForm, parsePmUsers, parseProfile, parseRepliesLoose, parseSearchResultsLoose, parseSpaceNotices, parseThreadPageInfo, searchNextHref } from "./parse";
import { needsWebImage } from "./avatarImage";
import { ajaxReplyRefusal, messageForSite, parsePostForm, replyTextFor, usesigFor } from "./client";
import { parseChiphellNoticeCounts } from "./notifications";
import { chiphellFavoriteEntry, chiphellFavoriteTids, groupMessageId } from "./forum";

// The markup below is copied from Chiphell's served pages (a member's profile, trimmed), so the
// parsers are checked against the template the site really uses rather than against 4d4y's.
const PROFILE = `
<div class="h cl">
 <div class="icn avt"><a href="space-uid-12345.html"><img src="./data/avatar/000/01/23/45_avatar_small.jpg?ts=1681099685" class="user_avatar"></a></div>
 <h2 class="mt"> riyayade</h2>
</div>
<div class="pbm mbm bbda cl">
 <h2 class="mbn">活跃概况</h2>
 <ul>
  <li><em class="xg1">用户组&nbsp;&nbsp;</em><span style="color:" class="xi2" onmouseover="showTip(this)" tip="积分 8063, 距离下一级还需 437 积分"><a href="home.php?mod=spacecp&amp;ac=usergroup&amp;gid=43" target="_blank">主天使</a></span>  </li>
 </ul>
 <ul id="pbbs" class="pf_l">
  <li><em>在线时间</em>7798 小时</li><li><em>注册时间</em>2008-6-18 10:21</li>
  <li><em>最后访问</em>2026-11-28 09:07</li>
  <li><em>上次活动时间</em>2026-11-28 08:57</li><li><em>上次发表时间</em>2025-3-22 07:47</li><li><em>所在时区</em>使用系统默认</li>
 </ul>
</div>
<div id="psts" class="cl">
 <h2 class="mbn">统计信息</h2>
 <ul class="pf_l"> <li><em>已用空间</em> 0 B </li> <li><em>积分</em>8063</li><li><em>邪恶指数</em>6289 </li> </ul>
</div>
<a href="home.php?mod=space&uid=12345&do=thread&view=me&type=reply&from=space" target="_blank">回帖数 8853</a>
`;

test("a Chiphell profile page's fields are read, and its relative avatar becomes an address", () => {
  const p = parseProfile(PROFILE, "riyayade");
  expect(p.group).toBe("主天使");
  expect(p.registered).toBe("2008-6-18 10:21");
  expect(p.lastVisit).toBe("2026-11-28 09:07");
  expect(p.lastPost).toBe("2025-3-22 07:47");
  expect(p.onlineTotal).toBe("7798");
  expect(p.credits).toBe("8063");
  // Chiphell calls its声望 邪恶指数; the card's row says 威望 either way.
  expect(p.prestige).toBe("6289");
  expect(p.posts).toBe("8853");
  // The page links the picture from its own folder, with a stamp: not usable as an image address.
  expect(p.avatar).toBe("./data/avatar/000/01/23/45_avatar_small.jpg?ts=1681099685");
  expect(absoluteAvatar(p.avatar!, "http://www.chiphell.com/")).toBe(
    "https://www.chiphell.com/data/avatar/000/01/23/45_avatar_small.jpg",
  );
  // 4d4y's full URL is left as it is (its picture host is not Chiphell's).
  expect(absoluteAvatar("http://img02.4d4y.com/forum/uc_server/data/avatar/000/00/00/01_avatar_small.jpg", "https://www.4d4y.com/forum/"))
    .toBe("http://img02.4d4y.com/forum/uc_server/data/avatar/000/00/00/01_avatar_small.jpg");
});

const NOTICES = `
<ul class="nts">
 <li class="nt">
  <a href="home.php?mod=space&uid=100" class="avt"><img src="data/avatar/000/00/01/00_avatar_small.jpg" class="user_avatar"></a>
  <div class="ntc">
   <p><a href="home.php?mod=space&uid=100">BWB</a> <span class="xi1">回复了您的帖子</span> <a href="thread-1234567-1-1.html">自家的工具更加齐全了</a></p>
   <p class="xg1">2026-11-28 10:00</p>
  </div>
 </li>
 <li class="nt">
  <a href="home.php?mod=space&uid=101" class="avt"><img src="data/avatar/000/00/01/01_avatar_small.jpg" class="user_avatar"></a>
  <div class="ntc">
   <p><a href="home.php?mod=space&uid=101">riyayade</a> <span class="xi1">提到了您</span> <a href="forum.php?mod=redirect&amp;goto=findpost&amp;ptid=7654321&amp;pid=998877">iPad 讨论</a></p>
   <p class="xg1">2026-11-27 08:30</p>
  </div>
 </li>
</ul>
`;

test("Chiphell's notices become rows that open the thread they are about", () => {
  const rows = parseSpaceNotices(NOTICES);
  expect(rows.length).toBe(2);
  expect(rows[0].id).toBe("1234567");
  expect(rows[0].author).toBe("BWB");
  // The sender's face and uid are already on the notice page: no profile request is needed.
  expect(rows[0].uid).toBe("100");
  expect(rows[0].avatar).toContain("00/01/00_avatar_small.jpg");
  expect(rows[0].at).toBe("2026-11-28 10:00");
  expect(rows[0].title).toContain("回复了您的帖子");
  expect(rows[0].title).toContain("自家的工具更加齐全了");
  // The second notice links a floor instead of the thread's first page: both ids are kept.
  expect(rows[1].id).toBe("7654321");
  expect(rows[1].focusPid).toBe("998877");
});

const PM_LIST = `
<ul class="pm_list">
 <li class="p_opt"><span>全部短消息</span></li>
 <li>
  <div class="avt"><a href="home.php?mod=space&uid=100"><img src="data/avatar/000/00/01/00_avatar_small.jpg"></a></div>
  <h3 class="xs2"><strong><a href="home.php?mod=space&uid=100">BWB</a></strong> <span class="xg1">2026-11-27 09:00</span></h3>
  <div class="summary">你好，那台显示器还在吗？</div>
  <a href="home.php?mod=space&do=pm&amp;subop=view&amp;touid=100">查看</a>
 </li>
</ul>
`;

test("Chiphell's message list is read by its conversation link, not by 4d4y's pm.php", () => {
  const rows = parsePmUsers(PM_LIST);
  expect(rows.length).toBe(1);
  expect(rows[0].id).toBe("100");
  expect(rows[0].title).toBe("BWB");
  expect(rows[0].at).toBe("2026-11-27 09:00");
});

const PM_VIEW = `
<div class="bm_c">
 <dl class="cl pm_item">
  <dt><a href="home.php?mod=space&uid=100">BWB</a> <span class="xg1">2026-11-27 09:00</span></dt>
  <dd>你好，那台显示器还在吗？</dd>
 </dl>
 <dl class="cl pm_item">
  <dt><a href="home.php?mod=space&uid=12345">riyayade</a> <span class="xg1">2026-11-27 10:12</span></dt>
  <dd>还在，私聊。</dd>
 </dl>
</div>
`;

test("a Chiphell conversation's messages keep their sender, time and text", () => {
  const list = parsePmConversation(PM_VIEW);
  expect(list.length).toBe(2);
  expect(list[0].author).toBe("BWB");
  expect(list[0].at).toBe("2026-11-27 09:00");
  expect(list[0].body).toContain("显示器还在吗");
  expect(list[1].author).toBe("riyayade");
});

test("Chiphell's message form names its action and the values it posts", () => {
  const form = parsePmForm(`<form id="pmform" method="post" action="home.php?mod=spacecp&amp;ac=pm&amp;op=send&amp;touid=100&amp;handlekey=showmsg_100">
    <input type="hidden" name="formhash" value="abc123">
    <input type="hidden" name="handlekey" value="showmsg_100">
    <input type="hidden" name="touid" value="100">
    <input type="text" name="subject" value="ignored">
    <textarea name="message"></textarea>
  </form>`);
  expect(form?.action).toBe("home.php?mod=spacecp&ac=pm&op=send&touid=100&handlekey=showmsg_100");
  expect(form?.fields).toEqual([["formhash", "abc123"], ["handlekey", "showmsg_100"], ["touid", "100"]]);
  expect(form?.messageField).toBe("message");
});

test("only Chiphell's host needs its picture fetched through the site's page", () => {
  expect(needsWebImage("https://www.chiphell.com/data/avatar/000/01/23/45_avatar_small.jpg")).toBe(true);
  expect(needsWebImage("http://www.chiphell.com/data/avatar/000/01/23/45_avatar_small.jpg")).toBe(true);
  expect(needsWebImage("https://img02.4d4y.com/forum/uc_server/data/avatar/000/01/23/45_avatar_small.jpg")).toBe(false);
  // An address that merely mentions the host is not the host.
  expect(needsWebImage("https://example.com/chiphell.com/x.jpg")).toBe(false);
});

test("a refused Chiphell reply is read out of the AJAX envelope, not mistaken for success", () => {
  const refused = `<?xml version="1.0" encoding="utf-8"?>
<root><![CDATA[<div id="messagetext" class="alert_error"><p>抱歉，您两次发表间隔少于 30 秒，请稍候再发表</p></div>]]></root>`;
  expect(ajaxReplyRefusal(refused)).toContain("两次发表间隔");
  const accepted = `<?xml version="1.0" encoding="utf-8"?>
<root><![CDATA[<script type="text/javascript" reload="1">if(typeof succeedhandle_fastpost=='function') {succeedhandle_fastpost('http://www.chiphell.com/thread-1-1-1.html', '回复发布成功', {});}</script>]]></root>`;
  expect(ajaxReplyRefusal(accepted)).toBeUndefined();
  // A plain page is not an envelope: nothing is read out of it.
  expect(ajaxReplyRefusal("<html><body>hi</body></html>")).toBeUndefined();
});

test("the app's signature stays on 4d4y; a Chiphell reply carries only the reader's words", () => {
  expect(replyTextFor("4d4y", "你好")).toContain("DiscoveryOSX");
  expect(replyTextFor("chiphell", "你好")).toBe("你好");
});

// The blocks below are copied from Chiphell's served pages while signed in — a member's profile
// (`space-uid-315131.html`) and the notice folder (`home.php?mod=space&do=notice`) — so the
// parsers are read against the template the site really uses on a session, not a guess of it.

test("the profile shows the member's own face, not the signed-in reader's", () => {
  // Chiphell prints the reader's avatar in the site header and the owner's in `#uhd`; the first
  // `user_avatar` in the document is therefore somebody else's.
  const page = `
<div id="um"><div class="avt y"><a href="space-uid-143578.html"><img src="./data/avatar/000/14/35/78_avatar_small.jpg?ts=1775121628" class="user_avatar"></a></div></div>
<div id="uhd">
 <div class="h cl">
  <div class="icn avt"><a href="space-uid-315131.html"><img src="./data/avatar/000/31/51/31_avatar_small.jpg?ts=1681099614" class="user_avatar"></a></div>
  <h2 class="mt">YoungJax<span class="xw0">(UID: 315131)</span></h2>
 </div>
</div>`;
  expect(parseProfile(page, "YoungJax").avatar).toBe("./data/avatar/000/31/51/31_avatar_small.jpg?ts=1681099614");
  // The number in the address is the member's own, so it names the face even without `#uhd`.
  expect(parseProfile(page.replace('id="uhd"', 'id="none"'), "YoungJax").avatar)
    .toBe("./data/avatar/000/31/51/31_avatar_small.jpg?ts=1681099614");
  expect(avatarPath("315131")).toBe("000/31/51/31");
  expect(avatarPath("143578")).toBe("000/14/35/78");
});

test("a signed-in profile fills the card from Discuz X3.5's own fields", () => {
  const page = `
<h2 class="mbn">YoungJax<span class="xw0">(UID: 315131)</span></h2>
<a href="home.php?mod=space&uid=315131&do=thread&view=me&type=reply&from=space" target="_blank">回帖数 2138</a>
<a href="home.php?mod=space&uid=315131&do=thread&view=me&type=thread&from=space" target="_blank">主题数 63</a>
<li><em class="xg1">用户组&nbsp;&nbsp;</em><span style="color:" class="xi2" tip="积分 24613, 距离下一级还需 999975386 积分"><a href="home.php?mod=spacecp&amp;ac=usergroup&amp;gid=48" target="_blank">小恶魔</a></span>  </li>
<ul id="pbbs" class="pf_l">
<li><em>在线时间</em>3306 小时</li><li><em>注册时间</em>2014-12-25 19:21</li>
<li><em>最后访问</em>2026-11-28 09:27</li>
<li><em>上次活动时间</em>2026-11-28 09:27</li><li><em>上次发表时间</em>2026-11-25 11:30</li><li><em>所在时区</em>使用系统默认</li>
</ul>
<ul class="pf_l"> <li><em>已用空间</em>   0 B </li> <li><em>积分</em>24613</li><li><em>邪恶指数</em>3662 </li> <li><em>门户文章</em>5 </li> </ul>`;
  const p = parseProfile(page, "YoungJax");
  expect(p.group).toBe("小恶魔");
  expect(p.registered).toBe("2014-12-25 19:21");
  expect(p.lastVisit).toBe("2026-11-28 09:27");
  expect(p.lastPost).toBe("2026-11-25 11:30");
  expect(p.onlineTotal).toBe("3306");
  expect(p.posts).toBe("2138");
  expect(p.prestige).toBe("3662");
  expect(p.credits).toBe("24613");
});

test("the notice list reads Chiphell's `dl#notice_…` rows, sentence only", () => {
  const page = `
<div class="nts"><dl class="cl "  notice="2193931" id="notice_2193931">
<dd class="m avt mbn">
<a href="space-uid-355931.html"><img src="./data/avatar/000/35/59/31_avatar_small.jpg?ts=1681099594" class="user_avatar"></a>
</dd>
<dt>
<a class="d b" href="home.php?mod=spacecp&amp;ac=common&amp;op=ignore&amp;authorid=355931&amp;type=post&amp;handlekey=noticeignore" id="a_note_2193931" title="屏蔽">屏蔽</a>
<span class="xg1 xw0">2026-11-17 08:45</span>
</dt>
<dd class="ntc_body" style="">
<a href="space-uid-355931.html">unbelief</a> 回复了您的帖子 <a href="forum.php?mod=redirect&amp;goto=findpost&amp;ptid=2919401&amp;pid=60988417" target="_blank">新一代007官宣！罗伯特帕丁森！！</a> &nbsp; <a href="forum.php?mod=redirect&amp;goto=findpost&amp;pid=60988417&amp;ptid=2919401" target="_blank" class="lit">查看</a></dd>
</dl></div>`;
  const rows = parseSpaceNotices(page);
  expect(rows.length).toBe(1);
  expect(rows[0].id).toBe("2919401");
  expect(rows[0].focusPid).toBe("60988417");
  expect(rows[0].author).toBe("unbelief");
  expect(rows[0].at).toBe("2026-11-17 08:45");
  expect(rows[0].title).toContain("回复了您的帖子");
  // The 屏蔽 link and the time are chrome above the sentence, not part of it.
  expect(rows[0].title).not.toContain("屏蔽");
  expect(rows[0].title).not.toContain("2026-11-17");
});

test("a group message in Chiphell's message folder is listed and marked as a group", () => {
  const page = `
<div class="xld xlda pml mtm mbm">
<dl id="gpmlist_78" class="bbda cur1 cl newpm">
<dd class="m avt">
<div class="newpm_avt" title="有未读消息"></div>
<a href="home.php?mod=space&amp;do=pm&amp;subop=viewg&amp;pmid=78">
<img src="./static/image/common/systempm.png" alt="">
</a>
</dd>
<dd class="ptm pm_c">
<span id="p_gpmid_78">CHH第五届书房Show活动投票贴 &nbsp; 欢迎大家为自己心爱的作品积极投票</span> &nbsp;
<span class="xg1">2023-10-10 21:10</span>&nbsp;
<a href="home.php?mod=space&amp;do=pm&amp;subop=viewg&amp;pmid=78" id="gpmlist_78_a">查看</a>
</dd>
</dl></div>`;
  const rows = parsePmUsers(page);
  expect(rows.length).toBe(1);
  expect(rows[0].id).toBe("gpm:78");
  expect(rows[0].title).toContain("第五届书房Show");
  expect(rows[0].at).toBe("2023-10-10 21:10");
  expect(groupMessageId("gpm:78") as string).toBe("78");
  expect(groupMessageId("315131")).toBeUndefined();
});

test("Chiphell's reply form is posted back as it stands, plain-text mode included", () => {
  // `forum.php?mod=post&action=reply&fid=312&tid=2921607` as served (fields trimmed).
  const page = `<form method="post" autocomplete="off" id="postform"
action="forum.php?mod=post&amp;action=reply&amp;fid=312&amp;tid=2921607&amp;extra=&amp;replysubmit=yes"
onsubmit="return validate(this)">
<input type="hidden" name="formhash" id="formhash" value="4a631258" />
<input type="hidden" name="posttime" id="posttime" value="1795839102" />
<input type="hidden" name="wysiwyg" id="e_mode" value="0" />
<input type="hidden" name="noticeauthor" value="" />
<input type="hidden" name="noticetrimstr" value="" />
<input type="hidden" name="noticeauthormsg" value="" />
<input type="text" name="subject" id="subject" class="px" value="" />
<textarea name="message" id="e_textarea" class="pt"></textarea>
</form>`;
  const form = parsePostForm(page);
  expect(form?.action).toBe("forum.php?mod=post&action=reply&fid=312&tid=2921607&extra=&replysubmit=yes");
  expect(form?.messageField).toBe("message");
  expect(form?.posttime).toBe("1795839102");
  // The mode field is what makes the text be read as plain text; dropping it made the board read
  // the reply as editor HTML.
  expect(form?.fields).toContainEqual(["wysiwyg", "0"]);
  expect(form?.fields).toContainEqual(["formhash", "4a631258"]);
});

test("Chiphell's favorites are `li#fav_…` rows, not 4d4y's table", () => {
  // `home.php?mod=space&do=favorite&view=me`, as served, two rows.
  const page = `
<ul id="favorite_ul" class=""><li id="fav_2616740" class="bbda ptm pbm">
<a class="y" id="a_delete_2616740" href="home.php?mod=spacecp&amp;ac=favorite&amp;op=delete&amp;favid=2616740">删除</a>
<input type="checkbox" name="favorite[]" class="pc" value="2616740" vid="2920481" />
<span><img src="static/image/feed/thread.gif" alt="thread" class="t" /> </span><a href="thread-2920481-1-1.html" target="_blank">给小爱音箱接上大模型，还能自由听歌｜群晖NAS开源小项目</a> <span class="xg1">2026-11-21 07:29</span>
</li>
<li id="fav_2614523" class="bbda ptm pbm">
<a class="y" id="a_delete_2614523" href="home.php?mod=spacecp&amp;ac=favorite&amp;op=delete&amp;favid=2614523">删除</a>
<input type="checkbox" name="favorite[]" class="pc" value="2614523" vid="2918510" />
<span><img src="static/image/feed/thread.gif" alt="thread" class="t" /> </span><a href="thread-2918510-1-1.html" target="_blank">微软新的中文输入法，试试看</a> <span class="xg1">2026-11-14 18:14</span>
</li></ul>`;
  const rows = parseChiphellSpaceList(page);
  expect(rows.length).toBe(2);
  expect(rows[0].id).toBe("2920481");
  expect(rows[0].title).toContain("给小爱音箱接上大模型");
  expect(rows[0].at).toBe("2026-11-21 07:29");
  expect(rows[1].id).toBe("2918510");
});

test("a Chiphell row keeps the face and uid the page prints beside it", () => {
  // Some skins print the member's avatar in the row (favorites/notices); reading it here means
  // the list draws a real face immediately instead of waiting on a profile lookup.
  const page = `<ul id="favorite_ul"><li id="fav_1" class="bbda ptm pbm">
<dd class="m avt mbn"><a href="space-uid-355931.html"><img src="./data/avatar/000/35/59/31_avatar_small.jpg?ts=1681099594" class="user_avatar"></a></dd>
<a href="thread-2919401-1-1.html" target="_blank">一个收藏的帖子</a> <span class="xg1">2026-11-21 07:29</span>
</li></ul>`;
  const rows = parseChiphellSpaceList(page);
  expect(rows.length).toBe(1);
  expect(rows[0].uid).toBe("355931");
  expect(rows[0].avatar).toContain("35/59/31_avatar_small.jpg");
});

test("a favorite's favid and the page's form hash come from the served favorites page", () => {
  const page = `
<input type="hidden" name="formhash" value="a1b2c3d4" />
<ul id="favorite_ul" class="">
<li id="fav_2616740"><a class="y" id="a_delete_2616740" href="home.php?mod=spacecp&amp;ac=favorite&amp;op=delete&amp;favid=2616740">删除</a>
<a href="thread-2920481-1-1.html">给小爱音箱接上大模型</a></li>
<li id="fav_2614523"><a class="y" id="a_delete_2614523" href="home.php?mod=spacecp&amp;ac=favorite&amp;op=delete&amp;favid=2614523">删除</a>
<a href="thread-2918510-1-1.html">微软新的中文输入法</a></li>
</ul>`;
  expect(chiphellFavoriteTids(page)).toEqual(["2920481", "2918510"]);
  expect(chiphellFavoriteEntry(page, "2920481")).toEqual({ favid: "2616740", formhash: "a1b2c3d4" });
  expect(chiphellFavoriteEntry(page, "999")).toBe(null);
});

test("a thread linked outside the favorites list is not treated as still saved", () => {
  const page = `<div class="side"><a href="thread-2920481-1-1.html">热门</a></div>
<ul id="favorite_ul"><li id="fav_2614523"><a href="thread-2918510-1-1.html">收藏</a></li></ul>`;
  expect(chiphellFavoriteTids(page)).toEqual(["2918510"]);
});

test("a Chiphell thread list row names its board, counts and last post", () => {
  // `home.php?mod=space&do=thread&view=me&type=thread`: a plain table row per thread.
  const row = `<tr>
<td class="icn"><a href="thread-2921607-1-1.html" title="新窗口打开" target="_blank"><img src="static/image/common/folder_new.gif" /></a></td>
<th class="new"><a href="thread-2921607-1-1.html" style="font-weight: bold;" class="xst">穿越剧为啥这么火</a></th>
<td class="frm"><a href="forum-312-1.html">自由水世界2024</a></td>
<td class="num"><a href="thread-2921607-1-1.html" class="xi2">25</a><em>781</em></td>
<td class="by"><cite><a href="space-uid-143578.html">mrky</a></cite><em><a href="forum.php?mod=redirect&amp;tid=2921607&amp;goto=lastpost#lastpost">2026-11-28 11:52</a></em></td>
</tr>`;
  const rows = parseChiphellSpaceList(`<table>${row}</table>`);
  expect(rows.length).toBe(1);
  expect(rows[0].id).toBe("2921607");
  expect(rows[0].title).toBe("穿越剧为啥这么火");
  expect(rows[0].fid).toBe("312");
  expect(rows[0].uid).toBe("143578");
  expect(rows[0].replies).toBe(25);
  expect(rows[0].views).toBe(781);
  expect(rows[0].at).toBe("2026-11-28 11:52");
});

test("Chiphell's message form is `pmform_0`, and its action already names the recipient", () => {
  // `home.php?mod=spacecp&ac=pm` as served.
  const page = `
<div id="__pmform_0">
<form id="pmform_0" name="pmform_0" method="post" autocomplete="off" action="home.php?mod=spacecp&amp;ac=pm&amp;op=send&amp;touid=2&amp;pmid=0">
<input type="hidden" name="referer" value="https://www.chiphell.com/" />
<input type="hidden" name="pmsubmit" value="true" />
<input type="hidden" name="formhash" value="4a631258" />
<table class="tfm pmform mtm"><tr><th><label for="sendmessage">内容:</label></th><td>
<textarea rows="8" cols="40" name="message" class="pt" id="sendmessage"></textarea>
</td></tr></table>
</form>
</div>`;
  const form = parsePmForm(page);
  expect(form?.action).toBe("home.php?mod=spacecp&ac=pm&op=send&touid=2&pmid=0");
  expect(form?.messageField).toBe("message");
  expect(form?.fields).toContainEqual(["formhash", "4a631258"]);
  // The form's own submit marker is what makes the board accept it; it is kept, not invented.
  expect(form?.fields).toContainEqual(["pmsubmit", "true"]);
});

test("an empty conversation is read as empty, not as its page's toolbar", () => {
  // `home.php?mod=space&do=pm&subop=view&touid=355931` with nothing in it, as served.
  const page = `
<div class="tbmu pml pm_op_r cl">
<div class="y pm_o"><a href="javascript:;" id="pm_operation" class="o">菜单</a>
<div id="pm_operation_menu" class="p_pop"><ul><li><a href="home.php?mod=spacecp&amp;ac=pm&amp;op=delete&amp;deletepm_deluid[]=355931&amp;uid=355931&amp;handlekey=pmdeletehk_0&amp;formhash=4a631258">全部删除</a></li></ul></div></div>
<div class="xw1">共有 <span id="membernum" class="xi1"></span> 条与 <a href="space-uid-355931.html">unbelief</a> 的交谈记录 &nbsp;<a href="home.php?mod=spacecp&amp;ac=pm&amp;op=export&amp;touid=355931">[导出]</a></div>
</div>
<div class="emp">当前没有相应的短消息</div>
<p class="xs0">GMT+8, 2026-11-28 12:27</p>`;
  // The toolbar carries the list's own `pml` class and a sender link, and the footer a clock:
  // both were candidates for a "message" before the empty marker was read.
  expect(parsePmConversation(page).length).toBe(0);
});

test("a conversation row reads its sender, time and text from `dd.ptm.pm_c`", () => {
  // The shape Chiphell's message list uses (`dl.bbda` rows of `div.pml`), one row.
  const page = `
<div class="xld xlda pml mtm mbm">
<dl class="bbda cl">
<dd class="m avt"><a href="space-uid-355931.html"><img src="./data/avatar/000/35/59/31_avatar_small.jpg?ts=1681099594" class="user_avatar"></a></dd>
<dd class="ptm pm_c">
<span class="y xg1">2026-11-27 21:04</span>
<a href="space-uid-355931.html">unbelief</a>
<div class="mtm">你那台 4090 还在吗？<br>想收</div>
</dd>
</dl>
</div>`;
  const list = parsePmConversation(page);
  expect(list.length).toBe(1);
  expect(list[0].author).toBe("unbelief");
  expect(list[0].at).toBe("2026-11-27 21:04");
  expect(list[0].body).toContain("4090");
  expect(list[0].avatar).toContain("000/35/59/31");
});

test("a `我的回复` row takes the subject, not the floor number or the 最后发表 line", () => {
  // The reply list links the same thread three times: the floor ("1"), the subject, and the
  // last-post redirect. Reading the first link with words printed "1" as the title.
  const row = `<tr>
<td class="icn"><a href="thread-2921607-1-1.html"><img src="static/image/common/folder.gif" /></a></td>
<th class="new">
<a href="forum.php?mod=redirect&amp;goto=findpost&amp;ptid=2921607&amp;pid=60988417" class="xst">1</a>
<a href="thread-2921607-1-1.html" class="xst">穿越剧为啥这么火</a></th>
<td class="frm"><a href="forum-312-1.html">自由水世界2024</a></td>
<td class="num"><a href="thread-2921607-1-1.html">25</a><em>781</em></td>
<td class="by"><cite><a href="space-uid-143578.html">mrky</a></cite><em><a href="forum.php?mod=redirect&amp;tid=2921607&amp;goto=lastpost#lastpost">2026-11-28 11:52</a></em></td>
</tr>`;
  const rows = parseChiphellSpaceList(`<table>${row}</table>`);
  expect(rows.length).toBe(1);
  expect(rows[0].id).toBe("2921607");
  expect(rows[0].title).toBe("穿越剧为啥这么火");
  expect(rows[0].fid).toBe("312");
});

test("a Chiphell post carries no signature, the app's or the account's", () => {
  // `usesig=1` is Discuz's "使用签名"; on Chiphell the post goes out with `0`, so neither the
  // profile's signature nor the app's 4d4y link is appended. 4d4y keeps its own value.
  expect(usesigFor("chiphell")).toBe("0");
  expect(usesigFor("4d4y")).toBe("1");
  // And the text itself is untouched: no mark is added on Chiphell (measured on the reply text).
  expect(replyTextFor("chiphell", "只有正文")).toBe("只有正文");
});

// Chiphell answers a title search with Discuz's own table: the subject in a `th` (the board named
// after it in the same cell), the author under it, the two counts in a `num` cell. 4d4y's parser
// wants `th.subject` and finds nothing here, so the loose one has to read this shape — its row
// regexes were written with doubled backslashes and matched no row at all, which is why a search
// on Chiphell came back empty however many hits the site had.
const SEARCH_ROW = `
<tr class="pbw">
 <td class="icn"><a href="thread-2921607-1-1.html"><img src="static/image/common/folder_new.gif"></a></td>
 <th class="common">
  <a href="thread-2921607-1-1.html" class="xst">穿越剧为啥这么火</a>
  <em><a href="forum-312-1.html" class="xg1">自由水世界</a></em>
 </th>
 <td class="author"><cite><a href="space-uid-143578.html">mrky</a></cite><em>2026-11-28</em></td>
 <td class="num"><a href="thread-2921607-1-1.html">25</a><em>781</em></td>
 <td class="lastpost"><cite><a href="space-uid-1.html">someone</a></cite><em><a href="forum.php?mod=redirect&amp;tid=2921607&amp;goto=lastpost#lastpost">2026-11-28 12:01</a></em></td>
</tr>`;

test("a Chiphell search result row names its thread, not the board beside it", () => {
  const rows = parseSearchResultsLoose(`<table>${SEARCH_ROW}</table>`);
  expect(rows.length).toBe(1);
  expect(rows[0].id).toBe("2921607");
  expect(rows[0].title).toBe("穿越剧为啥这么火");
  expect(rows[0].author).toBe("mrky");
  expect(rows[0].replies).toBe(25);
  expect(rows[0].views).toBe(781);
});

test("a Chiphell search row links the thread by its own address only", () => {
  // Both forms the skin uses (`thread-N-1-1.html` and `?tid=N`) name the same thread; a row with
  // neither is not a result and must not be kept as one.
  const rows = parseSearchResultsLoose(`
    <table>
      <tr><th><a href="forum.php?mod=viewthread&amp;tid=9">另一个标题</a></th></tr>
      <tr><th><a href="forum-1-1.html">版块名</a></th></tr>
    </table>`);
  expect(rows.length).toBe(1);
  expect(rows[0].id).toBe("9");
  expect(rows[0].title).toBe("另一个标题");
});

// Chiphell's search answer is its own list (`#threadlist` → `li.pbw`), copied from the served page
// for "b站": the subject in the `h3`, "12 个回复 - 2086 次查看" beside it, then date and author.
const SEARCH_LIST = `
<div class="tl">
<div class="sttl mbn">
<h2>结果: <em>找到 “<span class="emfont">b站</span>” 相关内容 500 个</em> </h2>
</div><div class="slst mtw" id="threadlist" >
<ul><li class="pbw" id="2918762">
<h3 class="xs3">
<a href="forum.php?mod=viewthread&amp;tid=2918762&amp;highlight=b%E7%AB%99" target="_blank" >B站“BLG 夺冠时刻”赠送大会员活动细则公布：可领 7 天、每位用户限领一次</a>
</h3>
<p class="xg1">12 个回复 - 2086 次查看</p>
<p>https://www.ithome.com/1/027/289.htm

IT之家 11 月 15 日消息，《英雄联盟》2026 全球总决赛（S16）冠亚军决赛刚刚结束。</p>
<p>
<span>2026-11-15 12:24</span>
 -
<span>
<a href="space-uid-350213.html" target="_blank">sun1a2b3c4d</a>
</span>
 -
<span><a href="forum-317-1.html" target="_blank" class="xi1">新品"纽斯"</a></span>
</p>
</li>
<li class="pbw" id="2537229">
<h3 class="xs3">
<a href="forum.php?mod=viewthread&amp;tid=2537229&amp;highlight=b%E7%AB%99" target="_blank" >了解一下，你们显卡开SAM了吗，提升大不大？B站上没什么贴子</a>
</h3>
<p class="xg1">26 个回复 - 38293 次查看</p>
<p>才收了块华硕TUF 6800XT gaming。</p>
<p>
<span>2023-8-7 16:07</span>
 -
<span>
<a href="space-uid-106426.html" target="_blank">menglica</a>
</span>
 -
<span><a href="forum-146-1.html" target="_blank" class="xi1">电脑讨论(新)</a></span>
</p>
</li>
</ul>
</div>
<div class="pgs cl mbm"><div class="pg"><strong>1</strong><a href="search.php?mod=forum&searchid=958&amp;page=2">2</a><a href="search.php?mod=forum&searchid=958&amp;page=2" class="nxt">下一页</a></div></div>
</div>`;

test("a Chiphell search page is a list of li.pbw, not Discuz's table", () => {
  const rows = parseChiphellSearch(SEARCH_LIST);
  expect(rows.length).toBe(2);
  expect(rows[0].id).toBe("2918762");
  expect(rows[0].title).toBe("B站“BLG 夺冠时刻”赠送大会员活动细则公布：可领 7 天、每位用户限领一次");
  expect(rows[0].author).toBe("sun1a2b3c4d");
  expect(rows[0].uid).toBe("350213");
  expect(rows[0].at).toBe("2026-11-15 12:24");
  expect(rows[0].replies).toBe(12);
  expect(rows[0].views).toBe(2086);
  // The board ("电脑讨论(新)") shares the meta line with the author and must not enter the title.
  expect(rows[1].title).toBe("了解一下，你们显卡开SAM了吗，提升大不大？B站上没什么贴子");
  expect(rows[1].views).toBe(38293);
});

test("a Chiphell search with no hit stays empty instead of inventing a row", () => {
  const empty = `<div class="tl"><div class="sttl mbn"><h2>结果: <em>找到 “zzqq” 相关内容 0 个</em></h2></div><p class="emp xs2 xg2">对不起，没有找到匹配结果。</p></div>`;
  expect(parseChiphellSearch(empty).length).toBe(0);
});

test("the pager of a Chiphell search is its own next link", () => {
  expect(searchNextHref(SEARCH_LIST)).toBe("search.php?mod=forum&searchid=958&page=2");
});

test("full-width punctuation is sent verbatim to Chiphell but escaped to 4d4y", () => {
  const text = "来自地板，支持楼主！真的吗？";
  // Chiphell is UTF-8: an escaped `&#65292;` would be stored and shown as literal text.
  expect(messageForSite("chiphell", text)).toBe(text);
  // 4d4y is GB18030 and keeps the Swift app's numeric references.
  expect(messageForSite("4d4y", "，")).toBe("&#65292;");
  expect(messageForSite("4d4y", text)).not.toContain("，");
});

test("Chiphell's unread badge follows its own prompt_news / newpm markers", () => {
  // The signed-in header carries one counter on the 消息 link.
  const withCount = `<a id="pm_ntc"><em class="prompt_news_3"></em>消息</a>`;
  expect(parseChiphellNoticeCounts(withCount)).toEqual({ pm: 3, notice: 3 });
  // An unread conversation is marked newpm; no header number is needed.
  const withChats = `<dl class="bbda cur1 cl newpm"><div class="newpm_avt" title="有未读消息"></div></dl>`;
  expect(parseChiphellNoticeCounts(withChats)).toEqual({ pm: 1, notice: 1 });
  // All-read pages say 0, not null: the badge must clear.
  expect(parseChiphellNoticeCounts(`<em class="prompt_news_0"></em>`)).toEqual({ pm: 0, notice: 0 });
  // A page with no marker at all keeps the previous value.
  expect(parseChiphellNoticeCounts(`<div>nothing here</div>`)).toBe(null);
});

test("Chiphell notice counts never pick up a 4d4y-style number by mistake", () => {
  // Its skin has no `私人消息(N)` text; only the prompt marker counts.
  expect(parseChiphellNoticeCounts(`<span>私人消息 (5)</span>`)).toBe(null);
});

// Chiphell prints an uploaded picture twice: the plain file a reader can load, and — inside an
// HTML comment, or as the grown-up copy its lightbox opens — the session-bound
// `forum.php?mod=image&aid=…&key=…`. Only one of them may be drawn, and it must be the plain one:
// a picture loader carries no cookie, so the session copy answers with the sign-in page and the
// picture came out blank (and the gallery stepped through every photo twice).
const PLAIN = "https://static.chiphell.com/forum/202609/18/104904vsuxx773lwxztl2r.jpg";
// The same file over the host the app can load: `static.chiphell.com` answers over an SSL.com
// chain this build does not trust, so a picture there came out blank; `www.chiphell.com` serves
// the identical bytes over the chain the app does trust.
const REACHABLE = "https://www.chiphell.com/data/attachment/forum/202609/18/104904vsuxx773lwxztl2r.jpg";
const SESSION =
  "forum.php?mod=image&aid=11907728&size=980x980&key=6c362e21238a9860&type=fixnone";

test("a Chiphell picture is drawn once, from the plain file, on either template", () => {
  // Desktop template: the plain file is visible, the session copy sits in a comment beside it.
  const desktop =
    `上图上图<br />\n` +
    `<!--<a href="forum.php?mod=viewthread&amp;tid=2903414&amp;aid=11907728&amp;from=album&amp;page=1&amp;mobile=2" class="orange"><img id="aimg_11907728"  src="${SESSION}" alt="_MG_2420.jpg" /></a>-->\n` +
    `<img id="aimg_11907728" class="zoom" src="${PLAIN}" alt="_MG_2420.jpg" data-action="zoom" />`;
  // Touch template: the same pair, in `<ul class="img_list">` beside the words.
  const touch =
    `上图上图\n<ul class="img_list cl vm">\n` +
    `<!--<li><a href="forum.php?mod=viewthread&amp;tid=2923380&amp;aid=11907728&amp;from=album&amp;page=1&amp;mobile=2" class="orange"><img id="aimg_11907728" src="${SESSION}" alt="_MG_2420.jpg" /></a>\n</li>-->\n` +
    `<img id="aimg_11907728" class=" zoom" src="${PLAIN}" alt="_MG_2420.jpg" style="margin-top:5px;" data-action="zoom" />\n</ul>`;
  for (const body of [desktop, touch]) {
    const drawn = fixImages(body, 400, "chiphell");
    expect(drawn.match(/<img\b/gi)?.length).toBe(1);
    expect(drawn).toContain(`src="${REACHABLE}"`);
    // The wrapper opens the full picture this post belongs to — never the session copy, and never
    // another forum's host.
    expect(drawn).toContain(`href="${REACHABLE}"`);
    expect(drawn).not.toContain("mod=image");
  }
});

test("a Chiphell picture whose visible copy is the session one is drawn from the plain file", () => {
  // Some posts put the pair the other way round: the comment holds the plain file. Without the
  // `aimg_` pair the drawn address stays blank, which is what the report described.
  const body =
    `<!--<img id="aimg_11907728" src="${PLAIN}" alt="_MG_2420.jpg" />-->\n` +
    `<img id="aimg_11907728" class="zoom" onclick="zoom(this, '${SESSION}')" src="${SESSION}" alt="_MG_2420.jpg" />`;
  const drawn = fixImages(body, 400, "chiphell");
  expect(drawn.match(/<img\b/gi)?.length).toBe(1);
  expect(drawn).toContain(`src="${REACHABLE}"`);
  // A signed copy names one size; asking for a wider one makes the forum refuse it.
  expect(drawn).not.toContain("size=1200x1200");
});

test("a Chiphell picture is drawn from the host the app can load", () => {
  // `static.chiphell.com` answers over an SSL.com chain the build does not trust, so every photo
  // posted as an attachment came out blank while the words showed. `www.chiphell.com` serves the
  // same bytes (measured: 586268 over both hosts on a 2026 post) over the chain avatars use.
  const drawn = fixImages(
    `<img id="aimg_11982271" class=" zoom" src="${PLAIN}" alt="a.jpeg" data-action="zoom" />`,
    0,
    "chiphell",
  );
  expect(drawn).toContain(`src="${REACHABLE}"`);
  expect(drawn).toContain(`href="${REACHABLE}"`);
  expect(drawn).not.toContain("static.chiphell.com");
  // The archive's other spelling (`data/attachment/…`) only needs the host moved.
  expect(fixImages(`<img src="https://static.chiphell.com/data/attachment/forum/202609/18/a.jpg" />`, 0, "chiphell")).toContain(
    'src="https://www.chiphell.com/data/attachment/forum/202609/18/a.jpg"',
  );
  // 4d4y's own picture host is left exactly as its pages wrote it.
  const other = fixImages(`<img src="https://img02.4d4y.com/forum/attachments/a.jpg" />`, 0, "4d4y");
  expect(other).toContain("https://img02.4d4y.com/forum/attachments/a.jpg");
});

test("a Chiphell body drawn while 4d4y is open is still linked to Chiphell", () => {
  // The wrapper used to be resolved against whichever forum the app was showing, so a Chiphell
  // picture inside a 4d4y column pointed at 4d4y.com, which serves no such file.
  const drawn = fixImages(`<img id="aimg_1" src="/forum/202609/18/a.jpg" />`, 0, "chiphell");
  expect(drawn).toContain('href="http://www.chiphell.com/forum/202609/18/a.jpg"');
});

// Chiphell's touch template (what a thread comes back as when the request carries the site's
// touch-style cookie) shares none of Discuz's desktop markup — no `post_PID`, no `postmessage`
// box, and the attached pictures filed in a list *after* the words. Read as a desktop page it was
// a thread with no floors at all.
const TOUCH_FLOOR = `
<div class="postlist ainuoloadmore" id="ainuoloadmore">   <div class="plc" id="pid61058291"  style="border-bottom:none;">
       \t<div class="ainuo_vtitle cl">
        \t<div class="tit cl">
                <h1>四年等不起了 还是老套路吧  精神少女 走起</h1>
            </div>
            <div class="newst cl">
                <a href="home.php?mod=space&uid=296489&do=profile&amp;mobile=2" class="avat1">
                    <img src="./data/avatar/000/29/64/89_avatar_middle.jpg?ts=1681099728" />
                </a>
                <div class="aleft">
                    <a href="home.php?mod=space&uid=296489&do=profile&amp;mobile=2" >文囝囝</a>
                    <p><span class="dat">2026-12-2 08:06</span></p>
                </div>
            </div>
        </div>
       <div class="display pi piauthor" href="#replybtn_61058291">
            <div class="message">
                        <table style="width: 100%;table-layout:fixed;"><tr><td>
                                            上图上图
                                                                            </td></tr></table>
                    </div>
               <ul class="img_list cl vm">
<!--<li><a href="forum.php?mod=viewthread&amp;tid=2923380&amp;aid=11982271&amp;from=album&amp;page=1&amp;mobile=2" class="orange"><img id="aimg_11982271" src="forum.php?mod=image&aid=11982271&size=980x980&key=1ddc39ea9b14c21e&type=fixnone" alt="a.jpeg" /></a>
</li>-->
<img id="aimg_11982271" class=" zoom" src="https://static.chiphell.com/forum/202612/02/080221wwpwt6w8u9pt1zt1.jpeg" alt="a.jpeg" data-action="zoom" />
               </ul>
       </div>
   </div>
   <div class="plcnotfirst" id="pid61058299" >
               <span class="avatar"><img src="./data/avatar/000/23/96/38_avatar_middle.jpg?ts=1681099725" /></span>
       <div class="display pi reply_grey" href="#replybtn_61058299">
               <ul class="authi">
                    <li class="grey">
                                                <a id="replybtn_61058299" class="v_reply dialog" href="forum.php?mod=post&amp;action=reply&amp;fid=312&amp;tid=2923380&amp;repquote=61058299&amp;page=1&amp;mobile=2"><img src="static/image/touch/images/reply.png"></a>
                                                    <a class="ausize" href="home.php?mod=space&uid=239638&do=profile&amp;mobile=2" >digitalgk111</a>
                                                <span style="font-size:12px;">2<sup>#</sup></span>
                                                <span class="atopsecg">2026-12-2 08:07</span>
                    </li>
               </ul>
               <div class="huifusize message">
                        <table style="width: 100%;table-layout:fixed;"><tr><td>
                                                    拍的不错，但这个鼻子怪怪的看起来，，
                                                </td></tr></table>
                    </div>
       </div>
   </div>
</div>`;

test("a thread served in Chiphell's touch template keeps its floors and their pictures", () => {
  const info = parseThreadPageInfo(`<title>四年等不起了 还是老套路吧  精神少女 走起 - 自由水世界2024 - Chiphell - 分享与交流用户体验</title><a href="forum.php?mod=forumdisplay&amp;fid=312&amp;mobile=2">自由水世界2024</a>${TOUCH_FLOOR}`);
  expect(info.title).toBe("四年等不起了 还是老套路吧  精神少女 走起");
  expect(info.fid).toBe("312");

  const replies = parseRepliesLoose(TOUCH_FLOOR);
  expect(replies.length).toBe(2);
  expect(replies[0].id).toBe("61058291");
  expect(replies[0].author).toEqual({
    id: "296489",
    name: "文囝囝",
    avatar: "./data/avatar/000/29/64/89_avatar_middle.jpg?ts=1681099728",
  });
  expect(replies[0].at).toBe("2026-12-2 08:06");
  expect(replies[1].author.name).toBe("digitalgk111");
  expect(replies[1].seq).toBe(2);
  expect(replies[1].at).toBe("2026-12-2 08:07");
  // The picture lives in the list beside the words: the floor is words *and* picture.
  const drawn = fixImages(replies[0].body, 400, "chiphell");
  expect(drawn.match(/<img\b/gi)?.length).toBe(1);
  expect(drawn).toContain('src="https://www.chiphell.com/data/attachment/forum/202612/02/080221wwpwt6w8u9pt1zt1.jpeg"');
  expect(drawn).toContain("上图上图");
});

