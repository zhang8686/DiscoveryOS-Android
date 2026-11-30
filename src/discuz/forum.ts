import { currentFormHash, currentUser, findFloor, formHashFor, isLoginRequired, pageSize, parseFormHash, parseHiddenFormHash, request, messageForSite } from "./client";
import { fetchGbRequest } from "./encoding";
import { cookieHeader } from "./cookies";
import { siteBase } from "./site";
import { parseBookmarks, parseChannels, parseChannelsChiphell, parseChannelsChiphellMobile, parseChannelLinks, parseMyReplies, parseMyThreads, parseNotices, parsePmConversation, parsePmForm, parsePmUsers, parsePosts, parseProfile, parseReplies, parseSearchResults, parseSpaceNotices, parseChiphellSpaceList, parseThreadPageInfo, parseUser, absoluteAvatar, searchNextHref, type Author, type Channel, type PmMessage, type Post, type Profile, type Reply } from "./parse";
import { BUILTIN_CHANNELS, builtinChannels, mergeChannels } from "./channels";
import { currentSite, fidOfChannel, setCurrentSite, siteOfChannel, siteOfThread, threadKey, tidOfThread, type Site } from "./site";
import { parsePostsLoose, parseRepliesLoose, parseSearchResultsLoose, parseChiphellSearch } from "./parse";
import { diagLog } from "../ui/webDiag";

export const DEMO_REPLIES: import("./parse").Reply[] = [
  { id: "1", author: { id: "1", name: "管理员", avatar: "" }, at: "2026-10-01 10:00", seq: 1, body: "欢迎来到 DiscoveryOS 论坛客户端。这里是置顶帖的正文示例，用于展示三栏布局中的正文区域。" },
  { id: "2", author: { id: "2", name: "原味", avatar: "" }, at: "2026-11-12 09:15", seq: 2, body: "平板横屏下正文确实宽了不少，长段落读起来舒服多了。" },
  { id: "3", author: { id: "3", name: "设计控", avatar: "" }, at: "2026-11-13 11:20", seq: 3, body: "按发帖时间和按回帖时间切换很实用，隐藏置顶之后列表干净很多。" },
];

/** Preview-only sample data. The release APK sets DEMO to false. */
export const DEMO = false;
export const DEMO_POSTS: import("./parse").Post[] = [
  { id: "3473784", title: "置顶 · 论坛版规与新手指引", author: "管理员", at: "2026-10-01", lastReplyAt: "2026-11-12 09:15", replies: 128, views: 20541, pinned: true },
  { id: "3457415", title: "聊聊最近入手的 LCD 屏备用机", author: "原味", at: "2026-11-13", lastReplyAt: "2026-11-13 11:42", replies: 36, views: 1203 },
  { id: "3452476", title: "家里的工具更加齐全了", author: "lyk175551", at: "2026-06-12", lastReplyAt: "2026-11-12 21:53", replies: 214, views: 9850 },
  { id: "3175769", title: "分享一个轻量的论坛阅读客户端", author: "Discovery", at: "2023-05-18", lastReplyAt: "2026-11-11 18:41", replies: 87, views: 6602 },
  { id: "3471001", title: "平板横屏三栏布局该怎么分配宽度", author: "设计控", at: "2026-11-10", lastReplyAt: "2026-11-10 14:20", replies: 19, views: 431 },
  { id: "3469002", title: "GB18030 编码踩坑记录", author: "码农甲", at: "2026-11-08", lastReplyAt: "2026-11-09 08:03", replies: 42, views: 1877 },
];

/**
 * index.php can be behind Cloudflare Managed Challenge. Other Discuz pages are served, so the
 * built-in lists (read from the forums' own mobile home pages) are always returned, with names
 * and today's counts filled from a served page when one is available. The board manager lists
 * every board this returns, so a forum is no longer limited to its first two boards.
 */
