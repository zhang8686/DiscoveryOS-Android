
import { forumTime } from "./timeAgo";
import { currentSite, SITES, type Site } from "./site";

/** `String.captureGroups(regex:skipFirst:)`. */
export function captureGroups(text: string, pattern: string, skipFirst = false): string[] {
  const re = new RegExp(pattern, "gs");
  const matches = [...text.matchAll(re)];
  if (matches.length > 1) return matches.map((m) => m[0]);
  const match = matches[0];
  if (!match) return [];
  return Array.from(match).slice(skipFirst ? 1 : 0).map((g) => g ?? "");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Decodes the HTML entities a Discuz title can carry. */
export function htmlDecode(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[body] ?? whole;
  });
}

/** `removingPercentEncoding`: the text, or itself when it is not valid escapes. */
export function removePercentEncoding(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export type Channel = { id: string; title: string; description: string; newPosts: number };
export type Post = {
  id: string;
  title: string;
  /** A coloured thread title, as the forum posted it (`<font color>` or a style). */
  color?: string;
  uid?: string;
  author?: string;
  /** The row's own avatar address, when the page prints one (CHH notices, some favorites). */
  avatar?: string;
  at?: string;
  /** The reply count, when the page shows it (the user's own threads do not). */
  replies?: number;
  views?: number;
  lastReplyBy?: string;
  lastReplyAt?: string;
  /** The forum (channel) the thread is in, when the page names it. */
  fid?: string;
  /** A pinned (sticky) thread: its forum page lists it above the others, whatever its reply time. */
  pinned?: boolean;
  /** The start of the user's own reply, as the page shows it (My Replies). */
  excerpt?: string;
  /** A notice's "查看" link points at this floor of the thread it names. */
  focusPid?: string;
  /** The list marks a thread that carries attachments (pictures), so its row can say so. */
  hasImages?: boolean;
  /** Discuz's agree.gif on the title: the post was awarded points ("帖子被加分"). */
  agreed?: boolean;
};

/**
 * The mark Discuz puts beside a thread that carries attachments: an `attachimg.gif` (or an
 * attachment-classed icon), a picture-type icon, or the word "附件"/"图片" in an alt text.
 * Skins differ in the file they use, so any of them counts. A row without one simply has no
 * `hasImages`, and the list draws no picture mark for it.
 */
const ATTACH_MARK =
  /attachimg\.gif|attach\.gif|image_s\.gif|attachicons\/(?:image|img)[^"]*\.gif|class="[^"]*\battach\b[^"]*"|alt="[^"]*(?:附件|图片)[^"]*"/i;

/** The channels on the index page (`DiscuzAPI.loadChannels`). */
/** A board's name, cleared of what a served page leaves on it: a trailing count (a parsing
 * leftover such as "iPhone 16 PM 23545"), and characters the device font has no glyph for
 * (they draw as boxes). */
export function cleanChannelTitle(raw: string): string {
  const cleaned = htmlDecode(raw)
    .replace(/\s*\d{3,}\s*$/, "")
    .replace(/[\u{10000}-\u{10FFFF}]/gu, "")
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{FFFD}\u{E000}-\u{F8FF}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return /^[.…·\-—\s]*$/.test(cleaned) ? htmlDecode(raw).replace(/\s*\d{3,}\s*$/, "").trim() : cleaned;
}

export function parseChannels(html: string): Channel[] {
  const channels: Channel[] = [];
  for (const row of captureGroups(html, "<tr>.*?</tr>")) {
    const col = captureGroups(row, 'forumdisplay\\.php\\?fid=(\\d+)[^>]*>([^<]+)</a>.*?<p>((?:[^<]+)?)<', true);
    if (col.length === 0) continue;
    const field = captureGroups(row, "今日: <strong>(\\d+)", true);
    const newPosts = field.length === 1 ? Number(field[0]) || 0 : 0;
    channels.push({ id: col[0], title: cleanChannelTitle(col[1]), description: col[2], newPosts });
  }
  return channels;
}

/** Channel links from any served page. Guests cannot read `index.php` (it is
 * challenged), but every forum page carries the channel nav in its links. */
export function parseChannelLinks(html: string): Channel[] {
  const found = new Map<string, Channel>();
  for (const m of html.matchAll(/forumdisplay\.php\?fid=(\d+)[^>]*>([^<]{1,60})<\/a>/g)) {
    const title = cleanChannelTitle(m[2]);
    if (!m[1] || !title || /^[\d\s&]+$/.test(title)) continue;
    if (!found.has(m[1])) found.set(m[1], { id: m[1], title, description: "", newPosts: 0 });
  }
  return [...found.values()];
}

/** Chiphell's index group uses rewritten links (`forum-N-1.html`) and a `<em title="今日">`
 *  count instead of 4d4y's `<p>今日: <strong>N</strong>`. Only that today-count is mapped to
 *  `newPosts`, so the badge means the same thing on both boards. */
export function parseChannelsChiphell(html: string): Channel[] {
  const found = new Map<string, Channel>();
  const row = /forum-(\d+)-1\.html[^>]*>([^<]{1,60})<\/a>[\s\S]{0,240}?title="今日"[^>]*>\s*\((\d+)\)/g;
  for (const m of html.matchAll(row)) {
    const id = m[1];
    if (found.has(id)) continue;
    const today = Number(m[3]);
    if (!Number.isFinite(today) || today > 100000) continue;
    found.set(id, {
      id,
      title: cleanChannelTitle(m[2]),
      description: "",
      newPosts: today,
    });
  }
  return [...found.values()];
}

/**
 * Chiphell's mobile home lists boards as `forum.php?mod=forumdisplay&fid=N&mobile=2` links with
 * a `<span class="num">N</span>` today count before the name. The desktop parser above sees none
 * of these, so read them here too: the board manager then gets every board and its badge from
 * whichever template the server sends. `&amp;` is decoded only enough to match the fid.
 */
export function parseChannelsChiphellMobile(html: string): Channel[] {
  const found = new Map<string, Channel>();
  const row = /forum\.php\?mod=forumdisplay&(?:amp;)?fid=(\d+)[^"']*["'][^>]*>\s*(?:<span class="num">(\d+)<\/span>)?([^<]{1,80})<\/a>/g;
  for (const m of html.matchAll(row)) {
    const id = m[1];
    if (found.has(id)) continue;
    const today = m[2] ? Number(m[2]) : 0;
    if (!Number.isFinite(today) || today > 100000) continue;
    const title = cleanChannelTitle(m[3]);
    if (!title) continue;
    found.set(id, { id, title, description: "", newPosts: today });
  }
  return [...found.values()];
}

/** A thread row in a Chiphell `home.php?mod=space` list (favorites / threads / replies). */
export function parseSpaceThreads(html: string): Post[] {
  const posts: Post[] = [];
  for (const m of html.matchAll(/<tr\b[^>]*class="[^"]*\bbw0_all\b[^"]*"[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const row = m[1];
    const tid = /(?:viewthread\?tid=|thread-)(\d+)/.exec(row)?.[1];
    const title = /<th[^>]*>\s*<a\b[^>]*>([\s\S]*?)<\/a>/i.exec(row)?.[1];
    if (!tid || !title) continue;
    const by = /<td\b[^>]*class="[^"]*\bby\b[^"]*"[^>]*>([\s\S]*?)<\/td>/i.exec(row)?.[1] ?? "";
    const num = /<td\b[^>]*class="[^"]*\bnum\b[^"]*"[^>]*>([\s\S]*?)<\/td>/i.exec(row)?.[1] ?? "";
    const forum = /<a\b[^>]*href="[^"]*forum-\d+-1\.html[^"]*"[^>]*>([^<]+)<\/a>/i.exec(row)?.[1];
    posts.push({
      id: tid,
      title: textOf(title),
      uid: /space-(?:uid|username)-(\d+)\.html/.exec(by)?.[1] ?? "",
      author: htmlDecode(/<cite>\s*<a\b[^>]*>([^<]+)<\/a>/i.exec(by)?.[1] ?? "").trim() || undefined,
      at: /(\d{4}-\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2})/.exec(by)?.[1],
      replies: Number(/<a\b[^>]*>\s*(\d+)\s*<\/a>/i.exec(num)?.[1]) || 0,
      views: Number(/<em>\s*(\d+)\s*<\/em>/i.exec(num)?.[1]) || 0,
      lastReplyAt: /(\d{4}-\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2})/.exec(by)?.[1],
      ...(forum ? { fid: htmlDecode(forum).trim() } : {}),
    });
  }
  return posts;
}

/**
 * One of Chiphell's own personal lists (`home.php?mod=space&do=favorite|thread&view=me`).
 *
 * These pages are not 4d4y's `tr.bw0_all` tables: favorites are `ul#favorite_ul > li#fav_N`, and
 * the thread lists are rows of a plain `<table>` — neither carries a class on the row. What both do
 * carry is the thread itself, a `thread-N-1-1.html` link with the title as its text, so the rows
 * are read by that link and the fields around it (the board, the counts, the time).
 */
export function parseChiphellSpaceList(html: string): Post[] {
  const posts: Post[] = [];
  const seen = new Set<string>();
  for (const block of captureGroups(html, "<(?:li|tr)[^>]*>.*?</(?:li|tr)>")) {
    // A row carries several links to its thread: the icon (no words), a floor number in "我的回复"
    // ("1", "12"), page links ("1 2 3"), and the subject. The subject is the longest text, and a
    // link that is only digits is never it — reading the first one with words in it printed the
    // floor number where the title belongs. A "最后发表" link also names the thread but not its
    // subject, so it is left out.
    let tid = "";
    let title = "";
    for (const a of block.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const href = a[1].replace(/&amp;/g, "&");
      if (/\bgoto=lastpost\b/i.test(href)) continue;
      const id = /thread-(\d+)-\d+-\d+\.html/i.exec(href)?.[1]
        ?? /[?&](?:ptid|tid)=(\d+)/i.exec(href)?.[1]
        ?? "";
      const text = textOf(a[2]);
      if (!id || !text || /^\d+$/.test(text)) continue;
      if (text.length > title.length) {
        tid = id;
        title = text;
      }
    }
    // A row whose only words sit in a numeric link (an unusual skin) still gets its thread.
    if (!tid) {
      for (const a of block.matchAll(/<a\b[^>]*href="[^"]*thread-(\d+)-\d+-\d+\.html"[^>]*>([\s\S]*?)<\/a>/gi)) {
        const text = textOf(a[2]);
        if (text) {
          tid = a[1];
          title = text;
          break;
        }
      }
    }
    if (!tid || seen.has(tid)) continue;
    seen.add(tid);
    const by = /<td\b[^>]*class="[^"]*\bby\b[^"]*"[^>]*>([\s\S]*?)<\/td>/i.exec(block)?.[1] ?? "";
    const num = /<td\b[^>]*class="[^"]*\bnum\b[^"]*"[^>]*>([\s\S]*?)<\/td>/i.exec(block)?.[1] ?? "";
    const forum = /<a\b[^>]*href="[^"]*forum-(\d+)-1\.html"[^>]*>([^<]*)<\/a>/i.exec(block);
    const at = /(\d{4}-\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2})/.exec(block)?.[1];
    // Favorites print no author cell; when a row does carry a face or a numeric member link,
    // keep it so the list can draw it without a profile lookup.
    const avatar = avatarSrc(block);
    const member = /<a\b[^>]*href="[^"]*space-(?:uid-|username-)[^"]*"[^>]*>([^<]+)<\/a>/i.exec(by || block);
    posts.push({
      id: tid,
      title,
      uid: /space-uid-(\d+)\.html/i.exec(by)?.[1] ?? /space-uid-(\d+)\.html/i.exec(block)?.[1] ?? "",
      author: htmlDecode(/<cite>\s*(?:<a\b[^>]*>)?([^<]+)/i.exec(by)?.[1] ?? member?.[1] ?? "").trim() || undefined,
      ...(avatar ? { avatar: htmlDecode(avatar) } : {}),
      at,
      lastReplyAt: at,
      replies: Number(/<a\b[^>]*>\s*(\d+)\s*<\/a>/i.exec(num)?.[1]) || 0,
      views: Number(/<em>\s*(\d+)\s*<\/em>/i.exec(num)?.[1]) || 0,
      ...(forum ? { fid: forum[1] } : {}),
    });
  }
  return posts;
}

/** Discuz's "post was awarded points" marker on a thread title. */
const AGREE_MARK = /agree\.gif|alt="[^"]*加分[^"]*"|title="[^"]*加分[^"]*"/i;

/** The threads on a forum page (`DiscuzAPI.loadPosts`).
 * `fid` is the board being shown: the forum page names the board in its navigation, not in each
 * row, so the caller passes it from the channel. It lets a row carry a stable board colour. */
export function parsePosts(html: string, order: "dateline" | "lastpost" = "lastpost", fid?: string): Post[] {
  const posts: Post[] = [];
  const stickyIds = new Set<string>();
  for (const m of html.matchAll(/<tbody id="stickythread_(\d+)"/g)) stickyIds.add(m[1]);
  for (const row of captureGroups(html, "<tr>.*?</tr>")) {
    const col = captureGroups(
      row,
      '<span[^>]*><a href="[^"]*viewthread\\.php\\?tid=(\\d+)[^>]*>([\\s\\S]*?)</a>.*?href="[^"]*space\\.php\\?uid=(\\d+)">([^<]+)</a>.*<em>(\\d{4}-\\d{1,2}-\\d{1,2})</em>.*<td class="nums"><strong>(\\d+)</strong>/<em>(\\d+)</em></td>.*[^"]*space\\.php\\?username=[^"]+">([^<]+)<.*lastpost">([^<]+)<',
      true,
    );
    if (col.length === 0) continue;
    const authorCell = /<td[^>]*class="author"[^>]*>([\s\S]*?)<\/td>/i.exec(row)?.[1] ?? "";
    const atFull = /title="(\d{4}-\d{1,2}-\d{1,2}[ T]\d{1,2}:\d{2}(?::\d{2})?)"/.exec(authorCell)?.[1]?.trim();
    const rawTitle = col[1];
    // Discuz puts a highlighted title's colour on the <a> tag's style, not in the title text.
    // A row can hold several <a> tags for the same tid (title / "new window" / page links);
    // scan them all so the coloured one is not missed, and fall back to a colour in the title
    // markup itself (e.g. <em style="color:red">).
    const linkTags = [...row.matchAll(new RegExp(`<a\\b[^>]*href="[^"]*viewthread\\.php\\?tid=${col[0]}[^"]*"[^>]*>`, "gi"))]
      .map((m) => m[0]).join(" ");
    const COLOR_RE = /color\s*[:=]\s*["']?(#[0-9a-f]{3,8}|[a-z]+)/i;
    const titleColor = COLOR_RE.exec(linkTags)?.[1] ?? COLOR_RE.exec(rawTitle)?.[1];
    posts.push({
      id: col[0],
      title: htmlDecode(rawTitle.replace(/<[^>]*>/g, "")),
      color: titleColor,
      uid: col[2],
      author: removePercentEncoding(col[3]),
      at: atFull ?? col[4],
      replies: Number(col[5]) || 0,
      views: Number(col[6]) || 0,
      lastReplyBy: removePercentEncoding(col[7]),
      lastReplyAt: col[8],
      pinned: stickyIds.has(col[0]) || undefined,
      ...(fid ? { fid } : {}),
      ...(AGREE_MARK.test(row) ? { agreed: true } : {}),
      // agree.gif carries class="attach"; it is a points marker, not a picture attachment.
      ...(ATTACH_MARK.test(row) && !AGREE_MARK.test(row) ? { hasImages: true } : {}),
    });
  }
  if (order === "dateline") return posts;
  return stickyIds.size > 0 ? posts : markPinned(posts);
}

/**
 * Marks the pinned threads of a forum page. The page is sorted by last reply, newest first,
 * so a pinned thread shows up as an old one above a newer one. The pinned threads are the
 * top run before the last place where a thread's last reply is newer than the one above it.
 */
export function markPinned(posts: Post[]): Post[] {
  const times = posts.map((p) => forumTime(p.lastReplyAt));
  let boundary = 0;
  for (let i = 1; i < posts.length; i++) {
    const a = times[i - 1];
    const b = times[i];
    if (a !== null && b !== null && b > a) boundary = i;
  }
  return posts.map((p, i) => ({ ...p, pinned: i < boundary || undefined }));
}

/**
 * The threads a title search returns (`search.php`). Its rows differ from a
 * forum page's: the title link sits in `th.subject`, the forum is named, and
 * the keyword's highlight tags are stripped from the title.
 */
export function parseSearchResults(html: string): Post[] {
  const posts: Post[] = [];
  for (const row of captureGroups(html, "<tr>.*?</tr>")) {
    const id = /viewthread\.php\?tid=(\d+)/.exec(row)?.[1];
    const rawTitle = /<th class="subject">[\s\S]*?<a href="viewthread\.php\?tid=\d+[^"]*"[^>]*>([\s\S]*?)<\/a>/.exec(row)?.[1];
    if (!id || rawTitle === undefined) continue;
    const forum = /<td class="forum"><a href="forumdisplay\.php\?fid=(\d+)"/.exec(row)?.[1];
    const author = /<td class="author">[\s\S]*?<a href="space\.php\?uid=(\d+)">([^<]*)<\/a>[\s\S]*?<em>([^<]*)<\/em>/.exec(row);
    const nums = /<td class="nums"><strong>(\d+)<\/strong> \/ <em>(\d+)<\/em>/.exec(row);
    const last = /<td class="lastpost">[\s\S]*?<cite><a href="space\.php\?username=[^"]*">([^<]*)<\/a><\/cite>\s*<em><a[^>]*>([^<]*)<\/a><\/em>/.exec(row);
    posts.push({
      id,
      title: htmlDecode(rawTitle.replace(/<[^>]+>/g, "")).trim(),
      fid: forum,
      uid: author?.[1],
      author: author ? removePercentEncoding(author[2]) : undefined,
      at: author?.[3],
      replies: Number(nums?.[1]) || 0,
      views: Number(nums?.[2]) || 0,
      lastReplyBy: last ? removePercentEncoding(last[1]) : undefined,
      lastReplyAt: last?.[2],
      ...(AGREE_MARK.test(row) ? { agreed: true } : {}),
      ...(ATTACH_MARK.test(row) && !AGREE_MARK.test(row) ? { hasImages: true } : {}),
    });
  }
  return posts;
}

