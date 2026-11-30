import type { Channel } from "./parse";
import { channelId, fidOfChannel, type Site } from "./site";

/**
 * The boards of each forum, read from the forums' own mobile home pages.
 *
 * 4d4y's `index.php` groups them under 4D4Y / 技术版区 / 生活版区; the mobile Chiphell home
 * (`forum.php`) groups them under 互动区 / 分享区 / 讨论区 / 站务区. Every entry here is a real
 * `forumdisplay.php?fid=N` (4d4y) or `forum.php?mod=forumdisplay&fid=N` (Chiphell) link on those
 * pages, so opening any of them goes through the same fid-based parser the first two boards use.
 * The list used to hold only two per forum — which is why the board manager offered two choices.
 */
const BOARDS: Record<Site, { fid: string; title: string; description: string }[]> = {
  "4d4y": [
    { fid: "2", title: "Discovery", description: "" },
    { fid: "6", title: "Buy & Sell 交易服务区", description: "最IN数码产品热卖场，易手产品交易区，Hot!" },
    { fid: "63", title: "已完成交易", description: "Buy & Sell 的子版块" },
    { fid: "7", title: "Geek Talks · 奇客怪谈", description: "业界、Bluetooth、WiFi、嵌入Linux、看法、非主流设备。" },
    { fid: "62", title: "Joggler", description: "Geek Talks 的子版块" },
    { fid: "9", title: "Smartphone", description: "智能手机：Windows Mobile/Windows Phone, Android, iOS, webOS, Symbian, and other" },
    { fid: "56", title: "iPhone, iPod Touch，iPad", description: "可以用两根手指头同时摸的手机和上网设备" },
    { fid: "60", title: "Android, Chrome, & Google", description: "Cloud Computing of Titan" },
    { fid: "12", title: "PalmOS ，Treo", description: "PalmOS的各种软件、硬件，Treo手机" },
    { fid: "40", title: "Palm芝麻宝典", description: "PalmOS 的子版块" },
    { fid: "22", title: "麦客爱苹果", description: "G4，Powerbook，iMac，iPod，OS X...Think Different，Live Elegant" },
    { fid: "14", title: "Windows Mobile，PocketPC，HPC", description: "WinCE/PPC上的各种硬件评测、软件使用、选择、比较、问题与解答。" },
    { fid: "50", title: "DC,NB,MP3,Gadgets...", description: "笔记本电脑、数码相机、MP3，各种电子玩具、游戏机" },
    { fid: "24", title: "意欲蔓延", description: "电影、音乐、读书、美术、摄影、English" },
    { fid: "23", title: "随笔与个人文集", description: "在岁月的书签上，留下我的痕迹" },
    { fid: "25", title: "吃喝玩乐", description: "美食、旅行~~~" },
    { fid: "51", title: "La Femme", description: "三月三日天气新，HP里多丽人" },
    { fid: "70", title: "俄乌战争", description: "Discovery 的子版块" },
    { fid: "64", title: "只讨论2.0", description: "Discovery 的子版块" },
  ],
  chiphell: [
    { fid: "312", title: "自由水世界2024", description: "讨论区 · 生活与技术的讨论" },
    { fid: "328", title: "交易区", description: "讨论区 · 生活与技术的讨论" },
    { fid: "146", title: "电脑讨论(新)", description: "讨论区 · 生活与技术的讨论" },
    { fid: "317", title: "新品\"纽斯\"", description: "讨论区 · 生活与技术的讨论" },
    { fid: "319", title: "原创分享(新)", description: "分享区 · 产品开箱与用户体验的分享" },
    { fid: "322", title: "家居", description: "分享区 · 产品开箱与用户体验的分享" },
    { fid: "315", title: "相关讨论", description: "分享区 · 产品开箱与用户体验的分享" },
    { fid: "257", title: "勋章申请区", description: "互动区 · 勋章和活动的会场" },
    { fid: "290", title: "iGame Mini 桌搭\"小钢炮\"装机赛", description: "互动区 · 勋章和活动的会场" },
    { fid: "283", title: "大恶魔的Blog", description: "互动区 · 勋章和活动的会场" },
    { fid: "22", title: "建议意见及投诉", description: "站务区" },
    { fid: "324", title: "举报专区", description: "站务区" },
    { fid: "99", title: "活动区归档", description: "站务区" },
  ],
};

/** The built-in channel list of a forum, ids namespaced (`chh:` for Chiphell). */
export function builtinChannels(site: Site): Channel[] {
  return BOARDS[site].map((b) => ({
    id: channelId(site, b.fid),
    title: b.title,
    description: b.description,
    newPosts: 0,
  }));
}

/** All built-in channels, in the column's order: 4d4y's boards, then Chiphell's. */
export const BUILTIN_CHANNELS: Channel[] = [...builtinChannels("4d4y"), ...builtinChannels("chiphell")];

/** Fills a forum's boards with the "today" counts a served index names. The page numbers boards by
 *  the forum's own fid, while a Chiphell channel's id carries the `chh:` prefix: matching on the id
 *  itself found nothing, which is why Chiphell's two boards showed no count next to their icons. */
export function withTodayCounts(boards: Channel[], found: Channel[]): Channel[] {
  return boards.map((board) => {
    const hit = found.find((c) => c.id === fidOfChannel(board.id));
    return hit ? { ...board, newPosts: hit.newPosts } : board;
  });
}

/**
 * Keeps the built-in board list as the order and the source of titles, lifts "today" counts from
 * the served page, and appends any board the page names that the built-in list missed. Names on
 * the page are cleaned (a year such as 2024 can be stripped), so a known board keeps its own
 * title — only newly discovered boards take the page's name.
 */
export function mergeChannels(found: Channel[], site: Site = "4d4y"): Channel[] {
  const base = builtinChannels(site);
  const known = new Set(base.map((c) => c.id));
  const out = base.map((board) => {
    const hit = found.find((c) => c.id === fidOfChannel(board.id));
    return hit && hit.newPosts > 0 ? { ...board, newPosts: hit.newPosts } : board;
  });
  for (const c of found) {
    const id = channelId(site, fidOfChannel(c.id));
    if (!c.id || !c.title || known.has(id)) continue;
    known.add(id);
    out.push({ ...c, id });
  }
  return out;
}

/** Merges boards found on a served page into the built-in list of a forum. */
export function mergeFound(found: Channel[], site: Site): Channel[] {
  return mergeChannels(found, site);
}
