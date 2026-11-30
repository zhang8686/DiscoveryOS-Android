import { BackHandler } from "nsh/mobile";
import { cleanup, computed, createAnimatedValue, createMotion, effect, lifecycle, Overlay, reduceMotion, type ViewRef, type ListRef, List, Scroll, signal, Storage, Text, untracked, View, windowSize, type JSX } from "nsh";
import { Dialog } from "nsh/base";
import { hideThread, isHidden } from "./hiddenThreads";
import { onEscape } from "./escape";
import { ShortcutsHelp } from "./ShortcutsHelp";
import { shortcutRows, useCommand } from "./commands";
import { DEMO, clearReplyPageCache, loadBookmarks, loadChannels, loadMyReplies, loadMyThreads, loadPmUsers, loadPosts, loadReplyPage, searchMore, searchThreads, loadNotices} from "../discuz/forum";
import { avatarUrlForUid } from "../discuz/avatarUrl";
import { clearResolvedAvatars, userAvatar } from "../discuz/avatarCache";
import { loadNoticeCounts, markNoticesRead } from "../discuz/notifications";
import { currentUser } from "../discuz/client";
import { absoluteAvatar, cleanChannelTitle, mergePage, type Channel, type Post, type Reply, absolutize, fixDiscuzMarkup, fixImages, hostBase } from "../discuz/parse";
import { Thread } from "./Thread";
import { NewThread } from "./NewThread";
import { Conversation } from "./Conversation";
import { bodyPicturePx, clearWarmedAvatars, clearWarmedImages, warmAvatars, warmImages } from "./imageWarm";
import { clearAttachedPictures } from "./attachPictures";
import { LoadingBar } from "./LoadingBar";
import { channelIcon } from "./channelIcon";
import { SITES, SITE_ORDER, currentSite, onSiteChange, setCurrentSite, siteOfChannel, siteOfThread, type Site } from "../discuz/site";
import { RefreshIcon, SidebarIcon } from "./icons";
import { LineIcon, type IconName } from "./lineIcons";
import { hint } from "./Hint";
import { palette } from "./appearance";
import { loadLastPlace, saveLastPlace } from "./lastPlace";
import { Placeholder } from "./Placeholder";
import { ListSkeleton } from "./Skeleton";
import { PixelDino } from "./PixelArt";
import { displaySettings } from "./settings";
import { notify } from "./toast";
import { ThreadRow } from "./ThreadRow";
import { clearFavoriteIds, isFavorite, reconcileFavorites } from "./favorites";
import { historyEntries, isViewed, recordView } from "./history";
import { groupHistory } from "./historyGroups";
import { channelsCollapsed, channelsRailed, foldSwipeIntent, FULL_WIDTH, RAIL_BELOW, RAIL_WIDTH, toggleChannelsCollapsed } from "./channelRail";
import { titleBar } from "./platform";
import { animateSearchChange, SearchControl, TitleBar, titleBarShown, type SearchProps } from "./TitleBar";
import { lateralSlide, M3, settleBack } from "./pageSlide";
import { cardBackTarget, cardReturn } from "./cardReturn";
import { hasPicked, pickedChannels, savePicked } from "./channelPicker";
import { ChannelPickerSheet } from "./ChannelPickerSheet";

function avatarName(p: Post): string | undefined {
  return p.author ?? p.lastReplyBy;
}

const avatarSignals = new Map<string, ReturnType<typeof signal<string>>>();
// The same member name can exist on both boards with a different face; key by site as well.
const avatarKey = (name: string, site: Site) => site === "4d4y" ? name : `${site}:${name}`;
function avatarSignal(name: string, site: Site = currentSite()): ReturnType<typeof signal<string>> {
  const key = avatarKey(name, site);
  let s = avatarSignals.get(key);
  if (!s) {
    s = signal("");
    avatarSignals.set(key, s);
  }
  return s;
}
const avatarPending = new Set<string>();
const avatarQueue: string[] = [];
let avatarActive = 0;
const AVATAR_CONCURRENCY = 6;

function resolveAvatarByName(name: string | undefined, site: Site = currentSite()): void {
  if (!name) return;
  const key = avatarKey(name, site);
  if (avatarPending.has(key) || avatarSignal(name, site)() !== "") return;
  avatarPending.add(key);
  avatarQueue.push(key);
  pumpAvatars();
}
function pumpAvatars(): void {
  while (avatarActive < AVATAR_CONCURRENCY && avatarQueue.length > 0) {
    const key = avatarQueue.shift()!;
    avatarActive++;
    const [site, ...rest] = key.startsWith("chh:") ? ["chiphell" as Site, key.slice(4)] : ["4d4y" as Site, key];
    const name = rest.join("");
    userAvatar(name, site)
      .then((url) => {
        avatarSignal(name, site).set(url ?? "");
        // The lookup ends where the row begins: fetch the face itself now, so the row that draws
        // it finds the bytes in the cache instead of starting a second round trip.
        if (url) warmAvatars([url], 1);
      })
      .catch(() => avatarSignal(name, site).set(""))
      .finally(() => { avatarPending.delete(key); avatarActive--; pumpAvatars(); });
  }
}

// A Chiphell favorite's row names only the thread, not its author. The thread's first reply
// carries the face, and `loadReplyPage` is already warmed for the rows on screen, so this reuses
// that request instead of adding one. Bounded like the page warm-up: a list resolves a handful of
// faces, not every row, and a thread is asked at most once.
const threadAvatarSignals = new Map<string, ReturnType<typeof signal<string>>>();
const threadAvatarPending = new Set<string>();
const threadAvatarQueue: string[] = [];
let threadAvatarActive = 0;
const THREAD_AVATAR_CONCURRENCY = 2;
const THREAD_AVATAR_LIMIT = 8;
let threadAvatarBudget = THREAD_AVATAR_LIMIT;

function threadAvatarSignal(tid: string): ReturnType<typeof signal<string>> {
  let s = threadAvatarSignals.get(tid);
  if (!s) {
    s = signal("");
    threadAvatarSignals.set(tid, s);
  }
  return s;
}

function resolveThreadAvatar(tid: string): void {
  if (DEMO || !tid || threadAvatarBudget <= 0 || threadAvatarPending.has(tid) || threadAvatarSignal(tid)() !== "") return;
  threadAvatarBudget--;
  threadAvatarPending.add(tid);
  threadAvatarQueue.push(tid);
  pumpThreadAvatars();
}

function pumpThreadAvatars(): void {
  while (threadAvatarActive < THREAD_AVATAR_CONCURRENCY && threadAvatarQueue.length > 0) {
    const tid = threadAvatarQueue.shift()!;
    threadAvatarActive++;
    const site = siteOfThread(tid);
    loadReplyPage(tid, 1)
      .then((page) => {
        const author = page.replies[0]?.author;
        const url = author?.avatar
          ? absoluteAvatar(author.avatar, SITES[site].base)
          : avatarUrlForUid(author?.id, site);
        threadAvatarSignal(tid).set(url ?? "");
        if (url) warmAvatars([url], 1);
      })
      .catch(() => threadAvatarSignal(tid).set(""))
      .finally(() => { threadAvatarPending.delete(tid); threadAvatarActive--; pumpThreadAvatars(); });
  }
}

/** A row's avatar URL: a face the row itself carries, a thread's first post, by uid, or by name. */
function avatarFor(p: Post): string | undefined {
  const site = siteOfThread(p.id);
  if (p.avatar) return absoluteAvatar(p.avatar, SITES[site].base);
  const byThread = threadAvatarSignals.get(p.id)?.();
  if (byThread) return byThread;
  return avatarUrlForUid(p.uid, site) ?? avatarOfName(avatarName(p), site);
}

/** The picture resolved for `name` (a row without a uid), `undefined` until it arrives. */
function avatarOfName(name: string | undefined, site: Site = currentSite()): string | undefined {
  if (!name) return undefined;
  return avatarSignal(name, site)() || undefined;
}

/** A count in short form: 999 stays, 2389 reads as "2.4k". */
function compactCount(n: number): string {
  if (n < 1000) return String(n);
  const k = Math.floor(n / 100) / 10;
  return `${k}k`;
}

/** A row of the threads column: a section's title, or a thread. */
type ListRow = { kind: "header"; title: string } | { kind: "post"; post: Post };
type HistoryRow = ListRow;

// Forum rows carry a uid, so their picture URL is built without a request. Only name-only rows
// (favorites, notices, search) need a profile lookup. Warm the first screen eagerly, then resolve
// the rest as rows come into view: a 300-row list used to queue 300 profile requests on open,
// all competing with the first page's HTML and pictures for the connection.
const AVATAR_EAGER_ROWS = 20;
function warmAvatarNames(ps: Post[]): void {
  untracked(() => {
    const faces: string[] = [];
    for (const p of ps) {
      // A row with a face or a uid needs no lookup — its picture address is already known, so it
      // is fetched now (a screenful at most), before the row that draws it exists.
      const site = siteOfThread(p.id);
      if (p.avatar) {
        faces.push(absoluteAvatar(p.avatar, SITES[site].base));
        continue;
      }
      const byUid = avatarUrlForUid(p.uid, site);
      if (byUid) faces.push(byUid);
      else {
        const name = avatarName(p);
        if (name) resolveAvatarByName(name, site);
        else resolveThreadAvatar(p.id);
      }
    }
    warmAvatars(faces, AVATAR_EAGER_ROWS);
  });
}
function onRowsViewable(info: { viewableItems: { item: ListRow }[] }): void {
  untracked(() => {
    const faces: string[] = [];
    for (const v of info.viewableItems) {
      if (v.item.kind !== "post") continue;
      const post = v.item.post;
      const site = siteOfThread(post.id);
      if (post.avatar) {
        faces.push(absoluteAvatar(post.avatar, SITES[site].base));
      } else {
        const byUid = avatarUrlForUid(post.uid, site);
        if (byUid) faces.push(byUid);
        else {
          const name = avatarName(post);
          if (name) resolveAvatarByName(name, site);
          else resolveThreadAvatar(post.id);
        }
      }
      // The row is on screen, so it is a tap away: fetching its first reply page now is what makes
      // the tap open at once instead of waiting on the network (see `warmThreadPage`).
      warmThreadPage(v.item.post.id);
    }
    warmAvatars(faces, 8);
  });
}

// Opening a thread waits on its first reply page. That page is fetched ahead for the rows on
// screen — one at a time, a moment after the list has painted — so the open is served from
// `loadReplyPage`'s cache. Bounded per list (a browse warms a handful of pages, not the column),
// and `loadReplyPage` itself answers from its cache without a request when it already has one.
const WARM_LIMIT = 6;
let warmBudget = WARM_LIMIT;
let warmReadyAt = 0;
let warmRunning = false;
const warmQueue: string[] = [];
const warmQueued = new Set<string>();

/** A fresh list starts a fresh warm-up, held back a moment so the first screen paints first. */
function resetThreadWarm(): void {
  warmBudget = WARM_LIMIT;
  warmReadyAt = Date.now() + 700;
  warmRunning = false;
  warmQueue.length = 0;
  warmQueued.clear();
  // A new list may open with a new set of threads whose rows name no author.
  threadAvatarBudget = THREAD_AVATAR_LIMIT;
  threadAvatarQueue.length = 0;
}

function warmThreadPage(tid: string): void {
  if (DEMO || !tid || warmBudget <= 0 || warmQueued.has(tid)) return;
  warmQueued.add(tid);
  warmQueue.push(tid);
  pumpThreadWarm();
}

function pumpThreadWarm(): void {
  if (warmRunning) return;
  const tid = warmQueue.shift();
  if (!tid) return;
  const wait = warmReadyAt - Date.now();
  if (wait > 0) {
    warmQueue.unshift(tid);
    setTimeout(pumpThreadWarm, wait);
    return;
  }
  warmRunning = true;
  warmBudget--;
  void loadReplyPage(tid, 1)
    .then((page) => warmPagePictures(page.replies))
    .catch(() => undefined)
    .finally(() => {
      warmRunning = false;
      // Spaced out: a warm-up must never become the reason the next picture is slow.
      setTimeout(pumpThreadWarm, 180);
    });
}

/** The first pictures a pre-fetched page draws, loaded now: the tap that opens this thread then
 *  finds both its words and its pictures in memory instead of waiting on the first round trips.
 *  Only the first few — a page's later pictures are warmed when the page is actually shown. */
function warmPagePictures(replies: Reply[]): void {
  const px = bodyPicturePx();
  const urls: string[] = [];
  for (const r of replies) {
    for (const m of absolutize(fixDiscuzMarkup(fixImages(r.body, px)), hostBase()).matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)) {
      if (m[1]) urls.push(m[1]);
      if (urls.length >= 8) break;
    }
    if (urls.length >= 8) break;
  }
  warmImages(urls, 8);
}

/** The thread a row shows. A title row has none: it is never drawn as a thread, so the empty
 * thread here only keeps the types whole. */
const postOf = (r: ListRow): Post => (r.kind === "post" ? r.post : { id: "", title: "" });
const titleOf = (r: ListRow): string => (r.kind === "header" ? r.title : "");

/** A failed load: what to say, and what Retry does. */
interface Failed {
  message: string;
  retry: () => void;
}

// The first page of each list as it last loaded, keyed by list. Opening a list again
// shows it at once while its refresh runs. Cleared on sign-out: an account sees more.
// The newest lists are also kept in storage, so a launch shows the board read last time before
// the network answers; the refresh then replaces them (stale-while-revalidate).
type CachedList = { items: Post[]; more: boolean; at: number };
const listCache = new Map<string, CachedList>();
const LIST_CACHE_STORE = "visual:list-cache";
const LIST_CACHE_KEEP = 6;
const LIST_CACHE_MEMORY = 12;
const LIST_CACHE_TTL = 24 * 60 * 60 * 1000;
Storage.getItem(LIST_CACHE_STORE).then((saved) => {
  if (!saved) return;
  try {
    const parsed = JSON.parse(saved) as Record<string, CachedList>;
    const now = Date.now();
    for (const [key, entry] of Object.entries(parsed)) {
      if (entry && Array.isArray(entry.items) && now - (entry.at ?? 0) < LIST_CACHE_TTL) listCache.set(key, entry);
    }
  } catch { /* a stale store is dropped */ }
}).catch(() => undefined);

