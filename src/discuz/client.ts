import { USER_AGENT, formEncodeGb, fetchGbRequest, htmlEntities, postFormGb, postGbNoRedirect } from "./encoding";
import { currentSite, setCurrentSite, SITES, siteBase, type Site } from "./site";
import { absorbSetCookie, clearCookies, cookieHeader } from "./cookies";
import { flushVault } from "./vault";
import { htmlDecode, htmlToText, parseLoginQuestions, unescapeNumericEntities } from "./parse";
import { discuzPassword } from "./md5";
import type { ReplyNotice } from "./replyTo";

/** 4d4y's base URL, kept for the parts that still name it directly. */
export const HOST = "https://www.4d4y.com/forum/";

/** The base URL of the site the current request belongs to. */
function base(): string {
  return siteBase();
}

/** A post action's path: 4d4y serves the legacy `post.php`, Chiphell its own `forum.php?mod=post`. */
function postPath(action: string, site: Site = currentSite()): string {
  return site === "chiphell" ? `forum.php?mod=post&action=${action}` : `post.php?action=${action}`;
}

/** The login page path of a site (Discuz serves the same form under two routes). */
function loginPath(site: Site): string {
  // Chiphell's mobile template is the one that carries the picture captcha (its form action also
  // says mobile=2), so the page is asked for as a phone would ask for it.
  return site === "chiphell" ? "member.php?mod=logging&action=login&mobile=2" : "logging.php?action=login";
}

/** The logout link the header shows once a session is live: a fresh form hash comes with it. */
export function siteName(): string {
  return SITES[currentSite()].name;
}

/** Login gets its own deadlines. A slow config page must never masquerade as "登录失败". */
const LOGIN_TIMEOUT_MS = 20_000;
const LOGIN_VERIFY_MS = 15_000;
const CONFIG_TIMEOUT_MS = 8_000;

