import process from "process";
import { loadVault, saveVault, vaultReady } from "./vault";
import { currentSite, type Site } from "./site";

/** Debug only: the environment variable whose cookies are imported at first use. */
export const COOKIE_ENV = "DISCUZ_COOKIES";

/** One cookie jar per site: the two forums' accounts must never share a session. */
const jars: Record<Site, Map<string, string>> = {
  "4d4y": new Map(),
  chiphell: new Map(),
};
let loaded = false;
let envApplied = false;

/** Re-reads the cookie jars from the (ready) vault. Safe after `initVault()`. */
export function reloadCookies(): void {
  jars["4d4y"].clear();
  jars.chiphell.clear();
  const saved = loadVault();
  for (const [k, v] of Object.entries(saved.cookies ?? {})) jars["4d4y"].set(k, v);
  for (const [site, bag] of Object.entries(saved.cookiesBySite ?? {})) {
    if (site !== "chiphell" && site !== "4d4y") continue;
    for (const [k, v] of Object.entries(bag ?? {})) jars[site].set(k, v);
  }
  loaded = true;
  if (!envApplied) {
    envApplied = true;
    const env = process.env[COOKIE_ENV];
    if (env) {
      const imported = parseCookieText(env);
      for (const [k, v] of imported) jars["4d4y"].set(k, v);
      if (imported.size > 0) save();
    }
  }
}

/** Loads the saved cookies once the vault is ready. Before that, the jars stay
 * empty AND stay unlocked, so the first request can never permanently drop a
 * session that is still being read from disk. */
function ensureLoaded(): void {
  if (loaded) return;
  if (!vaultReady()) return;
  reloadCookies();
}

/**
 * Parses cookies from text: either a JSON object (`{"name":"value"}`) or a
 * `Cookie` header (`a=1; b=2`). Unusable entries are skipped.
 */
export function parseCookieText(text: string): Map<string, string> {
  const out = new Map<string, string>();
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      for (const [k, v] of Object.entries(obj)) if (typeof v === "string" && k) out.set(k, v);
    } catch {
    }
    return out;
  }
  for (const part of trimmed.split(";")) {
    const pair = part.trim();
    const eq = pair.indexOf("=");
    if (eq <= 0) continue;
    out.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  }
  return out;
}

/** Debug: the saved cookies of a site as JSON. It holds session secrets, so do not log it. */
export function exportCookies(site: Site = currentSite()): string {
  ensureLoaded();
  return JSON.stringify(Object.fromEntries(jars[site]), null, 2);
}

/** Debug: replaces a site's cookies with the given text (JSON or `Cookie` header). */
export function importCookies(text: string, site: Site = currentSite()): number {
  const imported = parseCookieText(text);
  if (imported.size === 0) return 0;
  const jar = jars[site];
  jar.clear();
  for (const [k, v] of imported) jar.set(k, v);
  loaded = true;
  save();
  return imported.size;
}

/** The `Cookie` header for a site's stored cookies, or `undefined` when there are none. */
export function cookieHeader(site: Site = currentSite()): string | undefined {
  ensureLoaded();
  const jar = jars[site];
  if (jar.size === 0) return undefined;
  return [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
}

/** Applies `Set-Cookie` lines to a jar. Returns whether the jar changed. */
export function applySetCookie(target: Map<string, string>, setCookies: string[]): boolean {
  let changed = false;
  for (const line of setCookies) {
    const [pair, ...attrs] = line.split(";").map((s) => s.trim());
    const eq = pair.indexOf("=");
    if (eq <= 0) continue;
    const name = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    const expired = attrs.some((a) => /^expires=/i.test(a) && Date.parse(a.slice(8)) < Date.now());
    if (value === "" || expired) {
      changed = target.delete(name) || changed;
    } else {
      changed = target.get(name) !== value || changed;
      target.set(name, value);
    }
  }
  return changed;
}

/** Takes a response's `Set-Cookie` values into the jar of `site`. */
export function absorbSetCookie(setCookies: string[], site: Site = currentSite()): void {
  if (!vaultReady()) return;
  ensureLoaded();
  if (applySetCookie(jars[site], setCookies)) save();
}

function save(): void {
  const vault = loadVault();
  void saveVault({
    ...vault,
    cookies: Object.fromEntries(jars["4d4y"]),
    cookiesBySite: { "4d4y": Object.fromEntries(jars["4d4y"]), chiphell: Object.fromEntries(jars.chiphell) },
  });
}

/** Forgets the cookies of one site (all sites when none is named). */
export function clearCookies(site?: Site): void {
  if (site) {
    jars[site].clear();
  } else {
    jars["4d4y"].clear();
    jars.chiphell.clear();
  }
  loaded = true;
  save();
}

/** Whether a session cookie was saved for this site. */
export function hasSavedCookies(site: Site = currentSite()): boolean {
  ensureLoaded();
  return jars[site].size > 0;
}