let listCacheSaveTimer: ReturnType<typeof setTimeout> | null = null;
function saveListCache(): void {
  if (listCacheSaveTimer) clearTimeout(listCacheSaveTimer);
  listCacheSaveTimer = setTimeout(() => {
    const newest = [...listCache.entries()].sort((a, b) => (b[1].at ?? 0) - (a[1].at ?? 0)).slice(0, LIST_CACHE_KEEP);
    const out: Record<string, CachedList> = {};
    for (const [key, entry] of newest) out[key] = entry;
    Storage.setItem(LIST_CACHE_STORE, JSON.stringify(out)).catch(() => undefined);
  }, 600);
}

// The channel list changes rarely: drawing the last one at launch makes the boards pane instant
// while the new list loads.
const CHANNELS_STORE = "visual:channels";
const cachedChannels = signal<Channel[] | null>(null);
Storage.getItem(CHANNELS_STORE).then((saved) => {
  if (!saved) return;
  try {
    const parsed = JSON.parse(saved) as Channel[];
    if (Array.isArray(parsed) && parsed.length > 0) cachedChannels.set(parsed);
  } catch { /* a stale store is dropped */ }
}).catch(() => undefined);

const FAVORITES_KEY = "favorites";
const MY_THREADS_KEY = "my-threads";
const MY_REPLIES_KEY = "my-replies";
const MESSAGES_KEY = "messages";
const NOTICES_KEY = "notices";
let personalSiteWired = false;
// The forum the personal list on screen belongs to. A personal list is opened either from the
// account card (which names its site) or from the column, and it keeps that site until it is
// replaced: the app's "current site" is shared with background loads (a notices poll used to
// leave it on 4d4y), so reading it at fetch time showed the other board's rows.
const listSite = signal<Site>("4d4y");
// 4d4y keeps the historic keys so cached lists survive the upgrade; CHH gets its own buckets.
const personalKey = (base: string, site: Site) => site === "4d4y" ? base : `${site}:${base}`;
const favoritesKey = () => personalKey(FAVORITES_KEY, listSite());
const myThreadsKey = () => personalKey(MY_THREADS_KEY, listSite());
const myRepliesKey = () => personalKey(MY_REPLIES_KEY, listSite());
const messagesKey = () => personalKey(MESSAGES_KEY, listSite());
const noticesKey = () => personalKey(NOTICES_KEY, listSite());
const loadFavorites = (page: number) => loadBookmarks(page, listSite());
const loadThreads = (page: number) => loadMyThreads(page, listSite());
const loadOwnReplies = (page: number) => loadMyReplies(page, listSite());
/** A board's list order: by its threads' start time, or by their last reply (the default). */
type SortOrder = "dateline" | "lastpost";

// Each board keeps its own order, remembered between runs: one board read by post time stays so
// while another stays on last-reply order. A board with no setting uses last-reply order.
const sortOrders = signal<Record<string, SortOrder>>({});
Storage.getItem("visual:sort-orders").then((saved) => {
  if (!saved) return;
  try {
    const parsed = JSON.parse(saved) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const orders: Record<string, SortOrder> = {};
      for (const [fid, order] of Object.entries(parsed as Record<string, unknown>)) {
        if (order === "dateline" || order === "lastpost") orders[fid] = order;
      }
      sortOrders.set(orders);
    }
  } catch { /* a stale value simply falls back to last-reply order */ }
}).catch(() => undefined);

const sortFor = (fid?: string | null): SortOrder =>
  fid && sortOrders()[fid] === "dateline" ? "dateline" : "lastpost";

/** Remembers a board's order. */
function setSortFor(fid: string, order: SortOrder) {
  sortOrders.set({ ...sortOrders(), [fid]: order });
  Storage.setItem("visual:sort-orders", JSON.stringify(sortOrders())).catch(() => undefined);
}

const forumKey = (fid: string) => `forum:${fid}:${sortFor(fid)}`;

/** Persisted view option: sort by thread start or last reply. */
let DEMO_PREVIEW_OPENED = false;
// Whether the last render used the 3-2-1 panes: a portrait window, or a phone's (its narrow side
// under 600 pt, whichever way it is held). Event handlers use this: `windowSize()` inside a
// callback can report the platform's default size instead of the window's.
let panesNow = false;

// Where the threads list was left (the row at the viewport's start and how far into it), so the
// pane opened over a thread shows the list exactly where it was. Kept per list title.
let listViewport: { key: string; y: number } | null = null;
// When a pane was last shown: a swipe still travelling from the pane below must not step it again.
let paneOpenedAt = 0;
let listPrefetchAt = 0;
// How far the list is from its end, as of the last scroll event: read when scrolling stops.
let listRest = Number.POSITIVE_INFINITY;
// Ask for the next page while ~25 rows are still below the viewport (a 64 pt row plus its 3 pt
// gap). This is the mobile app's scheme: the request is made at onScrollEnd (finger stopped) or
// onLoadMore (end reached), never mid-scroll, so a merge cannot re-lay out the rows under the
// reader's finger. ONE shared lock covers both triggers, so the same page is never fetched
// twice — a duplicate page merges to zero new rows and makes the list claim "没有更多帖子了".
const PREFETCH_AHEAD_PT = 25 * 67;
// The list counts as moving for this long after its last scroll event. A page that arrives inside
// that window waits for the list to rest (heldRows): inserting it mid-fling rebuilds the rows and
// the restore that follows fights the gesture — the "pause" one feels while scrolling.
const SCROLL_IDLE_MS = 200;
// The popover's list node (portrait), kept so reopening the pane can restore the reader's place.
let paneThreadsList: ListRef | undefined;
// The list in the column (landscape row / full-screen pane). Both nodes are kept because the
// two never tell us which one is on screen; restoring an offset on a hidden node is harmless.
let columnThreadsList: ListRef | undefined;
// ROOT CAUSE, measured on the device: nsh's virtualized List rebuilds its rows whenever
// `each` is handed a new array, and a rebuild starts from offset ~0 — not just when a page is
// appended, but on any rows rebuild (a hidden/viewed change rebuilds listRows too). Measured:
// 1008 -> 2, 2909 -> 7.7, 4885 -> 10.7, the last one 26 s after the page arrived.
// Restoring on the NEXT scroll event was one frame too late: that frame had already painted
// the first page, which is the "it jumps to page 1, then comes back" flash. So the offset is
// written back in the SAME turn as `posts.set()` (the native rebuild runs after the JS turn,
// so its very first layout is already at the right place) and re-asserted for a few frames in
// case the native list settles later. holdReadingPosition() does both.
let lastReadingY = 0;
// A new list legitimately starts at its top: no restore while it opens or refreshes.
let guardCooldownUntil = 0;
// A restore is in flight: the bogus 0 the rebuild reports must not become the reading position.
let restoringOffset = false;
// Where a merge is holding the list, and until when. The reader may keep scrolling while a
// merge settles, so the hold follows them instead of pinning the old offset.
let holdY = 0;
let holdUntil = 0;
// When a page was last merged: the pull-to-refresh guard ignores the settle right after it.
let appendedAt = 0;
// When the list last moved. A page that arrives while this is recent is held back: handing the
// list a new array mid-scroll rebuilds its rows and resets the offset, and the restore that
// repairs it lands in the middle of a fling — that repair is the hitch one feels. Rows are only
// changed once the list is still, where the rebuild is invisible.
let lastScrollAt = 0;
let heldRows: { key: string; items: Post[]; more: boolean; page: number } | null = null;

/** Portrait only: the two list columns stay out of the row and come back as panes. Landscape
 * keeps the three columns in the row. */
const wantsPanes = () => windowSize().height > windowSize().width;
const searchKey = (term: string) => `search:${term}`;
/** Each search's address for its next page, until it runs out: the site keeps a result set under
 *  a `searchid` that only the pager links carry, so the href is kept as it came. */
const searchNextPage = new Map<string, string>();
/** How many searches' next-page addresses are kept. A search that runs out is removed at once; the
 *  rest are dropped oldest-first past this, so a session of many searches does not keep every
 *  result set's address for the app's life. */
const SEARCH_NEXT_KEEP = 8;
function rememberSearchNext(key: string, href: string | null | undefined): void {
  if (!href) {
    searchNextPage.delete(key);
    return;
  }
  // Re-insert so the search in use is the newest: eviction takes from the front.
  searchNextPage.delete(key);
  searchNextPage.set(key, href);
  while (searchNextPage.size > SEARCH_NEXT_KEEP) {
    const oldest = searchNextPage.keys().next();
    if (oldest.done) break;
    searchNextPage.delete(oldest.value);
  }
}

/** One channel in the list: its icon and title with its new-post count, or in the rail its
 * icon with the count as a badge. Hovering and being selected fade a tint in and out. */
function ChannelRow(props: {
  channel: Channel;
  selected: () => boolean;
  railed: () => boolean;
  onPress: () => void;
}) {
  // Touch devices have no hover and no entrance transition: a row owns no animated values —
  // selection is a plain static style, which kept the long sidebar from visibly janking.
  const c = props.channel;
  const pillWidth = Math.min(22, Math.ceil(compactCount(c.newPosts).length * 5.2) + 4);
  return (
    <View
      onPress={props.onPress}
      accessibilityLabel={c.title}
      style={{
        minHeight: 36, justifyContent: "center",
        paddingVertical: 4, paddingHorizontal: 8, borderRadius: 6,
        alignItems: props.railed() ? "center" : undefined,
        backgroundColor: props.selected() ? palette().selected : "transparent",
      }}
    >
      {props.railed() ? (
        <View>
          <View><LineIcon name={channelIcon(c.title)} size={17} /></View>
          {c.newPosts > 0 ? (
            <View style={{ position: "absolute", top: -4, left: 6, width: pillWidth, height: 13,
                           borderRadius: 6.5, overflow: "hidden", backgroundColor: palette().surface }}>
              <Text style={{ numberOfLines: 1, fontSize: 9, color: palette().muted, paddingLeft: 2, lineHeight: 13 }}>
                {compactCount(c.newPosts)}
              </Text>
            </View>
          ) : null}
        </View>
      ) : (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View style={{ width: 20, alignItems: "center" }}>
            <LineIcon name={channelIcon(c.title)} size={17} />
          </View>
          <Text style={{ fontSize: displaySettings().board, color: palette().text, flex: 1, numberOfLines: 1 }}>{cleanChannelTitle(c.title) || `板块 ${c.id}`}</Text>
          {c.newPosts > 0 ? <Text style={{ fontSize: 12, color: palette().muted }}>{compactCount(c.newPosts)}</Text> : null}
        </View>
      )}
    </View>
  );
}