const LOGIN_REQUIRED = '<select name="loginfield" id="loginfield">';
const LOGOUT_LINK = /href="[^"]*action=logout(?:&amp;|&)formhash=([^"]+)"/;
const HIDDEN_FORMHASH = /<input[^>]*\bname="formhash"[^>]*\bvalue="([^"]+)"/;
const REPLY_OK = "非常感谢，您的回复已经发布，现在将转入主题页";
const POSTBOX = /<div class="postbox">([\s\S]*?)<\/div>/;
const AJAX_REFUSAL = /messagehandle_fastpost\('[^']*', '([^']*)'\)/;
const PAGE_SIZE = /name="pppnew" value="(\d+)" checked="checked"/;
const MEMBER_LINK = /<a href="space\.php\?uid=\d+"[^>]*>([^<]+)<\/a>/;
// The header's member name, on both forums: `<strong class="vwmy"><a …>name</a></strong>` on
// Chiphell (verified against its served HTML) and the same wrapper on 4d4y. The old
// `space.php?uid=` link only names 4d4y members, so it cannot be the sole source.
const VWMY_NAME = /class="vwmy"[^>]*>[\s\S]{0,80}?<a\b[^>]*>([^<]+)<\/a>/;
const VWMY_LINK = /<a\b[^>]*class="vwmy"[^>]*>([^<]+)<\/a>/;

/** The signed-in member's name from a served page, or "" when the page shows a guest. */
function memberName(html: string): string {
  const named = VWMY_NAME.exec(html)?.[1] ?? VWMY_LINK.exec(html)?.[1] ?? MEMBER_LINK.exec(html)?.[1];
  return named ? htmlDecode(named).trim() : "";
}

export type Session = { name: string; pass: string; questionId?: number; answer?: string };

/**
 * A value held separately for each forum. Sign-in state, form hashes and captcha answers are
 * session-bound and must never cross from one site to the other: switching boards is a normal
 * navigation, and an in-flight request of the previous site must keep reading its own bucket.
 * For a single-site app every access goes to the `4d4y` bucket, i.e. exactly the old behaviour.
 */
type PerSite<T> = Record<Site, T>;
function perSite<T>(make: () => T): PerSite<T> {
  return { "4d4y": make(), chiphell: make() };
}

const sessions: PerSite<Session | null> = perSite(() => null);
// Each site keeps its own account: signing into Chiphell must not rename the 4d4y account
// (nor show Chiphell's name in a 4d4y board's header).
const signedInNames: PerSite<string | null> = { "4d4y": null, chiphell: null };
const formHashes: PerSite<string | null> = { "4d4y": null, chiphell: null };
export let pageSize = 50;

/** A helper used by the request path: reads the bucket of the site a request belongs to.
 *  Defaulting to `currentSite()` keeps every existing call site unchanged. */
function siteOf(site: Site = currentSite()): Site {
  return site;
}

/** The form hash in a page, if it shows the logged-in header. */
export function parseFormHash(html: string): string | undefined {
  return LOGOUT_LINK.exec(html)?.[1];
}

/** The form hash in a page's hidden form input, if it has one. */
export function parseHiddenFormHash(html: string): string | undefined {
  return HIDDEN_FORMHASH.exec(html)?.[1];
}

/** The posts-per-page setting in the profile page, if present and positive. */
export function parsePageSize(html: string): number | undefined {
  const n = Number(PAGE_SIZE.exec(html)?.[1]);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

export function isLoginRequired(html: string): boolean {
  return html.includes(LOGIN_REQUIRED) || NO_PERMISSION.test(html) || html.includes("您尚未登录");
}

/** Chiphell answers a board guests may not read with its notice box, not the login form. */
const NO_PERMISSION = /没有权限访问该版块|抱歉，您尚未登录|您需要登录后才可以/;

/** A GB18030 request. Re-logs in once if the page asks for it (`retry`). */
export async function request(
  method: "GET" | "POST",
  path: string,
  options: { query?: [string, string][]; form?: [string, string][]; retry?: boolean; cookie?: string; timeoutMs?: number; site?: Site } = {},
): Promise<string> {
  const { retry = true } = options;
  try {
    return await requestOnce(method, path, options);
  } catch (e) {
    if (method !== "GET" || !retry) throw e;
    await new Promise<void>((resolve) => setTimeout(resolve, 400));
    return await requestOnce(method, path, { ...options, retry: false });
  }
}

async function requestOnce(
  method: "GET" | "POST",
  path: string,
  options: { query?: [string, string][]; form?: [string, string][]; retry?: boolean; cookie?: string; timeoutMs?: number; site?: Site } = {},
): Promise<string> {
  const { query, form, retry = true, cookie, timeoutMs } = options;
  // Snapshot the site at entry: a navigation during the await must not redirect this request
  // to the other forum's host, charset or cookie jar. Single-site runs see the same value.
  const site = siteOf(options.site ?? currentSite());
  const qs = query?.map(([k, v]) => `${formEncodeGb(k)}=${formEncodeGb(v)}`).join("&");
  const url = siteBase(site) + path + (qs ? (path.includes("?") ? "&" : "?") + qs : "");
  const body = method === "POST" && form ? form.map(([k, v]) => `${formEncodeGb(k)}=${formEncodeGb(v)}`).join("&") : undefined;
  const headerCookie = [cookieHeader(site), cookie].filter(Boolean).join("; ") || undefined;
  const { html, setCookies } = await fetchGbRequest(method, url, body, headerCookie, timeoutMs, site);
  absorbSetCookie(setCookies, site);
  // Every signed-in page carries a fresh form hash; keep the latest so writes don't use a stale one.
  if (formHashes[site]) {
    const fresh = parseHiddenFormHash(html) ?? parseFormHash(html);
    if (fresh) formHashes[site] = fresh;
  }
  const session = sessions[site];
  if (retry && isLoginRequired(html) && session) {
    const relogged = await reLogin(session.name, session.pass, session.questionId, session.answer, site);
    if (relogged) return request(method, path, { query, form, retry: false, cookie, timeoutMs, site });
  }
  return html;
}

/**
 * The thread page holding post `pid`, found through Discuz's `findpost` redirect, which the
 * fetch follows: the page's HTML and its page number (1 when the address names none).
 */
export async function findFloor(tid: string, pid: string, site: Site = currentSite()): Promise<{ html: string; page: number }> {
  setCurrentSite(site);
  const { html, setCookies, url } = await fetchGbRequest(
    "GET",
    site === "chiphell"
      ? `${siteBase(site)}forum.php?mod=redirect&goto=findpost&pid=${pid}&ptid=${tid}`
      : `${siteBase(site)}redirect.php?goto=findpost&pid=${pid}&ptid=${tid}`,
    undefined,
    cookieHeader() || undefined,
  );
  absorbSetCookie(setCookies);
  return { html, page: Number(new URL(url).searchParams.get("page")) || 1 };
}

/** The hidden values the site's own login form posts alongside the credentials. */
type LoginMeta = {
  hash?: string;
  sid?: string;
  loginhash?: string;
  /** Chiphell's TCaptcha form hash, sent beside the ticket that captcha produced. */
  seccode?: string;
  /** The login page's image captcha id, and the picture path the page asks for. */
  seccodeIdHash?: string;
  seccodeImagePath?: string;
};

/** Per-site scratch state for a sign-in attempt: captcha answers, the cached form page and the
 *  diagnostics the login page prints. Kept apart so a Chiphell attempt cannot leave a stale
 *  captcha or form hash behind for 4d4y (or vice versa). */
type LoginScratch = {
  seccodeAnswer: { idHash: string; code: string } | null;
  captchaProof: { ticket: string; randstr: string } | null;
  loginPage: { html: string; at: number } | null;
  loginPageNeedsSlider: boolean;
  lastLoginPageInfo: string;
  lastLoginReply: string;
};
const loginScratch: PerSite<LoginScratch> = perSite(() => ({
  seccodeAnswer: null,
  captchaProof: null,
  loginPage: null,
  loginPageNeedsSlider: false,
  lastLoginPageInfo: "",
  lastLoginReply: "",
}));

export function setSeccodeAnswer(idHash: string, code: string): void {
  const s = loginScratch[siteOf()];
  s.seccodeAnswer = code ? { idHash, code } : null;
}

export function hasSeccodeAnswer(): boolean {
  return loginScratch[siteOf()].seccodeAnswer !== null;
}

/** Drops the stored characters: the forum accepts each picture only once. */
export function clearSeccodeAnswer(): void {
  loginScratch[siteOf()].seccodeAnswer = null;
}

export function setCaptchaProof(ticket: string, randstr: string): void {
  // The visible WebView signs into Chiphell; stamp the proof into that site's bucket regardless
  // of which board is on screen so a later native form POST on Chiphell can carry it.
  loginScratch.chiphell.captchaProof = ticket ? { ticket, randstr } : null;
}

export function hasCaptchaProof(): boolean {
  return loginScratch[siteOf()].captchaProof !== null;
}

export function clearCaptchaProof(): void {
  loginScratch[siteOf()].captchaProof = null;
}

export function loginNeedsSlider(): boolean {
  return loginScratch[siteOf()].loginPageNeedsSlider;
}

export function loginPageInfo(): string {
  return loginScratch[siteOf()].lastLoginPageInfo;
}

async function readLoginPage(): Promise<string> {
  const s = loginScratch[siteOf()];
  if (s.loginPage && Date.now() - s.loginPage.at < 60_000) return s.loginPage.html;
  const html = await request("GET", loginPath(currentSite()), { retry: false, timeoutMs: LOGIN_TIMEOUT_MS });
  s.loginPage = { html, at: Date.now() };
  return html;
}

/**
 * The simple login page's picture captcha: its id, read from the page, and the picture itself,
 * fetched as bytes and handed over as a data URL so the app can show it with a plain image.
 */
export async function loadSeccodeHash(): Promise<{ idHash: string; imagePath?: string } | null> {
  const meta = await loadLoginMeta(true);
  if (!meta.seccodeIdHash) return null;
  return { idHash: meta.seccodeIdHash, imagePath: meta.seccodeImagePath };
}

export async function seccodeImage(idHash: string, path?: string): Promise<string> {
  const site = currentSite();
  const fallback = `misc.php?mod=seccode&idhash=${idHash}&mobile=2`;
  // The page's own picture address is reused, so whatever template asked for it still gets it;
  // only the update stamp changes, which is how the page's own "change picture" works.
  const source = path || fallback;
  const url = `${siteBase()}${source}${source.includes("?") ? "&" : "?"}update=${Date.now()}`;
  const cookie = cookieHeader(site);
  const response = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
      ...(cookie ? { Cookie: cookie } : {}),
    },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  const base64 = Buffer.from(bytes).toString("base64");
  // Discuz draws the captcha as a PNG or a JPEG by its settings; the leading bytes say which.
  const type = base64.startsWith("iVBOR") ? "image/png" : "image/jpeg";
  return `data:${type};base64,${base64}`;
}

/** Reads the login page so the POST carries a fresh form hash and sid, as a browser's does. */
async function loadLoginMeta(force = false): Promise<LoginMeta> {
  const s = loginScratch[siteOf()];
  if (force) s.loginPage = null;
  try {
    const html = await readLoginPage();
    s.loginPageNeedsSlider = /tcaptcha|TencentCaptcha|TCaptcha/i.test(html) && !/misc\.php\?mod=seccode/.test(html);
    s.lastLoginPageInfo = [
      `${html.length}B`,
      /misc\.php\?mod=seccode/.test(html) ? "seccode" : "no-seccode",
      /tcaptcha|TencentCaptcha|TCaptcha/i.test(html) ? "tcaptcha" : "no-tcaptcha",
      /name="seccodehash"/.test(html) ? "hash" : "no-hash",
    ].join(" ");
    return {
      hash: parseHiddenFormHash(html),
      sid: /name="sid"\s+value="([^"]+)"/.exec(html)?.[1],
      // Chiphell's login form carries a per-session hash in its action; the POST must repeat it.
      loginhash: /loginhash=([A-Za-z0-9]+)/.exec(html)?.[1],
      // The captcha's own hash, which the POST must send beside the ticket it produced.
      seccode: /name="seccodehash"\s+[^>]*value="([^"]+)"/.exec(html)?.[1],
      // The login page's picture captcha: its id and the picture path, taken from the page itself
      // because its templates write them differently (`updateseccode(...)` or a plain <img src).
      seccodeIdHash:
        /misc\.php\?mod=seccode[^"'<>\s]*idhash=([A-Za-z0-9]+)/.exec(html)?.[1] ??
        /updateseccode\('([A-Za-z0-9]+)'/.exec(html)?.[1],
      seccodeImagePath: /[^"'<>\s]*misc\.php\?mod=seccode[^"'<>\s]*/i
        .exec(html)?.[0]
        ?.replace(/&amp;/g, "&"),
    };
  } catch {
    // Without the form page the POST still has a chance with the session's known hash.
    return {};
  }
}

