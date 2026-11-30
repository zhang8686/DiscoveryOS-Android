/**
 * The two forums this build serves. Both run Discuz! X, so one client and one
 * parser pipeline can read either of them; what differs is the host, the
 * character set the pages are served in, and which cookies belong to which
 * account. Every request is tagged with the site it belongs to, and the
 * cookie jar, the charset and the base URL follow that tag.
 */
export type Site = "4d4y" | "chiphell";

export type SiteInfo = {
  /** Shown as the section header of the channel column. */
  name: string;
  /** Base URL that relative paths resolve against (trailing slash needed). */
  base: string;
  /** The encoding the site serves its pages in. */
  charset: "gbk" | "utf8";
};

export const SITES: Record<Site, SiteInfo> = {
  "4d4y": { name: "4D4Y 论坛", base: "https://www.4d4y.com/forum/", charset: "gbk" },
  chiphell: { name: "Chiphell 论坛", base: "http://www.chiphell.com/", charset: "utf8" },
};

export const SITE_ORDER: Site[] = ["4d4y", "chiphell"];

/** The channel id prefix that names the site. 4d4y keeps its bare fid so saved places,
 *  favorites and history written by earlier versions keep working. */
const CHH_PREFIX = "chh:";

/** The site a channel id belongs to. */
export function siteOfChannel(id: string): Site {
  return id.startsWith(CHH_PREFIX) ? "chiphell" : "4d4y";
}

/** The forum's own fid for a channel id (the prefix stripped). */
export function fidOfChannel(id: string): string {
  return id.startsWith(CHH_PREFIX) ? id.slice(CHH_PREFIX.length) : id;
}

/** The channel id for a forum's fid on `site`. */
export function channelId(site: Site, fid: string): string {
  return site === "chiphell" ? CHH_PREFIX + fid : fid;
}

/** The thread id key: threads of both forums are numbered independently. */
export function threadKey(site: Site, tid: string): string {
  return site === "chiphell" ? CHH_PREFIX + tid : tid;
}

/** The site a thread key belongs to (a bare id is 4d4y's). */
export function siteOfThread(key: string): Site {
  return key.startsWith(CHH_PREFIX) ? "chiphell" : "4d4y";
}

/** The tid inside a thread key. */
export function tidOfThread(key: string): string {
  return key.startsWith(CHH_PREFIX) ? key.slice(CHH_PREFIX.length) : key;
}

/** The site every request currently belongs to: set when a channel is opened. */
let current: Site = "4d4y";

export function currentSite(): Site {
  return current;
}

/** Listened to by the shell, so the account shown in the corner follows the forum being read. */
const siteListeners: ((site: Site) => void)[] = [];

export function onSiteChange(listener: (site: Site) => void): void {
  siteListeners.push(listener);
}

export function setCurrentSite(site: Site): void {
  if (current === site) return;
  current = site;
  for (const listener of siteListeners) listener(site);
}

export function siteBase(site: Site = current): string {
  return SITES[site].base;
}

/** `new URL` against the right base: relative page paths and avatars resolve per site. */
export function absoluteOn(site: Site, path: string): string {
  try {
    return new URL(path, SITES[site].base).href;
  } catch {
    return path;
  }
}
