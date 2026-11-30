import { Storage } from "nsh";
import { loadUser } from "./forum";
import { absoluteUrl } from "./parse";
import { avatarUrlForUid } from "./avatarUrl";
import { currentSite, SITES, type Site } from "./site";

const TTL_MS = 24 * 60 * 60 * 1000;
// A member with no face must not stay faceless for a day: a lookup made before the forum's
// session was ready used to poison the cache until the next launch.
const EMPTY_TTL_MS = 5 * 60 * 1000;

type Entry = { avatar: string; at: number };

// 4d4y keeps its historic key so existing caches keep working; CHH gets its own bucket
// (the two boards can have the same member name with completely different faces).
const userKey = (name: string, site: Site) => site === "4d4y" ? `avatar:${name}` : `avatar:${site}:${name}`;

// The lookups under way, by key: callers that ask for the same name share one.
const inFlight = new Map<string, Promise<unknown>>();
// Names resolved in this process. A resolved name never touches Storage again: a long
// list used to re-read and re-parse the same entry on every scroll/pages merge. Only a
// successful address is kept here; a failure that was cached here stayed a dinosaur for
// the whole process, even after the forum's session had become available.
const resolved = new Map<string, string>();

function shared<T>(key: string, load: () => Promise<T>): Promise<T> {
  const pending = inFlight.get(key);
  if (pending) return pending as Promise<T>;
  const request = load().finally(() => {
    if (inFlight.get(key) === request) inFlight.delete(key);
  });
  inFlight.set(key, request);
  return request;
}

/** The avatar's absolute address of `name`, `undefined` when the user has none. */
export function userAvatar(name: string, site: Site = currentSite()): Promise<string | undefined> {
  const key = site === "4d4y" ? name : `${site}:${name}`;
  if (resolved.has(key)) return Promise.resolve(resolved.get(key));
  const base = SITES[site].base;
  // Share one lookup, then remember the answer in memory: a long list used to re-read
  // Storage for the same name at every scroll/page merge, even though nothing changed.
  const lookup = shared(`user:${key}`, async () => {
    const cached = await readEntry<Entry>(userKey(name, site));
    if (cached && fresh(cached, cached.avatar ? TTL_MS : EMPTY_TTL_MS)) {
      return cached.avatar ? absoluteUrl(cached.avatar, base) : undefined;
    }
    const user = await loadUser(name, site);
    // The profile's avatar element can be missing while its uid is there; the uid alone builds
    // the same picture URL, so a row does not fall back to a grey square in that case.
    const avatar = user?.avatar || avatarUrlForUid(user?.id, site) || "";
    await Storage.setItem(userKey(name, site), JSON.stringify({ avatar, at: Date.now() } satisfies Entry)).catch(() => undefined);
    return avatar ? absoluteUrl(avatar, base) : undefined;
  });
  return lookup.then((url) => {
    if (url) resolved.set(key, url);
    return url;
  });
}

/** Drops the in-memory avatar answers (e.g. on sign-out, when a member sees a different list). */
export function clearResolvedAvatars(): void {
  resolved.clear();
}

const fresh = (entry: { at: number }, ttl: number) => Date.now() - entry.at < ttl;

async function readEntry<T extends { at: number }>(key: string): Promise<T | undefined> {
  try {
    const raw = await Storage.getItem(key);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Partial<T>;
    if (typeof parsed.at !== "number") return undefined;
    return parsed as T;
  } catch {
    return undefined;
  }
}