/** Forgets the cached login form, e.g. before a retry after a timeout. */
function refreshLoginMeta(): Promise<LoginMeta> { return loadLoginMeta(true); }

/**
 * Builds the login form exactly as the forum's `loginform` does. Exported so a
 * test can check the fields without a live forum.
 */
export function loginFormFields(
  name: string,
  pass: string,
  meta: LoginMeta,
  questionId = 0,
  answer = "",
  site: Site = currentSite(),
): [string, string][] {
  // 4d4y's form runs `pwmd5()`, which replaces the field with
  // `hex_md5(addslashes(password))`; Discuz checks md5(md5(password) . salt).
  // Chiphell's form has no such script and posts the password as typed.
  const form: [string, string][] = [
    ["username", name],
    ["password", site === "chiphell" ? pass : discuzPassword(pass)],
    ["loginfield", "username"],
    ["loginsubmit", "true"],
    // A persistent login (30 days, the web form's "记住登录" cookietime): without
    // it Discuz issues a session-only cookie, and a launch the next day asks again.
    ["cookietime", "2592000"],
    ["referer", ""],
  ];
  if (meta.hash) form.push(["formhash", meta.hash]);
  if (meta.sid) form.push(["sid", meta.sid]);
  if (site === "chiphell") {
    if (meta.loginhash) form.push(["loginhash", meta.loginhash]);
    form.push(["referer", "https://www.chiphell.com/"]);
    const scratch = loginScratch[site];
    // The captcha the reader solved: its hash and the two values Tencent returned. Without
    // them the site refuses the login, so an unsolved captcha posts none and fails honestly.
    if (scratch.captchaProof) {
      if (meta.seccode) form.push(["seccodehash", meta.seccode]);
      form.push(["codeVerifyTicket", scratch.captchaProof.ticket]);
      form.push(["codeVerifyRandstr", scratch.captchaProof.randstr]);
    }
    // The picture captcha the simple login page asks for: its id and the typed characters.
    if (scratch.seccodeAnswer) {
      form.push(["seccodehash", scratch.seccodeAnswer.idHash]);
      form.push(["seccodeverify", scratch.seccodeAnswer.code]);
    }
  }
  // A member who set a security question must answer it; field 0 posts none.
  if (questionId > 0) {
    form.push(["questionid", String(questionId)]);
    form.push(["answer", answer]);
  }
  return form;
}

const isTimeout = (e: unknown): boolean => e instanceof Error && e.message.startsWith("请求超时");

/**
 * The member's own form hash, read from a page served after the auth cookie was
 * set. A GET is safe to repeat, so a slow member page gets one more chance here
 * instead of re-posting the credentials.
 */
async function verifyLogin(): Promise<string | undefined> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const site = currentSite();
      let page: string;
      try {
        page = await request("GET", site === "chiphell" ? "home.php" : "my.php", {
          query: site === "chiphell" ? [["mod", "space"]] : [["item", "threads"]],
          retry: false,
          timeoutMs: LOGIN_VERIFY_MS,
        });
      } catch (e) {
        // A forum without a member home still proves the session on a board page: its header
        // shows the logout link only to a signed-in reader.
        if (site !== "chiphell") throw e;
        page = await request("GET", "forum.php", {
          query: [["mod", "forumdisplay"], ["fid", "312"]],
          retry: false,
          timeoutMs: LOGIN_VERIFY_MS,
        });
      }
      return parseFormHash(page);
    } catch (e) {
      if (!isTimeout(e) || attempt === 1) throw e;
    }
  }
  return undefined;
}

/** Proves a site's stored session without credentials — the path a pasted Cookie takes. */
export async function verifySession(site: Site = currentSite()): Promise<boolean> {
  setCurrentSite(site);
  try {
    const hash = await verifyLogin();
    if (!hash) return false;
    formHashes[site] = hash;
    return true;
  } catch {
    return false;
  }
}

export function lastLoginMessage(): string {
  const text = loginScratch[siteOf()].lastLoginReply;
  const hit = /class="alert_(?:error|info)"[^>]*>([\s\S]*?)<\/div>/.exec(text)
    ?? /<div[^>]*class="[^"]*message[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(text);
  const raw = hit?.[1] ?? "";
  const plain = htmlDecode(raw.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
  return plain.slice(0, 80);
}

async function dologin(name: string, pass: string, questionId = 0, answer = ""): Promise<string | undefined> {
  // A POST is never retried by `request`: doing it with a stale form hash only
  // wastes another attempt. A timeout is retried once with a freshly read form.
  const site = siteOf();
  const scratch = loginScratch[site];
  let posted = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    const meta = await loadLoginMeta();
    const form = loginFormFields(name, pass, meta, questionId, answer, site);
    try {
      scratch.lastLoginReply = "";
      const reply = await request("POST", site === "chiphell"
        ? `member.php?mod=logging&action=login&loginsubmit=yes${meta.loginhash ? `&loginhash=${meta.loginhash}` : ""}`
        : "logging.php?action=login&loginsubmit=yes", {
        form,
        retry: false,
        timeoutMs: LOGIN_TIMEOUT_MS,
      });
      scratch.lastLoginReply = reply;
      // A picture captcha answers one attempt only; a retry has to show a new one.
      scratch.seccodeAnswer = null;
      posted = true;
      break;
    } catch (e) {
      if (!isTimeout(e) || attempt === 1) throw e;
      // The first attempt may have reached the server just as the deadline passed:
      // a fresh form keeps the retry from using a stale hash/sid.
      await refreshLoginMeta();
    }
  }
  if (!posted) return undefined;
  // `requestOnce` has already absorbed the auth cookies from the reply here.
  // The forum's member page — not the login reply's guest hash — is the proof.
  return await verifyLogin();
}

// The login in progress per site. Requests that find the login page while one runs share its
// answer, so a burst of loads logs in once rather than once each — and a Chiphell re-login can
// never hide a 4d4y one behind the same promise.
const loginInFlight: PerSite<Promise<string | undefined> | null> = perSite(() => null);

function reLogin(name: string, pass: string, questionId?: number, answer?: string, site: Site = currentSite()): Promise<string | undefined> {
  // The new login's form hash replaces the old one: every write sends it, and the old one is refused.
  loginInFlight[site] ??= dologin(name, pass, questionId, answer)
    .then((hash) => {
      if (hash) formHashes[site] = hash;
      return hash;
    })
    .finally(() => {
    loginInFlight[site] = null;
  });
  return loginInFlight[site];
}