/**
 * The address of a search's next page, or undefined when the pager has none.
 *
 * Discuz keeps the whole query in the pager's own href — including the `searchid` the site
 * insists on before it will serve page 2 — so following that href is safer than rebuilding the
 * query from the parameters we happen to know. The forward link is marked `nxt` on the default
 * skin; a skin that only labels it is read by its text instead.
 */
export function searchNextHref(html: string): string | undefined {
  for (const tag of captureGroups(html, "<a\\b[^>]*>[\\s\\S]*?</a>")) {
    const href = /href="([^"]*)"/i.exec(tag)?.[1];
    if (!href) continue;
    const link = htmlDecode(href);
    if (!/search\.php\?/i.test(link)) continue;
    if (/\bnxt\b/i.test(tag) || /下一页|下页/.test(tag)) return link;
  }
  return undefined;
}

/**
 * Search results on Discuz X3 (Chiphell): a table of rows whose title sits in a `th`, the
 * author and date under it, and the reply/visit counts in the last cells. The layout differs
 * per skin, so every field is optional and a row is kept when it names a thread.
 */
export function parseSearchResultsLoose(html: string): Post[] {
  const posts: Post[] = [];
  for (const row of captureGroups(html, "<tr\\b[\\s\\S]*?</tr>")) {
    // `&amp;` is how the page writes the separators of a query string; decoding it here lets the
    // two `tid` forms below (and only them) name the thread.
    const flat = row.replace(/&amp;/g, "&");
    const tid =
      /viewthread\.php\?[^"']*?\btid=(\d+)/.exec(flat)?.[1] ??
      /[?&]tid=(\d+)/.exec(flat)?.[1] ??
      /\/thread-(\d+)-/.exec(flat)?.[1];
    if (!tid) continue;
    // The title sits in the row's `th` on Discuz's own search table (Chiphell): its first linked
    // text, not the whole cell — the cell also names the board after the subject. A skin that
    // puts the subject in a plain cell instead is read by its longest linked text.
    const th = /<th\b[^>]*>([\s\S]*?)<\/th>/i.exec(row)?.[1];
    let title = "";
    if (th) {
      for (const a of th.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
        const text = textOf(a[1]);
        if (text && !/^\d+$/.test(text)) {
          title = text;
          break;
        }
      }
      if (!title) title = htmlDecode(th.replace(/<[^>]+>/g, "")).trim();
    }
    if (!title) {
      for (const tag of captureGroups(row, "<a\\b[^>]*>[\\s\\S]*?</a>")) {
        const text = htmlDecode(tag.replace(/<[^>]+>/g, "")).trim();
        if (text.length > title.length && !/^\d+$/.test(text)) title = text;
      }
    }
    if (!title || /^(主题|标题)/.test(title)) continue;
    const author = /space-uid-(\d+)\.html"[^>]*>([^<]*)</.exec(row) ?? /space\.php\?uid=(\d+)"[^>]*>([^<]*)</.exec(row);
    const at = /<(?:span|em)\b[^>]*>\s*(20\d{2}-\d{1,2}-\d{1,2}[^<]*)</.exec(row)?.[1]?.trim();
    // Replies / views share one cell on the search table: `<a|strong>replies</a|strong> <em>views</em>`.
    const nums = /<td\b[^>]*class="[^"]*\bnum\b[^"]*"[^>]*>[\s\S]*?<(?:strong|a)\b[^>]*>(\d+)<\/(?:strong|a)>[\s\S]*?<em\b[^>]*>(\d+)<\/em>/i.exec(row);
    posts.push({
      id: tid,
      title,
      uid: author?.[1],
      author: author ? htmlDecode(author[2]).trim() : undefined,
      at,
      replies: Number(nums?.[1]) || 0,
      views: Number(nums?.[2]) || 0,
    });
  }
  return posts;
}

/**
 * Chiphell's search answer is its own list, not Discuz's table: one `li` per hit inside
 * `#threadlist`, the subject in its `h3`, then a line of "12 个回复 - 2086 次查看", the post's
 * date, the author's `space-uid` link and the board. The board name sits in the same line as the
 * author, so the title is read from the heading alone — never from the longest link in the row.
 */
export function parseChiphellSearch(html: string): Post[] {
  const posts: Post[] = [];
  const listAt = html.search(/id="threadlist"/i);
  const scope = listAt >= 0 ? html.slice(listAt) : html;
  for (const row of captureGroups(scope, "<li\\b[^>]*>[\\s\\S]*?</li>")) {
    // The query string's separators arrive as `&amp;`; decoding them lets the plain `tid` form land.
    const flat = row.replace(/&amp;/g, "&");
    const tid = /viewthread[^"']*?\btid=(\d+)/.exec(flat)?.[1];
    if (!tid) continue;
    const heading = /<h3\b[^>]*>[\s\S]*?<\/h3>/i.exec(row)?.[0];
    let title = heading ? textOf(heading) : "";
    if (!title) {
      for (const a of row.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
        const text = textOf(a[1]);
        if (text.length > title.length && !/^\d+$/.test(text)) title = text;
      }
    }
    if (!title) continue;
    const author = /space-uid-(\d+)\.html"[^>]*>([^<]*)</.exec(row);
    // `<span>2026-11-15 12:24</span>` — the first span of the row's meta line is the post's date.
    const when = /<span>\s*(\d{4}-\d{1,2}-\d{1,2})(?:\s+(\d{1,2}:\d{2}))?\s*<\/span>/i.exec(row);
    // Replies and views share one line: "12 个回复 - 2086 次查看".
    const nums = /(\d+)\s*个回复\s*[-–—]?\s*(\d+)\s*次查看/.exec(row);
    posts.push({
      id: tid,
      title,
      uid: author?.[1],
      author: author ? htmlDecode(author[2]).trim() : undefined,
      at: when ? `${when[1]}${when[2] ? ` ${when[2]}` : ""}` : undefined,
      replies: Number(nums?.[1]) || 0,
      views: Number(nums?.[2]) || 0,
    });
  }
  return posts;
}

export type Author = { id: string; name: string; avatar: string };
export type Reply = {
  id: string;
  author: Author;
  at: string;
  /** The floor number (`#` in the page). */
  seq: number;
  /** The post's HTML body, as the page has it (Discuz's own markup). */
  body: string;
};

/** The replies on a thread page (`DiscuzAPI.loadReplies`). Bodies stay HTML:
 * the `TextView` renders HTML, so no Markdown conversion is needed. */
export function parseReplies(html: string): Reply[] {
  const replies: Reply[] = [];
  for (const row of html.split('<td class="postcontent postbottom">')) {
    const col = captureGroups(
      row,
      '<table id="pid(\\d+)".*?space\\.php\\?uid=(\\d+).*?>([^<]+)</a>.*href="space\\.php\\?uid=.*?<img src="([^"]+)".*<em>(\\d+)</em><sup>#</sup>.*<em id=.*?>发表于 ([^<]+)</em>.*(<div class="postmessage.*)$',
      true,
    );
    if (col.length === 0) continue;
    replies.push({
      id: col[0],
      author: { id: col[1], name: col[2], avatar: col[3] },
      at: col[5],
      seq: Number(col[4]) || -1,
      body: unescapeNumericEntities(col[6]),
    });
  }
  return replies;
}

/**
 * Undoes a second escaping of numeric character references (`&amp;#129309;` ->
 * `&#129309;`), which the reply pages use for emoji. Other text is left alone.
 */
export function unescapeNumericEntities(html: string): string {
  return html.replace(/&amp;(#x?[0-9a-fA-F]+;)/g, "&$1");
}

/** Makes relative `src` / `href` paths absolute against `base`, as the Swift
 * app's Markdown did with `baseURL`. Absolute, protocol-relative, `#` and
 * `javascript:` links are left alone. */
export function absolutize(html: string, base: string): string {
  return html.replace(/(src|href)="(?![a-zA-Z][a-zA-Z0-9+.-]*:|\/\/|#)([^"]*)"/g, (_, attr: string, path: string) => {
    return `${attr}="${new URL(path, base).href}"`;
  });
}

/** The favorites page's threads (`DiscuzAPI.loadBookmarks`). */
export function parseBookmarks(html: string): Post[] {
  const posts: Post[] = [];
  for (const row of captureGroups(html, "<tr>.*?</tr>")) {
    const col = captureGroups(
      row,
      '<a href="viewthread\\.php\\?tid=(\\d+).*?>([^<]+)</a>.*?<a href="forumdisplay\\.php\\?fid=(\\d+).*?>([^<]+)</a>.*?<td class="nums">(\\d+)</td>.*?space\\.php\\?username[^>]+>([^<]+)</a>.*?lastpost">([^<]+)</a>',
      true,
    );
    if (col.length === 0) continue;
    // The row's author cell links the poster's space by uid; that uid builds the avatar URL
    // directly, instead of resolving the name through a profile page (which often comes back
    // without a picture, leaving the row a blank grey square).
    const uid = /space\.php\?uid=(\d+)/.exec(row)?.[1];
    posts.push({
      id: col[0],
      title: htmlDecode(col[1]),
      fid: col[2],
      uid,
      replies: Number(col[4]) || 0,
      lastReplyBy: removePercentEncoding(col[5]),
      lastReplyAt: col[6],
      ...(ATTACH_MARK.test(row) ? { hasImages: true } : {}),
    });
  }
  return posts;
}

/**
 * The threads the signed-in user started (`my.php?item=threads`). A row names the
 * thread, its forum, and its last poster and date; the page shows no reply count.
 */
/**
 * The notices on `notice.php` (`ul.feed`). 4d4y's feed mixes several kinds of
 * row in that one list: `f_quote`, `f_manage`, `f_rate`, `f_reply`, `f_pin`,
 * `f_digest`, … (the site's CSS names fifteen `f_*` kinds) and plain rows
 * (a group change, etc.). Every kind gets a row; only rows with a thread link
 * can be opened as a thread, others are shown with their own text.
 * The list is deliberately scoped to `ul.feed`: the page also carries the
 * private messages' `ul.pm_list`, which is a different page entirely.
 */
export function parseNotices(html: string): Post[] {
  const out: Post[] = [];
  const seen = new Set<string>();
  const feed = /<ul class="feed">([\s\S]*?)<\/ul>/.exec(html)?.[1];
  if (!feed) return out;
  const param = (href: string, key: string): string =>
    new RegExp(`(?:[?&])${key}=([^&#]+)`).exec(href)?.[1] ?? "";
  for (const item of feed.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)) {
    const body = item[1];
    // A notice's row opens with its own div (f_quote / f_manage / f_rate, or a
    // plain div). A row opening with an avatar link belongs to ul.pm_list.
    const open = /^\s*(?:<[^>]+>\s*)*<div\b([^>]*)>/.exec(body);
    if (!open) continue;
    const cls = /class="([^"]*)"/.exec(open[1])?.[1]?.trim() ?? "";
    const kind = cls.split(/\s+/).find((c) => /^f_[a-z]+$/.test(c)) ?? "";
    const author = /<a href="[^"]*space\.php[^"]*uid=\d+"[^>]*>([^<]+)<\/a>/.exec(body)?.[1] ?? "";
    const links = [...body.matchAll(/<a href="([^"]+)">([^<]*)<\/a>/g)]
      .map((m) => ({ href: m[1].replace(/&amp;/g, "&"), text: m[2].trim() }));
    const tid = /viewthread\.php[^"]*tid=(\d+)/.exec(body)?.[1] ?? "";
    // The "查看" link of a quote names the exact floor; "回复" and the thread
    // link only name the thread. Use the floor when the feed offers it.
    const findpost = links.find((l) => /redirect\.php/.test(l.href) && l.href.includes("goto=findpost"));
    const pid = findpost ? param(findpost.href, "pid") : "";
    const threadId = tid || (findpost ? param(findpost.href, "ptid") : "");
    const threadTitle = links.find((l) => /viewthread\.php/.test(l.href))?.text ?? "";
    const at = /<em>([^<]+)<\/em>/.exec(body)?.[1]?.trim() ?? "";
    const excerpt = [...body.matchAll(/<dd>([\s\S]*?)<\/dd>/g)]
      .map((m) => htmlDecode(m[1].replace(/<[^>]+>/g, "")).replace(/&nbsp;/g, " ").trim())
      .filter(Boolean)
      .join("\n");
    // The row's own words, with the time, the links and the quoted summary
    // removed. A plain row (a group change) has nothing else to name it.
    const words = htmlToText(body
      .replace(/<em>[\s\S]*?<\/em>/g, "")
      .replace(/<dl\b[\s\S]*?<\/dl>/g, "")
      .replace(/<p\b[\s\S]*?<\/p>/g, "")
      .replace(/<\/?a\b[^>]*>/g, "")).trim();
    const key = `${threadId}|${kind}|${at}|${excerpt.slice(0, 24)}|${words.slice(0, 24)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const ACTIONS: Record<string, string> = {
      f_quote: "引用了您的帖子", f_manage: "对您的主题有管理操作", f_rate: "给您的帖子评分",
      f_reply: "回复了您的帖子", f_thread: "发布了新主题", f_buddy: "好友动态",
      f_pin: "您的主题被置顶", f_digest: "您的主题被加精", f_magic: "主题有道具动态",
      f_trade: "主题有交易动态", f_activity: "主题有活动动态", f_reward: "主题有悬赏动态",
      f_task: "有任务提醒", f_credit: "有积分动态", f_icon: "有新动态",
    };
    const action = ACTIONS[kind] ?? words ?? "有新提醒";
    const head = author && ACTIONS[kind] ? `${author} ${action}` : action;
    const detail = excerpt || (ACTIONS[kind] ? "" : words);
    out.push({
      id: threadId,
      title: head + (threadTitle ? ` · ${threadTitle}` : ""),
      author: author || "提醒",
      at,
      lastReplyAt: at,
      replies: 0,
      views: 0,
      excerpt: detail && detail !== head ? detail : undefined,
      ...(pid ? { focusPid: pid } : {}),
    });
  }
  return out;
}

/**
 * Chiphell's notices (`home.php?mod=space&do=notice`): Discuz's list in a `div.nts`, one row per
 * notice. Chiphell's skin names the row `dl id="notice_<id>"` and splits it in three — the
 * sender's avatar, a `dt` with the 屏蔽 link and the time, and a `dd.ntc_body` with the sentence
 * itself ("某人 回复了您的帖子 …") — while other Discuz skins use `li.nt`. Both are read, and a
 * page that matches neither still yields one row per `dl` that names a notice.
 */
export function parseSpaceNotices(html: string): Post[] {
  const out: Post[] = [];
  const seen = new Set<string>();
  const rowsNamed = [...html.matchAll(/<(dl|li)\b[^>]*\bid="notice_\d+"[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => m[2]);
  const rowsMarked = [...html.matchAll(/<li\b[^>]*class="[^"]*\bnt\b[^"]*"[^>]*>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
  const rows = rowsNamed.length > 0 ? rowsNamed : rowsMarked;
  for (const row of rows) {
    // The sentence only: the `dt` above it holds the 屏蔽 link and the time, which are chrome.
    const body = /<dd\b[^>]*class="[^"]*\bntc_body\b[^"]*"[^>]*>([\s\S]*?)<\/dd>/.exec(row)?.[1]
      ?? row.replace(/<dt\b[\s\S]*?<\/dt>/g, "");
    // A notice links either the thread (`thread-123-1-1.html`) or the exact floor
    // (`mod=redirect&goto=findpost&ptid=…&pid=…`).
    const href = /href="([^"]*(?:thread-\d+|viewthread\.php\?[^"]*tid=\d+|(?:[?&]|&amp;)(?:ptid|tid)=\d+)[^"]*)"/.exec(body)?.[1]?.replace(/&amp;/g, "&");
    const at = /<span\b[^>]*class="[^"]*\bxg1\b[^"]*"[^>]*>([^<]+)<\/span>/.exec(row)?.[1]?.trim()
      ?? PM_TIME.exec(row)?.[0]
      ?? "";
    if (!href && !at) continue;
    const tid = href ? /(?:ptid=|tid=|thread-)(\d+)/.exec(href)?.[1] ?? "" : "";
    const pid = href ? /[?&]pid=(\d+)/.exec(href)?.[1] ?? "" : "";
    // The first member link with visible text is the sender (the avatar's own link wraps an img).
    const author = /space-(?:uid|username)-[\d%]+\.html"[^>]*>([^<]+)</.exec(body)?.[1]
      ?? /mod=space&(?:amp;)?uid=\d+"[^>]*>([^<]+)</.exec(body)?.[1]
      ?? "";
    // The row opens with the sender's face and links their space by uid; both are already on
    // this page, so the list can draw the face without a second profile request.
    const uid = /space-uid-(\d+)\.html/i.exec(row)?.[1]
      ?? /[?&](?:amp;)?uid=(\d+)/i.exec(row)?.[1]
      ?? "";
    const avatar = avatarSrc(row);
    // The row's own sentence, without the trailing 查看 link and without the removed time.
    const text = htmlToText(body)
      .replace(/\s*\n\s*/g, " ")
      .replace(at, "")
      .replace(/\s*查看\s*$/, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!tid && !text) continue;
    const key = `${tid}|${at}|${text.slice(0, 24)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: tid,
      title: text.slice(0, 90) || "有新提醒",
      author: author ? htmlDecode(author).trim() : "提醒",
      ...(uid ? { uid } : {}),
      ...(avatar ? { avatar: htmlDecode(avatar) } : {}),
      at,
      lastReplyAt: at,
      replies: 0,
      views: 0,
      ...(pid ? { focusPid: pid } : {}),
    });
  }
  return out;
}

