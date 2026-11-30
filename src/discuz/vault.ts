import { Storage } from "nsh";

const KEY = "discoveryos/vault";
export type Credentials = { name: string; pass: string };
/** Cookies are kept per forum: the two accounts never share a session. `cookies` is
 *  4d4y's (what older versions wrote); `cookiesBySite` holds both jars. */
export type Vault = {
  creds: Credentials | null;
  cookies: Record<string, string>;
  cookiesBySite?: Record<string, Record<string, string>>;
};

let cache: Vault | null = null;
let initPromise: Promise<void> | null = null;
let writeChain: Promise<void> = Promise.resolve();

export function parseVault(raw: string | null): Vault {
  if (!raw) return { creds: null, cookies: {} };
  try {
    const v = JSON.parse(raw) as Partial<Vault> | null;
    const cookies: Record<string, string> = {};
    if (v?.cookies && typeof v.cookies === "object") {
      for (const [k, val] of Object.entries(v.cookies)) if (typeof val === "string") cookies[k] = val;
    }
    const cookiesBySite: Record<string, Record<string, string>> = {};
    if (v?.cookiesBySite && typeof v.cookiesBySite === "object") {
      for (const [site, bag] of Object.entries(v.cookiesBySite)) {
        if (!bag || typeof bag !== "object") continue;
        const jar: Record<string, string> = {};
        for (const [k, val] of Object.entries(bag)) if (typeof val === "string") jar[k] = val;
        cookiesBySite[site] = jar;
      }
    }
    return { creds: null, cookies, cookiesBySite };
  } catch { return { creds: null, cookies: {} }; }
}

/** True once the on-device cookies have been read into memory. */
export function vaultReady(): boolean { return cache !== null; }

/** Reads the persisted cookies exactly once; concurrent callers share the promise. */
export function initVault(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      try {
        const raw = await Storage.getItem(KEY);
        cache = parseVault(raw ?? null);
      } catch { cache = { creds: null, cookies: {} }; }
    })();
  }
  return initPromise;
}

export function loadVault(): Vault {
  return cache ?? { creds: null, cookies: {} };
}

/** Queues a durable write and returns a promise resolving once it is on disk. */
export function saveVault(next: Vault): Promise<void> {
  const bySite: Record<string, Record<string, string>> = {};
  for (const [site, bag] of Object.entries(next.cookiesBySite ?? {})) bySite[site] = { ...bag };
  const snapshot: Vault = { creds: null, cookies: { ...next.cookies }, cookiesBySite: bySite };
  cache = snapshot;
  const text = JSON.stringify(snapshot);
  writeChain = writeChain.then(() => Storage.setItem(KEY, text)).catch(() => undefined);
  return writeChain;
}

/** Waits for every queued write: called after sign-in so a background kill cannot lose the session. */
export function flushVault(): Promise<void> { return writeChain; }