/** Reads the posts-per-page setting; a best-effort extra, never part of signing in. */
async function loadConfig(): Promise<void> {
  if (currentSite() !== "4d4y") return;
  const html = await request("GET", "memcp.php?action=profile&typeid=5", {
    retry: false,
    timeoutMs: CONFIG_TIMEOUT_MS,
  });
  const n = parsePageSize(html);
  if (n) pageSize = n;
}

/**
 * Logs in; on success keeps the credentials for re-login and loads the config.
 * Only the member page confirming the session can fail the login: the config
 * page is deliberately best-effort, so its failure cannot be shown as
 * "登录失败：请求超时" when the account was accepted.
 */
export async function login(name: string, pass: string, questionId = 0, answer = ""): Promise<boolean> {
  const site = siteOf();
  const hash = await dologin(name, pass, questionId, answer);
  if (!hash) {
    sessions[site] = null;
    formHashes[site] = null;
    return false;
  }
  sessions[site] = { name, pass, questionId, answer };
  signedInNames[site] = name;
  formHashes[site] = hash;
  try {
    await loadConfig();
  } catch { /* keep the default page size; the account is already signed in */ }
  // The auth cookie must be durable before the app can be backgrounded.
  await flushVault();
  return true;
}

/** The security questions the login page offers, in its order; empty when the page has none. */
export async function loadLoginQuestions(): Promise<{ id: number; text: string }[]> {
  try {
    return parseLoginQuestions(await readLoginPage());
  } catch {
    return [];
  }
}

/** Logs out and forgets the session. (Cookies are the platform's; see the notes.) */
export async function logout(): Promise<void> {
  const site = siteOf();
  try {
    if (formHashes[site]) {
      await request("GET", `${site === "chiphell" ? "member.php?mod=logging&action=logout" : "logging.php?action=logout"}&formhash=${formHashes[site]}`, { retry: false });
    }
  } finally {
    sessions[site] = null;
    signedInNames[site] = null;
    formHashes[site] = null;
    // Unchanged from the single-site build: signing out clears the saved cookies of both forums.
    clearCookies();
    await flushVault();
  }
}

/**
 * Resumes a saved session at launch. With saved cookies, the index page's
 * logout link says whether they still work; otherwise (or when they expired)
 * the saved password signs in again. A network failure keeps everything saved:
 * only a refused password clears it.
 */
export async function restoreSession(saved: { name: string; pass: string } | null): Promise<"signed-in" | "signed-out" | "offline"> {
  const site = siteOf();
  try {
    // Chiphell has no `my.php`; its member home is `home.php?mod=space`. Guests get a page
    // without the logout link, so the same form-hash proof works for both forums.
    const path = site === "chiphell" ? "home.php" : "my.php";
    const query: [string, string][] = site === "chiphell" ? [["mod", "space"]] : [["item", "threads"]];
    const html = await request("GET", path, { query, retry: false });
    const hash = parseFormHash(html);
    const member = memberName(html);
    if (hash) {
      formHashes[site] = hash;
      signedInNames[site] = member || saved?.name || null;
      // No password is stored on Android, so `session` stays null: the request
      // layer must not try to re-login with a blank password.
      sessions[site] = null;
      return "signed-in";
    }
    signedInNames[site] = null;
  } catch (e) {
    // A server refusal (`HTTP …`) is not a network failure: report it, so the
    // user sees why the login did not restore instead of a misleading "offline".
    if (e instanceof Error && e.message.startsWith("HTTP ")) throw e;
    return "offline";
  }
  if (!saved) return "signed-out";
  try {
    return (await login(saved.name, saved.pass)) ? "signed-in" : "signed-out";
  } catch {
    return "offline";
  }
}

/** The upload form and post time of a reply page (`post.php?action=reply`). */
export type ReplyBox = { uid: string; hash: string; posttime: string };

/** Reads the reply box's upload form and post time; `undefined` when the page has none. */
export function parseReplyBox(html: string): ReplyBox | undefined {
  const form = /<form name="imgattachform"[\s\S]*?<\/form>/.exec(html)?.[0];
  if (!form) return undefined;
  const uid = /name="uid" value="(\d+)"/.exec(form)?.[1];
  const hash = /name="hash" value="([0-9a-f]+)"/.exec(form)?.[1];
  const posttime = /name="posttime" id="posttime" value="(\d+)"/.exec(html)?.[1];
  return uid && hash && posttime ? { uid, hash, posttime } : undefined;
}

/** The image attachments the reply box lists as unused: `insertAttachimgTag('id')` in its list. */
export function parseAttachIds(html: string): string[] {
  return [...html.matchAll(/insertAttachimgTag\('(\d+)'\)/g)].map((m) => m[1]);
}

/** The attachment ids a reply's text inserts (`[attachimg]id[/attachimg]` for a picture, `[attach]id[/attach]` for a file), once each. */
export function attachedIds(content: string): string[] {
  return [...new Set([...content.matchAll(/\[attach(?:img)?\](\d+)\[\/attach(?:img)?\]/g)].map((m) => m[1]))];
}

// `STATUSMSG` of Discuz's `post.js`: the upload's failure codes, in English.
const UPLOAD_ERRORS: Record<string, string> = {
  "-1": "服务器错误",
  "1": "文件类型不允许",
  "2": "文件为空",
  "3": "文件过大",
  "4": "文件类型不允许",
  "5": "文件过大",
  "6": "附件总体积过大",
  "7": "不是有效的图片",
  "8": "文件无法保存",
  "9": "没有上传有效文件",
  "10": "不允许",
};

// The post time of the reply box an upload started on, per thread. The reply
// sends it with the attachments so Discuz links them to the post.
const postTimes = new Map<string, string>();

// The post time of a new thread's box, per channel; a thread not yet posted has no thread id.
const newThreadKey = (fid: string) => `new:${fid}`;

// The reply box of a thread, or the new-thread box of a channel when there is no thread yet.
async function replyBox(fid: string, tid?: string): Promise<ReplyBox> {
  const url = tid ? `${postPath("reply")}&fid=${fid}&tid=${tid}` : `${postPath("newthread")}&fid=${fid}`;
  const box = parseReplyBox(await request("GET", url));
  if (!box) throw new Error("回复框中没有图片上传入口");
  return box;
}

/** The unused image attachments of a post time, as the reply box lists them. */
async function unusedImages(posttime: string): Promise<string[]> {
  const html = await request("GET", "ajax.php?action=attachlist", {
    query: [["posttime", posttime], ["inajax", "1"], ["ajaxtarget", "attachlist"]],
  });
  return parseAttachIds(html);
}

/**
 * Uploads a picked image as the reply box's own upload does
 * (`misc.php?action=swfupload`), and resolves with its attachment id: the new
 * entry in the reply box's list. The reply then names it in `[attachimg]`.
 */
export async function uploadAttachment(fid: string, tid: string | undefined, file: File, kind: "image" | "file"): Promise<string> {
  if (!currentFormHash()) throw new Error("尚未登录");
  const box = await replyBox(fid, tid);
  postTimes.set(tid ?? newThreadKey(fid), box.posttime);
  return uploadToBox(box, file, kind);
}