export function parseMyThreads(html: string): Post[] {
  const posts: Post[] = [];
  for (const row of captureGroups(html, "<tr>.*?</tr>")) {
    const col = captureGroups(
      row,
      'viewthread\\.php\\?tid=(\\d+)[^"]*"[^>]*>([^<]+)</a>.*?forumdisplay\\.php\\?fid=(\\d+)"[^>]*>([^<]+)</a>.*?space\\.php\\?username=([^"]*)"[^>]*>([^<]+)</a>.*?goto=lastpost#lastpost"[^>]*>([^<]+)</a>',
      true,
    );
    if (col.length === 0) continue;
    // As on the favorites page, the row's space link carries the uid that names the avatar.
    const uid = /space\.php\?uid=(\d+)/.exec(row)?.[1];
    posts.push({
      id: col[0],
      title: htmlDecode(col[1]).trim(),
      fid: col[2],
      uid,
      lastReplyBy: removePercentEncoding(col[5]),
      lastReplyAt: col[6],
      ...(ATTACH_MARK.test(row) ? { hasImages: true } : {}),
    });
  }
  return posts;
}

/**
 * The threads the signed-in user replied to (`my.php?item=posts`). Each reply is two
 * table rows: the first names the thread (its `redirect` link carries the thread id
 * `ptid`), its forum, and the reply time; the next row holds the start of the reply
 * in a `th.lighttxt` cell spanning the columns.
 */