// `user` is the signed-in name, or null. The forum lists channels and threads for
// everyone; signing in or out reloads the channel list, since an account sees more.
export function Forum(props: {
  footer?: (compact: boolean) => JSX.Element;
  user: () => string | null;
  /** Whether a given forum has a signed-in account. The column shows only the forums the reader
   *  is signed in to; the shell owns the per-site identities. */
  signedInForSite: (site: Site) => boolean;
  /** Opens the sign-in flow, optionally on a named site's account. */
  onSignInNeeded?: (site?: Site) => void;
  /** The forum hands its 提醒 / 短消息 / 收藏 / 我的主题 / 我的回复 openers up, so the account
   *  card can call them directly: those five lists belong to this column, not to the card. */
  onActions?: (api: {
    openNotices: (site: Site) => void;
    openMessages: (site: Site) => void;
    openFavorites: (site: Site) => void;
    openMine: (site: Site) => void;
    openReplies: (site: Site) => void;
  }) => void;
  /** The forum under the board being read, or null off a board (a personal list, a search, the
   *  empty state). The shell's 用户 button wears that board's face while a board is open. */
  onBoardSite?: (site: Site | null) => void;
  /** Opens the account card again: a personal list opened from that card steps back to it, on the
   *  same forum the card was opened for. */
  onReturnToCard?: (site?: Site) => void;
  /** Where the forum reports its unread notice count, for the avatar's red dot. */
  noticesUnread?: { set(value: number): void };
  /** The same for private messages, so the account card's 短消息 button carries a dot too. */
  messagesUnread?: { set(value: number): void };
}) {
  const channels = signal<Channel[] | null>(cachedChannels());
  // The cached list may finish loading after this component is built.
  effect(() => {
    const cached = cachedChannels();
    if (cached && !channels()) channels.set(cached);
  });
  const channel = signal<Channel | null>(null);
  // The open board's own order; a personal list has none (it keeps the forum's default).
  const sortOrder = () => sortFor(channel()?.id);
  const favorites = signal(false);
  // The signed-in user's own threads, shown like favorites: their own column-1 entry.
  const mine = signal(false);
  // The threads the user replied to: a third list in the same section.
  const replies = signal(false);
  // Private messages: a list of correspondents, and the one whose messages are open.
  const messages = signal(false);
  // The threads opened on this device, newest first and in sections by when they were opened.
  // Its rows are a snapshot taken when the list opens, so a thread opened from it keeps its place.
  const history = signal(false);
  const historyRows = signal<HistoryRow[]>([]);
  const peer = signal<Post | null>(null);
  // Writing a new thread in the channel open in the threads column; the thread column shows the form.
  const composing = signal(false);
  const thread = signal<Post | null>(null);
  // Threads opened from a 4d4y link in the open thread, the last one shown in its column; Back pops one.
  // The threads column and its selection stay as they were.
  // Threads opened from a link in the open thread, the last one shown. `focus` is the floor a link opened.
  const detour = signal<(Post & { focus?: string })[]>([]);
  const posts = signal<Post[]>([]);
  const page = signal(1);
  const more = signal(false);

  // Title search: the term whose results the threads column shows (null while browsing a
  // channel or favorites), whether the search field is open, and what it holds.
  const searchTerm = signal<string | null>(null);
  const searchOpen = signal(false);
  const searchDraft = signal("");
  // Counts up to move the focus into the search field (the `/` shortcut).
  const searchFocusTick = signal(0);
  // The shortcut list (`?`), open over the window. Its keys work with or without a thread open.
  const shortcutsOpen = signal(false);
  // The list shows every board the user keeps; which ones those are is set in the board
  // picker. Sort and pinned controls are used rarely: one small chip folds them away.
  const filtersOpen = signal(false);
  Storage.getItem("visual:filters-open").then((v) => {
    if (v === "0" || v === "1") filtersOpen.set(v === "1");
  }).catch(() => undefined);
  function toggleFilters() {
    const next = !filtersOpen();
    filtersOpen.set(next);
    Storage.setItem("visual:filters-open", next ? "1" : "0").catch(() => undefined);
  }
  const pinned = signal<string | null>(null);

  // Unread badges for the personal section: private messages (短消息) and
  // notice.php's post/user notices (提醒). Read from the forum's header while
  // signed in; 0 hides the badge. Polled, not pushed: the forum has no push channel.
  const pmUnread = signal(0);
  const noticeUnread = signal(0);
  // 提醒 has no row of its own in the column any more; its count goes up to the app, which puts
  // a red dot on the account avatar.
  effect(() => { props.noticesUnread?.set(noticeUnread()); });
  effect(() => { props.messagesUnread?.set(pmUnread()); });
  // 提醒 and 短消息 are two different pages (notice.php / pm.php). They share the
  // list column and its cache, but never its view state: `messages()` means the
  // conversation list, `noticesOpen()` means notice.php. Keeping them separate is
  // what stops a press on 提醒 from also selecting 短消息, and what lets a notice
  // row open its thread instead of being mistaken for a correspondent.
  const noticesOpen = signal(false);
  // A notice's "查看" link names a floor; open that post at the floor, as the
  // web page does. Cleared whenever another thread takes the column.
  const noticeFocusPid = signal<string | null>(null);
  // Coming back to the app is exactly when a notice may have been read elsewhere (the forum in a
  // browser): ask now instead of waiting for the 90 s tick, so the dot is never stale on return.
  let wasActive = lifecycle() === "active";
  effect(() => {
    const active = lifecycle() === "active";
    const returned = active && !wasActive;
    wasActive = active;
    if (returned && props.user()) void refreshNotify();
  });

  async function refreshNotify() {
    if (!props.user()) {
      pmUnread.set(0);
      noticeUnread.set(0);
      return;
    }
    const counts = await loadNoticeCounts(currentSite());
    if (!counts) return; // keep whatever we had: no badge flashing to zero
    if (counts.pm >= 0) pmUnread.set(counts.pm);
    if (counts.notice >= 0) noticeUnread.set(counts.notice);
  }

  // The forum whose board-management card is open (null = closed). The card lists that forum's
  // boards for picking; it is only reachable from a signed-in forum's heading.
  const pickerSite = signal<Site | null>(null);
  // The thread a long press asked to hide; the confirm dialog shows while this is set.
  const pendingHide = signal<Post | null>(null);
  // The board column lists the forum's own boards in their published order. Which of them
  // appear is decided by the board picker, not by hiding or dragging rows in the column.
  const listed = (): Channel[] => channels() ?? [];
  // The Android back key: close the most recent overlay first, then step out
  // of the open thread, and only then let the system exit the app.
  try {
    BackHandler.on("press", () => {
      if (searchTerm() !== null || searchOpen()) { closeSearch(); return true; }
      // Portrait's ladder steps back one rung: list → boards → away.
      if (portraitPane() !== null) { paneBack(); return true; }
      if (detour().length > 0) { backFromLink(); return true; }
      if (thread() || peer()) {
        // Portrait: Back opens the list pane over the body (3 → 2) instead of closing the thread.
        if (panesNow) { portraitPane.set("list"); return true; }
        thread.set(null); peer.set(null); return true;
      }
      return false;
    });
  } catch { /* desktop preview has no back key */ }

  // The place saved by the last run, read once; it is applied once, after the
  // channel list first loads, and only if the user has not picked a place since.
  const savedPlace = loadLastPlace();

  // A landscape cold start draws the last board's cached first page before the channel list
  // arrives, saving a round-trip. Portrait opens on the boards, so it waits for the list.
  let shownFromCache = false;
  savedPlace.then((place) => {
    if (shownFromCache || wantsPanes()) return;
    const saved = place?.channel;
    if (!saved || channel() || favorites() || mine() || replies() || messages() || noticesOpen() || history()) return;
    const cached = listCache.get(forumKey(saved.id));
    if (!cached) return;
    shownFromCache = true;
    channel.set(saved);
    posts.set(cached.items);
    more.set(cached.more);
    page.set(1);
    listLoading.set(false);
  }).catch(() => undefined);
  let placeRestored = false;

  // The channel column: a rail of icons when folded or when the window is narrow.
  const railed = () => channelsRailed(windowSize().width, channelsCollapsed());
  const wide = () => windowSize().width >= RAIL_BELOW;
  // The columns on the home screen fold by a swipe: right opens the folded one, left folds it
  // back. The gesture never drags them (a fold is a step, not a slide), so it drives a value
  // nothing draws.
  const foldPan = createAnimatedValue(0);
  /** Applies a horizontal swipe over the columns: opens the folded column, or folds the open one. */
  function applyFoldSwipe(dx: number, vx: number): void {
    const intent = foldSwipeIntent(dx, vx);
    if (intent === "open" && channelsCollapsed()) toggleChannelsCollapsed();
    else if (intent === "fold" && !channelsCollapsed()) toggleChannelsCollapsed();
  }
  // Portrait (height > width): the post-list column collapses to a rail while a thread is open,
  // mirroring how the board column folds on a narrow window. The detail then owns the width.
  panesNow = wantsPanes();
  const threadListPopoverOpen = signal(false);
  const threadListAnchor = signal<ViewRef | null>(null);

  // Portrait gives the body the whole width, and navigates as a 3-2-1 ladder over it: the thread
  // (3), its list (2), the boards (1). A right swipe or Back opens the list over the body, again
  // opens the boards, again puts the panes away. Picking a board goes forward to its list; picking
  // a thread goes back to the body. A launch starts on the boards, as the tablet's first screen.
  const portraitPane = signal<"list" | "boards" | null>(null);
  // The pane follows a right swipe back up the ladder. Entry, exit and the gesture share ONE
  // value, the way the phone build does: the pane is moved only by `panePan`, and the dim only by
  // `paneFade`. Two channels (a motion's translateX plus a drag value) can leave a stale offset
  // behind when a pane is reused, which is what used to blank the screen after a swipe back.
  const panePan = createAnimatedValue(0);
  const paneFade = createAnimatedValue(1);
  // The pane is a forward navigation over the body: M3 enter = standard decelerate 250 ms,
  // exit = standard accelerate 200 ms (the tokens in pageSlide.ts).
  const PANE_IN_MS = M3.duration.enter;
  const PANE_OUT_MS = M3.duration.exit;
  // What is drawn follows `portraitPane` a step behind, so an exit can play before the pane is
  // taken away. `portraitPane` is what the app means; `paneShown` is what is on screen.
  const paneShown = signal<"list" | "boards" | null>(null);
  let paneExitRight = false;
  let paneSkipExit = false;
  // The pane at rest: on screen, opaque, undragged. Every animation path ends here — success or
  // failure — because a pane left off-screen or half-faded still spans the window and swallows
  // every touch and swipe over the body.
  const restPane = () => { panePan.set(0); paneFade.set(1); };
  /** Takes the ladder away at once: the body has covered it. */
  function closePaneAtOnce(): void {
    if (portraitPane() === null && paneShown() === null) {
      paneSkipExit = false;
      panePan.set(0);
      paneFade.set(1);
      return;
    }
    paneSkipExit = true;
    portraitPane.set(null);
  }
  effect(() => {
    const target = portraitPane();
    untracked(() => {
      if (target !== null) {
        if (paneShown() === target) return;
        const previous = paneShown();
        const w = windowSize().width;
        paneShown.set(target);
        // list ↔ boards swap their contents in place: there is no second screen to push, so no
        // slide. A pane opening over the body enters from the left, the way a right swipe backs out.
        if (previous !== null) return;
        paneFade.set(0.45);
        if (reduceMotion()) { panePan.set(0); paneFade.set(1); return; }
        panePan.set(-w);
        void panePan.timing(0, { duration: PANE_IN_MS, easing: M3.easing.standardDecelerate })
          .catch(restPane);
        void paneFade.timing(1, { duration: PANE_IN_MS, easing: M3.easing.standardDecelerate })
          .catch(restPane);
        return;
      }
      if (paneShown() === null) return;
      if (paneSkipExit) {
        paneSkipExit = false;
        paneShown.set(null);
        panePan.set(0);
        paneFade.set(1);
        return;
      }
      // Closing: out the way the finger was going (right for a swipe/back, left otherwise), then
      // unmount only once it is off screen.
      const out = paneExitRight ? windowSize().width : -windowSize().width;
      paneExitRight = false;
      if (reduceMotion()) {
        paneShown.set(null);
        panePan.set(0);
        paneFade.set(1);
        return;
      }
      void paneFade.timing(0, { duration: PANE_OUT_MS, easing: M3.easing.standardAccelerate }).catch(() => undefined);
      void panePan.timing(out, { duration: PANE_OUT_MS, easing: M3.easing.standardAccelerate }).then(() => {
        if (portraitPane() === null) {
          paneShown.set(null);
          restPane();
        } else if (portraitPane() === paneShown()) {
          // The dismissal was overtaken: something re-opened this very pane while the exit was
          // in flight. It must come back to rest, not be left faded and off-screen.
          restPane();
        }
      }).catch(() => {
        // A failed exit must not leave the pane half-out either: settle it the way a finished
        // one is — gone if nothing wants it, at rest if it was claimed back meanwhile.
        if (portraitPane() === null) paneShown.set(null);
        restPane();
      });
    });
  });
  effect(() => {
    if (!wantsPanes()) { portraitPane.set(null); return; }
    // Never the bare placeholder full screen: with no thread open, the board column shows.
    // A peer (a private-message conversation) is content too: the pane was just dismissed for
    // it, and claiming the screen back here would race the pane's exit animation — the pane
    // would end up neither dismissed nor on screen, invisibly eating every gesture (this is the
    // swipe-back-in-a-conversation bug). The body is never bare while a conversation is open.
    // A peer (a private-message conversation) and the composer are content too: the pane was
    // just dismissed for them, and claiming the screen back here would race the pane's exit
    // animation — the pane would end up neither dismissed nor on screen, invisibly eating every
    // gesture (this is the swipe-back-in-a-conversation bug, and it made the composer's keyboard
    // look like it never came up). The body is never bare while either is open.
    if (!thread() && !peer() && !composing() && portraitPane() === null) {
      portraitPane.set("boards");
      // The board column is what a launch shows: its unread counts are refreshed at once, with
      // the cached numbers on screen while the fresh ones arrive.
      untracked(() => reloadChannels(true));
    }
  });

  /** Steps back one rung of the portrait ladder. */
  function paneBack() {
    // A 4d4y list opened from the account card steps back to that card — the level it was opened
    // from. A Chiphell list instead stops on the home screen: re-opening CHH's card raced the
    // board-column rebuild its own list triggers and showed the other forum's account (串台),
    // so it deliberately opens no card. Both step the pane back to the boards first.
    const fromCard = cardReturn();
    if (fromCard) cardReturn.set(null);
    const backTo = cardBackTarget(fromCard);
    // CHH source only: drop the personal-list flags as we leave, so no later site change can
    // re-open the list on the other forum. The site-change listener below keys off exactly
    // these flags; leaving them set is what let a CHH list's back-refresh re-open it on 4d4y
    // and then on CHH again. 4d4y keeps its flags and its whole return path untouched.
    if (fromCard === "chiphell") {
      favorites.set(false);
      mine.set(false);
      replies.set(false);
      messages.set(false);
      noticesOpen.set(false);
      history.set(false);
    }
    const pane = portraitPane();
    if (pane === "list") {
      paneOpenedAt = Date.now();
      portraitPane.set("boards");
      // The board column refreshes its unread counts when it comes back.
      void reloadChannels(true);
    } else {
      // A tap/back-key exit leaves to the left; a successful right swipe overrides this to the
      // right so the pane keeps going the way the finger moved.
      paneExitRight = false;
      portraitPane.set(null);
    }
    if (backTo) setTimeout(() => props.onReturnToCard?.(backTo), 80);
  }
  /** Shows a pane over the body; only portrait has panes. */
  function showPane(pane: "list" | "boards") {
    // Read live rather than through the render-time `panesNow` snapshot: a swipe that arrives
    // between a window change and its render would otherwise be dropped silently (a tablet
    // turned to portrait, its body open, swiping back with nothing happening).
    if (!wantsPanes()) return;
    paneOpenedAt = Date.now();
    portraitPane.set(pane);
    // Coming back to the board column refreshes its unread counts at once.
    if (pane === "boards") void reloadChannels(true);
  }

  // Saves the channel and thread now open (favorites save no channel).
  function savePlace() {
    saveLastPlace({ channel: favorites() || mine() || replies() || messages() || noticesOpen() || history() ? null : channel(), thread: thread() });
  }

  function restorePlace(_list: Channel[]) {
    if (placeRestored) return;
    placeRestored = true;
    // A cold start opens on the board column and the empty-state mark, never on the board read
    // last time; History is how a reader goes back to something they had. Nothing is opened here
    // by design: the first screen is the column itself.
    return;
  }

  let loadingMore = false;
  const loadingMoreShown = signal(false);
  // A page after the first that fails is retried by the next scroll to the end. Only after
  // MORE_FAILURES in a row does the list's end show the failure with a Retry button.
  const MORE_FAILURES = 3;
  let moreFailures = 0;
  const moreError = signal<Failed | null>(null);
  // The first page of a channel or of favorites is loading and nothing is cached for it:
  // the column shows placeholder rows in place of the list. `listRequest` drops answers
  // that were overtaken by a later pick.
  const listLoading = signal(false);
  // Set when page 1 is still absent after a few seconds. The skeleton stays up (with its rows
  // reserved) and a plain hint tells the reader the connection is slow rather than broken;
  // it never replaces the data-driven retry, which still fires on a real failure.
  const slowList = signal(false);
  let slowListTimer: ReturnType<typeof setTimeout> | null = null;
  function markSlowList(on: boolean) {
    if (slowListTimer) { clearTimeout(slowListTimer); slowListTimer = null; }
    if (on) slowListTimer = setTimeout(() => slowList.set(true), 4000);
    else slowList.set(false);
  }
  // True while page 1 of the open list is fetched, cached or not: the refresh icon spins.
  const refreshing = signal(false);
  // The list's own pull spinner: only a real pull gesture shows it. Page 1 also loads when a
  // board opens or the header button is pressed — the header icon spins for that, the list
  // must not drop a spinner over the first row.
  const pullRefreshing = signal(false);
  let listRequest = 0;
  // Identifies the page-N request that currently owns `loadingMore`. A page-1 refresh can
  // overtake a page-N fetch (it bumps `listRequest`), but only the owner releases the lock.
  let pagingToken = 0;

  // Loads page `n` of a list (a channel's threads or the favorites) and merges it in;
  // page 1 replaces the list and is cached under `key`.
  function fetchList(load: (n: number) => Promise<Post[]>, n: number, key: string, token = 0) {
    const request = n === 1 ? ++listRequest : listRequest;
    if (n === 1) refreshing.set(true);
    load(n)
      .then((list) => {
        if (request !== listRequest) return;
        moreFailures = 0;
        moreError.set(null);
        // The phone app's clean merge: page 1 replaces the rows, a later page appends them.
        const merged = n === 1 ? { items: list, more: list.length > 0 } : mergePage(posts(), list);
        if (n === 1) {
          // A search whose page printed no pager is complete: its rows must not invite a second.
          more.set(merged.more && (!key.startsWith("search:") || searchNextPage.has(key)));
          // A new list legitimately starts at its top: do not defend the old reading position.
          lastReadingY = 0;
          holdY = 0;
          heldRows = null;
          guardCooldownUntil = Date.now() + 1200;
          posts.set(merged.items);
        } else if (Date.now() - lastScrollAt < SCROLL_IDLE_MS) {
          // The finger is still moving: keep the rows aside and insert them when it stops.
          const heldKey = headerTitle();
          heldRows = { key: heldKey, items: merged.items, more: merged.more, page: n };
          // onScrollEnd is the normal hand-over point. A gesture that ends without it (a list
          // that lost focus, a scroll stopped by a tap) must not strand this page: retry once
          // the list has been still for a while — the check is what makes the retry safe.
          setTimeout(() => {
            if (!heldRows || heldRows.key !== heldKey) return;
            if (Date.now() - lastScrollAt >= SCROLL_IDLE_MS) flushHeldRows();
          }, SCROLL_IDLE_MS + 300);
        } else {
          applyRows(merged.items, merged.more);
        }
        if (n === 1) {
          listCache.set(key, { items: merged.items, more: merged.more, at: Date.now() });
          if (listCache.size > LIST_CACHE_MEMORY) {
            const oldest = [...listCache.entries()].sort((a, b) => (a[1].at ?? 0) - (b[1].at ?? 0))[0];
            if (oldest) listCache.delete(oldest[0]);
          }
          saveListCache();
        }
        // The favorites loaded so far are saved, and saved favorites the list has dropped are pruned.
        if (key === favoritesKey()) reconcileFavorites(merged.items, !merged.more);
        page.set(n);
        // A search with hits is done: its field hides, and the results and the header stay.
        if (n === 1 && list.length > 0 && key === searchKey(searchTerm() ?? "")) {
          animateSearchChange();
          searchOpen.set(false);
        }
        // A new list means new rows to warm: the queue starts over, and the pages fetched ahead
        // are the ones the reader is looking at (see `onRowsViewable`), not the list's first three.
        if (n === 1) resetThreadWarm();
      })
      .catch(() => {
        if (request !== listRequest) return;
        if (n === 1) {
          notify("list", "帖子加载失败，点此重试。", () => {
            listLoading.set(true);
            markSlowList(true);
            fetchList(load, 1, key);
          });
          return;
        }
        moreFailures++;
        if (moreFailures >= MORE_FAILURES) {
          moreError.set({ message: "加载更多帖子失败。", retry: () => loadMore() });
          notify("more", "加载更多帖子失败。 Tap to retry.", () => {
            moreError.set(null);
            moreFailures = 0;
            loadMore();
          });
        }
      })
      .finally(() => {
        if (n === 1) {
          // An overtaken page-1 load must not settle the newer one's state: the skeleton, the
          // slow hint and the two spinners all belong to the request that still owns the list.
          if (request !== listRequest) return;
          listLoading.set(false);
          markSlowList(false);
          refreshing.set(false);
          pullRefreshing.set(false);
          return;
        }
        listLoading.set(false);
        // Always release the paging lock owned by this request — even when a page-1 refresh
        // overtook it and `listRequest` has since changed. The old guard returned early here,
        // leaving `loadingMore` true forever: every later loadMore() became a no-op, so the
        // list stopped at 50 rows and the footer read "没有更多帖子了".
        if (token === pagingToken) {
          loadingMore = false;
          loadingMoreShown.set(false);
        }
      });
  }

  function loadMore(quiet = false) {
    // A page fetched while the list was moving is waiting to be inserted: insert it instead of
    // asking for the next one, which would skip a page and leave a gap in the rows.
    if (flushHeldRows()) return;
    // 提醒 is a single page. A search pages on: the site's own pager links carry the `searchid`
    // its result set lives under, so each next page is fetched by the address the last one gave.
    if (noticesOpen()) return;
    // Once the end shows Retry, scrolling does not fetch again: the button does.
    // The single `loadingMore` lock covers the early (onScrollEnd) request and the
    // end-of-list (onLoadMore) request, so a page is never fetched twice.
    if (loadingMore || !more() || moreError()) return;
    // Claim the token only when a request really starts: history/notices have no next page.
    const begin = () => {
      pagingToken++;
      loadingMore = true;
      if (!quiet) loadingMoreShown.set(true);
      return pagingToken;
    };
    // A term with no pager link left has nothing more to show.
    if (searchTerm() !== null) {
      const key = searchKey(searchTerm()!);
      const href = searchNextPage.get(key);
      if (!href) return;
      const token = begin();
      fetchList(() => searchMore(href).then((r) => {
        rememberSearchNext(key, r.next);
        return r.posts;
      }), page() + 1, key, token);
      return;
    }
    // Favorites page the same way as a channel: the next page of the favorites.
    if (favorites()) {
      fetchList(loadFavorites, page() + 1, favoritesKey(), begin());
    } else if (mine()) {
      fetchList(loadThreads, page() + 1, myThreadsKey(), begin());
    } else if (replies()) {
      fetchList(loadOwnReplies, page() + 1, myRepliesKey(), begin());
    } else if (messages()) {
      fetchList((p) => loadPmUsers(p, listSite()), page() + 1, messagesKey(), begin());
    } else if (channel()) {
      const c = channel()!;
      fetchList((p) => loadPosts(c.id, p, sortFor(c.id)), page() + 1, forumKey(c.id), begin());
    }
  }

  // Opens a list: from the cache at once when it is there, placeholder rows otherwise;
  // either way its first page is fetched and replaces what is shown.
  function openList(key: string, load: (n: number) => Promise<Post[]>, keepPane = false) {
    lastReadingY = 0;
    holdY = 0;
    holdUntil = 0;
    restoringOffset = false;
    appendedAt = 0;
    heldRows = null;
    guardCooldownUntil = Date.now() + 1200;
    detour.set([]);
    // Board picks pass keepPane so the list loads into the column that is already on screen (the
    // boards pane's right half, or the landscape row). Personal lists still default to advancing
    // to the full-screen list pane in portrait.
    if (!keepPane) showPane("list");
    const cached = listCache.get(key);
    posts.set(cached ? cached.items : []);
    more.set(cached ? cached.more : true);
    page.set(1);
    moreFailures = 0;
    moreError.set(null);
    listLoading.set(!cached);
    markSlowList(!cached);
    fetchList(load, 1, key);
  }

  function showFavorites(site: Site = currentSite()) {
    listSite.set(site);
    composing.set(false);
    searchTerm.set(null);
    searchOpen.set(false);
    pinned.set(null);
    favorites.set(true);
    mine.set(false);
    replies.set(false);
    messages.set(false);
    noticesOpen.set(false);
    history.set(false);
    channel.set(null);
    thread.set(null);
    openList(favoritesKey(), loadFavorites);
    savePlace();
  }

  function showMine(site: Site = currentSite()) {
    listSite.set(site);
    composing.set(false);
    searchTerm.set(null);
    searchOpen.set(false);
    mine.set(true);
    favorites.set(false);
    replies.set(false);
    messages.set(false);
    noticesOpen.set(false);
    history.set(false);
    channel.set(null);
    thread.set(null);
    openList(myThreadsKey(), loadThreads);
    savePlace();
  }

  function showReplies(site: Site = currentSite()) {
    listSite.set(site);
    composing.set(false);
    searchTerm.set(null);
    searchOpen.set(false);
    replies.set(true);
    messages.set(false);
    noticesOpen.set(false);
    history.set(false);
    favorites.set(false);
    mine.set(false);
    channel.set(null);
    thread.set(null);
    openList(myRepliesKey(), loadOwnReplies);
    savePlace();
  }

  function showMessages(site: Site = currentSite()) {
    listSite.set(site);
    noticesOpen.set(false);
    composing.set(false);
    searchTerm.set(null);
    searchOpen.set(false);
    messages.set(true);
    history.set(false);
    favorites.set(false);
    mine.set(false);
    replies.set(false);
    channel.set(null);
    thread.set(null);
    peer.set(null);
    openList(messagesKey(), (p) => loadPmUsers(p, listSite()));
    savePlace();
  }

  // The history, as sections of threads. Its rows are taken now, from the history as it stands,
  // and the threads column shows them with no further loading: every thread is already there.
  function showHistory() {
    composing.set(false);
    searchTerm.set(null);
    searchOpen.set(false);
    history.set(true);
    favorites.set(false);
    mine.set(false);
    replies.set(false);
    messages.set(false);
    noticesOpen.set(false);
    channel.set(null);
    thread.set(null);
    peer.set(null);
    snapshotHistory();
    // Portrait: the history is a list, so it opens the list pane over the boards.
    showPane("list");
    savePlace();
  }

  // Takes the history's rows as they stand now, for the list the threads column shows.
  function snapshotHistory() {
    // The trail covers both boards: a row's id (a CHH one carries the `chh:` prefix) still opens
    // its own forum, and each row names that forum beside its counts, so one newest-first list is
    // readable. Keeping the boards apart here is what made the tag unnecessary before.
    const entries = historyEntries();
    const sections = groupHistory(entries, new Date());
    const rows: HistoryRow[] = [];
    for (const s of sections) {
      rows.push({ kind: "header", title: s.title });
      for (const p of s.posts) rows.push({ kind: "post", post: p });
    }
    detour.set([]);
    historyRows.set(rows);
    posts.set(sections.flatMap((s) => s.posts));
    more.set(false);
    moreError.set(null);
    listLoading.set(false);
    refreshing.set(false);
    pullRefreshing.set(false);
  }

  // Opening a board loads its posts into the list column where it already sits — the boards
  // pane shows both columns side by side, and a landscape row shows them together too. Advancing
  // to the full-screen list pane here is what made a board tap look like a page jump; keepPane
  // defaults to true so every board pick (tap, cold start, restore) stays in the two-column view.
  // The Chiphell board picked while signed out waits for its own sign-in page; once that account
  // is in, the board opens by itself instead of making the reader tap it a second time.
  const pendingChannel = signal<string | null>(null);
  effect(() => {
    const id = pendingChannel();
    if (!id || !props.user()) return;
    untracked(() => {
      const waiting = channels()?.find((x) => x.id === id);
      if (!waiting) return;
      pendingChannel.set(null);
      openChannel(waiting);
    });
  });

  function openChannel(c: Channel, keepPane = true) {
    // A Chiphell board opened while signed out goes to Chiphell's own sign-in page instead of
    // showing a board whose only answer is "no permission", drawn as an empty list.
    const site = siteOfChannel(c.id);
    if (site === "chiphell" && !currentUser("chiphell")) {
      pendingChannel.set(c.id);
      props.onSignInNeeded?.("chiphell");
      return;
    }
    // Every request that follows belongs to this board's forum: its host, charset and cookies.
    setCurrentSite(site);
    composing.set(false);
    searchTerm.set(null);
    searchOpen.set(false);
    favorites.set(false);
    mine.set(false);
    replies.set(false);
    messages.set(false);
    noticesOpen.set(false);
    history.set(false);
    // Take the board as the merged list has it now: a channel opened from a stale cache may still
    // carry the index's dotted name ("…").
    channel.set(channels()?.find((x) => x.id === c.id) ?? c);
    // A channel from More stays in the list while it is open; any other pick sends it back.
    pinned.set(c.newPosts === 0 ? c.id : null);
    thread.set(null);
    openList(forumKey(c.id), (p) => loadPosts(c.id, p, sortFor(c.id)), keepPane);
    savePlace();
  }

  // Cold start: open the first board's threads rather than landing on an empty body. It happens
  // once, after a beat so a place restored from the last run (a thread, a list, a search) wins,
  // and it takes the board the user themselves put first in the column.
  // The home screen stays home: the board column and the empty-state mark are what a cold start
  // shows. A board opens when the reader picks one, so nothing is read on the app's own initiative.

  function openThread(p: Post) {
    // A thread of either forum opens the same screen; the id names which one it is.
    setCurrentSite(siteOfThread(p.id));
    composing.set(false);
    // Only the conversation list opens a peer. A notice row is a thread, even
    // though its list shares the column: treating it as a peer showed an empty
    // "conversation" instead of the post it points at.
    if (messages()) {
      detour.set([]);
      peer.set(p);
      // Closed after the peer is set: closing it first let the "no thread" rule put the boards
      // pane straight back, which squeezed the conversation beside the first column.
      portraitPane.set(null);
      return;
    }
    if (noticesOpen() && !p.id) {
      notify("notice-no-thread", "这条提醒没有对应的帖子。");
      return;
    }
    // Opened from the history or 提醒, the thread shows as it does from its channel.
    detour.set([]);
    noticeFocusPid.set(noticesOpen() ? (p.focusPid ?? null) : null);
    if (noticesOpen()) peer.set(null);
    thread.set(p);
    // Portrait: picking a thread closes the pane and gives the body back. Set after the thread,
    // for the same reason: the pane rule must see a thread open.
    portraitPane.set(null);
    // A thread opened from a list is recorded. A 4d4y link's thread opens through openLinkedThread instead, and is not.
    recordView(p);
    savePlace();
  }

  // A 4d4y thread link pressed in the open thread: its thread replaces the column's, until Back.
  function openLinkedThread(tid: string, pid?: string) {
    noticeFocusPid.set(null);
    detour.set([...detour(), { id: tid, title: "", focus: pid }]);
  }

  function backFromLink() {
    detour.set(detour().slice(0, -1));
  }

  // Back from an open thread: drop the notice's floor marker as well, so a
  // later thread opened from a channel never starts at somebody else's post.
  function leaveThread() {
    noticeFocusPid.set(null);
    if (wantsPanes()) showPane("list");
    else thread.set(null);
  }

  // Shows the threads whose titles contain `term`, in the threads column. The channel or
  // favorites open before it stays selected in the column, and closing search returns to it.
  function openSearch(term: string) {
    composing.set(false);
    const t = term.trim();
    if (!t) return;
    searchTerm.set(t);
    searchOpen.set(true);
    searchDraft.set(t);
    const key = searchKey(t);
    openList(key, () =>
      searchThreads(t).then((r) => {
        rememberSearchNext(key, r.next);
        return r.posts;
      }));
  }

  // Closes the search field. With results showing, the channel or favorites they replaced
  // comes back; an empty search only hides the field.
  function closeSearch() {
    const wasSearching = searchTerm() !== null;
    searchTerm.set(null);
    searchOpen.set(false);
    searchDraft.set("");
    if (!wasSearching) return;
    if (favorites()) {
      openList(favoritesKey(), loadFavorites);
    } else if (mine()) {
      openList(myThreadsKey(), loadThreads);
    } else if (replies()) {
      openList(myRepliesKey(), loadOwnReplies);
    } else if (noticesOpen()) {
      openList(noticesKey(), () => loadNotices(listSite()));
    } else if (messages()) {
      openList(messagesKey(), (p) => loadPmUsers(p, listSite()));
    } else if (history()) {
      snapshotHistory();
    } else if (channel()) {
      const c = channel()!;
      openList(forumKey(c.id), (p) => loadPosts(c.id, p, sortFor(c.id)));
    } else {
      posts.set([]);
      more.set(false);
    }
  }

  // `/` searches and `?` lists the shortcuts, from anywhere in the Forum (signed in only for `/`,
  // as the search icon is). A key does not fire while a text field has the focus.
  const openSearchFromKey = () => {
    if (!props.user() || shortcutsOpen()) return;
    if (!searchOpen()) searchProps.onOpen();
    searchFocusTick.set(searchFocusTick() + 1);
  };
  useCommand("forum.search", {
    enabled: () => !!props.user() && !shortcutsOpen(),
    run: openSearchFromKey,
  });
  useCommand("forum.shortcuts", { run: () => shortcutsOpen.set(!shortcutsOpen()) });
  useCommand("forum.refresh", {
    enabled: () => !nothingPicked() && !shortcutsOpen(),
    run: () => refreshThreads(),
  });
  // `n` and `p` open the next and the previous thread of the list, from the thread shown (the first
  // or the last when none is shown). They wait while the shortcut list is open.
  function stepThread(step: 1 | -1) {
    if (shortcutsOpen()) return;
    const list = posts();
    if (list.length === 0) return;
    const at = list.findIndex((p) => p.id === thread()?.id);
    const next = at < 0 ? (step > 0 ? 0 : list.length - 1) : at + step;
    if (next < 0 || next >= list.length) return;
    openThread(list[next]);
  }
  useCommand("forum.next", {
    enabled: () => !shortcutsOpen() && posts().length > 0,
    run: () => stepThread(1),
  });
  // A new thread goes into the channel open in the threads column: not into favorites, the user's own
  // posts or replies, messages, or the results of a title search.
  const canCompose = () => !!props.user() && !!channel() && !favorites() && !mine() && !replies() && !messages() && !noticesOpen() && !history() && searchTerm() === null;
  function openComposer() {
    if (!canCompose() || shortcutsOpen()) return;
    // Portrait: the list sits in a pane above the body, and the composer is body content. The
    // body switches FIRST (the order matters): closing the pane first let the no-body effect
    // — which saw an empty body — claim the screen back mid-exit, and the boards pane ended up
    // covering the form, eating every tap (the keyboard looked like it never came up).
    composing.set(true);
    if (wantsPanes()) portraitPane.set(null);
  }
  useCommand("forum.compose", {
    enabled: () => canCompose() && !shortcutsOpen(),
    run: openComposer,
  });
  // After a post: the channel's list reloads, and the new thread opens when the forum showed it.
  function threadPosted(thread: Post | undefined) {
    const c = channel();
    composing.set(false);
    // After publishing, show the refreshed list in place too: from the body (composing closed its
    // pane) that means advancing to the list pane so the new post is actually visible.
    if (c) openChannel(c, false);
    if (thread) openThread(thread);
  }
  useCommand("forum.prev", {
    enabled: () => !shortcutsOpen() && posts().length > 0,
    run: () => stepThread(-1),
  });
  cleanup(
    onEscape(() => {
      if (!shortcutsOpen()) return false;
      shortcutsOpen.set(false);
      return true;
    }),
  );
  cleanup(() => { if (slowListTimer) clearTimeout(slowListTimer); });

  // The search control, in the title bar or, where the platform draws none, the threads column's header.
  const searchProps: SearchProps = {
    open: searchOpen,
    draft: searchDraft,
    focusTick: () => searchFocusTick(),
    term: () => searchTerm() ?? "",
    signedIn: () => !!props.user(),
    onDraft: (text: string) => searchDraft.set(text),
    // Submitting searches; the field hides once the results arrive with hits (see fetchList).
    onSubmit: openSearch,
    onOpen: () => {
      animateSearchChange();
      searchOpen.set(true);
    },
    // A press outside the field: the field hides, and its draft goes back to the search shown.
    onHide: () => {
      animateSearchChange();
      searchOpen.set(false);
      searchDraft.set(searchTerm() ?? "");
    },
    onClose: () => {
      animateSearchChange();
      closeSearch();
    },
  };

  // The threads column's title: the search it shows, else the channel or list open.
  const headerTitle = () =>
    searchTerm() !== null ? `包含 “${searchTerm()}” 的帖子` : favorites() ? "收藏" : mine() ? "我的主题" : replies() ? "我的回复" : noticesOpen() ? "提醒" : messages() ? "短消息" : history() ? "历史" : channel() ? channel()!.title : "帖子";

  // Which list the column shows. A change here means the user switched boards (or to a personal
  // list / search); the list content slides in from the right so the swap reads as a page turn
  // instead of an instant replacement. Refreshing the same list does not change the key.
  const listIdentity = () =>
    searchTerm() !== null ? searchKey(searchTerm()!)
      : favorites() ? favoritesKey()
      : mine() ? myThreadsKey()
      : replies() ? myRepliesKey()
      : messages() ? messagesKey()
      : noticesOpen() ? noticesKey()
      : history() ? "history"
      : channel() ? forumKey(channel()!.id)
      : "none";
  const listSlide = createMotion();
  let lastListIdentity: string | null = null;
  effect(() => {
    const key = listIdentity();
    if (key === lastListIdentity) return;
    const first = lastListIdentity === null;
    lastListIdentity = key;
    if (first || key === "none") return; // nothing to slide on the very first render or an empty body
    // Switching boards is a lateral move between peer destinations: slide on one axis, no fade.
    void lateralSlide(listSlide);
  });

  // Nothing is open yet (no channel, list or search), so the column has nothing to list.
  const nothingPicked = () =>
    searchTerm() === null && !favorites() && !mine() && !replies() && !messages() && !noticesOpen() && !history() && !channel();

  // A list is picked and loaded, but it has no rows. The column needs a kind word instead of a
  // blank page — otherwise switching to an empty board looks like a failed load. The wording
  // follows whichever list is open, so the placeholder never claims a board is empty when the
  // real cause is an empty favorites result or a search that matched nothing.
  const emptyMessage = () =>
    searchTerm() !== null ? "没有找到相关帖子。"
      : favorites() ? "还没有收藏帖子。"
      : mine() ? "还没有发布过帖子。"
      : replies() ? "还没有回复过帖子。"
      : messages() ? "还没有短消息。"
      : noticesOpen() ? "还没有提醒。"
      : history() ? "还没有浏览记录。"
      : "这个版块还没有帖子。";

  // The rows the threads column lists: the history's sections, or the threads as they are.
  // `computed` keeps the array stable until the posts (or the hidden set or the history) change,
  // so an unrelated re-render does not hand the list a new array and re-render every row.
  // Threads the user hid ("隐藏该贴") are left out.
  const listRows = computed(
    (): ListRow[] =>
      history()
        ? historyRows().filter((r) => (r.kind !== "post" ? true : !isHidden(r.post.id)))
        : posts().filter((p) => !isHidden(p.id)).map((post): ListRow => ({ kind: "post", post })),
  );

  // True while the channel list is being fetched: the refresh icon dims and ignores presses.
  const channelsLoading = signal(false);

  // Only the newest request may set the list, so an earlier answer cannot
  // replace a later one (a signed-out load finishing after a signed-in one).
  let channelsRequest = 0;

  // `quiet` drops a failure silently: after sign-out, the channel list may refuse
  // the signed-out view, and that is expected rather than an error to show.
  function reloadChannels(quiet = false) {
    if (channelsLoading()) return;
    channelsLoading.set(true);
    const request = ++channelsRequest;
    loadChannels()
      .then((list) => {
        if (request !== channelsRequest) return;
        // A page that carries no "今日" counts (all zeros) keeps the last numbers instead of
        // wiping them: the board column should not go blank between refreshes.
        const prev = new Map((channels() ?? []).map((c) => [c.id, c.newPosts]));
        const fresh = list.every((c) => c.newPosts === 0)
          ? list.map((c) => ({ ...c, newPosts: prev.get(c.id) ?? 0 }))
          : list;
        channels.set(fresh);
        cachedChannels.set(fresh);
        Storage.setItem(CHANNELS_STORE, JSON.stringify(fresh)).catch(() => undefined);
        restorePlace(fresh);
        // Preview only: open the first channel and thread so the three-column layout is visible.
        if (DEMO && list.length > 0 && !DEMO_PREVIEW_OPENED) {
          DEMO_PREVIEW_OPENED = true;
          openChannel(list.find((c) => c.title === "Discovery") ?? list[0]);
          setTimeout(() => { const first = posts()[0]; if (first) openThread(first); }, 350);
        }
      })
      .catch(() => {
        if (request !== channelsRequest || quiet) return;
        // Signed out, a failed channel list is not an error to report: the sign-in dialog is what is needed.
        if (!props.user()) {
          props.onSignInNeeded?.();
          return;
        }
        notify("channels", "版块加载失败，点此重试。", () => reloadChannels());
      })
      .finally(() => {
        if (request === channelsRequest) channelsLoading.set(false);
      });
  }

  // Refresh the open list: favorites or the channel's threads, from page 1.
  // Only the header's refresh button starts this. The pull-to-refresh gesture was removed:
  // it duplicated the button, and a pull at the wrong moment reloaded page 1 mid-scroll and
  // threw the reader back to the first post.
  /** A pull is a refresh only from the very top of a loaded list. The offset alone is not
   *  enough: a rows rebuild reports ~0, and a bounce at the end can too — treating either as a
   *  pull reloads page 1, which is precisely the "thrown back to the first post" jump. So the
   *  distance to the end must still say "there is a lot below", no merge may be settling, and
   *  no restore may be in flight. */
  function atListTop(): boolean {
    if (restoringOffset || Date.now() < guardCooldownUntil) return false;
    if (Date.now() - appendedAt < 900) return false;
    const v = listViewport;
    // `listRest > 200` keeps a bounce at the END of a long list from counting as a pull; a list
    // that has no next page cannot bounce that way, and a short one has almost nothing below, so
    // the gesture stays available there too.
    if (!v || v.key !== headerTitle() || v.y >= 60) return false;
    return listRest > 200 || !more();
  }

  /** A pull from the very top of the list. The gesture is the only thing the list's own
   *  spinner is for; the header button refreshes without it. */
  function onPullRefresh(): void {
    if (!atListTop()) return;
    pullRefreshing.set(true);
    refreshThreads();
    // History and 提醒 load synchronously (no request to finish): drop the spinner at once.
    if (!refreshing()) pullRefreshing.set(false);
  }

  function refreshThreads() {
    // Refreshed in place: the rows stay until the new page replaces them, so the list does not
    // blink through an empty frame (the old path also cleared the thread and re-ran the layout
    // animation, which read as a flash while scrolling).
    const term = searchTerm();
    if (term !== null) {
      const key = searchKey(term);
      fetchList(() => searchThreads(term).then((r) => {
        if (r.next) searchNextPage.set(key, r.next);
        else searchNextPage.delete(key);
        return r.posts;
      }), 1, key);
      return;
    }
    if (favorites()) { fetchList(loadFavorites, 1, favoritesKey()); return; }
    if (mine()) { fetchList(loadThreads, 1, myThreadsKey()); return; }
    if (replies()) { fetchList(loadOwnReplies, 1, myRepliesKey()); return; }
    if (noticesOpen()) { fetchList(() => loadNotices(listSite()), 1, noticesKey()); void refreshNotify(); return; }
    if (messages()) { fetchList((p) => loadPmUsers(p, listSite()), 1, messagesKey()); return; }
    if (history()) { snapshotHistory(); return; }
    const c = channel();
    if (c) fetchList((p) => loadPosts(c.id, p, sortFor(c.id)), 1, forumKey(c.id));
  }

  // Load the channel list on launch, and again on every sign-in or sign-out. Signing
  // out closes the open list and thread: a hidden channel, or favorites, needs an
  // account, so its threads must not stay on screen. A list still loading is dropped.
  // Whether the previous run saw a signed-in user: null on launch, so only a real sign-out is quiet.
  let notifyTimer: number | undefined;
  const wasSignedIn = signal<boolean | null>(null);
  effect(() => {
    const signedIn = !!props.user();
    untracked(() => {
      // Thread pages are per account too: sign-in and sign-out both drop them. The pages fetched
      // ahead and their pictures go with them, so nothing warmed under one account is served to
      // the next.
      clearReplyPageCache();
      clearResolvedAvatars();
      clearAttachedPictures();
      clearWarmedImages();
      clearWarmedAvatars();
      resetThreadWarm();
      if (!signedIn) {
        listRequest++;
        // Search needs an account: its field and results go with the sign-out.
        searchTerm.set(null);
        searchOpen.set(false);
        searchDraft.set("");
        // Cached lists are per account: they go with the sign-out.
        listCache.clear();
        Storage.removeItem(LIST_CACHE_STORE).catch(() => undefined);
        clearFavoriteIds();
        // The signed-in channel list goes too: the reload below brings the signed-out one.
        channels.set(null);
        favorites.set(false);
        mine.set(false);
        replies.set(false);
        messages.set(false);
        noticesOpen.set(false);
        history.set(false);
        channel.set(null);
        thread.set(null);
        peer.set(null);
        posts.set([]);
        page.set(1);
        more.set(false);
        listLoading.set(false);
        refreshing.set(false);
        pullRefreshing.set(false);
        loadingMoreShown.set(false);
        loadingMore = false;
        moreFailures = 0;
        moreError.set(null);
      }
      reloadChannels(wasSignedIn() === true && !signedIn);
      // Keep the unread badges fresh: once now, then every 90 s while signed in.
      if (notifyTimer !== undefined) { clearInterval(notifyTimer); notifyTimer = undefined; }
      if (signedIn) {
        // The list's own request goes first; the badges can arrive a moment later.
        setTimeout(() => { void refreshNotify(); }, 900);
        notifyTimer = setInterval(() => { void refreshNotify(); }, 90000);
      } else {
        pmUnread.set(0);
        noticeUnread.set(0);
      }
      wasSignedIn.set(signedIn);
    });
  });
  // The unread poll belongs to this screen: an interval that outlived it would keep asking the
  // forum and writing the badge signals with nothing on screen to read them.
  cleanup(() => {
    if (notifyTimer !== undefined) { clearInterval(notifyTimer); notifyTimer = undefined; }
  });

  /** 提醒：notice.php 的列。它和短消息共用列表栏，但 `messages()` 必须为 false，
   *  否则点一行提醒会走私信分支（peer），正文就空了；两个红点也各管各的。 */
  function showNotices(site: Site = currentSite()) {
    listSite.set(site);
    // A pm list still in flight is cancelled here, so its answer cannot settle
    // into the notices (`fetchList` drops answers older than `listRequest`).
    listRequest++;
    composing.set(false);
    searchTerm.set(null);
    searchOpen.set(false);
    messages.set(false);
    noticesOpen.set(true);
    history.set(false);
    favorites.set(false);
    mine.set(false);
    replies.set(false);
    channel.set(null);
    thread.set(null);
    peer.set(null);
    // Start from nothing: a cached list (or the conversations' array) must not show through the
    // notices.
    listCache.delete(noticesKey());
    posts.set([]);
    openList(noticesKey(), () => loadNotices(listSite()));
    savePlace();
    void markNoticesRead(listSite()).finally(() => { void refreshNotify(); });
  }

  // One personal-section row: a line icon, a label and a 48dp touch target.
  // These stay visible when signed out; tapping offers the sign-in sheet.
  // Avatars for name-only rows (favorites, my threads): warm the first screen once when the
  // list changes; rows scrolled into view are warmed by onRowsViewable on the list itself.
  // userAvatar dedups and caches, and untracked keeps this effect from re-running when the
  // names resolve.
  effect(() => {
    const ps = posts();
    warmAvatarNames(ps.slice(0, AVATAR_EAGER_ROWS));
    // "My replies" rows carry no poster at all; they fall back to my own avatar.
    if (props.user()) resolveAvatarByName(props.user() ?? undefined, currentSite());
  });

  // Personal lists are site-scoped. When the reader switches boards from the footer or a
  // channel, reload the one that is on screen instead of leaving the other board's rows behind.
  effect(() => {
    if (personalSiteWired) return;
    personalSiteWired = true;
    onSiteChange(() => {
      if (favorites()) showFavorites();
      else if (mine()) showMine();
      else if (replies()) showReplies();
      else if (history()) snapshotHistory();
    });
  });

  function requireSignIn(action: () => void, site: Site = currentSite()) {
    if (!props.user() && !currentUser(site)) {
      notify("sign-in", "登录后即可查看此项内容。");
      props.onSignInNeeded?.();
      return;
    }
    action();
  }

  // The account card carries 提醒 / 短消息 / 收藏 / 我的主题 / 我的回复 buttons, but the lists are
  // this column's. It gets the openers directly, so a press runs the same code as the rows the
  // column used to have.
  effect(() => {
    // The card names the account it was opened for: that account's forum is the one its five
    // lists belong to, whatever board the shell happens to be on underneath.
    props.onActions?.({
      openNotices: (site) => requireSignIn(() => showNotices(site), site),
      openMessages: (site) => requireSignIn(() => showMessages(site), site),
      openFavorites: (site) => requireSignIn(() => showFavorites(site), site),
      openMine: (site) => requireSignIn(() => showMine(site), site),
      openReplies: (site) => requireSignIn(() => showReplies(site), site),
    });
  });

  // The shell's 用户 button wears the face of the forum whose board is open, and its plain user
  // icon everywhere else (the front page, the personal lists, a search).
  effect(() => {
    const board = channel();
    props.onBoardSite?.(board ? siteOfChannel(board.id) : null);
  });

  function navRow(o: { icon: IconName; label: string; active: () => boolean; onPress: () => void; badge?: () => number; railed?: () => boolean }): JSX.Element {
    const isRail = () => (o.railed ? o.railed() : railed());
    const size = isRail() ? 19 : 17;
    const count = o.badge ? o.badge() : 0;
    const badge = count > 0 ? (
      <View
        style={{
          position: "absolute", top: -5, left: size - 8,
          minWidth: 14, height: 14, paddingHorizontal: 3, borderRadius: 7,
          backgroundColor: "#e5484d", alignItems: "center", justifyContent: "center",
        }}
      >
        <Text style={{ fontSize: 9, color: "#ffffff", numberOfLines: 1 }}>
          {count > 99 ? "99+" : String(count)}
        </Text>
      </View>
    ) : null;
    const iconBlock = (
      <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
        <LineIcon name={o.icon} size={size} />
        {badge}
      </View>
    );
    return (
      <View
        onPress={o.onPress}
        accessibilityLabel={count > 0 ? `${o.label}，${count} 条未读` : o.label}
        style={{
          minHeight: 36,
          justifyContent: "center",
          paddingVertical: 4,
          paddingHorizontal: isRail() ? 4 : 8,
          borderRadius: 6,
          backgroundColor: o.active() ? palette().selected : "transparent",
        }}
      >
        {isRail() ? (
          <View style={{ alignItems: "center" }}>{iconBlock}</View>
        ) : (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            {iconBlock}
            <Text style={{ fontSize: displaySettings().board, color: palette().text, flex: 1 }}>{o.label}</Text>
          </View>
        )}
      </View>
    );
  }

  // The way into the forum that owns the board on screen, when its account is missing: a plain
  // capsule over the empty-state mark, so a reader never has to hunt in the account menu.
  function emptySignIn(): JSX.Element | undefined {
    const c = channel();
    if (!c) return undefined;
    const site = siteOfChannel(c.id);
    if (currentUser(site)) return undefined;
    return (
      <View
        onPress={() => props.onSignInNeeded?.(site)}
        accessibilityLabel={`登录 ${SITES[site].name}`}
        style={{
          height: 34, paddingHorizontal: 16, borderRadius: 17,
          borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface,
          alignItems: "center", justifyContent: "center",
        }}
      >
        <Text style={{ fontSize: 12.5, color: palette().text }}>登录 {SITES[site].name.replace(" 论坛", "")}</Text>
      </View>
    );
  }

  // A channel row, in this column's own expanded / rail form.
  function renderChannel(c: Channel, railedFn: () => boolean = railed) {
    const selected = () => searchTerm() === null && !favorites() && !mine() && !replies() && !messages() && !noticesOpen() && !history() && channel()?.id === c.id;
    return (
      <ChannelRow
        channel={c} selected={selected} railed={railedFn}
        onPress={() => openChannel(c)}
      />
    );
  }

  // The thread the column shows: the last thread opened from a link, else the list's thread.
  const shownThread = () => (detour().length > 0 ? detour()[detour().length - 1] : thread());

  // The post-list column folds to a rail in portrait while a detail is open, for every list
  // (a channel's threads, favorites, my threads/replies, messages, history) so the detail owns
  // the width; a tap on the rail pops the list back as an overlay.
  // Portrait shows the list as a pane, never as a 56 pt rail, so this stays false.
  const threadRailed = () => false;

  /** Holds both list nodes on `y` across a rows rebuild. Called in the SAME turn as
   *  `posts.set()`, so the rebuild's first layout is already at `y` — the first page is never
   *  painted — and re-asserted for `settle` ms because the native list can finish its layout a
   *  frame or two later. A genuine scroll (an offset past the top) moves the hold with the
   *  reader instead of yanking them back, so a flick that continues through a merge is safe. */
  function holdReadingPosition(y: number, repeat = false, settle = 320): void {
    if (y <= 40) return;
    restoringOffset = true;
    holdY = y;
    holdUntil = Date.now() + settle;
    // The holds are re-asserted over the next frames; if the reader has opened another list in
    // the meantime (a board picked, favorites opened) they must not drag THAT list to this
    // offset — the title is what tells the lists apart.
    const key = headerTitle();
    const put = () => {
      if (headerTitle() !== key) return;
      columnThreadsList?.scrollToOffset({ offset: holdY, animated: false });
      paneThreadsList?.scrollToOffset({ offset: holdY, animated: false });
    };
    put();
    // One frame later, in case the native list runs its rebuild after this JS turn.
    setTimeout(put, 16);
    // The rebuild was actually seen (the guard below), so the native list settles its layout
    // over more than one frame: re-assert it. Not done for the speculative same-turn hold,
    // where extra programmatic scrolls would only cut a running fling short.
    if (repeat) {
      setTimeout(put, 60);
      setTimeout(put, 160);
    }
    setTimeout(() => {
      if (Date.now() >= holdUntil) restoringOffset = false;
    }, settle);
  }

  /** Replaces the rows while the list is still, and keeps the reader where they were: the offset
   *  is written in the same turn as the set, so the rebuild's first layout is already at the right
   *  place and the first page is never painted. */
  function applyRows(items: Post[], hasMore: boolean): void {
    const keepY = Math.max(lastReadingY, listViewport?.y ?? 0);
    more.set(hasMore);
    posts.set(items);
    appendedAt = Date.now();
    guardCooldownUntil = Math.max(guardCooldownUntil, Date.now() + 260);
    holdReadingPosition(keepY);
  }

  /** Inserts a page that was fetched while the list was still moving. False when there is none
   *  (or it belongs to a list that is no longer open). */
  function flushHeldRows(): boolean {
    const h = heldRows;
    heldRows = null;
    if (!h || h.key !== headerTitle()) return false;
    applyRows(h.items, h.more);
    return true;
  }

  // The list's scroll offset, taken from its own scroll events, kept for the pane to restore.
  // Measuring the position natively on every scroll is what made scrolling stutter.
  // Shared by both lists that render the rows (the column in the landscape row and the one in
  // the portrait pane): only one of them is on screen at a time.
  function rememberViewport(e: { offset?: { y?: number }; contentSize?: { height?: number }; size?: { height?: number } }): void {
    const y = e?.offset?.y ?? 0;
    // When the list last moved, so a page that arrives mid-fling can wait for the list to rest.
    lastScrollAt = Date.now();
    // This frame is the rebuild, not the reader: it fell from a deep offset straight to the
    // top in one step. A finger scrolling up passes through the offsets in between, so it is
    // never mistaken for this. (`anchor` is where the list should be right now.)
    const anchor = restoringOffset ? holdY : lastReadingY;
    if (y < 40 && anchor > 200 && Date.now() >= guardCooldownUntil) {
      holdReadingPosition(anchor, true);
    } else {
      if (!restoringOffset) lastReadingY = y;
      // A real scroll while a merge settles: follow it instead of fighting it.
      if (restoringOffset && y > 40) holdY = y;
    }
    // Reopening the list pane restores from this value: the bogus 0 must not become its anchor.
    listViewport = { key: headerTitle(), y: restoringOffset ? holdY : y };
    // How far the reader is from the end. This is a pure JS read of the scroll event: asking
    // the native list to measure its position on every scroll is what made scrolling stutter.
    listRest = (e?.contentSize?.height ?? 0) - ((e?.offset?.y ?? 0) + (e?.size?.height ?? 0));
  }

  // The next page is asked for once the finger stops, while ~25 rows are still below the
  // viewport: by the time the reader reaches the end, the rows are already there. Fetching
  // and inserting mid-scroll was what made the list stutter; `loadingMore` makes this early
  // request and the native list's onLoadMore mutually exclusive.
  function onListScrollEnd(): void {
    // The finger stopped: this is where a page fetched mid-scroll is allowed to enter the list.
    if (flushHeldRows()) return;
    if (listRest >= PREFETCH_AHEAD_PT) return;
    const now = Date.now();
    if (now - listPrefetchAt < 400) return;
    listPrefetchAt = now;
    void loadMore(true);
  }

  // The collapsed post-list rail (portrait + thread open): a tap opens the list as a popover.
  function CollapsedThreadRail(): JSX.Element {
    return (
      <View
        ref={(n: ViewRef | null) => threadListAnchor.set(n)}
        onPress={() => threadListPopoverOpen.set(true)}
        accessibilityLabel="帖子列表"
        style={{ flex: 1, alignItems: "center", gap: 6, paddingTop: 12 }}
      >
        <View style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: palette().surface }}>
          <LineIcon name="list" size={18} />
        </View>
        <Text style={{ fontSize: 10, color: palette().muted }}>帖子</Text>
      </View>
    );
  }

  // The list shown inside the portrait popover (and reused without the rail chrome).
  function ThreadListPopoverContent(): JSX.Element {
    return (
      <View style={{ flex: 1, alignSelf: "stretch" }}>
        <View style={{ padding: 10, flexDirection: "row", alignItems: "center", gap: 6, borderBottomWidth: 1, borderColor: palette().border }}>
          <Text style={{ fontSize: 14, fontWeight: 600, color: palette().text, flex: 1 }}>{headerTitle()}</Text>
        </View>
        {listLoading() ? (
          <ListSkeleton rows={7} title={slowList() ? "网络较慢，正在加载…" : "正在加载帖子…"} />
        ) : nothingPicked() ? (
          <Placeholder title="选择一个版块以查看帖子。" />
        ) : (
          <List
            style={{ flex: 1 }}
            contentStyle={{ padding: 6, gap: 3 }}
            each={listRows()}
            onViewableItemsChange={onRowsViewable}
            ref={(n: ListRef | null) => { paneThreadsList = n ?? undefined; }}
            onScroll={rememberViewport}
            onScrollEnd={onListScrollEnd}
            estimatedItemSize={64}
            onLoadMore={() => loadMore()}
            refreshing={pullRefreshing()}
            onRefresh={onPullRefresh}
            footer={() => <View style={{ height: 44, alignItems: "center", justifyContent: "center" }}>{loadingMoreShown() ? <LoadingBar /> : null}</View>}
          >
            {(row) => (
              row().kind === "header" ? (
                <Text style={{ fontSize: 11, color: palette().muted, paddingTop: 10, paddingBottom: 2, paddingHorizontal: 8 }}>{titleOf(row())}</Text>
              ) : (
                <ThreadRow
                  item={() => postOf(row())}
                  selected={() => (noticesOpen() ? thread() : messages() ? peer() : thread())?.id === postOf(row()).id}
                  avatar={() => avatarFor(postOf(row())) ?? (replies() ? (avatarOfName(props.user() ?? undefined, currentSite())) : undefined)}
                  sortByDate={() => !!channel() && sortOrder() === "dateline"}
                  favorite={() => !favorites() && !!props.user() && isFavorite(postOf(row()).id)}
                  viewed={() => isViewed(postOf(row()).id)}
                  onPress={() => { openThread(postOf(row())); threadListPopoverOpen.set(false); }}
                  onLongPress={() => pendingHide.set(postOf(row()))}
                />
              )
            )}
          </List>
        )}
      </View>
    );
  }

  // The account row under the boards; `ChannelColumn` has its own `props`, so it reads these.
  const forumFooter = props.footer;
  const forumSignedInForSite = props.signedInForSite;

  // Column 1 as an element: landscape keeps it in the row, portrait shows it in the drawer.
  function ChannelColumn(props: { full?: boolean; onCollapse?: () => void } = {}): JSX.Element {
    // The drawer opens with the boards' names (the narrow window would otherwise force the rail);
    // folding it by hand still turns it into the rail of icons and counts.
    const isRail = () => (props.full ? channelsCollapsed() : railed());
    return (
        <View style={{ width: isRail() ? RAIL_WIDTH : FULL_WIDTH, borderRightWidth: 1, borderColor: palette().border }}>
          {/* Board title + refresh / collapse buttons, back at the top of the column. */}
          <View
            style={{
              // Under the title bar the header sits flush against it; with no bar, it keeps the top inset.
              paddingTop: titleBarShown() ? 0 : 12,
              paddingHorizontal: isRail() ? 0 : 12,
              paddingBottom: 4,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: isRail() ? "center" : "space-between",
            }}
          >
            {isRail() ? null : <Text style={{ fontSize: 12, fontWeight: 600, color: palette().muted }}>版块</Text>}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
              {isRail() ? null : (
                <View
                  onPress={channelsLoading() ? undefined : () => reloadChannels()}
                  accessibilityLabel="刷新版块"
                  tooltip={hint("刷新版块")}
                  style={{ minWidth: 32, minHeight: 32, alignItems: "center", justifyContent: "center", borderRadius: 6 }}
                >
                  <RefreshIcon size={14} enabled={!channelsLoading()} spinning={channelsLoading()} />
                </View>
              )}
              {props.full || wide() ? (
                <View
                  onPress={toggleChannelsCollapsed}
                  accessibilityLabel={channelsCollapsed() ? "展开版块" : "收起版块"}
                  tooltip={hint(channelsCollapsed() ? "展开版块" : "收起版块")}
                  style={{ minWidth: 32, minHeight: 32, alignItems: "center", justifyContent: "center", borderRadius: 6 }}
                >
                  <SidebarIcon size={16} />
                </View>
              ) : null}
            </View>
          </View>
          <Scroll
            style={{ flex: 1 }}
            contentStyle={{ paddingHorizontal: isRail() ? 4 : 8, paddingBottom: 6, gap: 2, flexGrow: 1 }}
          >
            {/* Sink the board list toward the bottom of the column, near the personal entries,
                so it sits within reach instead of hugging the title bar — in both the expanded
                list and the collapsed rail of icons. The spacer gives back all its height once
                the list fills the column. */}
            <View style={{ flex: 1 }} />
            <View style={{ gap: 2 }}>
              {SITE_ORDER.filter((site) => forumSignedInForSite(site)).map((site) => {
                    const all = listed().filter((c) => siteOfChannel(c.id) === site);
                    // A forum the reader has not picked any boards for shows only its heading and
                    // manage button — an invitation to choose. Once picked, only those boards show.
                    const picked = pickedChannels()[site];
                    const rows = picked && picked.length > 0 ? all.filter((c) => picked.includes(c.id)) : [];
                    // One heading per signed-in forum. The manage button opens that forum's picker.
                    return (
                      <View>
                        <View
                          testID={`board-heading-${site}`}
                          style={{
                            flexDirection: "row", alignItems: "center",
                            paddingHorizontal: isRail() ? 2 : 8, paddingTop: 8, paddingBottom: 2,
                          }}
                        >
                          {/* The group name is 4D4Y / CHH. Use this column's own rail flag, not
                              the shell's: on a phone the shell is always "railed" by width, even
                              when the portrait boards pane is open in full, which used to
                              centre the title and hide the manage icon there. Expanded: left
                              aligned title with the sketch button at its right. Folded: the
                              short name alone, centred in the narrow rail. */}
                          <Text style={{
                            fontSize: isRail() ? 10 : 11, fontWeight: 600, color: palette().muted,
                            flex: 1, textAlign: isRail() ? "center" : "left",
                          }}>
                            {site === "4d4y" ? "4D4Y" : "CHH"}
                          </Text>
                          {isRail() ? null : (
                            <View
                              onPress={() => pickerSite.set(site)}
                              accessibilityLabel={`管理 ${SITES[site].name} 板块`}
                              testID={`board-manage-icon-${site}`}
                              style={{ width: 24, height: 24, alignItems: "center", justifyContent: "center", borderRadius: 6 }}
                            >
                              <LineIcon name="bubblePlus" size={16} />
                            </View>
                          )}
                        </View>
                        {rows.map((c) => renderChannel(c, isRail))}
                      </View>
                    );
                  })}
              {SITE_ORDER.every((site) => !forumSignedInForSite(site)) ? (
                <View style={{ paddingHorizontal: 8, paddingTop: 12 }}>
                  <Text style={{ fontSize: 12, color: palette().muted }}>
                    登录论坛后可管理板块
                  </Text>
                </View>
              ) : null}
            </View>
          </Scroll>
          <View style={{
            borderTopWidth: 1, borderColor: palette().border,
            paddingHorizontal: isRail() ? 4 : 8, paddingTop: 4, paddingBottom: 4,
            flexShrink: 0,
          }}>
            {/* Personal section: always visible on a tablet. Signed out, a tap
                opens the sign-in sheet instead of hiding the entry entirely. */}
            {/* The four personal entries carry the forum's unread counts: private messages on
                "私信", and notice.php's notices (system / friend / post messages) on the three
                thread lists. A count of 0 draws no badge. */}
            {/* 提醒 and 短消息 moved into the account card's own row: the column keeps the four
                lists that belong to the boards, and the avatar's red dot speaks for 提醒. */}
            {/* 收藏 / 我的主题 / 我的回复 left this column for the account card, beside 提醒 and
                短消息: they are about the member, not about the boards, and five rows of them
                crowded the column's own two. 历史 stays — it is about this device, not the
                account, so it belongs with the boards. */}
            {navRow({ railed: isRail, icon: "clock", label: "历史", active: () => history() && searchTerm() === null, onPress: () => requireSignIn(showHistory) })}
          </View>
          {forumFooter ? forumFooter(isRail()) : null}
        </View>
    );
  }

  // The signed-in name, read by ThreadsColumn through the forum's props (its own are the pane's).
  const forumUser = props.user;

  // Column 2: the thread list. Landscape keeps it in the row; portrait shows it in a pane
  // over the body, so it is always the full 288 pt list rather than a rail.
  function ThreadsColumn(props: { onBack?: () => void; width?: number; onOpenBoards?: () => void } = {}): JSX.Element {
    let threadsList: ListRef | undefined;
    // Reopening the list pane over a thread puts the list back where it was: the same rows in the
    // same places. Without a saved position (a first open, or another list), the thread's row is
    // brought to the viewport's top instead.
    effect(() => {
      const pane = portraitPane();
      if (pane !== "list") return;
      untracked(() => {
        const saved = listViewport && listViewport.key === headerTitle() ? listViewport : null;
        const tid = thread()?.id;
        const index = tid ? listRows().findIndex((r) => r.kind === "post" && r.post.id === tid) : -1;
        setTimeout(() => {
          if (saved) threadsList?.scrollToOffset({ offset: saved.y, animated: false });
          else if (index >= 0) threadsList?.scrollToIndex({ index, animated: false });
        }, 80);
      });
    });
    return (
              <View style={{ width: props.width ?? 288, borderRightWidth: 1, borderColor: palette().border, overflow: "hidden", ...listSlide.style }}>
          {threadRailed() ? (
            <CollapsedThreadRail />
          ) : (
          <>
          <View style={{ padding: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
            {/* Portrait: a way back up the ladder to the boards, beside the list's name. */}
            {props.onOpenBoards ? (
              <View
                onPress={props.onOpenBoards}
                accessibilityLabel="展开板块栏"
                tooltip={hint("展开板块栏")}
                style={{ width: 26, height: 26, alignItems: "center", justifyContent: "center", borderRadius: 6 }}
              >
                <Text style={{ fontSize: 20, color: palette().muted }}>»</Text>
              </View>
            ) : null}
            {props.onBack ? (
              <View
                onPress={props.onBack}
                accessibilityLabel="返回板块栏"
                tooltip={hint("返回板块栏")}
                style={{ width: 26, height: 26, alignItems: "center", justifyContent: "center", borderRadius: 6 }}
              >
                <Text style={{ fontSize: 20, color: palette().muted }}>‹</Text>
              </View>
            ) : null}
            {/* The board's name stays put even while search is open: it keeps the same flex:1
                weight as the old spacer did, so the field and the compose/refresh icons still
                cluster at the right edge, but the user never loses the title they are reading.
                A small red dot rides along while notices or private messages wait. */}
            <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
              <Text style={{ fontSize: 15, color: palette().text, numberOfLines: 1, flexShrink: 1 }}>{headerTitle()}</Text>
              {noticeUnread() + pmUnread() > 0 ? (
                <View
                  accessibilityLabel="有未读提醒或短消息"
                  style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: "#e5484d" }}
                />
              ) : null}
            </View>
            {titleBarShown() ? null : <SearchControl {...searchProps} />}
            {canCompose() ? (
              <View onPress={openComposer} accessibilityLabel="发新帖" tooltip={hint("写新帖子 (c)")} style={{ minWidth: 32, minHeight: 32, alignItems: "center", justifyContent: "center", borderRadius: 6 }}>
                {/* A Canvas icon, not the SVG one: an `<Image>` child swallowed the press,
                    so the button next to search and refresh did nothing. */}
                <LineIcon name="pencil" size={16} />
              </View>
            ) : null}
            <View
              onPress={refreshing() || (!favorites() && !mine() && !replies() && !messages() && !noticesOpen() && !history() && !channel()) ? undefined : refreshThreads}
              accessibilityLabel="刷新帖子"
              tooltip={hint("刷新帖子")}
              style={{ minWidth: 32, minHeight: 32, alignItems: "center", justifyContent: "center", borderRadius: 6 }}
            >
              <RefreshIcon size={14} enabled={!refreshing() && (favorites() || mine() || replies() || messages() || noticesOpen() || history() || !!channel())} spinning={refreshing()} />
            </View>
          </View>
          {/* Only a board's threads carry an order setting, and each board remembers its own.
              Favorites, my threads/replies, messages, history and search results have none. */}
          {channel() && searchTerm() === null ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 12, paddingBottom: 6 }}>
              <View
                onPress={toggleFilters}
                accessibilityLabel={filtersOpen() ? "收起筛选" : "展开筛选"}
                style={{ width: 28, height: 26, alignItems: "center", justifyContent: "center", borderRadius: 5, backgroundColor: palette().surface }}
              >
                <LineIcon name={filtersOpen() ? "chevronUp" : "list"} size={14} />
              </View>
              {filtersOpen() ? (
                <>
                  <View onPress={() => { const c = channel(); if (c && sortOrder() !== "dateline") { setSortFor(c.id, "dateline"); refreshThreads(); } }}
                    accessibilityLabel="按发帖时间排序"
                    style={{ height: 26, justifyContent: "center", alignItems: "center", paddingHorizontal: 8, borderRadius: 5, backgroundColor: sortOrder() === "dateline" ? palette().selected : palette().surface }}>
                    <Text style={{ fontSize: 11, color: palette().text }}>发帖时间</Text>
                  </View>
                  <View onPress={() => { const c = channel(); if (c && sortOrder() !== "lastpost") { setSortFor(c.id, "lastpost"); refreshThreads(); } }}
                    accessibilityLabel="按回帖时间排序"
                    style={{ height: 26, justifyContent: "center", alignItems: "center", paddingHorizontal: 8, borderRadius: 5, backgroundColor: sortOrder() === "lastpost" ? palette().selected : palette().surface }}>
                    <Text style={{ fontSize: 11, color: palette().text }}>回帖时间</Text>
                  </View>
                  <View style={{ flex: 1 }} />
                  <Text style={{ fontSize: 10, color: palette().muted }}>长按帖子可隐藏</Text>
                </>
              ) : (
                <Text style={{ fontSize: 11, color: palette().muted, flex: 1 }}>
                  {sortOrder() === "dateline" ? "按发帖时间" : "按回帖时间"}
                </Text>
              )}
            </View>
          ) : null}
          {searchTerm() !== null && !listLoading() && posts().length === 0 ? (
            <Text style={{ fontSize: 13, color: palette().muted, textAlign: "center", padding: 16 }}>没有找到包含 “{searchTerm()}” 的帖子。</Text>
          ) : null}
          {history() && searchTerm() === null && historyRows().length === 0 ? (
            <Text style={{ fontSize: 13, color: palette().muted, textAlign: "center", padding: 16 }}>你打开过的帖子会显示在这里。</Text>
          ) : null}
          {listLoading() ? (
            <ListSkeleton rows={9} title={slowList() ? "网络较慢，正在加载…" : "正在加载帖子…"} />
          ) : nothingPicked() ? (
            <Placeholder
              title="选择一个版块以查看帖子。"
              detail={forumUser() ? undefined : "登录后即可查看收藏、主题、回复和私信。"}
            />
          ) : posts().length === 0 ? (
            // Picked and loaded, but nothing to show: a blank virtualized list reads as a bug.
            // The header's refresh and search stay available above this placeholder.
            <Placeholder title={emptyMessage()} above={emptySignIn()} />
          ) : (
          // A virtualized list: only the rows near the viewport exist, and they are reused as
          // the user scrolls. Its end (loading, failure, or "No more threads.") is the footer.
          <List
            style={{ flex: 1 }}
            contentStyle={{ padding: 6, gap: 3 }}
            each={listRows()}
            onViewableItemsChange={onRowsViewable}
            ref={(n: ListRef | null) => { threadsList = n ?? undefined; columnThreadsList = n ?? undefined; }}
            onScroll={rememberViewport}
            onScrollEnd={onListScrollEnd}
            estimatedItemSize={64}
            onLoadMore={() => loadMore()}
            refreshing={pullRefreshing()}
            onRefresh={onPullRefresh}
            footer={() => (
              // A fixed height: a footer that grows and shrinks by ~40 pt re-lays the list out
              // at the exact moment a page is merged, which adds to the rebuild churn.
              <View style={{ height: 44, alignItems: "center", justifyContent: "center" }}>
                {loadingMoreShown() ? <LoadingBar /> : null}
                {!more() && posts().length > 0 && !loadingMoreShown() ? (
                  <Text style={{ fontSize: 13, color: palette().muted, textAlign: "center" }}>没有更多帖子了。</Text>
                ) : null}
              </View>
            )}
          >
            {(row) => (
              // A section title of the history, or a thread. The row's thread is read through `row()`, as ThreadRow reads its item.
              row().kind === "header" ? (
                <Text style={{ fontSize: 11, color: palette().muted, paddingTop: 10, paddingBottom: 2, paddingHorizontal: 8 }}>{titleOf(row())}</Text>
              ) : (
                <ThreadRow
                  item={() => postOf(row())}
                  selected={() => (noticesOpen() ? thread() : messages() ? peer() : thread())?.id === postOf(row()).id}
                  avatar={() => avatarFor(postOf(row())) ?? (replies() ? (avatarOfName(forumUser() ?? undefined, currentSite())) : undefined)}
                  sortByDate={() => !!channel() && sortOrder() === "dateline"}
                  // The favorites list is all favorites, so its rows carry no star.
                  favorite={() => !favorites() && !!forumUser() && isFavorite(postOf(row()).id)}
                  viewed={() => isViewed(postOf(row()).id)}
                  // The history is the one list that holds both boards' threads: its rows name
                  // the forum they came from. Every other list belongs to a single board.
                  site={() => (history() ? siteOfThread(postOf(row()).id) : undefined)}
                  onPress={() => openThread(postOf(row()))}
                  onLongPress={() => pendingHide.set(postOf(row()))}
                />
              )
            )}
          </List>
          )}
          </>)}
        </View>
    );
  }

  return (
    <View style={{ flex: 1, alignSelf: "stretch" }}>
      {pickerSite() ? (
        <ChannelPickerSheet
          site={pickerSite()!}
          channels={channels()}
          picked={pickedChannels()[pickerSite()!] ?? []}
          onSave={(ids) => { savePicked(pickerSite()!, ids); pickerSite.set(null); }}
          onClose={() => pickerSite.set(null)}
        />
      ) : null}
      {titleBarShown() ? <TitleBar wide={wide} search={searchProps} /> : null}
      <View style={{ flex: 1, alignSelf: "stretch", flexDirection: "row" }}>
      {/* The home's two columns, side by side: a right swipe over them opens the folded column
          (its rail) and a left one folds it back, the way portrait's boards pane does with its own
          swipe. The thread beside them keeps its own right swipe back. */}
      {wantsPanes() ? null : (
        <View
          pan={{ x: foldPan }}
          panActivation={{ activeOffsetX: 18, failOffsetY: 10 }}
          onPanEnd={(e: any) => {
            // Nothing draws the drag (a fold is a step, not a slide): the value only has to go
            // back to rest for the next gesture to measure from there.
            foldPan.set(0);
            // A window too narrow for the full column has one state only (the rail), so a fold
            // there would be saved but never seen. Portrait's pane is the caller that can fold
            // at any width: it lays the column out either way.
            if (e?.cancelled || !wide()) return;
            applyFoldSwipe(e?.translation?.x ?? 0, e?.velocity?.x ?? 0);
          }}
          style={{ flexDirection: "row", alignSelf: "stretch" }}
        >
          <ChannelColumn />
          <ThreadsColumn />
        </View>
      )}
      {/* Column 3: the open thread. Under the title bar it extends up into the bar (a negative top margin),
          so the thread's title sits in the bar's caption area. */}
      <View style={{ flex: 1, alignSelf: "stretch", marginTop: titleBarShown() ? -titleBar().height : 0 }}>
        {composing() && canCompose() ? (
          <NewThread
            fid={channel()!.id}
            channel={channel()!.title}
            onPosted={threadPosted}
            // Cancelled in portrait: back to the list it was started from, not the empty body.
            onClose={() => { composing.set(false); if (wantsPanes()) portraitPane.set("list"); }}
          />
        ) : messages() && !noticesOpen() && peer() && detour().length === 0 ? (
          <Conversation
            peer={() => peer()!}
            site={listSite()}
            onOpenThread={openLinkedThread}
            onSwipeBack={() => { if (wantsPanes()) showPane("list"); else peer.set(null); }}
            onOpenSidebars={wantsPanes() ? () => showPane("boards") : undefined}
          />
        ) : shownThread() ? (
          <Thread
            // A thread from a link has no forum of its own here: its first page names it.
            fid={detour().length > 0 ? "" : (shownThread()!.fid ?? channel()?.id ?? "")}
            post={shownThread()!}
            signedIn={!!props.user()}
            onSignInNeeded={props.onSignInNeeded}
            focusPid={noticesOpen() && noticeFocusPid()
              ? noticeFocusPid()!
              : detour().length > 0 ? detour()[detour().length - 1].focus : undefined}
            onOpenThread={openLinkedThread}
            onOpenSidebars={wantsPanes() ? () => showPane("boards") : undefined}
            onBack={detour().length > 0 ? backFromLink : leaveThread}
            // A right swipe in the thread body goes back too (in portrait it returns to the list;
            // a thread opened from a link returns to the one before it).
            onSwipeBack={detour().length > 0 ? backFromLink : leaveThread}
            shortcutsOpen={() => shortcutsOpen()}
            onUnfavorited={() => {
              // In the favorites list, the removed thread leaves the list — and its cached
              // copy too, or reopening the list would show the stale row before the fetch.
              if (favorites() && detour().length === 0) {
                const id = thread()?.id;
                if (!id) return;
                posts.set(posts().filter((p) => p.id !== id));
                const key = favoritesKey();
                const cached = listCache.get(key);
                if (cached) {
                  listCache.set(key, { ...cached, items: cached.items.filter((p) => p.id !== id) });
                  saveListCache();
                }
              }
            }}
          />
        ) : (
          <View
            onPress={wantsPanes() ? () => showPane("boards") : undefined}
            accessibilityLabel={wantsPanes() ? "打开版块与帖子列表" : undefined}
            style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 12 }}
          >
            <PixelDino size={120} />
            <Text style={{ fontSize: 13, color: palette().muted }}>选择一个帖子</Text>
            {wantsPanes() ? (
              <>
                <View
                  onPress={() => showPane("boards")}
                  accessibilityLabel="打开版块与帖子列表"
                  style={{ paddingVertical: 6, paddingHorizontal: 12, backgroundColor: "transparent" }}
                >
                  <Text style={{ fontSize: 13, color: palette().link }}>浏览版块与帖子</Text>
                </View>
              </>
            ) : null}
          </View>
        )}
      </View>
      {/* Portrait's 3-2-1 ladder over the body: the list pane (2) or the boards pane (1). A right
          swipe steps back one rung (list → boards → away); the dimmed body does the same. Rendered
          from `paneShown`, which stays until the exit motion finishes (see the effect above). */}
      {wantsPanes() && paneShown() !== null ? (
        <>
          <View
            onPress={() => { paneExitRight = false; portraitPane.set(null); }}
            accessibilityLabel="关闭浮层，回到正文"
            style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, backgroundColor: "rgba(0, 0, 0, 0.35)", zIndex: 25, opacity: paneFade }}
          />
          <View
            pan={{ x: panePan }}
            panActivation={{ activeOffsetX: 18, failOffsetY: 10 }}
            onPanEnd={(e: any) => {
              // A cancelled swipe springs back to rest (M3 predictive back), rather than jumping.
              const settle = () => { void settleBack(panePan); };
              // The swipe that opened this pane is still travelling: only a new one steps back.
              if (Date.now() - paneOpenedAt < 350) { settle(); return; }
              const dx = e?.translation?.x ?? 0;
              const vx = e?.velocity?.x ?? 0;
              // A right swipe steps back one rung of the ladder rather than tearing the pane
              // down: the full-screen list goes back to the boards+list home; the boards home
              // then closes to the body — leaving to the RIGHT, the way the finger moved. This is
              // the same ladder the Back control uses, so a gesture and a tap never diverge.
              const right = !e?.cancelled && (dx > 60 || vx > 700);
              const left = !e?.cancelled && (dx < -60 || vx < -700);
              if (right) {
                // The boards pane is the ROOT of the portrait ladder: a right swipe here must
                // never close it back onto the body. The thread stays open underneath (leaving it
                // only shows a pane), so closing would reveal the thread again and launch effect
                // would reopen the boards — 正文→列表→双栏→正文, an endless loop. With the rail
                // folded, open the boards; once open the home is already fully shown, so bounce.
                if (paneShown() === "boards") {
                  applyFoldSwipe(dx, vx);
                  settle();
                  return;
                }
                // Only the full-screen list steps back to the boards home (an in-place swap).
                // Closing the last pane is left to the dim, the Back key and the list's back button.
                paneBack();
              } else if (left) {
                // Left swipes never close the pane. The boards home is the one rung with both
                // columns on screen, so there a left swipe folds them (the mirror of the right
                // swipe that opens them); the list alone has nothing to fold.
                if (paneShown() === "boards") applyFoldSwipe(dx, vx);
                void settle(); return;
              }
              settle();
            }}
            style={{
              position: "absolute", left: 0, top: 0, bottom: 0, zIndex: 26,
              width: windowSize().width,
              flexDirection: "row",
              backgroundColor: palette().bg,
              borderRightWidth: 1, borderColor: palette().border,
              opacity: paneFade,
            }}
          >
            {/* Portrait: the boards come with the list beside them, filling the window; the body
                stays behind them untouched. The list alone takes the window once a board opens. */}
            {paneShown() === "list" ? (
              <ThreadsColumn onBack={paneBack} width={windowSize().width} />
            ) : (
              <>
                <ChannelColumn full />
                <ThreadsColumn width={windowSize().width - (channelsCollapsed() ? RAIL_WIDTH : FULL_WIDTH)} />
              </>
            )}
          </View>
        </>
      ) : null}
      </View>
      {shortcutsOpen() ? <ShortcutsHelp keys={shortcutRows()} onClose={() => shortcutsOpen.set(false)} /> : null}
      {threadListPopoverOpen() && threadListAnchor() ? (
        <Overlay
          anchor={threadListAnchor()!}
          placement="right"
          align="start"
          offset={4}
          onPressOutside={() => threadListPopoverOpen.set(false)}
        >
          <View
            style={{
              width: 360,
              // Reach nearly the full portrait height so the overlay lists many more topics than before.
              height: Math.max(360, windowSize().height - 16),
              backgroundColor: palette().surface,
              borderWidth: 1,
              borderColor: palette().border,
              borderRadius: 10,
              overflow: "hidden",
            }}
          >
            <ThreadListPopoverContent />
          </View>
        </Overlay>
      ) : null}
      {pendingHide() ? (
        // The same centered card style as the thread's delete dialog.
        <Dialog
          animation="fade"
          onCancel={() => pendingHide.set(null)}
          style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}
          backdropStyle={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, backgroundColor: "rgba(0, 0, 0, 0.3)" }}
        >
          <View style={{ width: 320, padding: 20, gap: 12, borderRadius: 12, backgroundColor: palette().bg }}>
            <Text style={{ fontSize: 15, fontWeight: 600, color: palette().text }}>隐藏该贴？</Text>
            <Text style={{ fontSize: 13, color: palette().muted, numberOfLines: 2 }}>{pendingHide()!.title}</Text>
            <Text style={{ fontSize: 12, color: palette().muted }}>隐藏后不再显示在此帖子列表中。</Text>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
              <View
                onPress={() => pendingHide.set(null)}
                accessibilityLabel="取消"
                style={{ paddingVertical: 6, paddingHorizontal: 14, borderRadius: 6, borderWidth: 1, borderColor: palette().border }}
              >
                <Text style={{ fontSize: 13, color: palette().text }}>取消</Text>
              </View>
              <View
                onPress={() => { const p = pendingHide(); if (p) hideThread(p.id); pendingHide.set(null); }}
                accessibilityLabel="隐藏该贴"
                style={{ paddingVertical: 6, paddingHorizontal: 14, borderRadius: 6, backgroundColor: palette().danger }}
              >
                <Text style={{ fontSize: 13, fontWeight: 600, color: "#ffffff" }}>隐藏该贴</Text>
              </View>
            </View>
          </View>
        </Dialog>
      ) : null}
    </View>
  );
}