/**
 * Uploads a picture while a post is being edited, through the edit form's own upload box. Its post
 * time is the edit form's, so the picture is linked to the post being edited (not to a new reply).
 */
export async function uploadEditAttachment(form: EditForm, file: File, kind: "image" | "file"): Promise<string> {
  if (!currentFormHash()) throw new Error("尚未登录");
  if (!form.upload) throw new Error("编辑表单中没有图片上传入口");
  return uploadToBox({ ...form.upload, posttime: form.posttime }, file, kind);
}

/** Sends a file through a box's upload form and resolves with its attachment id. */
async function uploadToBox(box: ReplyBox, file: File, kind: "image" | "file"): Promise<string> {
  const before = await unusedImages(box.posttime);
  const form = new FormData();
  form.append("uid", box.uid);
  form.append("hash", box.hash);
  form.append("Filedata", file, file.name);
  const { text, setCookies } = await postFormGb(
    base() +
      (currentSite() === "chiphell"
        ? `misc.php?mod=swfupload&operation=upload&simple=1&type=${kind}`
        : `misc.php?action=swfupload&operation=upload&simple=1&type=${kind}`),
    form,
    cookieHeader(),
  );
  absorbSetCookie(setCookies);
  const [marker, code, aid] = text.split("|");
  if (marker !== "DISCUZUPLOAD" || code !== "0") {
    const reason = marker === "DISCUZUPLOAD" ? UPLOAD_ERRORS[code] ?? `code ${code}` : text.slice(0, 80);
    throw new Error(`Upload failed: ${reason}`);
  }
  // The upload's own reply names the attachment when it does; else the list shows it.
  if (aid && /^\d+$/.test(aid)) return aid;
  const after = await unusedImages(box.posttime);
  const added = after.filter((id) => !before.includes(id));
  if (added.length === 0) {
    throw new Error(`The uploaded image is not in the reply box (upload reply: ${text.slice(0, 60)}; list: ${after.length} ids)`);
  }
  // Ids grow with each upload, so the newest is the largest.
  return added.reduce((a, b) => (Number(b) > Number(a) ? b : a));
}

// The app signs what it publishes: a small-font link at the end of a new thread or a reply. It is
// sent as Discuz BBCode, not raw HTML — Discuz escapes raw tags in a post, which shows the markup
// as text instead of a link. It is added here, in the two publish calls, so it never enters the
// editor or a draft and is not sent when editing an existing post.
const TAIL_TID = "3476658";
const TAIL_MARK = `viewthread.php?tid=${TAIL_TID}`;
const TAIL_BBCODE = `　[size=1][url=${HOST}viewthread.php?tid=${TAIL_TID}]| DiscoveryOSX[/url][/size]`;

/** Appends the signature once, after any attachments, without touching the author's text. A body
 *  that already carries the link (quoted, or copied from an earlier post) is left as it is. */
export function withSignature(content: string): string {
  return content.includes(TAIL_MARK) ? content : `${content.trimEnd()}${TAIL_BBCODE}`;
}

/**
 * The text a reply carries. The app's mark links a 4d4y thread, so it goes only to 4d4y: on
 * Chiphell a link to another forum is what a strict board may refuse (and its reply is signed by
 * the account's own signature there).
 */
export function replyTextFor(site: Site, content: string): string {
  return site === "chiphell" ? content : withSignature(content);
}

/**
 * Encodes a post body for the site. 4d4y speaks GB18030: the Swift app escapes characters outside
 * the CJK range as numeric references so the body stays plain ASCII where GB18030 is ambiguous —
 * keep that exactly as it was. Chiphell is UTF-8 (`formEncode` encodes its bytes directly), so the
 * same escaping would turn full-width punctuation (`，`=U+FF0C, `！`, `？`, `：`) into a literal
 * `&#65292;` that the board stores and shows as text. Send Chiphell's text verbatim instead.
 */
export function messageForSite(site: Site, text: string): string {
  return site === "chiphell" ? text : htmlEntities(text);
}

/** Whether a post goes out with the account's own signature ("使用签名"). Chiphell carries no tail
 *  — neither the app's mark nor the board profile's signature — so its posts say `0` outright. */
export function usesigFor(site: Site): string {
  return site === "chiphell" ? "0" : "1";
}

/** A reply the forum refused; its message is the forum's own words, shown to the user. */
export class ReplyRefused extends Error {}

/** Posts a reply to a thread (`DiscuzAPI.postReply`). Resolves on success;
 * rejects with the page's own message when Discuz refuses it. The image
 * attachments the text inserts (`[attachimg]`) go with it. `notice` is the web
 * reply form's hidden fields for a targeted reply; without it the post goes
 * out exactly as before. */
export async function postReply(fid: string, tid: string, content: string, notice?: ReplyNotice, site: Site = currentSite()): Promise<void> {
  const formHash = currentFormHash();
  if (!formHash) throw new Error("尚未登录");
  // Chiphell's reply is its own path (see `chiphellReply`): 4d4y's request below is unchanged.
  if (site === "chiphell") return chiphellReply(fid, tid, formHash, content, notice);
  // The Swift app sends `\n` as CRLF and escapes characters outside the
  // CJK range as numeric references, then percent-encodes the GB18030 bytes.
  const message = htmlEntities(replyTextFor(site, content).replace(/\n/g, "\r\n"));
  const ids = attachedIds(content);
  const extra: [string, string][] = [];
  if (notice) {
    extra.push(["noticeauthor", notice.noticeauthor]);
    extra.push(["noticetrimstr", notice.noticetrimstr]);
    extra.push(["noticeauthormsg", notice.noticeauthormsg]);
  }
  if (ids.length > 0) {
    const posttime = postTimes.get(tid) ?? (await replyBox(fid, tid)).posttime;
    extra.push(["posttime", posttime]);
    for (const id of ids) extra.push([`attachnew[${id}][description]`, ""]);
  }
  const html = await request(
    "POST",
    `${postPath("reply")}&fid=${fid}&tid=${tid}&extra=page%3D1&replysubmit=yes&infloat=yes&handlekey=fastpost&inajax=1`,
    {
      form: [["formhash", formHash], ["subject", ""], ["usesig", "0"], ["message", message], ...extra],
      cookie: "discuz_fastpostrefresh=0",
    },
  );
  const outcome = replyOutcome(html);
  if (outcome.posted === false) throw new ReplyRefused(outcome.reason);
}

/**
 * The refusal Discuz puts inside its AJAX envelope. A fast reply answers with
 * `<?xml …?><root><![CDATA[ … ]]></root>` whether it is refused or accepted: a refusal is the
 * `alert_error` box (or the message box) with the site's own words, a success is a
 * `succeedhandle_…` call. Without reading it, a refused reply looks exactly like an unclear
 * answer — which the app used to report as 回复已发布.
 */
export function ajaxReplyRefusal(html: string): string | undefined {
  const cdata = /<root><!\[CDATA\[([\s\S]*?)\]\]><\/root>/.exec(html)?.[1];
  if (!cdata) return undefined;
  const box = /class="alert_error"[^>]*>([\s\S]*?)<\/div>/.exec(cdata)?.[1]
    ?? /id="messagetext"[^>]*>([\s\S]*?)<\/div>/.exec(cdata)?.[1];
  const text = box ? htmlToText(box) : "";
  return text || undefined;
}