export function parseMyReplies(html: string): Post[] {
  const posts: Post[] = [];
  let last: Post | undefined;
  for (const row of captureGroups(html, "<tr>.*?</tr>")) {
    const col = captureGroups(
      row,
      'redirect\\.php\\?goto=findpost(?:&amp;|&)pid=\\d+(?:&amp;|&)ptid=(\\d+)"[^>]*>([^<]+)</a>.*?forumdisplay\\.php\\?fid=(\\d+)"[^>]*>[^<]*</a>.*?(\\d{4}-\\d{1,2}-\\d{1,2} \\d{1,2}:\\d{2})',
      true,
    );
    if (col.length > 0) {
      last = {
        id: col[0], title: htmlDecode(col[1]).trim(), fid: col[2], at: col[3], excerpt: "",
        ...(ATTACH_MARK.test(row) ? { hasImages: true } : {}),
      };
      posts.push(last);
      continue;
    }
    const text = /<th[^>]*class="lighttxt"[^>]*>([\s\S]*?)<\/th>/.exec(row)?.[1];
    // The list escapes the reply's entities twice (`&amp;#128077;`), so a second pass
    // turns them into the characters they stand for.
    if (last && text !== undefined) last.excerpt = htmlDecode(htmlDecode(text.replace(/<[^>]+>/g, ""))).trim();
  }
  return posts;
}

/** One private message in a conversation: its sender, when, its HTML body, and the sender's avatar. */
export type PmMessage = { author: string; at: string; body: string; avatar?: string };

const PM_TIME = /\d{4}-\d{1,2}-\d{1,2} \d{1,2}:\d{2}/;

/**
 * The correspondents in the private messages: one row per person, with the time of the latest
 * message. Shaped as thread rows, so the list shows them the same way; the row's title is the
 * person's name.
 *
 * Two pages feed it: 4d4y's `pm.php?filter=privatepm` (Discuz's `ul.pm_list`, the name in `cite`)
 * and Chiphell's `home.php?mod=space&do=pm`, whose conversations link `subop=view&touid=N` and
 * title the row in an `h3` instead. Both are read here, so the caller only says which site.
 */
export function parsePmUsers(html: string): Post[] {
  const posts: Post[] = [];
  const seen = new Set<string>();
  // 4d4y's pm.php shows the correspondents in ul.pm_list. `filter=newpm` is the
  // unread-only view (and is empty when nothing is unread); `privatepm` is the
  // full conversation list. Either way, no other li on the page is a contact.
  const list = /<ul class="pm_list">([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? html;
  // Both `li` and `dl` rows are read: Chiphell's own template is not 4d4y's.
  for (const item of [...list.matchAll(/<(li|dl)\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => m[2])) {
    const uid = /pm\.php\?uid=(\d+)(?:&amp;|&)filter=privatepm/.exec(item)?.[1]
      ?? /(?:[?&]|&amp;)touid=(\d+)/.exec(item)?.[1];
    // The name is the link in `cite` (4d4y) or in the row's own heading (Chiphell).
    const name = /<cite><a href="space\.php\?uid=\d+"[^>]*>([^<]+)<\/a><\/cite>/.exec(item)?.[1]
      ?? /<h3[^>]*>[\s\S]*?<a\b[^>]*>([^<]+)<\/a>/.exec(item)?.[1]
      ?? /<a\b[^>]*href="[^"]*(?:space-(?:uid|username)-\d+\.html|mod=space&(?:amp;)?uid=\d+)[^"]*"[^>]*>([^<]+)<\/a>/.exec(item)?.[1];
    const at = PM_TIME.exec(item)?.[0];
    if (!uid || !name || !at || seen.has(uid)) continue;
    const decoded = htmlDecode(name).trim();
    seen.add(uid);
    posts.push({ id: uid, uid, title: decoded, author: decoded, at, excerpt: "" });
  }
  if (posts.length > 0) return posts;
  // Chiphell files group messages in the same folder, and they have no correspondent: the row is
  // `dl id="gpmlist_78"` with the text in `span id="p_gpmid_78"` and a 查看 link to `subop=viewg`.
  // They are listed too (the folder really holds them); their id says how to open one.
  for (const m of html.matchAll(/<dl\b[^>]*\bid="gpmlist_(\d+)"[^>]*>([\s\S]*?)<\/dl>/g)) {
    const row = m[2];
    const at = PM_TIME.exec(row)?.[0];
    if (!at) continue;
    const text = /<span\b[^>]*id="p_gpmid_\d+"[^>]*>([\s\S]*?)<\/span>/.exec(row)?.[1];
    const title = (text ? htmlToText(text) : "").replace(/\s+/g, " ").replace(/\s*查看\s*$/, "").trim();
    posts.push({
      id: `gpm:${m[1]}`,
      uid: `gpm:${m[1]}`,
      title: title.slice(0, 90) || "群组消息",
      author: "CHH",
      at,
      excerpt: "",
    });
  }
  return posts;
}

/**
 * The messages with one correspondent, in the order the page lists them. Each message is an
 * `li` (4d4y) or a block of its own (Chiphell): its sender, the time, the text and the sender's
 * avatar. Date headings carry no sender and are skipped.
 */
export function parsePmConversation(html: string): PmMessage[] {
  const messages: PmMessage[] = [];
  const list = /<ul class="pm_list">([\s\S]*?)<\/ul>/.exec(html)?.[1];
  if (list) {
    for (const item of captureGroups(list, "<li[^>]*>.*?</li>")) {
      const author = /<cite>([\s\S]*?)<\/cite>/.exec(item)?.[1];
      const at = PM_TIME.exec(item)?.[0];
      const summary = /<div class="summary">([\s\S]*?)<\/div>/.exec(item)?.[1];
      if (!author || !at || summary === undefined) continue;
      const avatar = /<img src="([^"]+)"/.exec(item)?.[1];
      messages.push({
        author: htmlToText(author),
        at,
        // Line breaks in the source are layout whitespace; only `<br>` makes a new line.
        // The body stays HTML, as a thread reply's does, so both views decode it the same way.
        body: unescapeNumericEntities(summary),
        avatar: avatar ? htmlDecode(avatar) : undefined,
      });
    }
    if (messages.length > 0) return messages;
  }
  // A conversation with nothing in it says so in one line — `div.emp`, "当前没有相应的短消息" —
  // and names the person in its header instead. Read that as no messages, rather than letting the
  // scan below take the page's own furniture (the 菜单/全部删除 toolbar, the footer's clock) for one.
  if (/<div\b[^>]*class="[^"]*\bemp\b[^"]*"[^>]*>[\s\S]{0,200}?没有相应的短消息/.test(html)) return [];
  // Chiphell's conversation (`home.php?mod=space&do=pm&subop=view&touid=N`) puts each message in a
  // `dl` row inside the `pml` list: the face in `dd.m.avt`, then `dd.ptm.pm_c` — the time in a
  // `span.xg1`, the sender as the first `space-uid` link, and the text in the `div` under them.
  // The list's toolbar carries the same `pml` class as the list, so rows are read by their
  // `dd.ptm.pm_c` cell and never by the wrapper.
  for (const row of captureGroups(html, "<dl\\b[^>]*>[\\s\\S]*?</dl>")) {
    const cell = /<dd\b[^>]*class="[^"]*\bpm_c\b[^"]*"[^>]*>([\s\S]*?)<\/dd>/.exec(row)?.[1];
    if (!cell) continue;
    const at = PM_TIME.exec(cell)?.[0];
    const sender = /<a\b[^>]*href="[^"]*space-(?:uid|username)-\d+\.html"[^>]*>([^<]+)<\/a>/.exec(cell)?.[1]
      ?? /<span\b[^>]*class="[^"]*\bz\b[^"]*"[^>]*>([^<]+)<\/span>/.exec(cell)?.[1];
    if (!at || !sender) continue;
    // The body is the block the text sits in; failing that, the cell without its time and name.
    const body = /<div\b[^>]*class="[^"]*\bmtm\b[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(cell)?.[1]
      ?? cell.replace(/<span\b[^>]*>[\s\S]*?<\/span>/g, "").replace(/<a\b[^>]*>[^<]*<\/a>/g, "");
    const text = body.replace(PM_TIME, "").trim();
    if (!text) continue;
    const avatar = /<img\b[^>]*\bsrc="([^"]+)"/.exec(row)?.[1];
    messages.push({
      author: htmlToText(sender),
      at,
      body: unescapeNumericEntities(text),
      avatar: avatar ? htmlDecode(avatar) : undefined,
    });
  }
  if (messages.length > 0) return messages;
  // Anything else (a theme this page has not been seen in): read the blocks by their shared
  // shape — a sender, a time, and the text — instead of by a class name it may not use.
  for (const block of captureGroups(html, "<(?:dl|li|div)[^>]*>.*?</(?:dl|li|div)>")) {
    if (!PM_TIME.test(block)) continue;
    const at = PM_TIME.exec(block)![0];
    const sender = /<cite[^>]*>([\s\S]*?)<\/cite>/.exec(block)?.[1]
      ?? /<a\b[^>]*href="[^"]*(?:space-(?:uid|username)-\d+\.html|mod=space&(?:amp;)?uid=\d+)[^"]*"[^>]*>([^<]+)<\/a>/.exec(block)?.[1]
      ?? /<h3[^>]*>[\s\S]*?<a\b[^>]*>([^<]+)<\/a>/.exec(block)?.[1];
    if (!sender) continue;
    const body = /<div[^>]*class="[^"]*\bsummary\b[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(block)?.[1]
      ?? /<td[^>]*class="[^"]*t_f[^"]*"[^>]*>([\s\S]*?)<\/td>/.exec(block)?.[1]
      ?? /<dd\b[^>]*>([\s\S]*?)<\/dd>/.exec(block)?.[1];
    const text = body ?? htmlToText(block.replace(/<cite[\s\S]*?<\/cite>/g, "")).replace(at, "").trim();
    if (!text.trim()) continue;
    const avatar = /<img\b[^>]*\bsrc="([^"]+)"/.exec(block)?.[1];
    messages.push({
      author: htmlToText(sender),
      at,
      body: unescapeNumericEntities(text),
      avatar: avatar ? htmlDecode(avatar) : undefined,
    });
  }
  return messages;
}

/** Chiphell's private-message form (`home.php?mod=spacecp&ac=pm&op=showmsg`): where it posts, the
 *  hidden values it carries (form hash, handlekey, touid…), and the field the text goes in. The
 *  page is read rather than guessed: its action repeats a per-member handlekey. */
export type PmForm = { action: string; fields: [string, string][]; messageField: string };

