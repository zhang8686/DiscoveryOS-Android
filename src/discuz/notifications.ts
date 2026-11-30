import { request } from "./client";
import { currentSite, type Site } from "./site";

export interface NoticeCounts {
  /** 短消息未读：私人消息 + 公共消息. -1 when neither count was on the page. */
  pm: number;
  /** 提醒未读：系统消息 + 好友消息 + 帖子消息. -1 when none were on the page. */
  notice: number;
}

const PRIVATE = /私人消息\s*\((\d+)\)/;
const PUBLIC = /公共消息\s*\((\d+)\)/;
const SYSTEM = /系统消息\s*\((\d+)\)/;
const FRIEND = /好友消息\s*\((\d+)\)/;
const THREAD = /帖子消息\s*\((\d+)\)/;

function num(re: RegExp, html: string): number {
  const m = re.exec(html);
  return m ? Number(m[1]) : -1;
}

/** The two aggregated unread counts on a page, or null when none were present. */
export function parseNoticeCounts(html: string): NoticeCounts | null {
  const priv = num(PRIVATE, html);
  const pub = num(PUBLIC, html);
  const sys = num(SYSTEM, html);
  const fri = num(FRIEND, html);
  const thr = num(THREAD, html);
  const pm = priv < 0 && pub < 0 ? -1 : Math.max(priv, 0) + Math.max(pub, 0);
  const notice = sys < 0 && fri < 0 && thr < 0 ? -1 : Math.max(sys, 0) + Math.max(fri, 0) + Math.max(thr, 0);
  if (pm < 0 && notice < 0) return null;
  return { pm, notice };
}

/**
 * Chiphell's skin does not print 4d4y's `私人消息(N)`/`系统消息(N)` text. Its header carries one
 * `class="prompt_news_N"` counter (the "有未读消息" badge on the 消息 link), and each unread
 * conversation is marked `class="…newpm…"`. The skin publishes no separate per-type numbers in
 * the HTML, so both badges follow that single "something is unread" signal — together they stay
 * in step with the forum rather than never lighting up. A page that carries no marker at all
 * returns null so the caller keeps its previous value (no badge flashing to zero).
 */
export function parseChiphellNoticeCounts(html: string): NoticeCounts | null {
  const marked = /class="prompt_news_(\d+)"/i.exec(html)?.[1];
  let pending = marked ? Number(marked) : -1;
  const unreadChats = (html.match(/class="[^"]*\bnewpm\b[^"]*"/gi) ?? []).length;
  if (unreadChats > 0) pending = Math.max(pending, unreadChats);
  if (pending < 0) return null;
  return { pm: pending, notice: pending };
}

/** Reads the counts, trying the index first (it carries all five) and falling
 * back to notice.php (提醒) and pm.php (短消息) so one blocked page cannot hide
 * the other badge. Returns null on total failure so the caller keeps what it had
 * (no badge flashes to 0). */
export async function loadNoticeCounts(site: Site = currentSite()): Promise<NoticeCounts | null> {
  let pm = -1;
  let notice = -1;
  // Chiphell has no `notice.php`/`pm.php`: the same counts sit on its member pages.
  const paths = site === "chiphell"
    ? ["home.php?mod=space&do=notice", "home.php?mod=space&do=pm", "home.php?mod=space"]
    : ["", "notice.php", "pm.php?filter=privatepm"];
  const parse = site === "chiphell" ? parseChiphellNoticeCounts : parseNoticeCounts;
  for (const path of paths) {
    if (pm >= 0 && notice >= 0) break;
    try {
      const counts = parse(await request("GET", path, { site }));
      if (!counts) continue;
      if (pm < 0 && counts.pm >= 0) pm = counts.pm;
      if (notice < 0 && counts.notice >= 0) notice = counts.notice;
    } catch {
    }
  }
  if (pm < 0 && notice < 0) return null;
  return { pm, notice };
}

/** Marks every notice read, so the badge clears for good (the web page clears with it). The link
 *  is read from the notice page: Discuz skins name the action differently. */
export async function markNoticesRead(site: Site = currentSite()): Promise<void> {
  try {
    const page = await request("GET", site === "chiphell" ? "home.php?mod=space&do=notice" : "notice.php", { site });
    const found = page.match(/href="([^"]*markread[^"]*)"/i);
    if (!found) return;
    const link = found[1].replace(/&amp;/g, "&").replace(/^https?:\/\/[^/]+/, "").replace(/^\//, "");
    await request("GET", link, { site });
  } catch {
  }
}