/**
 * A reply on Chiphell. Two things differ from 4d4y, and both were why a reply there was shown as
 * published while the thread stayed as it was:
 *
 * 1. The form posted is the one the site serves for this thread (`forum.php?mod=post&action=reply`),
 *    posted back **as it stands** — its own action (which already carries `fid`, `tid` and
 *    `replysubmit=yes`) and every hidden field it holds, including `wysiwyg=0`, which is what makes
 *    the text be read as plain text rather than as editor HTML. A hand-built field list was missing
 *    what that theme asks for.
 * 2. The site's answer is read, not assumed: a refusal in the AJAX envelope is shown in the site's
 *    words, and when the answer is neither a confirmation nor a refusal the thread's last post is
 *    fetched to look for the words. Chiphell signs nothing here: the app's 4d4y signature link is
 *    left off, since a link to another forum is exactly what a strict board may refuse.
 */
async function chiphellReply(fid: string, tid: string, formHash: string, content: string, notice?: ReplyNotice): Promise<void> {
  const page = await request("GET", `forum.php?mod=post&action=reply&fid=${fid}&tid=${tid}`, { site: "chiphell", retry: false });
  if (isLoginRequired(page)) throw new ReplyRefused("请重新登录后再回复。");
  const form = parsePostForm(page);
  const message = messageForSite("chiphell", content.replace(/\n/g, "\r\n"));
  const messageField = form?.messageField ?? "message";
  // Everything the form holds, minus what this request supplies itself. The page's own form hash
  // and post time are kept: they are the values the board just issued for this thread.
  const fields = (form?.fields ?? []).filter(
    ([k]) => k !== messageField && k !== "subject" && k !== "usesig" && k !== "noticeauthor" && k !== "noticetrimstr" && k !== "noticeauthormsg",
  );
  if (!fields.some(([k]) => k === "formhash")) fields.push(["formhash", formHash]);
  fields.push(["subject", form?.subject ?? ""]);
  // No tail on a Chiphell reply: neither the app's own mark (which links a 4d4y thread) nor the
  // account's signature from the board's profile — `usesig=0` says so to the site itself.
  fields.push(["usesig", usesigFor("chiphell")]);
  fields.push([messageField, message]);
  if (notice) {
    fields.push(["noticeauthor", notice.noticeauthor]);
    fields.push(["noticetrimstr", notice.noticetrimstr]);
    fields.push(["noticeauthormsg", notice.noticeauthormsg]);
  }
  const ids = attachedIds(content);
  if (ids.length > 0) {
    const stamp = postTimes.get(tid) ?? form?.posttime ?? (await replyBox(fid, tid)).posttime;
    if (!fields.some(([k]) => k === "posttime")) fields.push(["posttime", stamp]);
    for (const id of ids) fields.push([`attachnew[${id}][description]`, ""]);
  }
  // The form's action, cut to a path and marked as an AJAX submit so the board's answer can be
  // read. `replysubmit=yes` is already in it; a form that lacks it gets it added.
  const action = (form?.action || `forum.php?mod=post&action=reply&fid=${fid}&tid=${tid}&replysubmit=yes`).replace(/^https?:\/\/[^/]+\//, "");
  const target = `${action}${action.includes("replysubmit=") ? "" : `${action.includes("?") ? "&" : "?"}replysubmit=yes`}&inajax=1`;
  const html = await request("POST", target, { form: fields, site: "chiphell", retry: false, cookie: "discuz_fastpostrefresh=0" });
  const outcome = replyOutcome(html);
  if (outcome.posted === false) throw new ReplyRefused(outcome.reason);
  const refusal = ajaxReplyRefusal(html);
  if (refusal) throw new ReplyRefused(refusal);
  if (outcome.posted === true || /succeedhandle|reply_succeed|回复发布成功/.test(html)) return;
  // Neither word for it: read the thread's last post and look for the words themselves. A reply
  // that is not there is reported as not published — never as 回复已发布.
  const marker = firstLine(content);
  const last = await request("GET", `forum.php?mod=redirect&goto=lastpost&tid=${tid}`, { site: "chiphell", retry: false })
    .catch(() => "");
  const shown = htmlToText(unescapeNumericEntities(last));
  if (!marker || !shown.includes(marker)) {
    throw new ReplyRefused("论坛没有确认这条回复（可能未通过审核或未发布），请稍后刷新查看。");
  }
}

/** A post form as the site serves it: where it posts, every hidden value, and its text fields. */
export type PostForm = { action: string; fields: [string, string][]; messageField: string; subject?: string; posttime?: string };

/**
 * Reads `form#postform` — the reply page's own form — so a reply can be sent back exactly as the
 * board laid it out. Chiphell's reply form is `action="forum.php?mod=post&action=reply&fid=…&tid=…
 * &extra=&replysubmit=yes"` with `formhash`, `posttime`, `wysiwyg=0` and the three `notice…` fields
 * hidden in it; its subject arrives prefilled only when the form opened with one.
 */
export function parsePostForm(html: string): PostForm | undefined {
  const form = /<form\b[^>]*id="postform"[\s\S]*?<\/form>/.exec(html)?.[0];
  if (!form) return undefined;
  const action = htmlDecode(/<form\b[^>]*\baction="([^"]*)"/.exec(form)?.[1] ?? "");
  const fields: [string, string][] = [];
  for (const tag of form.matchAll(/<input\b[^>]*>/g)) {
    const type = /\btype="([^"]*)"/.exec(tag[0])?.[1]?.toLowerCase() ?? "text";
    if (type !== "hidden") continue;
    const name = /\bname="([^"]+)"/.exec(tag[0])?.[1];
    if (!name) continue;
    fields.push([name, htmlDecode(/\bvalue="([^"]*)"/.exec(tag[0])?.[1] ?? "")]);
  }
  const messageField = /<textarea\b[^>]*\bname="([^"]+)"/.exec(form)?.[1] ?? "message";
  const subject = /<input\b[^>]*\bname="subject"[^>]*\bvalue="([^"]*)"/.exec(form)?.[1];
  return {
    action,
    fields,
    messageField,
    ...(subject !== undefined ? { subject: htmlDecode(subject) } : {}),
    ...(fields.find(([k]) => k === "posttime")?.[1] ? { posttime: fields.find(([k]) => k === "posttime")![1] } : {}),
  };
}

/** A post's edit form (`post.php?action=edit`): its subject and text as the form holds them, and the form's post time. */
export type EditForm = { subject: string; message: string; posttime: string; upload?: { uid: string; hash: string } };

const EDIT_MESSAGE = /<textarea[^>]*name="message"[^>]*>([\s\S]*?)<\/textarea>/;
const EDIT_SUBJECT = /<input[^>]*name="subject"[^>]*value="([^"]*)"/;
const EDIT_POSTTIME = /name="posttime" id="posttime" value="(\d+)"/;
// Discuz's error box on a page it refused (e.g. an edit it does not allow).
const ALERT_ERROR = /<div class="alert_error">([\s\S]*?)<\/div>/;