export function parsePmForm(html: string): PmForm | undefined {
  // Chiphell numbers the form (`id="pmform_0"`) so one page can hold several; the bare `pmform`
  // of other themes is accepted too, and a page without either is read by its `ac=pm` action.
  const form = /<form\b[^>]*id="pmform(?:_\d+)?"[\s\S]*?<\/form>/i.exec(html)?.[0]
    ?? /<form\b[^>]*action="[^"]*ac=pm[^"]*"[\s\S]*?<\/form>/i.exec(html)?.[0];
  if (!form) return undefined;
  const action = /action="([^"]+)"/i.exec(form)?.[1]?.replace(/&amp;/g, "&");
  const fields: [string, string][] = [];
  for (const tag of form.matchAll(/<input\b[^>]*>/gi)) {
    const type = /type="([^"]*)"/i.exec(tag[0])?.[1]?.toLowerCase() ?? "text";
    if (type !== "hidden") continue;
    const name = /name="([^"]+)"/i.exec(tag[0])?.[1];
    if (!name) continue;
    fields.push([name, htmlDecode(/value="([^"]*)"/i.exec(tag[0])?.[1] ?? "")]);
  }
  const messageField = /<textarea\b[^>]*name="([^"]+)"/i.exec(form)?.[1] ?? "message";
  return { action: action ?? "", fields, messageField };
}

/** A login page's security questions (`logging.php?action=login`): the value the form posts as
 * `questionid`, and the question it asks. The forum's own list is used when the page has one. */
export function parseLoginQuestions(html: string): { id: number; text: string }[] {
  const select = /<select[^>]*name="questionid"[^>]*>([\s\S]*?)<\/select>/i.exec(html)?.[1];
  if (!select) return [];
  const questions: { id: number; text: string }[] = [];
  for (const m of select.matchAll(/<option[^>]*value="(\d+)"[^>]*>([^<]*)<\/option>/gi)) {
    const text = htmlDecode(m[2]).trim();
    if (text) questions.push({ id: Number(m[1]), text });
  }
  return questions;
}

/** The user page's UID and avatar (`DiscuzAPI.loadUser`). Reads the two
 * independently so their order on the page does not matter. */
export function parseUser(html: string, name: string): Author | undefined {
  // Discuz prints `(UID: 123)`, but the space page's own markup varies; a bare `UID: 123`
  // or a `space.php?uid=` link names the same member, and either is enough for the avatar URL.
  // The profile header is read first: on Chiphell the `space-uid-N.html` links above it belong to
  // whoever is signed in (their own face and space), not to the member whose page this is.
  const uid =
    /\(UID: (\d+)\)/.exec(html)?.[1] ??
    /\bUID:\s*(\d+)/.exec(html)?.[1] ??
    /space\.php\?uid=(\d+)/.exec(html)?.[1] ??
    (() => {
      const at = html.search(/\bid="uhd"/);
      const header = at >= 0 ? html.slice(at) : "";
      // Chiphell's 发送消息 link is `…&touid=<uid>`, which names the page's owner exactly.
      return /\btouid=(\d+)/.exec(header)?.[1] ?? /space-uid-(\d+)\.html/.exec(header)?.[1];
    })() ??
    /space-uid-(\d+)\.html/.exec(html)?.[1] ??
    "";
  const avatar = ownerAvatar(html, uid);
  if (!uid && !avatar) return undefined;
  return { id: uid, name, avatar: avatar ? htmlDecode(avatar) : "" };
}

/** The first image in `scope` that is a member's face (its class, or an avatar path). */
function avatarSrc(scope: string): string | undefined {
  for (const m of scope.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/\buser_avatar\b/i.test(tag) && !/\/?data\/avatar\//i.test(tag)) continue;
    const src = /\bsrc="([^"]+)"/i.exec(tag)?.[1];
    if (src) return src;
  }
  return undefined;
}

/** The first `class="user_avatar"` image inside `scope`, whatever the attributes' order. */
function avatarImage(scope: string): string | undefined {
  for (const m of scope.matchAll(/<img\b[^>]*>/gi)) {
    if (!/\bclass="[^"]*\buser_avatar\b/i.test(m[0])) continue;
    const src = /\bsrc="([^"]+)"/i.exec(m[0])?.[1];
    if (src) return src;
  }
  return undefined;
}

/**
 * A member's avatar on their own page.
 *
 * Chiphell draws the *signed-in* reader's face in the site header (`#um`) and the page owner's in
 * the profile header (`#uhd`), so the first `user_avatar` on the page is somebody else's whenever
 * a session is open — every profile then showed the reader's own picture. The owner's block is
 * read first; failing that, the address itself is matched, since Discuz files an avatar under the
 * member's number (`data/avatar/000/31/51/31_…` for uid 315131).
 */
function ownerAvatar(html: string, uid: string): string | undefined {
  // 4d4y's space page: `<div class="avatar"><img …>`.
  const own = /<div class="avatar">\s*<img[^>]*\bsrc="([^"]+)"/i.exec(html)?.[1];
  if (own) return own;
  const at = html.search(/\bid="uhd"/);
  if (at >= 0) {
    const inHeader = avatarImage(html.slice(at));
    if (inHeader) return inHeader;
  }
  if (uid) {
    const path = avatarPath(uid);
    if (path) {
      const byUid = new RegExp(`<img\\b[^>]*\\bsrc="([^"]*${path}[^"]*)"`).exec(html)?.[1];
      if (byUid) return byUid;
    }
  }
  return avatarImage(html);
}

/**
 * The path segments Discuz builds from a member's number: nine digits, cut 3-2-2-2. `315131`
 * becomes `000/31/51/31`, which is what its avatar file's address carries — the one part of the
 * page that names its owner no matter which header the picture sits in.
 */
export function avatarPath(uid: string): string {
  if (!/^\d+$/.test(uid)) return "";
  const nine = uid.padStart(9, "0");
  return nine.length > 9 ? "" : `${nine.slice(0, 3)}/${nine.slice(3, 5)}/${nine.slice(5, 7)}/${nine.slice(7, 9)}`;
}

/** What a user's profile page says about them, for the account menu. A field the page lacks is absent. */
export type Profile = {
  avatar?: string;
  group?: string;
  registered?: string;
  lastVisit?: string;
  lastPost?: string;
  postLevel?: string;
  readPermission?: string;
  posts?: string;
  dailyPosts?: string;
  essence?: string;
  pageViews?: string;
  onlineTotal?: string;
  onlineThisMonth?: string;
  credits?: string;
  prestige?: string;
  money?: string;
};

/** The profile page's fields (`space.php?username=`), each read from its own line. */
export function parseProfile(html: string, name: string): Profile {
  const field = (pattern: string): string | undefined => {
    const value = captureGroups(html, pattern, true)[0]?.trim();
    return value ? htmlDecode(value) : undefined;
  };
  // Chiphell prints the same facts as `<li><em>label</em>value</li>` (Discuz X3.5's own profile
  // block) instead of 4d4y's `label: value` lines, so each field has a second pattern. A field
  // the page lacks stays absent, and the card simply leaves its row out.
  const em = (label: string): string | undefined => {
    const value = new RegExp(`<em[^>]*>\\s*${label}[^<]*</em>\\s*([^<]*)`).exec(html)?.[1]
      ?.replace(/&nbsp;/g, " ")
      .trim();
    return value ? htmlDecode(value) : undefined;
  };
  const group = field('用户组: <a[^>]*>([^<]+)</a>')
    ?? (() => {
      const raw = /<em[^>]*>\s*用户组[^<]*<\/em>\s*<span[^>]*>([\s\S]*?)<\/span>/.exec(html)?.[1];
      const text = raw ? htmlDecode(raw.replace(/<[^>]*>/g, "")).trim() : "";
      return text || undefined;
    })();
  const onlineTotal = field('总计在线 <em>([^<]+)</em> 小时') ?? em("在线时间")?.replace(/\s*小时$/, "");
  // Chiphell's own counters: 回帖数 names what 4d4y calls 帖子, and 邪恶指数 is its 威望.
  const replyCount = /回帖数\s*([\d,]+)/.exec(html)?.[1]?.replace(/,/g, "");
  const evil = /邪恶指数<\/em>\s*([\d,]+)/.exec(html)?.[1]?.replace(/,/g, "");
  return {
    avatar: parseUser(html, name)?.avatar,
    group,
    registered: field('<li>注册日期: ([^<]+)</li>') ?? em("注册时间"),
    lastVisit: field('<li>上次访问: ([^<]+)</li>') ?? em("最后访问"),
    lastPost: field('<li>最后发表: ([^<]+)</li>') ?? em("上次发表时间"),
    postLevel: field('<li>发帖数级别: ([^<]*?)\\s*(?:<img[^>]*>\\s*)?</li>'),
    readPermission: field('<li>阅读权限: ([^<]+)</li>'),
    posts: field('<li>帖子: (\\d+) 篇') ?? replyCount,
    dailyPosts: field('平均每日发帖: ([^<]+?) 篇'),
    essence: field('<li>精华: (\\d+) 篇'),
    pageViews: field('<li>页面访问量: (\\d+)'),
    onlineTotal,
    onlineThisMonth: field('本月在线 <em>([^<]+)</em> 小时'),
    credits: field('<h3 class="blocktitle lightlink">积分: (\\d+)</h3>') ?? em("积分"),
    prestige: field('威望: (\\d+)') ?? evil,
    money: field('金钱: (\\d+)'),
  };
}

/**
 * An avatar path as an absolute address. Chiphell's pages link `./data/avatar/…` (a relative
 * path with a `?ts=` stamp), so a bare src is not usable as an image address; 4d4y already
 * prints a full URL, which is returned as it is.
 */
export function absoluteAvatar(src: string, base: string): string {
  const clean = htmlDecode(src).split("?")[0];
  const url = absoluteUrl(clean, base);
  // The board's pages are served over https; an http avatar would be blocked as mixed content.
  return /^http:\/\/([a-z0-9-]+\.)*chiphell\.com\//i.test(url) ? url.replace(/^http:/, "https:") : url;
}


/**
 * A page's HTML as plain text, for quoting (the Swift app quotes Markdown). Whitespace
 * reads as a browser shows it: the line breaks and indentation in the markup are spaces,
 * `<br>` and block ends are line breaks, and runs of blank lines collapse to one.
 */