export async function loadChannels(): Promise<Channel[]> {
  if (DEMO) return BUILTIN_CHANNELS.map((c) => ({ ...c }));
  // Name the site on each request instead of flipping the global one. setCurrentSite used to
  // fire onSiteChange twice here (to 4d4y, then back to the prior site); the forum listens to
  // that to re-open a personal list on board switches, so a CHH list's own back-refresh
  // re-opened itself — first on 4d4y, then on CHH. Passing `site` routes host, charset and
  // cookies just as well without touching the shell's current board.
  let four = builtinChannels("4d4y");
  try {
    const html = await request("GET", "index.php", { retry: false, site: "4d4y" });
    // Both the index table (`<tr>` with 今日:) and the mobile board nav (`forumdisplay.php?fid=`)
    // name boards; taking the union keeps counts and titles even when one template has no table.
    four = mergeChannels([...parseChannels(html), ...parseChannelLinks(html)], "4d4y");
  } catch {  }
  try {
    if (four.every((c) => c.newPosts === 0)) {
      const html = await request("GET", "forumdisplay.php", { query: [["fid", "2"]], retry: false, site: "4d4y" });
      const found = parseChannelLinks(html);
      if (found.length > 0) {
        const names = new Map(found.map((c) => [c.id, c.title]));
        four = four.map((board) => {
          const title = names.get(fidOfChannel(board.id));
          return title && !/^[.…·\-\s]*$/.test(title) ? { ...board, title } : board;
        });
      }
    }
  } catch {  }
  let chiphell = builtinChannels("chiphell");
  try {
    // A named site keeps the shell's current board untouched: background counts must not
    // flip the account in the footer while the reader is somewhere else.
    const html = await request("GET", "forum.php", { retry: false, site: "chiphell" });
    // The page names boards by fid; channel ids here are `chh:312`, so matching runs on the fid.
    // The desktop template uses `forum-N-1.html` with a 今日 count; the mobile one uses
    // `forum.php?mod=forumdisplay&fid=N` with a `<span class="num">`. Both are read so counts
    // survive whichever template the server answers with.
    chiphell = mergeChannels([...parseChannelsChiphell(html), ...parseChannelsChiphellMobile(html)], "chiphell");
    diagLog("chh", `板块今日 ${chiphell.map((c) => `${c.title}=${c.newPosts}`).join(" ")}`);
  } catch {  }
  return [...four, ...chiphell];
}

/** Sort by thread start ("dateline") or last reply ("lastpost"), newest first. */
export type SortOrder = "dateline" | "lastpost";

// A channel can be opened again (or refreshed) while its first page is still on the wire.
// Sharing the in-flight request saves a full GB18030 page download and, more importantly,
// stops the late answer from racing the newer one. Demo data is local and needs no sharing.
const postPageInFlight = new Map<string, Promise<Post[]>>();

export function loadPosts(fid: string, page = 1, order: SortOrder = "lastpost"): Promise<Post[]> {
  if (DEMO) return Promise.resolve(DEMO_POSTS
    .slice()
    .sort((a, b) => (order === "dateline" ? String(b.at ?? "") : String(b.lastReplyAt ?? ""))
      .localeCompare(order === "dateline" ? String(a.at ?? "") : String(a.lastReplyAt ?? ""))));
  const key = `${fid}:${page}:${order}:${pageSize}`;
  const pending = postPageInFlight.get(key);
  if (pending) return pending;
  const site = siteOfChannel(fid);
  const board = fidOfChannel(fid);
  setCurrentSite(site);
  const query: [string, string][] =
    site === "chiphell"
      ? [
          ["mod", "forumdisplay"],
          ["fid", board],
          ["page", String(page)],
          ["orderby", order],
        ]
      : [
          ["fid", board],
          ["page", String(page)],
          ["orderby", order],
          // 4d4y runs Discuz 7.2: `filter=2592000` (the "past month" tab) makes page 1 fine
          // but every later page come back with no thread rows at all, so the list stopped
          // after the first page in every board. Reading the unfiltered board is the only
          // way its pager works; `page` alone selects the rest of the threads.
          ["ppp", String(pageSize)],
        ];
  const requestPage = request("GET", site === "chiphell" ? "forum.php" : "forumdisplay.php", { query })
    .then((html) => {
      const posts = site === "chiphell" ? parsePostsLoose(html, order, board) : parsePosts(html, order, board);
      // A board guests may not read answers with its notice page, not a list: say so.
      if (posts.length === 0 && isLoginRequired(html)) {
        throw new Error("该版块需要登录 Chiphell 账号");
      }
      // The mobile template carries none of the desktop list markers above; if it comes back
      // anyway, say which template arrived instead of pretending the board is empty.
      if (posts.length === 0 && site === "chiphell" && /<div class="plc"|id="favorite_ul"|mobile=2/.test(html)) {
        throw new Error("Chiphell 返回的是手机版页面，模板没有切到电脑版");
      }
      // Chiphell keeps its own account and its own thread numbering: prefix the id so a
      // thread of one forum can never be opened in the other.
      return site === "chiphell" ? posts.map((p) => ({ ...p, id: threadKey("chiphell", p.id) })) : posts;
    })
    .finally(() => {
      if (postPageInFlight.get(key) === requestPage) postPageInFlight.delete(key);
    });
  postPageInFlight.set(key, requestPage);
  return requestPage;
}