/** Reads a post's edit form; `undefined` when the page has none. The text is decoded from the textarea's escaping. */
export function parseEditForm(html: string): EditForm | undefined {
  const raw = EDIT_MESSAGE.exec(html)?.[1];
  const posttime = EDIT_POSTTIME.exec(html)?.[1];
  if (raw === undefined || !posttime) return undefined;
  const subject = EDIT_SUBJECT.exec(html)?.[1] ?? "";
  // The edit page carries the reply box's upload form too, so pictures can be added while editing.
  const box = parseReplyBox(html);
  return {
    subject: htmlDecode(subject),
    message: htmlDecode(raw).replace(/\r\n?/g, "\n"),
    posttime,
    upload: box ? { uid: box.uid, hash: box.hash } : undefined,
  };
}

/** Opens a post's edit form (`post.php?action=edit`), as the site's own edit link does. */
export async function loadEditForm(fid: string, tid: string, pid: string, page = 1): Promise<EditForm> {
  const html = await request("GET", currentSite() === "chiphell" ? "forum.php" : "post.php", {
    query: [
      ...(currentSite() === "chiphell" ? [["mod", "post"] as [string, string]] : []),
      ["action", "edit"],
      ["fid", fid],
      ["tid", tid],
      ["pid", pid],
      ["page", String(page)],
    ],
  });
  if (isLoginRequired(html)) throw new ReplyRefused("请重新登录后再编辑。");
  const form = parseEditForm(html);
  if (!form) throw new ReplyRefused(alertText(html) ?? "无法打开这条回复的编辑页面。");
  return form;
}

/** The text of the forum's error box on a page, if it shows one. */
function alertText(html: string): string | undefined {
  const text = ALERT_ERROR.exec(html)?.[1]?.replace(/<[^>]*>/g, "").trim();
  return text || undefined;
}

/** The first line of a text that is not blank: what the saved post must still start with. */
function firstLine(text: string): string {
  return text.split("\n").map((line) => line.trim()).find((line) => line.length > 0) ?? "";
}

/**
 * Saves an edit to a post (`post.php?action=edit&editsubmit=yes`), with the form the site sends
 * from a browser. `form` is the edit form as it was loaded (its subject and post time are sent back).
 * The forum's answer is not parsed for success: the edit form is read again, and the edit counts as
 * saved when it starts with the new text's first line. Rejects with `ReplyRefused` otherwise.
 */
export async function editPost(fid: string, tid: string, pid: string, page: number, form: EditForm, content: string): Promise<void> {
  const formHash = currentFormHash();
  if (!formHash) throw new Error("尚未登录");
  const site = currentSite();
  const message = messageForSite(site, content.replace(/\n/g, "\r\n"));
  const fields: [string, string][] = [
    ["formhash", formHash],
    ["posttime", form.posttime],
    ["wysiwyg", "1"],
    ["fid", fid],
    ["tid", tid],
    ["pid", pid],
    ["page", String(page)],
    ["iconid", "0"],
    ["subject", messageForSite(site, form.subject)],
    ["message", message],
    ["tags", ""],
    ["usesig", usesigFor(currentSite())],
    ["editsubmit", "true"],
  ];
  // The pictures the text inserts are linked to the post, as a reply's are.
  for (const id of attachedIds(content)) fields.push([`attachnew[${id}][description]`, ""]);
  const body = fields.map(([k, v]) => `${formEncodeGb(k)}=${formEncodeGb(v)}`).join("&");
  const answer = await postGbNoRedirect(
    currentSite() === "chiphell"
      ? `${base()}forum.php?mod=post&action=edit&extra=&editsubmit=yes`
      : `${base()}post.php?action=edit&extra=&editsubmit=yes&mod=`,
    body,
    cookieHeader() || undefined,
  );
  absorbSetCookie(answer.setCookies);
  // A saved edit answers with a redirect (302) to the thread: the forum's own word that it is saved.
  if (answer.status >= 300 && answer.status < 400 && answer.location && threadIdFromUrl(answer.location) === tid) return;
  // Otherwise (the redirect is hidden, or the forum answered with a page): read the edit form again.
  const saved = await loadEditForm(fid, tid, pid, page);
  const want = firstLine(content);
  if (!want || !saved.message.split("\n").some((line) => line.trim() === want)) {
    throw new ReplyRefused(alertText(answer.html) ?? "论坛未保存本次修改。");
  }
}

/**
 * Deletes reply `pid` the way the forum's edit box does: its edit form sent with `delete` set
 * (the box's Delete checkbox). The reply is gone when its edit form no longer opens; a forum
 * that still opens it refused the delete, and its own words are shown.
 */
export async function deletePost(fid: string, tid: string, pid: string, page: number, form: EditForm): Promise<void> {
  const formHash = currentFormHash();
  if (!formHash) throw new Error("尚未登录");
  const site = currentSite();
  const fields: [string, string][] = [
    ["formhash", formHash],
    ["posttime", form.posttime],
    ["wysiwyg", "1"],
    ["fid", fid],
    ["tid", tid],
    ["pid", pid],
    ["page", String(page)],
    ["subject", messageForSite(site, form.subject)],
    ["message", messageForSite(site, form.message.replace(/\n/g, "\r\n"))],
    ["delete", "1"],
    ["editsubmit", "true"],
  ];
  const body = fields.map(([k, v]) => `${formEncodeGb(k)}=${formEncodeGb(v)}`).join("&");
  const answer = await postGbNoRedirect(
    currentSite() === "chiphell"
      ? `${base()}forum.php?mod=post&action=edit&extra=&editsubmit=yes`
      : `${base()}post.php?action=edit&extra=&editsubmit=yes&mod=`,
    body,
    cookieHeader() || undefined,
  );
  absorbSetCookie(answer.setCookies);
  try {
    await loadEditForm(fid, tid, pid, page);
  } catch (e) {
    if (e instanceof ReplyRefused) return;
    throw e;
  }
  throw new ReplyRefused(alertText(answer.html) ?? "论坛未删除该回复。");
}

/**
 * Reads the answer to a reply POST. Discuz confirms a post with `REPLY_OK`. It refuses one
 * either with its `postbox` box (the full page) or with the AJAX call
 * `messagehandle_fastpost('<code>', '<message>')`, e.g. the 30-second flood limit. A response
 * with neither is not a refusal, so the post is treated as made and the thread is refreshed
 * to show what the server holds.
 */
export function replyOutcome(html: string): { posted: true | "unsure" } | { posted: false; reason: string } {
  if (html.includes(REPLY_OK)) return { posted: true };
  const ajax = AJAX_REFUSAL.exec(html)?.[1];
  if (ajax) return { posted: false, reason: ajax };
  const refusal = POSTBOX.exec(html)?.[1];
  if (refusal) return { posted: false, reason: refusal.replace(/<[^>]*>/g, "").trim() };
  return { posted: "unsure" };
}

/** A new thread whose answer does not show it was posted. It is not retried, since it may be there already. */
export class ThreadUnconfirmed extends Error {}