export function htmlToText(html: string): string {
  const text = html
    .replace(/\r?\n/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?(p|div|li|tr|h[1-6])\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  return htmlDecode(text)
    .split("\n")
    .map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * The floor a 4d4y `findpost` link opens (`redirect.php?goto=findpost&pid=…&ptid=…`, the arrow
 * of a quote): its post and thread. Any other link gives `undefined`.
 */
export function floorFromLink(href: string): { pid: string; ptid: string } | undefined {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  if (url.hostname !== "4d4y.com" && !url.hostname.endsWith(".4d4y.com")) return undefined;
  if (!/(^|\/)redirect\.php$/.test(url.pathname) || url.searchParams.get("goto") !== "findpost") return undefined;
  const pid = url.searchParams.get("pid");
  const ptid = url.searchParams.get("ptid");
  if (!pid || !ptid || !/^\d+$/.test(pid) || !/^\d+$/.test(ptid)) return undefined;
  return { pid, ptid };
}

/**
 * Appends a fetched page to the list. Paging ends when a page is empty, or when
 * its first item is already loaded: past its end, Discuz serves the last page
 * again. A short page is not an end, since the page size is the forum's own
 * setting and not always the same as the one asked for.
 */
export function mergePage<T extends { id: string }>(
  loaded: T[],
  incoming: T[],
): { items: T[]; more: boolean } {
  if (incoming.length === 0) return { items: loaded, more: false };
  // Discuz repeats its sticky threads at the top of every page, so a page can start with a
  // thread already listed and still hold new ones. The list ends only when nothing is new
  // (a page past the end repeats the last one it has).
  const seen = new Set(loaded.map((x) => x.id));
  const fresh = incoming.filter((x) => !seen.has(x.id));
  if (fresh.length === 0) return { items: loaded, more: false };
  return { items: [...loaded, ...fresh], more: true };
}

/** An absolute URL for a path on the forum (`DiscuzAPI`'s relative paths). */
export function absoluteUrl(path: string, base: string): string {
  return new URL(path, base).href;
}

/**
 * The thread a 4d4y link opens: `viewthread.php?tid=` or `forum.php?mod=viewthread&tid=`
 * on `4d4y.com` or one of its subdomains. Any other link gives `undefined`.
 */
export function threadIdFromLink(href: string): string | undefined {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  if (url.hostname !== "4d4y.com" && !url.hostname.endsWith(".4d4y.com")) return undefined;
  const isThread =
    /(^|\/)viewthread\.php$/.test(url.pathname) || (/(^|\/)forum\.php$/.test(url.pathname) && url.searchParams.get("mod") === "viewthread");
  const tid = url.searchParams.get("tid");
  if (!isThread || !tid || !/^\d+$/.test(tid)) return undefined;
  return tid;
}

/**
 * A thread page's title and forum (`fid`), as the page names them: the subject
 * heading, else the page `<title>` (`subject - channel - site`) without its
 * site and channel suffixes.
 */
export function parseThreadPageInfo(html: string): { title?: string; fid?: string; lastPage?: number } {
  const subject = /<span id="thread_subject">([\s\S]*?)<\/span>/.exec(html)?.[1];
  const pageTitle = /<title>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  // The board's fid: query-style navigation on 4d4y, rewritten `forum-312-1.html` on Chiphell —
  // and `forum.php?mod=forumdisplay&fid=312` on its touch template.
  const fid =
    /forumdisplay\.php\?fid=(\d+)/.exec(html)?.[1] ??
    /forum\.php\?mod=forumdisplay&(?:amp;)?fid=(\d+)/.exec(html)?.[1] ??
    /forum-(\d+)-\d+\.html/.exec(html)?.[1];
  let fromTitle = pageTitle?.replace(/\s+-\s+[^-]*$/, "");
  // The site's own name can stand between the channel and the trailing phrase — the touch
  // template prints "… - 自由水世界2024 - Chiphell - 分享与交流用户体验".
  fromTitle = fromTitle?.replace(/\s+-\s+(?:Chiphell|4D4Y)(?:\s*论坛)?$/i, "");
  const channel = !fid
    ? undefined
    : (new RegExp(`forumdisplay\\.php\\?fid=${fid}"[^>]*>([^<]+)</a>`).exec(html)?.[1]?.trim() ??
      new RegExp(`mod=forumdisplay&(?:amp;)?fid=${fid}(?:&[^"]*)?"[^>]*>([^<]+)</a>`).exec(html)?.[1]?.trim());
  if (fromTitle && channel) {
    const suffix = ` - ${htmlDecode(channel)}`;
    if (htmlDecode(fromTitle).endsWith(suffix)) fromTitle = htmlDecode(fromTitle).slice(0, -suffix.length);
  }
  const title = subject ? htmlDecode(subject.replace(/<[^>]*>/g, "")).trim() : fromTitle ? htmlDecode(fromTitle).trim() : undefined;
  // Only add the key when the pager names it, so a page without one keeps the shape callers knew.
  const lastPage = parseLastPage(html);
  return { title: title || undefined, fid, ...(lastPage !== undefined ? { lastPage } : {}) };
}

/**
 * A thread's last page. Discuz's pager prints `当前页/总页数` in
 * `<em id="page">2/9</em>`; failing that, the largest `page=` a pager link asks
 * for. `undefined` when the page carries no pager (a one-page thread, or a
 * signed-out notice), so the jump-to-last control simply scrolls to the end.
 */
export function parseLastPage(html: string): number | undefined {
  const marked = /<em[^>]*id="page"[^>]*>\s*\d+\s*\/\s*(\d+)\s*<\/em>/i.exec(html)?.[1];
  let last = marked ? Number(marked) : 0;
  for (const m of html.matchAll(/(?:[?&]|&amp;)page=(\d+)/gi)) last = Math.max(last, Number(m[1]));
  return last > 0 ? last : undefined;
}

/** Drops the empty lines a post starts with (`<br>`, or empty paragraphs and
 * blocks), which would otherwise show as a blank band under the author line. */
export function trimLeadingBlanks(html: string): string {
  let out = html;
  let previous: string;
  do {
    previous = out;
    out = out.replace(/^\s*(?:<br\s*\/?>|<(p|div|span)\b[^>]*>(?:\s|&nbsp;)*<\/\1>)/i, "");
  } while (out !== previous);
  return out;
}

/** A copy of `src` that is sharp enough for `px` device pixels, from what the forum can serve.
 *
 *  `…&size=300x300` (a Discuz that resizes on demand): raise the number to the column's width, so
 *  the picture is sharp at 1:1 and still a resized copy. 4D4Y runs Discuz! 7.2 and serves one
 *  fixed thumbnail instead — `name.jpg.thumb.jpg`, measured at 800x600 and 55-86 KB — with the
 *  3-5 MB upload behind `zoom()`. That thumbnail is kept: it is 1.3x from the column's width on a
 *  phone, and swapping in the upload to remove that last bit of softness would cost tens of times
 *  the bytes and memory. The upload is what the zoomable viewer opens, where sharpness matters.
 *  Anything else is left alone: a size we cannot control must not be guessed at. */
function sharperCopy(src: string, px: number): string {
  // A signed copy (`…&key=…`) names exactly one size: the key is a hash over it, so raising the
  // number makes the forum refuse the request (it answers the sign-in page instead of the picture).
  if (/[?&]key=/i.test(src)) return src;
  const sized = /([?&]size=)(\d+)(?:x(\d+))?/i.exec(src);
  if (!sized) return src;
  const width = Number(sized[2]);
  if (!Number.isFinite(width) || width >= px) return src;
  return src.slice(0, sized.index) + `${sized[1]}${px}x${px}` + src.slice(sized.index + sized[0].length);
}

/** Whether `url` is Discuz's on-demand copy of a picture (`forum.php?mod=image`, `attachment.php`).
 *  Its answer is tied to the reader's session: a picture loader carries no cookie, so that address
 *  drawn as it is comes out blank. The page usually prints the same picture's plain address too. */
function proxiedPicture(url: string): boolean {
  return /[?&](?:amp;)?mod=(?:image|attachment)\b/i.test(url) || /\/attachment\.php\?/i.test(url);
}

/** The same picture over a host the app's loader can actually load.
 *
 *  Chiphell files every attachment on `static.chiphell.com`, which answers over an SSL.com chain:
 *  a picture there is a load error in the app (the release trusts the board's own Sectigo chain,
 *  which is what `www.chiphell.com` — and every avatar — uses), so a photo post showed its words
 *  and no photo. The board serves the very same bytes from `www.chiphell.com/data/attachment/…`:
 *  measured on a 2026 post, identical size over both hosts. Only Chiphell's own attachment paths
 *  are moved; anything else is left as the page wrote it. */
function reachablePicture(url: string, site: Site): string {
  if (site !== "chiphell") return url;
  const m = /^https?:\/\/static\.chiphell\.com\/(.+)$/i.exec(url);
  if (!m) return url;
  const path = m[1];
  // `forum/…` (the archive) and `data/attachment/forum/…` are the two spellings the board uses.
  if (path.startsWith("data/attachment/")) return `https://www.chiphell.com/${path}`;
  if (path.startsWith("forum/")) return `https://www.chiphell.com/data/attachment/${path}`;
  return url;
}

/** A link typed as plain text ("https://m.tb.cn/…", "www.example.com") is not an anchor, so the
 *  text view reports no press on it and the app cannot open it. Wrap those in an anchor: only the
 *  text between tags is touched, and text already inside an anchor is left as it is, so a link the
 *  forum wrote is never wrapped twice. A trailing punctuation mark stays outside the anchor.
 */
export function linkifyBareUrls(html: string): string {
  const parts = html.split(/(<[^>]*>)/);
  let open = 0;
  let out = "";
  for (const part of parts) {
    if (part.startsWith("<")) {
      if (/^<a\b/i.test(part)) open++;
      else if (/^<\/a\s*>/i.test(part)) open = Math.max(0, open - 1);
      out += part;
      continue;
    }
    out += open > 0 ? part : linkifySegment(part);
  }
  return out;
}

// A URL in running text: the scheme (or a bare `www.`), then everything that cannot end one.
const BARE_URL = /\b(?:https?:\/\/|www\.)[^\s<>"'`\u3000-\u303f\uff01-\uff5e]+/gi;
const TRAILING = /[.,;:!?)\]}'"]+$/;

function linkifySegment(text: string): string {
  return text.replace(BARE_URL, (match: string) => {
    const url = match.replace(TRAILING, "");
    if (!url || url.length < 8) return match;
    const href = (url.startsWith("www.") ? `https://${url}` : url).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
    const tail = match.slice(url.length);
    return `<a href="${href}">${url}</a>${tail}`;
  });
}

/** The pictures of a Discuz post. Discuz wraps a picture as
 * `<a href="javascript:;"><img onclick="zoom(this, 'full.jpg')" src="thumb">`;
 * the full picture is in `zoom`, else `file=`, else `src=` (a placeholder such
 * as a loading image is skipped for `file=`). A picture is its own block that
 * fills the column; smilies are drawn at their own size — which 4d4y's small GIFs
 * happen to get right and Chiphell's large ones do not, so `site` caps those. */
/** The box a Chiphell smiley is drawn in, in points: about one line of the reading text. */
const SMILEY_POINTS = 26;

export function fixImages(html: string, displayPx = 0, site: Site = currentSite()): string {
  // Chiphell prints an attached picture twice: as the plain file (what a picture is drawn from)
  // and, in an HTML comment, as the on-demand copy its lightbox opens (`forum.php?mod=image&aid=…
  // &size=…&key=…`, which answers nothing without the reader's session). Both carry the same
  // `aimg_<aid>`, so the plain address is remembered by that id before the comments go; without
  // the pair a body whose visible copy is the session one stayed blank, and the gallery stepped
  // through every picture twice (the commented copy counted as a page of its own).
  const byAid = new Map<string, string>();
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const id = /\bid="aimg_(\d+)"/i.exec(m[0])?.[1];
    const src = /\bsrc="([^"]+)"/i.exec(m[0])?.[1];
    if (id && src && !proxiedPicture(src) && !byAid.has(id)) byAid.set(id, htmlDecode(src));
  }
  // A commented-out picture is not content: the text view draws nothing for it, but the gallery
  // reads the markup, and the warm-up queue fetched its address.
  const uncommented = html.replace(/<!--[\s\S]*?-->/g, "");
  // Discuz's hidden attachment spans and their menus are not content: the
  // TextView does not hide `display: none`, so they would show (as the small
  // attachment icons).
  // Discuz lays the body out in a table: a picture's percentage width would
  // then resolve against the cell's content, so the table becomes plain blocks.
  const flat = uncommented.replace(/<(table|tr|td|th)\b[^>]*>/gi, "<div>").replace(/<\/(table|tr|td|th)>/gi, "</div>");
  const visible = flat
    .replace(/<span\b[^>]*display:\s*none[^>]*>[\s\S]*?<\/span>/gi, "")
    // A block that links a file is kept: the file's link is how the post offers it.
    .replace(/<div class="t_attach"[\s\S]*?<\/div>\s*<\/div>/gi, (block) => (attachmentLinks(block).length > 0 ? block : ""));
  // A script-only link around a picture is just the picture.
  const unwrapped = visible.replace(/<a\b[^>]*href="javascript:[^"]*"[^>]*>\s*(<img\b[^>]*>)\s*<\/a>/gi, "$1");
  return unwrapped.replace(/<img\b([^>]*)>/gi, (whole, attrs: string) => {
    const src = /\bsrc="([^"]*)"/i.exec(attrs)?.[1];
    const file = /\bfile="([^"]+)"/i.exec(attrs)?.[1];
    const zoom = /zoom\(this,\s*'([^']+)'/i.exec(attrs)?.[1];
    const placeholder = !src || /loading|none\.gif|common\/|smil(?:ey|ies)\//i.test(src);
    // `zoom()` points at the multi-megabyte original. The page already carries
    // a small copy for display; use it here and keep the original only for the
    // full-screen viewer, so a picture appears quickly on a phone connection.
    const drawnCopy = placeholder ? (file ?? src) : src;
    // A session copy is drawn from the plain address of the same picture, when the page printed
    // one under the same `aimg_<aid>` — the loader has no cookie, so the copy itself comes back as
    // the forum's sign-in page and the picture would stay blank.
    const plain = aidPicture(attrs, byAid);
    const small = plain && proxiedPicture(drawnCopy ?? "") ? plain : drawnCopy;
    const wanted = zoom ?? small;
    const full = plain && proxiedPicture(wanted ?? "") ? plain : wanted;
    if (!small) return whole;
    if (/images\/(default|attachicons|common)\//i.test(small)) return "";
    // Discuz files an emoticon under `image/smilies/` in one skin and `image/smiley/` in another —
    // Chiphell uses the singular, which the plural-only test below missed, so its smileys took the
    // picture path and were drawn at their own size (Chiphell ships big ones: a 200-point face in
    // the middle of a reply). Both spellings are emoticons now.
    if (/smil(?:ey|ies)\//i.test(small)) {
      const kept = attrs
        .replace(/\bsrc="[^"]*"/i, "")
        .replace(/\bfile="[^"]*"/i, "")
        .replace(/\bonclick="[^"]*"/i, "")
        // Chiphell's faces are drawn at one line's height, so any size the page wrote is dropped.
        .replace(site === "chiphell" ? /\s(width|height)="[^"]*"/gi : /$^/, "")
        .replace(/\s+/g, " ").trim();
      const size = site === "chiphell" ? ` width="${SMILEY_POINTS}"` : "";
      return `<img src="${small}"${size}${kept ? " " + kept : ""}>`;
    }
    // A picture fills the column, so it is drawn at that column's pixel width. The page's copy is
    // sized for a desktop sidebar — a 300-pixel thumbnail stretched over a 1000-pixel column is
    // exactly what read as "soft". Ask for a copy that fits the column instead (sharper at 1:1,
    // still a resized copy so it stays fast). A tap opens the original in the zoomable viewer.
    // No inline style: the text view's HTML reader did not take it, and a body laid out at the
    // picture's own size pushed the players out of reach.
    const shown = reachablePicture(small, site);
    const body = displayPx > 0 ? sharperCopy(shown, displayPx) : shown;
    // The wrapper opens the picture this post belongs to: resolved against the thread's own forum,
    // never against whichever forum the app happens to be showing (a Chiphell body drawn while the
    // 4D4Y column is open used to be linked to 4d4y.com, which serves no such picture).
    const original = absoluteUrl(reachablePicture(full ?? small, site), SITES[site].base);
    const kept = attrs
      .replace(/\bsrc="[^"]*"/i, "")
      .replace(/\bfile="[^"]*"/i, "")
      .replace(/\bonclick="[^"]*"/i, "")
      .replace(/\s(width|height)="[^"]*"/gi, "")
      .replace(/\s+/g, " ").trim();
    return `<p><a href="${original}"><img src="${body}"${kept ? " " + kept : ""} width="100%"></a></p>`;
  });
}