/**
 * The threads whose titles contain `keyword`, in every channel (`search.php`,
 * newest reply first). The site answers signed-out searches with a notice, not
 * a list, so that is reported as a sign-in error. `next` is the pager's own
 * address for page 2 — undefined when the search fits on one page.
 */
export type SearchResults = { posts: Post[]; next?: string };

/** The form hash Chiphell's search page carries, for a POST it will accept. */
async function chiphellSearchFormHash(): Promise<string> {
  try {
    const { html } = await fetchGbRequest("GET", `${siteBase()}search.php?mod=forum`, undefined, cookieHeader() || undefined);
    return /name="formhash"\s+value="([^"]+)"/i.exec(html)?.[1] ?? "";
  } catch {
    return "";
  }
}

export async function searchThreads(keyword: string): Promise<SearchResults> {
  // The search belongs to whichever site the reader is in: Chiphell serves it from a POSTed form.
  const site = currentSite();
  if (site === "chiphell") {
    // A session adopted from the site's own page may not have left a form hash behind (nothing
    // was read from a member page yet). The search form carries one, so ask it before posting:
    // without a valid hash Discuz answers with the form again, which reads as "no results".
    let hash = currentFormHash() ?? "";
    if (!hash) hash = await chiphellSearchFormHash();
    const fields: [string, string][] = [
      ["formhash", hash],
      ["srchtxt", keyword],
      ["searchsubmit", "yes"],
    ];
    const body = fields.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
    // The form's answer is a redirect to the result set (its own `searchid`); follow it. Some
    // answers print only that address, so when the list itself did not arrive, ask for the page
    // it names rather than reporting an empty search.
    const { html } = await fetchGbRequest("POST", `${siteBase()}search.php?mod=forum`, body, cookieHeader() || undefined);
    if (!/id="threadlist"/i.test(html)) {
      const linked = /search\.php\?mod=forum(?:&amp;|&)searchid=\d+[^"'<\s]*/i.exec(html)?.[0];
      if (linked) return searchPage(await request("GET", linked.replace(/&amp;/g, "&")));
    }
    return searchPage(html);
  }
  const html = await request("GET", "search.php", {
    query: [
      ["srchtype", "title"],
      ["srchtxt", keyword],
      ["searchsubmit", "true"],
      ["st", "on"],
      ["srchuname", ""],
      ["srchfilter", "all"],
      ["srchfrom", "0"],
      ["before", ""],
      ["orderby", "lastpost"],
      ["ascdesc", "desc"],
    ],
  });
  return searchPage(html);
}

/** Page 2 and on, by the link the previous page printed: it carries the `searchid` the site
 *  keeps the result set under, which no query we could build ourselves would have. */
export async function searchMore(href: string): Promise<SearchResults> {
  return searchPage(await request("GET", href));
}

function searchPage(html: string): SearchResults {
  if (html.includes("您还未登录") || isLoginRequired(html)) {
    throw new Error(currentUser() ? "搜索需要重新登录" : "登录后才能搜索");
  }
  // Chiphell throttles searches and may demand a code; its own words are the best report.
  const refused = /两次搜索|搜索间隔|验证码|来路不正确/.exec(html)?.[0];
  if (refused) throw new Error(`搜索被拒绝：${refused}`);
  const site = currentSite();
  // Chiphell answers with its own `#threadlist` list rather than Discuz's table, so it is read
  // first; the table readers stay below as the fallback for any skin that does print one.
  let posts = site === "chiphell" ? parseChiphellSearch(html) : [];
  if (posts.length === 0) posts = parseSearchResults(html);
  if (posts.length === 0) posts = parseSearchResultsLoose(html);
  // Chiphell prints how many hits it found: when the page names a count but no row was read, the
  // list is of a shape this build cannot read — saying "no results" there would hide the bug.
  if (site === "chiphell") {
    const total = /找到[\s\S]{0,80}?(\d+)\s*个/.exec(html.replace(/<[^>]+>/g, " "))?.[1];
    diagLog("chh", `搜索 len=${html.length} list=${/id="threadlist"/i.test(html) ? 1 : 0} rows=${posts.length} total=${total ?? "-"}`);
    if (posts.length === 0 && total && Number(total) > 0) throw new Error(`搜索页读取失败（页面显示 ${total} 条结果）`);
    // A bridge that hides the redirect answers a POST with nothing at all; that is not "no hits".
    if (posts.length === 0 && html.trim().length < 400) throw new Error("搜索页没有返回内容（空白页）");
  }
  // Chiphell answers a POST it did not accept with the search form itself (no `searchid`):
  // saying "no results" there would hide a rejected search behind an empty list.
  if (site === "chiphell" && posts.length === 0 && !/searchid=\d+/.test(html) && /class="searchform"/.test(html)) {
    throw new Error("搜索未提交成功，请重新登录后再试");
  }
  if (site === "chiphell") posts = posts.map((p) => ({ ...p, id: `chh:${p.id}` }));
  return { posts, next: searchNextHref(html) };
}

type ReplyPage = { title?: string; fid?: string; lastPage?: number; replies: Reply[] };

const REPLY_PAGE_TTL_MS = 10 * 60 * 1000;
const REPLY_PAGE_LIMIT = 32;
const replyPageCache = new Map<string, { page: ReplyPage; at: number }>();
const replyPageInFlight = new Map<string, Promise<ReplyPage>>();
let replyPageGeneration = 0;
const threadGenerations = new Map<string, number>();

/** Stores a freshly loaded page, dropping stale pages and evicting the oldest past the limit. */
function storeReplyPage(key: string, page: ReplyPage): void {
  const now = Date.now();
  for (const [k, entry] of replyPageCache) {
    if (now - entry.at >= REPLY_PAGE_TTL_MS) replyPageCache.delete(k);
  }
  replyPageCache.set(key, { page, at: now });
  if (replyPageCache.size <= REPLY_PAGE_LIMIT) return;
  const drop = Math.floor(REPLY_PAGE_LIMIT / 4);
  const oldest = [...replyPageCache.entries()].sort((a, b) => a[1].at - b[1].at);
  for (const [k] of oldest.slice(0, drop)) replyPageCache.delete(k);
}

/**
 * Forgets every cached thread page. Replies differ by account, so this runs on sign-in and sign-out.
 */
export function clearReplyPageCache(): void {
  replyPageGeneration++;
  replyPageCache.clear();
  replyPageInFlight.clear();
}

/** The cache keys (`tid:page`) of thread `tid` among `keys`: all of its pages. */
export function threadPageKeys(keys: Iterable<string>, tid: string): string[] {
  return [...keys].filter((key) => key.split(":")[0] === tid);
}

/**
 * Forgets every cached page of the thread, and the requests for them under way. A reply, an
 * edit or a delete changes any page of the thread, so all of them are asked again.
 */
export function clearThreadReplyPages(tid: string): void {
  threadGenerations.set(tid, (threadGenerations.get(tid) ?? 0) + 1);
  for (const key of threadPageKeys(replyPageCache.keys(), tid)) replyPageCache.delete(key);
  for (const key of threadPageKeys(replyPageInFlight.keys(), tid)) replyPageInFlight.delete(key);
}

/** A thread page's replies, with the thread's title and forum when the page names them. */
export function loadReplyPage(tid: string, page = 1): Promise<ReplyPage> {
  const key = `${tid}:${page}`;
  const hit = replyPageCache.get(key);
  if (hit && Date.now() - hit.at < REPLY_PAGE_TTL_MS) return Promise.resolve({ ...hit.page, replies: [...hit.page.replies] });
  const pending = replyPageInFlight.get(key);
  if (pending) return pending;
  const generation = replyPageGeneration;
  const threadGeneration = threadGenerations.get(tid) ?? 0;
  const request = fetchReplyPage(tid, page)
    .then((result) => {
      // Failures are not stored (they throw above), so the next open asks again. A request
      // whose in-flight entry was forgotten (a reply posted meanwhile) is not stored either.
      const current = generation === replyPageGeneration && threadGeneration === (threadGenerations.get(tid) ?? 0);
      if (current && replyPageInFlight.get(key) === request) storeReplyPage(key, result);
      return { ...result, replies: [...result.replies] };
    })
    .finally(() => {
      if (replyPageInFlight.get(key) === request) replyPageInFlight.delete(key);
    });
  replyPageInFlight.set(key, request);
  return request;
}

async function fetchReplyPage(tid: string, page: number): Promise<ReplyPage> {
  if (DEMO) return { title: DEMO_POSTS.find((p) => p.id === tid)?.title ?? "帖子正文", fid: "2", replies: DEMO_REPLIES };
  const site = siteOfThread(tid);
  const thread = tidOfThread(tid);
  setCurrentSite(site);
  const html =
    site === "chiphell"
      ? await request("GET", `thread-${thread}-${page}-1.html`)
      : await request("GET", "viewthread.php", { query: [["tid", thread], ["page", String(page)]] });
  // Still the login page after the automatic sign-in (or with none): not a thread, so it fails.
  if (isLoginRequired(html)) throw new Error(site === "chiphell" ? "该版块需要 Chiphell 账号登录" : "阅读帖子需要登录");
  const info = parseThreadPageInfo(html);
  const replies = site === "chiphell" ? parseRepliesLoose(html) : parseReplies(html);
  return { ...info, replies };
}

/** The thread page holding floor `pid` of thread `tid`, with its replies and the thread's title and forum. */
export async function loadFloorPage(tid: string, pid: string): Promise<{ page: number; title?: string; fid?: string; replies: Reply[] }> {
  const site = siteOfThread(tid);
  setCurrentSite(site);
  const { html, page } = await findFloor(tidOfThread(tid), pid, site);
  const info = parseThreadPageInfo(html);
  return { ...info, page, replies: site === "chiphell" ? parseRepliesLoose(html) : parseReplies(html) };
}

export async function loadReplies(tid: string, page = 1): Promise<Reply[]> {
  return (await loadReplyPage(tid, page)).replies;
}

/**
 * One of Chiphell's own personal lists (`home.php?mod=space&do=…`, `view=me`): favorites, the
 * threads the member started, or the threads they replied to. All three print the same thread
 * table, so one reader serves them; `extra` is what tells them apart.
 *
 * A page that came back as the sign-in form is reported instead of returning an empty list, and
 * the row count is logged: the account card has five buttons, and a list that stays empty must say
 * whether the site answered with rows, with a refused page, or with a template this build cannot
 * read.
 */
async function chiphellSpaceList(label: string, page: number, extra: [string, string][]): Promise<Post[]> {
  const html = await request("GET", "home.php", {
    query: [["mod", "space"], ["view", "me"], ["page", String(page)], ...extra],
    site: "chiphell",
  });
  if (isLoginRequired(html)) throw new Error(`查看${label}需要登录 Chiphell 账号`);
  // Chiphell's own lists are not 4d4y's tables: favorites are `li#fav_N` under a `ul`, threads
  // are rows of a plain table. `parseChiphellSpaceList` reads both by their thread link.
  const rows = parseChiphellSpaceList(html);
  diagLog("chh", `${label} page=${page} rows=${rows.length} html=${html.length} signed=yes`);
  return rows.map((p) => ({ ...p, id: threadKey("chiphell", p.id) }));
}

export async function loadBookmarks(page = 1, site: Site = currentSite()): Promise<Post[]> {
  if (site === "chiphell") return chiphellSpaceList("收藏", page, [["do", "favorite"]]);
  return request("GET", "my.php", { query: [["item", "favorites"], ["type", "thread"], ["page", String(page)]], site: "4d4y" })
    .then(parseBookmarks);
}

/** The threads the signed-in user started, newest first (`my.php?item=threads`). */
export async function loadMyThreads(page = 1, site: Site = currentSite()): Promise<Post[]> {
  if (site === "chiphell") return chiphellSpaceList("我的主题", page, [["do", "thread"], ["type", "thread"]]);
  return request("GET", "my.php", { query: [["item", "threads"], ["page", String(page)]], site: "4d4y" })
    .then(parseMyThreads);
}

/** The threads the signed-in user replied to, newest reply first (`my.php?item=posts`). */
export async function loadMyReplies(page = 1, site: Site = currentSite()): Promise<Post[]> {
  if (site === "chiphell") return chiphellSpaceList("我的回复", page, [["do", "thread"], ["type", "reply"]]);
  return request("GET", "my.php", { query: [["item", "posts"], ["page", String(page)]], site: "4d4y" })
    .then(parseMyReplies);
}

/** The notices on `notice.php`, as list rows (`parseNotices`). Chiphell serves its own list from
 *  `home.php?mod=space&do=notice`, so the site is asked for explicitly instead of being guessed
 *  from whichever board happens to be on screen. */
export async function loadNotices(site: Site = currentSite()): Promise<Post[]> {
  if (site === "chiphell") {
    const html = await request("GET", "home.php", {
      // The member's own notices, as the site's header links them.
      query: [["mod", "space"], ["do", "notice"]],
      site,
    });
    // Signed out, the page is the login form or Discuz's notice box: say so instead of showing
    // an empty list that looks like "no notices".
    if (isLoginRequired(html)) throw new Error("查看提醒需要登录 Chiphell 账号");
    const rows = parseSpaceNotices(html);
    diagLog("chh", `提醒 rows=${rows.length} html=${html.length}`);
    // A notice opens a thread: its id must be the thread KEY, or the row would open 4d4y's thread
    // with the same number instead of Chiphell's.
    return rows.map((row) => (row.id ? { ...row, id: threadKey("chiphell", row.id) } : row));
  }
  // parseNotices already stays inside ul.feed and names each kind of notice, so
  // a second title filter would throw away the group-change and rating rows.
  return parseNotices(await request("GET", "notice.php", { site }));
}

export async function loadPmUsers(page = 1, site: Site = currentSite()): Promise<Post[]> {
  if (site === "chiphell") {
    const html = await request("GET", "home.php", {
      query: [["mod", "space"], ["do", "pm"], ["page", String(page)]],
      site,
    });
    if (isLoginRequired(html)) throw new Error("查看短消息需要登录 Chiphell 账号");
    const rows = parsePmUsers(html);
    diagLog("chh", `短消息 rows=${rows.length} html=${html.length}`);
    return rows;
  }
  return parsePmUsers(await request("GET", "pm.php", { query: [["filter", "privatepm"], ["page", String(page)]], site }));
}

/** The messages with one correspondent. 4d4y reads `pm.php?uid=N`; Chiphell keeps the same
 *  conversation under `home.php?mod=space&do=pm&subop=view&touid=N`. A group message (`gpm:N`,
 *  which has no single correspondent) is read from its own page instead. */
export async function loadPmConversation(uid: string, site: Site = currentSite()): Promise<PmMessage[]> {
  if (site === "chiphell") {
    const group = groupMessageId(uid);
    const html = await request("GET", "home.php", {
      query: group !== undefined
        ? [["mod", "space"], ["do", "pm"], ["subop", "viewg"], ["pmid", group]]
        : [["mod", "space"], ["do", "pm"], ["subop", "view"], ["touid", uid]],
      site,
    });
    if (isLoginRequired(html)) throw new Error("查看短消息需要登录 Chiphell 账号");
    const list = parsePmConversation(html);
    diagLog("chh", `私信 uid=${uid} rows=${list.length} html=${html.length}`);
    return list;
  }
  return parsePmConversation(await request("GET", "pm.php", { query: [["uid", uid], ["filter", "privatepm"], ["daterange", "5"]], site }));
}

/** A group message's id (`gpm:78`) as its number; `undefined` for a person's id. */
export function groupMessageId(id: string): string | undefined {
  return /^gpm:(\d+)$/.exec(id)?.[1];
}

/**
 * Sends a private message to `uid`, then reads the conversation back. `lastDay` is the day of the
 * latest message shown (`2026-6-24`), which 4d4y's page sends along.
 *
 * 4d4y's reply box posts `pm.php?action=send`. Chiphell has no `pm.php`; its message form lives at
 * `home.php?mod=spacecp&ac=pm&op=showmsg`, and its action carries a per-member `handlekey`. The
 * form is therefore read first and posted as it is, instead of assuming a fixed set of fields.
 * Rejects when the new message is not in the conversation after sending.
 */
export async function sendPm(uid: string, lastDay: string, content: string, site: Site = currentSite()): Promise<PmMessage[]> {
  const hash = currentFormHash();
  if (!hash) throw new Error("尚未登录");
  const message = messageForSite(site, content.replace(/\n/g, "\r\n"));
  if (site === "chiphell") {
    // A conversation can be empty (`当前没有相应的短消息`): its page carries no form to post back,
    // so the compose page is read as well, which is the one that serves `pmform_0` whatever the
    // conversation holds. Both are asked, and the first form found is the one used.
    const compose = () => request("GET", "home.php", {
      query: [["mod", "spacecp"], ["ac", "pm"], ["touid", uid]],
      site,
    }).catch(() => "");
    const page = await request("GET", "home.php", {
      query: [
        ["mod", "spacecp"], ["ac", "pm"], ["op", "showmsg"],
        ["handlekey", `showmsg_${uid}`], ["touid", uid], ["pmid", "0"], ["daterange", "2"],
      ],
      site,
    }).catch(() => "");
    const form = parsePmForm(page) ?? parsePmForm(await compose());
    const fallback = `home.php?mod=spacecp&ac=pm&op=send&touid=${uid}&handlekey=showmsg_${uid}`;
    // The action is a path on the site; an absolute one is cut down to its path.
    const action = (form?.action || fallback).replace(/^https?:\/\/[^/]+\//, "");
    const field = form?.messageField ?? "message";
    const kept = (form?.fields ?? []).filter(([k]) => k !== field);
    // The form's own submit marker is kept as read; only a form without one gets the default.
    const submit: [string, string][] = kept.some(([k]) => k === "pmsubmit") ? [] : [["pmsubmit", "true"]];
    const reply = await request("POST", action, {
      form: [...kept, [field, message], ...submit],
      site,
      retry: false,
    });
    const list = await loadPmConversation(uid, site).catch(() => [] as PmMessage[]);
    const first = messageForSite(site, content.split("\n")[0].trim()).slice(0, 12);
    // Discuz confirms with `succeedhandle_pm(...)`/`showDialog(...)`; the conversation is the
    // stronger proof, and a template that does not list messages back still counts as sent.
    const confirmed = /succeedhandle|showDialog|发送成功/.test(reply);
    if (first && !list.some((m) => m.body.includes(first)) && !confirmed) throw new Error("消息未能发送");
    return list;
  }
  await request("POST", `pm.php?action=send&uid=${uid}&pmsubmit=yes&infloat=yes&inajax=1`, {
    form: [["formhash", hash], ["handlekey", "pmreply"], ["lastdaterange", lastDay], ["message", message]],
    site,
  });
  const list = await loadPmConversation(uid, site);
  const first = messageForSite(site, content.split("\n")[0].trim()).slice(0, 12);
  if (first && !list.some((m) => m.body.includes(first))) throw new Error("消息未能发送");
  return list;
}

/** Adds a thread to the favorites (`DiscuzAPI.bookmarkPost`). `key` is the thread key: it names the
 *  forum (`chh:` for Chiphell) as well as the thread, since each site saves its favorites its own
 *  way — 4d4y answers a legacy `my.php` request, Chiphell its own 收藏 dialog. */
export async function bookmarkPost(key: string): Promise<boolean> {
  const site = siteOfThread(key);
  const tid = tidOfThread(key);
  if (site === "chiphell") return chiphellFavorite(tid, "add");
  const text = await request("GET", "my.php", { query: [["item", "favorites"], ["tid", tid], ["inajax", "1"], ["ajaxtarget", "favorite_msg"]] });
  return text.includes("此主题已成功添加到收藏夹中");
}

/** Removes a thread from the favorites (the site's own "remove" request). */
export async function removeBookmark(key: string): Promise<boolean> {
  const site = siteOfThread(key);
  const tid = tidOfThread(key);
  if (site === "chiphell") return chiphellFavorite(tid, "delete");
  const text = await request("GET", "my.php", {
    query: [["item", "favorites"], ["action", "remove"], ["tid", tid], ["inajax", "1"], ["ajaxtarget", "favorite_msg"]],
  });
  return text.includes("此主题已成功从您的收藏夹中移除");
}

/** The member's own favorites page, or null when it cannot be read (signed out, network). */
async function readChiphellFavorites(): Promise<string | null> {
  try {
    const html = await request("GET", "home.php", {
      query: [["mod", "space"], ["do", "favorite"], ["view", "me"]],
      site: "chiphell",
      retry: false,
    });
    return isLoginRequired(html) ? null : html;
  } catch {
    return null;
  }
}

/**
 * Thread ids from the favorites page itself. Reading only `ul#favorite_ul` matters: a thread
 * linked from a sidebar or a related-threads box must not make a removed favorite look saved.
 */
export function chiphellFavoriteTids(html: string): string[] {
  const scope = /<ul\b[^>]*id="favorite_ul"[^>]*>([\s\S]*?)<\/ul>/i.exec(html)?.[1] ?? html;
  const out: string[] = [];
  for (const m of scope.matchAll(/thread-(\d+)-\d+-\d+\.html/g)) {
    if (!out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

/** The `li#fav_N` row holding `tid`, and the form hash that page says to use for writes. */
export function chiphellFavoriteEntry(html: string, tid: string): { favid: string; formhash: string | null } | null {
  const link = new RegExp(`thread-${tid}-\\d+-\\d+\\.html`);
  for (const m of html.matchAll(/<li\b[^>]*id="fav_(\d+)"[\s\S]*?(?=<li\b[^>]*id="fav_|<\/ul>)/gi)) {
    if (link.test(m[0])) {
      return { favid: m[1], formhash: parseHiddenFormHash(html) ?? parseFormHash(html) ?? null };
    }
  }
  return null;
}

/** The thread ids in the member's Chiphell favorites, or null when the page cannot be read. */
async function chiphellFavoriteList(): Promise<string[] | null> {
  const html = await readChiphellFavorites();
  return html === null ? null : chiphellFavoriteTids(html);
}

/**
 * Saving and unsaving on Chiphell. Its 收藏 button opens a dialog
 * (`home.php?mod=spacecp&ac=favorite&type=thread&id=…&handlekey=favoriteid…`) whose form is what
 * actually saves the thread, so the dialog is read and its own values are posted back. Removing
 * is a *POST* to the row's own delete link, carrying `deletesubmit`, the page's form hash and
 * `handlekey=a_delete_<favid>`. A bare GET with a made-up handlekey was silently ignored, which
 * let the app drop the local flag while the forum still had the thread filed. The favorites page,
 * not the wording of the answer, decides the final state either way.
 * (4d4y's `my.php?item=favorites` shortcut does not exist on Chiphell, which is why saving there
 * only ever answered "收藏失败".)
 */
async function chiphellFavorite(tid: string, op: "add" | "delete"): Promise<boolean> {
  const page = await readChiphellFavorites();
  if (page === null) return false;
  const formHash = parseHiddenFormHash(page) ?? parseFormHash(page) ?? formHashFor("chiphell");
  if (op === "delete") {
    const entry = chiphellFavoriteEntry(page, tid);
    // Not on the list: the forum already agrees it is not saved.
    if (!entry) return true;
    if (!formHash) return false;
    await request("POST", `home.php?mod=spacecp&ac=favorite&op=delete&favid=${entry.favid}`, {
      form: [["deletesubmit", "true"], ["formhash", formHash], ["handlekey", `a_delete_${entry.favid}`]],
      site: "chiphell",
      retry: false,
    }).catch(() => "");
    const list = await chiphellFavoriteList();
    return list !== null && !list.includes(tid);
  }
  if (!formHash) throw new Error("尚未登录");
  // Already on the list: nothing to add, and the dialog would only say so.
  if (chiphellFavoriteTids(page).includes(tid)) return true;
  // Read the dialog first: its handlekey is the site's own.
  const dialog = await request("GET", "home.php", {
    query: [
      ["mod", "spacecp"], ["ac", "favorite"], ["type", "thread"], ["id", tid],
      ["handlekey", `favoriteid${tid}`], ["inajax", "1"],
    ],
    site: "chiphell",
    retry: false,
  }).catch(() => "");
  if (/已收藏过此主题|成功添加到收藏夹/.test(dialog)) return true;
  const text = await request("POST", "home.php?mod=spacecp&ac=favorite&op=add", {
    form: [
      ["formhash", formHash], ["type", "thread"], ["id", tid], ["description", ""],
      ["handlekey", `favoriteid${tid}`], ["favoritesubmit", "true"], ["inajax", "1"],
    ],
    site: "chiphell",
    retry: false,
  }).catch(() => "");
  if (/已收藏过此主题|成功添加到收藏夹|收藏成功|succeedhandle|showDialog/.test(text)) return true;
  const list = await chiphellFavoriteList();
  return list !== null && list.includes(tid);
}

/** The user's UID and avatar (`DiscuzAPI.loadUser`). Chiphell's page links its avatar relatively
 *  (`./data/avatar/…`), so it is resolved to an absolute address before anyone draws it. */
export async function loadUser(name: string, site: Site = currentSite(), uid?: string): Promise<Author | undefined> {
  // Chiphell's canonical member pages are `space-uid-N.html` / `space-username-NAME.html`.
  // `home.php?…&username=` was not a reliable profile address on its skin, so a name-only row
  // (a personal list's last poster) could come back without a UID or a face.
  const path = site === "chiphell"
    ? uid ? `space-uid-${uid}.html` : `space-username-${encodeURIComponent(name)}.html`
    : "space.php";
  const html = await request("GET", path, {
    query: site === "chiphell" ? undefined : [["username", name]],
    site,
  });
  const who = parseUser(html, name);
  if (!who) return who;
  return { ...who, avatar: who.avatar ? absoluteAvatar(who.avatar, siteBase(site)) : "" };
}

/** The user's profile page: the account menu's fields and avatar. `uid` is used when the caller
 *  has it (a floor knows the poster's id), since Chiphell opens a profile by id as well. */
export async function loadProfile(name: string, site: Site = currentSite(), uid?: string): Promise<Profile> {
  const html = await request("GET", site === "chiphell" ? "home.php" : "space.php", {
    query: site === "chiphell"
      ? (uid ? [["mod", "space"], ["uid", uid], ["do", "profile"], ["from", "space"]] : [["mod", "space"], ["do", "profile"], ["username", name]])
      : [["username", name]],
    site,
  });
  const profile = parseProfile(html, name);
  const avatar = profile.avatar ? absoluteAvatar(profile.avatar, siteBase(site)) : undefined;
  return { ...profile, avatar };
}