/** The hidden fields of a post form (`form#postform`), minus the ones the caller sets itself. */
export function parsePostFormHidden(html: string): [string, string][] {
  const form = /<form[^>]*id="postform"[\s\S]*?<\/form>/.exec(html)?.[0] ?? html;
  const owned = new Set(["formhash", "posttime", "wysiwyg", "subject", "message"]);
  const out: [string, string][] = [];
  for (const tag of form.matchAll(/<input\b[^>]*type="hidden"[^>]*>/g)) {
    const name = /\bname="([^"]+)"/.exec(tag[0])?.[1];
    if (!name || owned.has(name)) continue;
    out.push([name, htmlDecode(/\bvalue="([^"]*)"/.exec(tag[0])?.[1] ?? "")]);
  }
  return out;
}

/** The post time of the new-thread form (`post.php?action=newthread`), if the page has one. */
export function parseNewThreadPostTime(html: string): string | undefined {
  return /name="posttime" id="posttime" value="(\d+)"/.exec(html)?.[1];
}

/** The thread a URL names (`viewthread.php?tid=N`, or Chiphell's `thread-N-1-1.html`): where the forum
 *  sends the user once a new thread is posted. */
export function threadIdFromUrl(url: string): string | undefined {
  return /\bviewthread\.php\?tid=(\d+)/.exec(url)?.[1] ?? /\/thread-(\d+)-/.exec(url)?.[1];
}

/**
 * Posts a new thread in `fid` (`post.php?action=newthread`), with the same form the site sends
 * from a browser. Resolves with the new thread's id, or `undefined` when the forum confirmed the
 * post without showing the thread. Rejects with `ReplyRefused` when the forum refuses it, and
 * with `ThreadUnconfirmed` when the answer shows neither.
 */
export async function postThread(fid: string, subject: string, content: string): Promise<string | undefined> {
  const formHash = currentFormHash();
  if (!formHash) throw new Error("尚未登录");
  if (!subject.trim()) throw new ReplyRefused("请填写标题。");
  // The form's post time is read first, as the reply box's is; the site checks it with the post.
  const formPage = await request("GET", `${postPath("newthread")}&fid=${fid}`);
  if (isLoginRequired(formPage)) throw new ReplyRefused("请重新登录后再发帖。");
  const posttime = parseNewThreadPostTime(formPage);
  if (!posttime) throw new ReplyRefused("无法读取这个版块的发帖表单。");
  const site = currentSite();
  const fields: [string, string][] = [
    ["formhash", formHash],
    ["posttime", posttime],
    ["wysiwyg", "1"],
    ["iconid", ""],
    ["subject", messageForSite(site, subject.trim())],
    // Chiphell carries no tail: the app's mark links a 4d4y thread, and the account's signature
    // is left off as well (see `usesigFor`). 4d4y posts are signed exactly as before.
    ["message", messageForSite(site, (site === "chiphell" ? content : withSignature(content)).replace(/\n/g, "\r\n"))],
    ["tags", ""],
    ["usesig", usesigFor(currentSite())],
    ...parsePostFormHidden(formPage).filter(([k]) => k !== "save" && !k.endsWith("[]")),
  ];
  // The pictures and files the text inserts go with the thread, linked by the post time their box
  // uploaded them under; the form's own post time is then that one.
  const ids = attachedIds(content);
  if (ids.length > 0) {
    const stamp = postTimes.get(newThreadKey(fid)) ?? posttime;
    fields.find(([k]) => k === "posttime")![1] = stamp;
    for (const id of ids) fields.push([`attachnew[${id}][description]`, ""]);
  }
  const body = fields.map(([k, v]) => `${formEncodeGb(k)}=${formEncodeGb(v)}`).join("&");
  const { html, setCookies, url } = await fetchGbRequest(
    "POST",
    currentSite() === "chiphell"
      ? `${base()}forum.php?mod=post&action=newthread&fid=${fid}&extra=&topicsubmit=yes`
      : `${base()}post.php?action=newthread&fid=${fid}&extra=&topicsubmit=yes`,
    body,
    cookieHeader() || undefined,
  );
  absorbSetCookie(setCookies);
  // A successful post redirects to the new thread; the final URL (after the redirect) names it.
  const tid = threadIdFromUrl(url);
  if (tid) {
    postTimes.delete(newThreadKey(fid));
    return tid;
  }
  if (isLoginRequired(html)) throw new ReplyRefused("请重新登录后再发帖。");
  const outcome = replyOutcome(html);
  if (outcome.posted === false) throw new ReplyRefused(outcome.reason);
  if (outcome.posted === true) {
    postTimes.delete(newThreadKey(fid));
    return undefined;
  }
  throw new ThreadUnconfirmed("论坛未确认新主题。");
}

/** Records an account signed in elsewhere (the web-view sign-in knows only the page it landed on). */
export function setSignedInName(site: Site, name: string | null): void {
  signedInNames[site] = name;
}

/**
 * Reads the session Chiphell's own sign-in page (in the app's web view) left behind: its
 * front page greets the reader by name in `vwmy`, and shows the logout link only to a member.
 * Resolves with the name, or null when nobody is signed in there.
 */
export async function adoptWebSession(site: Site): Promise<string | null> {
  setCurrentSite(site);
  // The sign-in page can land on the front page, the member home, or a redirect in between;
  // a member header carries the name and a fresh form hash on any of them. Read both, and keep
  // whichever one actually shows the member, so a successful login is never reported as failed
  // just because the chosen path happened to render the guest variant.
  const paths = site === "chiphell"
    ? ["forum.php", "home.php?mod=space"]
    : [""];
  let page = "";
  for (const path of paths) {
    try {
      const candidate = await request("GET", path, { retry: false });
      if (memberName(candidate) || LOGOUT_LINK.test(candidate)) {
        page = candidate;
        break;
      }
      if (!page) page = candidate;
    } catch {
      // Try the next path; the web view may still be following the login redirect.
    }
  }
  const signedIn = memberName(page);
  const hasLogout = LOGOUT_LINK.test(page);
  if (!signedIn && !hasLogout) return null;
  // A WebView sign-in only leaves a page behind: the name alone was enough to show in the corner,
  // but every write (reply/edit/new thread) needs the form hash from that same member page.
  // Without this, adopting a valid session still failed with "尚未登录" on the first post.
  const fresh = parseFormHash(page) ?? parseHiddenFormHash(page);
  if (fresh) formHashes[site] = fresh;
  signedInNames[site] = signedIn || signedInNames[site] || "Chiphell";
  return signedInNames[site];
}

/** The signed-in name of `site` (the one being read, by default). */
export function currentUser(site: Site = currentSite()): string | null {
  return signedInNames[site] ?? null;
}

/**
 * The form hash a POST needs (`DiscuzAPI.sharedFormHash`). The site-scoped form is for writes
 * started from a list whose own site is explicit — a Chiphell list opened while the board is
 * still 4d4y must sign its POST with Chiphell's hash, never the board's.
 */
export function formHashFor(site: Site): string | null {
  return formHashes[site];
}

export function currentFormHash(): string | null {
  return formHashes[siteOf()];
}