/** The plain (not session-bound) address of the picture an `<img>` names by `aimg_<aid>`, as the
 *  rest of the page printed it — the copy inside a comment included, which is where Chiphell puts
 *  it. `undefined` when the page has none. */
function aidPicture(attrs: string, byAid: Map<string, string>): string | undefined {
  const aid = /\bid="aimg_(\d+)"/i.exec(attrs)?.[1];
  return aid ? byAid.get(aid) : undefined;
}

// Discuz's `[size=N]` as the pixel size of the font (1 to 7).
const FONT_SIZES = [10, 13, 16, 18, 24, 32, 48];

/** Index just past the `</div>` that closes the `<div>` whose content starts at `from`, or -1. */
function closingDivEnd(html: string, from: number): number {
  const tag = /<(\/?)div\b[^>]*>/gi;
  tag.lastIndex = from;
  let depth = 1;
  for (let m = tag.exec(html); m; m = tag.exec(html)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return m.index + m[0].length;
  }
  return -1;
}

const escapeHtml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A URL for an HTML attribute value: `&`, `"`, `<` and `>` escaped so a query string survives. */
const escapeAttr = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The lines of a Discuz `[code]` block: each `<li>` is a line (closing tag optional), with the
 * copy button's label dropped and the newlines the markup puts around each line removed. */
function codeLines(inner: string): string[] {
  const withoutButton = inner.replace(/<([a-z]+)\b[^>]*>\s*复制代码\s*<\/\1>/gi, "").replace(/复制代码/g, "");
  const parts = withoutButton.split(/<li\b[^>]*>/i);
  const lines =
    parts.length > 1
      ? parts.slice(1).map((part) => part.replace(/<\/li\s*>[\s\S]*$/i, "").replace(/<\/?ol\b[^>]*>[\s\S]*$/i, ""))
      : withoutButton.replace(/<br\s*\/?>/gi, "\n").split("\n").filter((line) => line.trim() !== "");
  return lines.map((line) => htmlDecode(line.replace(/<[^>]+>/g, "")).replace(/^[\r\n]+|[\r\n]+$/g, ""));
}

/** Discuz's `[code]` block as one monospace block, every line kept as written. */
function codeBlockHtml(inner: string): string {
  return `<pre><code>${escapeHtml(codeLines(inner).join("\n"))}</code></pre>`;
}

/** Discuz's `[code]` (a `div.blockcode` of numbered lines) rewritten as a `<pre><code>` block, which the
 * TextView shows in monospace with its line breaks kept. The other BBCode the forum renders as HTML (`<font>`
 * for color and size, links, pictures, quotes) is left for the TextView's extensions and its own parsing.
 * Run after `fixImages`. */
export function fixDiscuzMarkup(html: string): string {
  let out = "";
  let at = 0;
  const codeOpen = /<div\b[^>]*class="blockcode"[^>]*>/gi;
  for (let m = codeOpen.exec(html); m; m = codeOpen.exec(html)) {
    const end = closingDivEnd(html, m.index + m[0].length);
    if (end < 0) break;
    const inner = html.slice(m.index + m[0].length, end - "</div>".length);
    out += html.slice(at, m.index) + codeBlockHtml(inner);
    at = end;
    codeOpen.lastIndex = end;
  }
  return (out + html.slice(at))
    // A media embed (an iframe, or the forum's [media] BBCode left as text) draws as nothing in
    // the text view: a link stands in its place, and the player under the post plays it.
    .replace(/<iframe\b[^>]*\bsrc="([^"]+)"[^>]*>[\s\S]*?<\/iframe>/gi, (_, src: string) => `<p><a href="${src}">▶ ${src}</a></p>`)
    .replace(/\[media(?:=[^\]]*)?\]([\s\S]*?)\[\/media\]/gi, (_, body: string) => `<p><a href="${body.trim()}">▶ ${body.trim()}</a></p>`);
}

/** The style of a Discuz `<font>` (`[color=…]` and `[size=N]`): a hex or a plain color name, and the font size in pixels. */
export function discuzFontStyle(attributes: Record<string, string>): { color?: string; fontSize?: number } {
  const color = attributes.color?.trim() ?? "";
  const size = Number(attributes.size);
  const style: { color?: string; fontSize?: number } = {};
  if (/^(#[0-9a-f]{3,8}|[a-z]+)$/i.test(color)) style.color = color;
  if (Number.isInteger(size) && size >= 1 && size <= FONT_SIZES.length) style.fontSize = FONT_SIZES[size - 1];
  return style;
}

/** A post's file attachment: the link's address (as the page has it) and the file name it shows. */
export type Attachment = { url: string; name: string };

// `<a href="…">name</a>` whose text has no picture in it.
const LINK_WITH_TEXT = /<a\b[^>]*?\bhref="([^"]*)"[^>]*>((?:(?!<img\b)[\s\S])*?)<\/a>/gi;

/**
 * The file attachments a post links to. Discuz links each one to its download page
 * (`attachment.php?aid=` or `forum.php?mod=attachment&aid=`), named by its link text. A
 * picture's link wraps an `<img>`, so it is not a file and is left to `fixImages`.
 */
export function attachmentLinks(html: string): Attachment[] {
  const files: Attachment[] = [];
  for (const [, href, inner] of html.matchAll(LINK_WITH_TEXT)) {
    const url = htmlDecode(href);
    if (!isAttachmentUrl(url)) continue;
    const name = htmlDecode(inner.replace(/<[^>]*>/g, "")).trim();
    if (name) files.push({ url, name });
  }
  return files;
}

/**
 * Whether a link is a Discuz attachment download on `4d4y.com` (or a subdomain), over http
 * or https. A relative link is the forum's own (resolved against `HOST_BASE`).
 */
export function isAttachmentUrl(href: string): boolean {
  let url: URL;
  try {
    url = new URL(href, hostBase());
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (!/^([a-z0-9-]+\.)*(4d4y|chiphell)\.com$/i.test(url.hostname)) return false;
  return /(^|\/)(attachment|attach)\.php$/.test(url.pathname) || url.searchParams.get("mod") === "attachment";
}

/** The base URL of the forum being read, for relative paths: images and links on a
 *  Chiphell page must resolve against chiphell.com, not against 4d4y. */
export function hostBase(): string {
  return SITES[currentSite()].base;
}

/** 4d4y's base URL: kept for the callers that name it directly. */
export const HOST_BASE = "https://www.4d4y.com/forum/";

/** The attachment id Discuz gives a block (`aid123`) or its link (`aid=123`), if either is there. */
function attachmentId(html: string): string | undefined {
  return /\bid="aid(\d+)"/i.exec(html)?.[1] ?? /\baid=(\d+)/i.exec(html)?.[1];
}

/** The first attachment a fragment links to, whether or not its link carries a name. */
function firstAttachmentUrl(html: string): string | undefined {
  const files = attachmentLinks(html);
  if (files.length > 0) return files[0].url;
  for (const [, href] of html.matchAll(LINK_WITH_TEXT)) {
    const url = htmlDecode(href);
    if (isAttachmentUrl(url)) return url;
  }
  return undefined;
}

/** The name a picture goes by, whatever size or copy it was saved as: `x.jpg`, `x.jpg.thumb.jpg`
 *  and `x-300x200.jpg` are one name (`x`). Case and a cache-busting query are no part of it either.
 *  Used to tell that an attachment and a picture already drawn in the post are the same picture. */
function pictureStem(name: string): string {
  let file = name.split(/[?#]/)[0].split("/").pop() ?? "";
  try { file = decodeURIComponent(file); } catch {  }
  // Layered suffixes (`x.jpg.thumb.jpg`) need more than one pass.
  for (let round = 0; round < 3; round++) {
    const before = file;
    file = file
      .replace(/\.(?:jpe?g|png|gif|webp|bmp)$/i, "")
      .replace(/!small$/i, "")
      .replace(/[-_.](?:thumb|thumbnail|small|preview|mini)$/i, "")
      .replace(/[-_]\d{2,4}x\d{2,4}$/i, "");
    if (file === before) break;
  }
  return file.trim().toLowerCase();
}

/** A name that claims to be a picture (an attachment's link text does, a download label does not). */
const PICTURE_NAME = /\.(?:jpe?g|png|gif|webp|bmp)(?:$|[?#])/i;

/** Whether the attachment `block` links is already among the pictures drawn in `html`.
 *
 *  Discuz marks an inserted picture `aimg_<aid>`, which is the first test. 4d4y's Discuz! 7.2 skin
 *  writes the picture as `<a href="javascript:;"><img onclick="zoom(this, …)">`, and `fixImages`
 *  unwraps that script link — the mark goes with it, the picture stays. The block's own file name
 *  is then the only thing tying the two together, so it is compared with the pictures above the
 *  block. Without either test the post drew the same picture twice (once inline, once from its
 *  attachment line), and the viewer stepped from a picture onto a copy of itself: a sideways swipe
 *  looked like it had not moved and had to be repeated. */
function drawnPicture(html: string, block: string): boolean {
  const name = attachmentLinks(block)[0]?.name ?? "";
  if (!PICTURE_NAME.test(name)) return false;
  const stem = pictureStem(name);
  if (!stem) return false;
  for (const m of html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)) {
    if (pictureStem(htmlDecode(m[1])) === stem) return true;
  }
  return false;
}

/** A picture that fills the column and opens its own picture on a press, as `fixImages` draws one. */
function pictureBlock(url: string): string {
  const src = escapeAttr(absoluteUrl(url, hostBase()));
  return `<p><a href="${src}"><img src="${src}" width="100%"></a></p>`;
}

/** A fragment's attachment links that are pictures, each replaced by the picture itself. */
function anchorsToPictures(html: string, isPicture: (url: string) => boolean): string {
  return html.replace(LINK_WITH_TEXT, (whole: string, href: string) => {
    const url = htmlDecode(href);
    if (!isAttachmentUrl(url) || !isPicture(url)) return whole;
    return pictureBlock(url);
  });
}

/**
 * A post's attachments that are pictures, drawn in the post where Discuz only offers their
 * download: a picture the author attached without putting it in the text (`[attach]` rather than
 * `[attachimg]`) arrives as a line reading 下载 (310.76 KB) and its date, the forum's own menu for
 * the attachment — nothing to look at. Such a block, and a bare link to the same, becomes the
 * picture. `isPicture` answers whether an attachment at that address is a picture the app can
 * load (see `attachPictures`), so a file stays the download it was; a picture the post already
 * shows (marked `aimg_<id>`, or named the same as one drawn above) is left alone, never drawn twice.
 *
 * Run last, on the HTML the text view draws: the addresses are absolute by then.
 */
export function showAttachedPictures(html: string, isPicture: (url: string) => boolean): string {
  let out = "";
  let at = 0;
  const blocks = /<div\b[^>]*\bclass=(?:"[^"]*\bt_attach\b[^"]*"|'[^']*\bt_attach\b[^']*')[^>]*>/gi;
  for (const m of html.matchAll(blocks)) {
    const start = m.index ?? 0;
    const end = closingDivEnd(html, start + m[0].length);
    if (end < 0) continue;
    out += anchorsToPictures(html.slice(at, start), isPicture);
    const block = html.slice(start, end);
    const url = firstAttachmentUrl(block);
    const id = attachmentId(block);
    // Shown already: marked `aimg_<aid>` by Discuz, or named the same as a picture drawn above.
    const shown = (id ? html.includes(`aimg_${id}`) : false) || drawnPicture(out, block);
    out += url && !shown && isPicture(url) ? pictureBlock(url) : block;
    at = end;
  }
  return out + anchorsToPictures(html.slice(at), isPicture);
}

// ---------------------------------------------------------------------------
// A looser reader for Discuz! X skins other than 4d4y's own (Chiphell): the row
// shape differs (rewritten `thread-123-1-1.html` links, `tbody id="normalthread_…"`,
// `td.t_f` bodies), so the fields are gathered by pattern rather than by one exact
// template. 4d4y keeps its exact parser above; these only run when it finds nothing.
// ---------------------------------------------------------------------------

/** The tid in a thread link of either flavour: rewritten (`thread-123-1-1.html`) or `viewthread.php?tid=123`. */
const THREAD_ID = /(?:thread-(\d+)-\d+-\d+\.html|viewthread\.php\?(?:[^"'&]*&(?:amp;)?)*tid=(\d+))/;

/** The `<tbody>` blocks of a thread list, one per thread (pinned ones included). */
function threadRows(html: string): { tid: string; row: string; pinned: boolean }[] {
  const rows: { tid: string; row: string; pinned: boolean }[] = [];
  const re = /<tbody\b[^>]*\bid="(sticky|normal)thread_(\d+)"[^>]*>([\s\S]*?)<\/tbody>/gi;
  for (const m of html.matchAll(re)) {
    rows.push({ tid: m[2], row: m[3], pinned: m[1].toLowerCase() === "sticky" });
  }
  if (rows.length > 0) return rows;
  // A skin without ids: every <tr> that links a thread once.
  for (const m of html.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)) {
    const tid = THREAD_ID.exec(m[0]);
    if (!tid) continue;
    rows.push({ tid: tid[1] ?? tid[2], row: m[0], pinned: false });
  }
  return rows;
}

function textOf(html: string): string {
  return htmlDecode(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

/** The threads on a Chiphell forum page. Its rows are Discuz's own:
 *  `<tbody id="normalthread_TID">` … `<a class="… xst">title</a>`, a `td.by` with
 *  `space-uid-N.html` and `<em><span>date</span></em>`, and a `td.num` with
 *  `<a>replies</a><em>views</em>`. */
export function parsePostsLoose(html: string, order: "dateline" | "lastpost" = "lastpost", fid?: string): Post[] {
  const posts: Post[] = [];
  for (const { tid, row, pinned } of threadRows(html)) {
    const anchor = /<a\b[^>]*class="[^"]*\bxst\b[^"]*"[^>]*>([\s\S]*?)<\/a>/.exec(row);
    const title = anchor ? textOf(anchor[1]) : "";
    if (!title) continue;
    const author = /space-uid-(\d+)\.html[^>]*>([^<]+)<\/a>/.exec(row) ?? /space\.php\?uid=(\d+)[^>]*>([^<]+)<\/a>/.exec(row);
    // The first date in a row is when the thread started, the last one is its newest reply.
    const dates = [...row.matchAll(/(\d{4}-\d{1,2}-\d{1,2})\s+(\d{1,2}:\d{2})/g)];
    const first = dates[0];
    const lastDate = dates.length > 1 ? dates[dates.length - 1] : undefined;
    const num = /<td\b[^>]*class="[^"]*\bnum\b[^"]*"[^>]*>([\s\S]*?)<\/td>/.exec(row)?.[1] ?? "";
    const replies = /<a\b[^>]*>\s*(\d+)\s*<\/a>/.exec(num)?.[1];
    const views = /<em>\s*(\d+)\s*<\/em>/.exec(num)?.[1];
    posts.push({
      id: tid,
      title,
      uid: author?.[1],
      author: author?.[2] ? htmlDecode(author[2]).trim() : undefined,
      at: first ? `${first[1]} ${first[2]}` : undefined,
      replies: Number(replies) || 0,
      views: Number(views) || 0,
      lastReplyAt: lastDate ? `${lastDate[1]} ${lastDate[2]}` : undefined,
      pinned: pinned || undefined,
      ...(fid ? { fid } : {}),
      ...(ATTACH_MARK.test(row) && !AGREE_MARK.test(row) ? { hasImages: true } : {}),
    });
  }
  return posts;
}

/** The replies on a thread page of a skin whose rows differ from 4d4y's. */
export function parseRepliesLoose(html: string): Reply[] {
  const desktop = parseFloorsLoose(html);
  // Chiphell answers some threads (and any request that carries its touch-style cookie) in its
  // touch template, which shares none of Discuz's desktop markup: no `post_PID`, no `postmessage`
  // box. Read as a desktop page it came out as a thread with no floors at all.
  return desktop.length > 0 ? desktop : parseTouchFloors(html);
}

function parseFloorsLoose(html: string): Reply[] {
  const replies: Reply[] = [];
  const starts = [...html.matchAll(/<div\b[^>]*\bid="post_(\d+)"/gi)];
  for (let i = 0; i < starts.length; i++) {
    const from = starts[i].index ?? 0;
    const to = i + 1 < starts.length ? starts[i + 1].index ?? html.length : html.length;
    const block = html.slice(from, to);
    const pid = starts[i][1];
    const author = /<a\b[^>]*href="[^"]*(?:space-uid-\d+|space\.php\?uid=\d+)[^"]*"[^>]*>([^<]+)<\/a>/i.exec(block);
    const uid = /(?:space-uid-(\d+)|space\.php\?uid=(\d+))/.exec(block);
    const at =
      /发表于\s*([^<<]{4,20})/.exec(block)?.[1]?.trim() ??
      /(\d{4}-\d{1,2}-\d{1,2}(?:\s+\d{1,2}:\d{2})?)/.exec(block)?.[1];
    // Discuz's own floor number: `<a id="postnumPID"><em>3</em><sup>#</sup></a>`.
    const seq =
      /<a\b[^>]*\bid="postnum\d+"[^>]*>[\s\S]*?<em>\s*(\d+)\s*<\/em>/i.exec(block)?.[1] ??
      /<span\b[^>]*class="[^"]*\bfloor\b[^"]*"[^>]*>\s*#?(\d+)/i.exec(block)?.[1];
    // The body: `td.t_f#postmessage_ID` on Discuz's own skin, a `postmessage` div elsewhere.
    const body =
      /<td\b[^>]*\bid="postmessage_\d+"[^>]*>([\s\S]*?)<\/td>/i.exec(block)?.[1] ??
      /<div\b[^>]*class="[^"]*\bpostmessage\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(block)?.[1] ??
      "";
    if (!body) continue;
    replies.push({
      id: pid,
      author: {
        id: uid?.[1] ?? uid?.[2] ?? "",
        name: author ? htmlDecode(author[1]).trim() : "",
        // Discuz draws the poster's own avatar in the floor's card.
        // Chiphell writes src before class; match either order without relying on it.
        avatar: /<img\b(?=[^>]*\bclass="[^"]*\buser_avatar\b[^"]*")[^>]*\bsrc="([^"]+)"/i.exec(block)?.[1] ?? "",
      },
      at: at ?? "",
      seq: seq ? Number(seq) : i + 1,
      body: unescapeNumericEntities(body),
    });
  }
  return replies;
}

/** The floors of Chiphell's touch template. Each one is a `<div class="plc" id="pidN">` (the first
 *  post) or `<div class="plcnotfirst" id="pidN">` (the rest); the words sit in a
 *  `<div class="[huifusize ]message">`, the poster in an `<a … home.php?mod=space&uid=N>`, the time
 *  in `<span class="dat">` or `<span class="atopsecg">` and the floor number in
 *  `<span style="font-size:12px;">2<sup>#</sup></span>`. */
function parseTouchFloors(html: string): Reply[] {
  const replies: Reply[] = [];
  const starts = [...html.matchAll(/<div\b[^>]*\bid="pid(\d+)"[^>]*>/gi)];
  for (let i = 0; i < starts.length; i++) {
    const from = starts[i].index ?? 0;
    const to = i + 1 < starts.length ? starts[i + 1].index ?? html.length : html.length;
    const block = html.slice(from, to);
    const body = touchFloorBody(block);
    if (!body) continue;
    const uid = /[?&](?:amp;)?uid=(\d+)/.exec(block);
    // The poster's name link; the avatar link above it holds an `<img>` instead of a name, so the
    // `[^<]+` run is what tells the two apart.
    const author = /<a\b[^>]*href="[^"]*[?&](?:amp;)?uid=\d+[^"]*"[^>]*>([^<]+)<\/a>/i.exec(block);
    const at =
      /<span\b[^>]*\bclass="(?:dat|atopsecg)"[^>]*>\s*([^<]+?)\s*<\/span>/i.exec(block)?.[1]?.trim() ??
      /发表于\s*([^<]{4,20})/.exec(block)?.[1]?.trim();
    const seq = /<span\b[^>]*style="font-size:12px;"[^>]*>\s*(\d+)\s*<sup>#<\/sup>/i.exec(block)?.[1];
    replies.push({
      id: starts[i][1],
      author: {
        id: uid?.[1] ?? "",
        name: author ? htmlDecode(author[1]).trim() : "",
        avatar: /<img\b[^>]*\bsrc="(\.{0,2}\/?data\/avatar\/[^"]+)"/i.exec(block)?.[1] ?? "",
      },
      at: at ?? "",
      seq: seq ? Number(seq) : i + 1,
      body: unescapeNumericEntities(body),
    });
  }
  return replies;
}

/** A touch floor's words, with the pictures that template files *outside* them.
 *
 *  `<div class="[huifusize ]message">words</div>` is followed by `<ul class="img_list">` — the
 *  attachments themselves, made as a list beside the text rather than in it. Read as the words
 *  alone, a floor that is one line plus five photos came out as one line and no pictures at all. */
function touchFloorBody(block: string): string {
  const start = /<div\b[^>]*\bclass="(?:huifusize\s+)?message"[^>]*>/i.exec(block);
  if (!start) return "";
  const from = (start.index ?? 0) + start[0].length;
  // The words may hold blocks of their own (a quote), so the close is the one matching the box.
  const close = closingDivEnd(block, from);
  if (close < 0) return "";
  const rest = block.slice(close);
  const pictures = /<ul\b[^>]*\bclass="[^"]*\bimg_list\b[^"]*"[^>]*>([\s\S]*?)<\/ul>/i.exec(rest)?.[1] ?? "";
  return block.slice(from, close - "</div>".length) + pictures;
}

