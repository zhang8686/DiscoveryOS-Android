import { effect, signal, View, WebView, windowSize, type WebViewRef } from "nsh";
import { Updater } from "../nativeStub";
import { BUILD_INFO } from "../buildInfo";
import { setWebBridge, type BridgeRequest, type BridgeResponse } from "../discuz/webBridge";
import { setCaptchaProof } from "../discuz/client";
import { webLoginOpen } from "./loginState";
import { LOGIN_HEADER_H } from "./loginLayout";
import { diagLog } from "./webDiag";

// https: a page on an https origin cannot fetch http (mixed content), and the web view refuses
// cleartext anyway.
const HOME = "https://www.chiphell.com/";
const LOGIN = "https://www.chiphell.com/member.php?mod=logging&action=login&mobile=2";
const LOGIN_DESKTOP = "https://www.chiphell.com/member.php?mod=logging&action=login&mobile=no";

/** Which template the sign-in sheet asks for. The mobile plugin's page is small and its form can
 *  render collapsed inside the app's web view; the desktop template is the DOM the parsers were
 *  written against, so it is offered as a switch instead of a one-way bet. */
export const loginTemplate = signal<"mobile" | "desktop">("mobile");

/** The address the sheet navigates to for the chosen template. */
export function loginAddress(): string {
  return loginTemplate() === "desktop" ? LOGIN_DESKTOP : LOGIN;
}

/** Chiphell's mobile plugin decides the template by user agent, and the pages it returns that way
 *  are a different DOM from the desktop ones the parsers were built against. Discuz honours a
 *  "mobile" query switch, so every request the channel makes asks for the desktop template. */
export function desktopUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.endsWith("chiphell.com")) return url;
    parsed.protocol = "https:";
    parsed.searchParams.set("mobile", "no");
    return parsed.toString();
  } catch {
    return url;
  }
}

/**
 * The single WebView in this app. It is mounted ONCE, at startup, and loads the site's front page
 * immediately: starting it late (a second WebView created when the reader taps 在 App 内登录) never
 * navigates on this runtime — it stays on about:blank, runs only our injected script, and reports
 * 正文 0 字 / DOM 114. Every earlier fix rebuilt that second view with different props; none could
 * make it load. Reusing this already-loaded view is the fix: the sign-in sheet is just a different
 * frame and size of the same WebView, navigated in place.
 *
 * While hidden it keeps its full frame at `opacity: 0` (never a 1x1 frame: the page would lay
 * itself out in a one-point viewport and draw nothing later) and keeps its cookies, so the bridge
 * keeps working. While the sheet is up it is simply made visible, already on the login page; the
 * sheet's own JSX draws the header and status above it. Closing the sheet navigates back to the
 * home page for the bridge.
 */

// Signals the sign-in sheet reads to describe what the single WebView is showing.
export const siteViewReport = signal("");
export const siteViewPageSeen = signal(false);
export const siteViewFailure = signal("");
export const siteViewAddress = signal("");
export const siteViewVerifiedHint = signal("");
/** The sheet's diagnostics card is open. It is drawn on the surface, under the page's fixed frame,
 *  so the page steps aside (see the frame in `WebBridgeHost`) instead of covering it. */
export const siteViewDiagOpen = signal(false);
/** The sheet is showing a card over the page (the Cookie takeover form). Like `siteViewDiagOpen`,
 *  it moves the page aside, because a card drawn on the surface would otherwise sit under it. */
export const siteViewPanelOpen = signal(false);

let viewRef: WebViewRef | undefined;
let lastWanted: "home" | "login" = "home";
let navTimer: ReturnType<typeof setTimeout> | undefined;
// Module scope, not component scope: a re-render must not forget which sheet state the view was
// last navigated for, or the very next re-render would reload the sign-in page again.
let lastOpen: "chiphell" | null = null;
// Which navigation the page on screen belongs to. A page that reported in never gets the
// cold-start retry, so a form the reader is filling is not reloaded under their fingers.
let navSeq = 0;
let committedSeq = -1;
// When the same address was last asked for. A stuck/重复的触摸 or a caller that fires on every
// frame must not be able to reload the page faster than a person could read it.
let lastNavUrl = "";
let lastNavAt = 0;
// Last frame the diagnostics reported, so a resize storm does not flood the log.
let lastFrameLabel = "";
/** The last visibility decision, so the log says which flag kept the page off screen. */
let lastVisWhy = "";
let lastWebViewLabel = "";

/** Navigate the shared view. `force` is what the sheet's own buttons pass: an explicit tap must
 *  always reload, while an automatic request for the page already on screen must not.
 *  `from` only labels the log line: it is how a repeat is attributed to a caller in the field. */
export function navigateSiteView(which: "home" | "login", force = false, from = "?"): boolean {
  lastWanted = which;
  const url = which === "login" ? loginAddress() : HOME;
  const view = viewRef;
  if (!view) { diagLog("nav", `NO VIEW (wanted ${which})`); return false; }
  // Reloading a painted page wipes the half-solved slider and anything typed into the form. The
  // frame size / keyboard can re-run the caller's effect, so a duplicate request for the page we
  // are already showing is a no-op unless it is an explicit refresh or the page never painted.
  if (!force && siteViewAddress() === url && siteViewPageSeen()) {
    diagLog("nav", `skip(${which}) already showing from=${from}`);
    return false;
  }
  // Even a forced reload is throttled: the field logs show the sign-in page being reloaded every
  // 0.6 s, which no reader can use. One reload per 1.5 s is enough for a real retry.
  const now = Date.now();
  if (url === lastNavUrl && now - lastNavAt < 1500) {
    diagLog("nav", `throttle(${which}) ${now - lastNavAt}ms from=${from}`);
    return false;
  }
  lastNavUrl = url;
  lastNavAt = now;
  if (navTimer !== undefined) { clearTimeout(navTimer); navTimer = undefined; }
  diagLog("nav", `load(${which}) -> ${url} from=${from}`);
  const seq = ++navSeq;
  view.load({ src: url });
  // One in-place retry, only while the document never committed: a renderer that dropped the
  // first navigation on a cold start recovers here without rebuilding the view. A page that has
  // already answered (even one whose visible text is short, like the mobile sign-in form) must
  // not be loaded a second time — that is what reset a half-solved slider.
  navTimer = setTimeout(() => {
    navTimer = undefined;
    if (viewRef === view && lastWanted === which && committedSeq !== seq && !siteViewPageSeen()) {
      diagLog("nav", `retry(${which}) nothing committed`);
      view.load({ src: url });
    }
  }, 900);
  if (which === "home") {
    siteViewPageSeen.set(false);
    siteViewReport.set("");
    siteViewFailure.set("");
  }
  return true;
}

/**
 * Reads the live document and applies the same "painted" rule as the page report. The sheet's
 * watchdog asks this before reloading: a page that already answered (even one whose visible text
 * is short, like a mobile sign-in form) must never be reset under the reader's fingers.
 */
export async function syncPageSeenFromView(): Promise<boolean> {
  const view = viewRef;
  if (!view) return false;
  try {
    const r = await view.evaluate(
      "JSON.stringify({x:document.body&&document.body.innerText?document.body.innerText.trim().length:0,u:location.href})",
      { timeout: 6000 },
    );
    const raw = typeof r?.value === "string" ? r.value : "";
    if (!raw) return false;
    const info = JSON.parse(raw) as { x?: number; u?: string };
    if (info.u) siteViewAddress.set(info.u);
    const text = typeof info.x === "number" ? info.x : 0;
    if (text > 20) {
      siteViewPageSeen.set(true);
      siteViewFailure.set("");
      return true;
    }
  } catch (e) {
    diagLog("watchdog", `evaluate failed: ${String(e)}`);
  }
  return false;
}

/**
 * Direct network probe, independent of the WebView. Fetches the sign-in page with the platform HTTP
 * client. If this returns a big HTML form while the WebView stays on about:blank, the fault is the
 * WebView navigation, not the network or the site.
 */
export async function runWebDiagProbe(): Promise<void> {
  diagLog("probe", "=== probe start ===");
  try {
    const available = await WebView.available?.();
    diagLog("cap", `WebView.available = ${available}`);
  } catch (e) {
    diagLog("cap", `WebView.available threw ${String(e)}`);
  }
  try {
    const evalOk = await WebView.evaluateAvailable?.();
    diagLog("cap", `WebView.evaluateAvailable = ${evalOk}`);
  } catch (e) {
    diagLog("cap", `WebView.evaluateAvailable threw ${String(e)}`);
  }
  diagLog("probe", "start direct fetch of LOGIN");
  try {
    const response = await fetch(LOGIN, { headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36" } });
    const text = await response.text();
    diagLog("probe", `direct fetch: HTTP ${response.status}, ${text.length} chars, final=${response.url}`);
  } catch (e) {
    diagLog("probe", `direct fetch FAILED: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
  }
  const view = viewRef;
  if (!view) { diagLog("probe", "no WebView ref for evaluate probe"); diagLog("probe", "=== probe done ==="); return; }
  try {
    const r = await view.evaluate("JSON.stringify({href:location.href,ready:document.readyState,dom:document.documentElement?(document.documentElement.outerHTML||'').length:0,body:document.body?(document.body.innerText||'').trim().length:0})", { timeout: 8000 });
    diagLog("probe", `webview evaluate: ${typeof r?.value === "string" ? r.value : JSON.stringify(r)}`);
  } catch (e) {
    diagLog("probe", `webview evaluate FAILED: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
  }
  diagLog("probe", "=== probe done ===");
}

/** Runs after each load of the shared view: reports page state and watches the slider/session. */const OBSERVE = [
  "(function () {",
  "  var send = function (msg) {",
  "    try { if (window.nsh && window.nsh.postMessage) window.nsh.postMessage(JSON.stringify(msg)); } catch (e) {}",
  "  };",
  "  var announcedProof = '';",
  "  var announcedVerified = false;",
  "  var announcedSigned = false;",
  "  var reported = false;",
  "  var inspect = function () {",
  "    var body = document.body;",
  "    var root = document.documentElement;",
  "    if (!body && !root) return;",
  "    var html = body ? body.innerHTML : '';",
  "    var textLen = body && body.innerText ? body.innerText.trim().length : 0;",
  "    var rootLen = root ? (root.outerHTML || '').length : 0;",
  // One report per document. It is sent for about:blank too, so a failed navigation is visible.
  // Along with the sizes it carries what is actually in the document: a page can be 24 KB of
  // markup and still show nothing if the form sits inside a collapsed box or only the captcha
  // frame is missing. `head` is the visible text, so the field log says what the reader sees.
  "    if (!reported) {",
  "      reported = true;",
  "      var inputs = document.getElementsByTagName('input').length;",
  "      var forms = document.getElementsByTagName('form').length;",
  "      var frames = document.getElementsByTagName('iframe').length;",
  "      var cap = !!document.getElementById('codeVerifyTicket') || !!document.querySelector('[id*=captcha],[class*=captcha]');",
  "      var box = document.getElementById('loginform') || (forms ? document.forms[0] : null);",
  "      var formShown = !!(box && box.offsetHeight > 0);",
  "      var head = (body && body.innerText ? body.innerText : '').replace(/\\s+/g, ' ').trim().slice(0, 90);",
  "      var bh = body ? body.clientHeight : 0;",
  // The viewport itself: a document can hold a complete form while the web view gives it no
  // height at all (a frame that changed size after the page was laid out). Report both, so the
  // log separates "page has nothing" from "page has everything but nowhere to draw it".
  "      var rect = box ? box.getBoundingClientRect() : null;",
  "      send({ kind: 'page', title: document.title || '', text: textLen, dom: rootLen, url: location.href,",
  "        forms: forms, inputs: inputs, frames: frames, cap: cap, formShown: formShown, bodyH: bh,",
  "        iw: window.innerWidth, ih: window.innerHeight,",
  "        dh: root ? root.clientHeight : 0, dw: root ? root.clientWidth : 0,",
  "        ft: rect ? Math.round(rect.top) : -1, fh: rect ? Math.round(rect.height) : -1, head: head });",
  "    }",
  "    if (!body) return;",
  "    try {",
  "      var ticket = document.getElementById('codeVerifyTicket');",
  "      var randstr = document.getElementById('codeVerifyRandstr');",
  "      var t = ticket ? ticket.value : '';",
  "      var r = randstr ? randstr.value : '';",
  "      var key = t + '|' + r;",
  "      if (t && r && key !== announcedProof) {",
  "        announcedProof = key;",
  "        send({ kind: 'proof', ticket: t, randstr: r });",
  "        announcedVerified = true;",
  "        send({ kind: 'verified' });",
  "      }",
  "    } catch (e) {}",
  "    try {",
  "      if (!announcedVerified) {",
  "        var pass = document.getElementById('codePassButton');",
  "        var shown = pass && pass.style.display !== 'none' && pass.style.display !== '';",
  "        if (shown || /check_right\\.gif/.test(html)) { announcedVerified = true; send({ kind: 'verified' }); }",
  "      }",
  "    } catch (e) {}",
  "    try {",
  "      if (!announcedSigned && (/action=logout/.test(html) || !!document.querySelector('.vwmy'))) {",
  "        announcedSigned = true;",
  "        send({ kind: 'signed' });",
  "      }",
  "    } catch (e) {}",
  "  };",
  // The desktop sign-in template is laid out for a 1200-point window (Discuz ships a viewport meta
  // of its own), and the app's web view is 360 points wide: the page was drawn at full size, so the
  // account and password fields sat past the right edge and could not be reached. The page itself
  // is fine, so it is scaled to the visible width rather than reloaded in another template.
  // `visualViewport` is the only reliable "how much can actually be seen" number here: with a
  // 1200-wide meta viewport `innerWidth` and `screen.width` both report 1200, while the visual
  // viewport reports the 360 the reader has.
  "  var fit = function () {",
  "    try {",
  "      var root = document.documentElement;",
  "      if (!root) return;",
  "      var style = document.getElementById('nsh-fit');",
  "      var desktop = /[?&]mobile=no(&|$)/.test(location.search);",
  "      if (!desktop) { if (style && style.parentNode) style.parentNode.removeChild(style); return; }",
  "      var vv = window.visualViewport;",
  "      var avail = vv && vv.width ? vv.width : window.innerWidth;",
  "      var wide = Math.max(root.scrollWidth || 0, root.clientWidth || 0, 1);",
  "      if (!avail || !wide) return;",
  "      var k = avail / wide;",
  "      if (!isFinite(k) || k >= 0.98) { if (style && style.parentNode) style.parentNode.removeChild(style); return; }",
  "      if (k < 0.2) k = 0.2;",
  // Zoom (not a transform) so text re-wraps at the wider column and taps land where they look.
  "      if (!style) {",
  "        style = document.createElement('style');",
  "        style.id = 'nsh-fit';",
  "        (document.head || root).appendChild(style);",
  "      }",
  "      style.textContent = 'html{zoom:' + k.toFixed(4) + ' !important;}';",
  "      send({ kind: 'fit', k: Math.round(k * 1000) / 1000, wide: Math.round(wide), avail: Math.round(avail) });",
  "    } catch (e) {}",
  "  };",
  "  fit();",
  "  setTimeout(fit, 400);",
  "  setTimeout(fit, 1200);",
  "  inspect();",
  "  if (window.MutationObserver && document.documentElement) {",
  "    new MutationObserver(inspect).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'value', 'class'] });",
  "  }",
  "})();",
].join("\n");

function handleMessage(raw: string): void {
  let msg: {
    kind?: string; ticket?: string; randstr?: string; title?: string; text?: number; dom?: number; url?: string;
    forms?: number; inputs?: number; frames?: number; cap?: boolean; formShown?: boolean; bodyH?: number; head?: string;
    iw?: number; ih?: number; dh?: number; dw?: number; ft?: number; fh?: number; k?: number; wide?: number; avail?: number;
  };
  try { msg = JSON.parse(raw) as typeof msg; } catch { return; }
  if (msg.kind === "fit") {
    // Only the desktop template scales, and only when it does not already fit: this line says
    // whether the page was drawn wider than the view, and by how much.
    diagLog("fit", `zoom=${msg.k} width=${msg.wide} visible=${msg.avail}`);
    return;
  }
  if (msg.kind === "page") {
    const text = typeof msg.text === "number" ? msg.text : 0;
    const dom = typeof msg.dom === "number" ? msg.dom : 0;
    // about:blank is the injected script running before a document commits; it is not an answer.
    if (msg.url && msg.url !== "about:blank") committedSeq = navSeq;
    diagLog("page", `forms=${msg.forms ?? "?"} inputs=${msg.inputs ?? "?"} frames=${msg.frames ?? "?"} cap=${msg.cap ?? "?"} formShown=${msg.formShown ?? "?"} viewport=${msg.iw ?? "?"}x${msg.ih ?? "?"} doc=${msg.dw ?? "?"}x${msg.dh ?? "?"} bodyH=${msg.bodyH ?? "?"} formTop=${msg.ft ?? "?"} formH=${msg.fh ?? "?"} head="${(msg.head || "").slice(0, 60)}"`);
    siteViewReport.set(`${msg.title || "(无标题)"} · 正文 ${text} 字 · DOM ${dom}${msg.url ? ` · ${msg.url}` : ""}`);
    if (msg.url) siteViewAddress.set(msg.url);
    // The bridge's home page is not the sign-in form; only treat visible text as painted while
    // the sheet is open, so its watchdog can tell a real form from the WAF's empty challenge.
    if (webLoginOpen() && text > 20) {
      siteViewPageSeen.set(true);
      siteViewFailure.set("");
    }
    return;
  }
  if (msg.kind === "proof" && msg.ticket && msg.randstr) {
    setCaptchaProof(msg.ticket, msg.randstr);
    return;
  }
  if (msg.kind === "verified") {
    siteViewVerifiedHint.set("滑块验证已通过，请填写账号密码并点「登录」");
    return;
  }
  if (msg.kind === "signed") {
    siteViewVerifiedHint.set("已检测到登录状态，请点右上角「已完成登录」");
  }
}

/** Writes the installed build into the diagnostic log once per launch. */
let buildLogged = false;
function logBuildOnce(): void {
  if (buildLogged) return;
  buildLogged = true;
  diagLog("app", `running=${BUILD_INFO.version} build=${BUILD_INFO.build}`);
  // `Updater.aboutInfo()` is not implemented by the Android runtime in use (it answers `{}`), so
  // the stamped build above is the truth; the runtime's own answer is kept for reference.
  try {
    const info = JSON.parse(Updater.aboutInfo()) as Record<string, unknown>;
    const keys = Object.keys(info).length;
    diagLog("app", `aboutInfo keys=${keys} source=${String(info.runningSource ?? "?")}`);
  } catch (e) {
    diagLog("app", `aboutInfo 读取失败：${String(e)}`);
  }
}

export function WebBridgeHost() {
  // First line of every field log: which build is actually installed. Three rounds were spent on
  // a report from an older APK, so the log now identifies itself instead of being guessed at.
  logBuildOnce();

  // One bootstrap at a time; requests that arrive earlier wait for it.
  let readyPromise: Promise<void> | null = null;
  let readyResolve: (() => void) | null = null;
  let readyReject: ((e: Error) => void) | null = null;

  function bootstrap(): Promise<void> {
    if (readyPromise) return readyPromise;
    const promise = new Promise<void>((resolve, reject) => {
      readyResolve = resolve;
      readyReject = reject;
    });
    readyPromise = promise;
    const view = viewRef;
    if (!view) {
      readyPromise = null;
      readyResolve = null;
      readyReject = null;
      return Promise.reject(new Error("网页通道尚未就绪"));
    }
    view.load({ src: HOME });
    return promise;
  }

  async function drive(request: BridgeRequest): Promise<BridgeResponse> {
    await bootstrap();
    const view = viewRef;
    if (!view) throw new Error("网页通道尚未就绪");
    // A picture, not a page: the site hands its images to a browser only (its bot check answers a
    // plain client with an HTML script), so the page loads it as an <img> — cookies, referer and
    // all — draws it into a canvas and returns the pixels as a data URL.
    if (request.kind === "image") {
      const script = [
        "(async () => {",
        `const src = ${JSON.stringify(desktopUrl(request.url))};`,
        "const img = new Image();",
        "img.crossOrigin = 'anonymous';",
        "await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error('image failed')); img.src = src; });",
        "const canvas = document.createElement('canvas');",
        "canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;",
        "canvas.getContext('2d').drawImage(img, 0, 0);",
        "return canvas.toDataURL('image/jpeg', 0.88);",
        "})()",
      ].join("\n");
      const { value } = await view.evaluate(script, { timeout: 20_000 });
      if (typeof value !== "string" || !value.startsWith("data:image/")) throw new Error("网页通道没有取到图片");
      return { status: 200, url: request.url, text: value };
    }
    const init = [
      `{ method: ${JSON.stringify(request.method)}, credentials: "include",`,
      ` headers: { "Content-Type": "application/x-www-form-urlencoded" }${request.body === undefined ? "" : `, body: ${JSON.stringify(request.body)}`} }`,
    ].join("");
    const script = [
      "(async () => {",
      `const answer = await fetch(${JSON.stringify(desktopUrl(request.url))}, ${init});`,
      "return JSON.stringify({ status: answer.status, url: answer.url, text: await answer.text() });",
      "})()",
    ].join("\n");
    const { value } = await view.evaluate(script, { timeout: 40_000 });
    if (typeof value !== "string") throw new Error("网页通道没有取到页面");
    const answer = JSON.parse(value) as BridgeResponse;
    if (answer.status >= 400) throw new Error(`HTTP ${answer.status} for ${request.url}`);
    return answer;
  }

  setWebBridge((request) => drive(request));

  // The sheet opening/closing is the only thing that navigates the shared view. It is an effect
  // (not render work) and the view is already mounted and loaded by the time it runs. Only a
  // change of open-ness may navigate: this component also re-renders when the frame is resized
  // (the soft keyboard does that on Android), and re-running the branch would reload the sign-in
  // page under the reader — wiping the slider and the typed account on every keystroke.
  effect(() => {
    const open = webLoginOpen();
    if (open === lastOpen) return;
    lastOpen = open;
    if (open === null) {
      siteViewVerifiedHint.set("");
      navigateSiteView("home", false, "sheet-close");
    } else {
      // Always open on the mobile template: its form is laid out for the device width and fits
      // (the field logs of it read `viewport=360x718 formTop=50 formH=383`), while the desktop
      // template is a 1200-point page that was being drawn off the right edge of a 360-point view.
      // The switch stays for the one case where the mobile page misbehaves; it scales to fit now.
      if (loginTemplate() === "desktop") loginTemplate.set("mobile");
      siteViewPageSeen.set(false);
      siteViewFailure.set("");
      siteViewReport.set("");
      siteViewAddress.set(loginAddress());
      navigateSiteView("login", false, "sheet-open");
    }
  });

  const HEADER_H = LOGIN_HEADER_H;
  // THE reason this page never appeared, and it had nothing to do with native stacking: an nsh
  // component body runs ONCE. Every value computed in it — `windowSize()`, the `visible` flag, the
  // frame object — was frozen at mount, when the sheet was closed, so the frame stayed parked at
  // its start-up `top` (the field log's `frame 360x698 at 0,840 hidden`) for the whole session.
  // Opening the sheet only woke the effect below, which logged `visible=true` while the frame
  // itself never moved. Reactive values must therefore be read INSIDE the JSX (that is where nsh
  // tracks what a render depends on — the same way the rest of this app calls `palette()`), so the
  // frame below is built by `frameStyle()` at every render, and the WebView's own size by
  // `pageStyle()`.
  //
  // `shown` also goes false while the sheet's diagnostics are open: they are drawn on the surface
  // BENEATH this frame, so leaving the page up would hide them. A failure does the same — the
  // sheet's "重新加载登录页" button sits at the bottom of the surface and would be under the page.
  const shown = () => webLoginOpen() !== null && !siteViewDiagOpen() && !siteViewPanelOpen() && !siteViewFailure();
  // Why the frame is where it is, in one line: which of the four flags kept the page off screen.
  effect(() => {
    const open = webLoginOpen() !== null;
    const diag = siteViewDiagOpen();
    const panel = siteViewPanelOpen();
    const fail = siteViewFailure().length > 0;
    const why = `open=${open} diag=${diag} panel=${panel} fail=${fail}`;
    if (why === lastVisWhy) return;
    lastVisWhy = why;
    diagLog("vis", `${why} visible=${open && !diag && !panel && !fail}`);
  });
  // A constant frame: the view is mounted at startup whether or not the sheet is up, so its
  // document is laid out once, at the size it will be read at. Hiding it moves it below the window
  // — never a 1x1 frame (the page would lay itself out in a one-point viewport: `viewport=360x0`,
  // `bodyH=0`, a white screen over 24 KB of markup) and never `opacity: 0` (a native web view
  // mounted at alpha 0 stayed invisible for the whole session).
  //
  // `position: "fixed"`, not `"absolute"`: the runtime mounts a fixed box ABOVE the root view's
  // children, which is what makes a native web view visible at all. As an absolute child it was
  // laid out and loaded the page (the log's `[page] ... bodyH=742`) while the app's own drawing
  // covered it — the sheet's status line said 已就绪 over a screen full of native cards.
  // `position: "absolute"`, back from `"fixed"`: the fixed box was mounted somewhere that never
  // painted — not even the plain native marker box inside it showed up, which rules out a web
  // view problem and points at the layer itself. Absolute keeps the frame a normal child of the
  // root, the same arrangement as the sheet chrome that has always drawn.
  //
  // `zIndex` is the documented native stacking order ("Order among siblings (stable); also the
  // native stacking order"), and `android.elevation` raises the native view's Z as well: without
  // either, a sibling box later in the tree (the sign-in page's own layer) is drawn over a web
  // view that is loaded, laid out and reporting a full viewport — which is the whole symptom.
  // Both built per render, reading the signals here so nsh records them as dependencies of the
  // style: parked one full window below the surface while hidden (never a 1x1 frame — the page
  // would lay itself out in a one-point viewport: `viewport=360x0`, `bodyH=0`, a white screen over
  // 24 KB of markup — and never `opacity: 0`, where a native web view mounted at alpha 0 stayed
  // invisible for the whole session), and at `HEADER_H` — right under the sheet's own header —
  // while shown, at the size it will be read at, so the document is never re-laid-out for the size.
  const frameStyle = () => {
    const win = windowSize();
    const up = shown();
    return {
      position: "absolute" as const,
      left: 0,
      top: up ? HEADER_H : win.height + 40,
      width: win.width,
      height: Math.max(1, win.height - HEADER_H),
      opacity: 1,
      zIndex: 9999,
      backgroundColor: "#ffffff",
      pointerEvents: up ? ("auto" as const) : ("none" as const),
    };
  };
  // Its own frame, in points. A child with no height inside a sized parent is 0 tall here (the
  // log's `[view] webview 360x0`): the parent being 360x718 does not make the web view fill it, so
  // the page got a zero-height viewport and drew nothing.
  const pageStyle = () => {
    const win = windowSize();
    return { width: win.width, height: Math.max(1, win.height - HEADER_H) };
  };

  return (
    <View
      testID="siteViewFrame"
      style={frameStyle()}
      android={{ elevation: 24 }}
      onLayout={(e: { bounds: { origin: { x: number; y: number }; size: { width: number; height: number } } }) => {
        const b = e?.bounds;
        if (!b) return;
        // Read from the bounds, not from a captured flag: whichever position the frame was laid
        // out at is the truth this line reports.
        const hidden = b.origin.y >= windowSize().height;
        const label = `frame ${Math.round(b.size.width)}x${Math.round(b.size.height)} at ${Math.round(b.origin.x)},${Math.round(b.origin.y)}${hidden ? " hidden" : " shown"}`;
        if (label === lastFrameLabel) return;
        lastFrameLabel = label;
        diagLog("view", label);
      }}
    >
      <WebView
        src={HOME}
        // Pinch-zoom stays on: if a page is ever wider than the frame again, the reader can still
        // reach the right-hand fields by hand instead of being locked out of the form.
        zoomable
        style={pageStyle()}
        injectedJavaScript={OBSERVE}
        ref={(node: WebViewRef | null) => {
          viewRef = node ?? undefined;
          diagLog("ref", node ? "WebView ref attached" : "WebView ref detached");
        }}
        onLayout={(e: { bounds: { origin: { x: number; y: number }; size: { width: number; height: number } } }) => {
          const b = e?.bounds;
          if (!b) return;
          const label = `${Math.round(b.size.width)}x${Math.round(b.size.height)}`;
          if (label === lastWebViewLabel) return;
          lastWebViewLabel = label;
          diagLog("view", `webview ${label} at ${Math.round(b.origin.x)},${Math.round(b.origin.y)}`);
        }}
        onLoadStart={(e: { url?: string }) => {
          diagLog("loadStart", e?.url || "(no url)");
        }}
        onNavigationStateChange={(e: { url?: string; loading?: boolean }) => {
          diagLog("navState", `${e?.url || "(no url)"} loading=${e?.loading}`);
        }}
        onLoad={(e: { url?: string }) => {
          diagLog("onLoad", e?.url || "(no url)");
          const resolve = readyResolve;
          readyResolve = null;
          readyReject = null;
          resolve?.();
          if (e?.url) siteViewAddress.set(e.url);
          // Read the live document: a navigation may succeed while postMessage never arrives.
          const view = viewRef;
          if (view && webLoginOpen()) {
            void view.evaluate("JSON.stringify({t:document.title||'',x:document.body&&document.body.innerText?document.body.innerText.trim().length:0,d:document.documentElement?(document.documentElement.outerHTML||'').length:0,u:location.href})")
              .then((r: { value?: unknown }) => {
                const raw = typeof r?.value === "string" ? r.value : "";
                let info: { t?: string; x?: number; d?: number; u?: string } | undefined;
                try { info = raw ? JSON.parse(raw) as typeof info : undefined; } catch { info = undefined; }
                if (!info) return;
                const text = typeof info.x === "number" ? info.x : 0;
                const dom = typeof info.d === "number" ? info.d : 0;
                siteViewReport.set(`${info.t || "(无标题)"} · 正文 ${text} 字 · DOM ${dom}${info.u ? ` · ${info.u}` : ""}`);
                if (info.u) siteViewAddress.set(info.u);
                if (info.u && info.u !== "about:blank") committedSeq = navSeq;
                diagLog("probe", `title=${info.t || "(无)"} text=${text} dom=${dom} href=${info.u || "(无)"}`);
                if (text > 20) { siteViewPageSeen.set(true); siteViewFailure.set(""); }
              })
              .catch((e: unknown) => diagLog("probe", `evaluate FAILED: ${String(e)}`));
          }
        }}
        onError={(e: { message: string; code?: string }) => {
          diagLog("onError", `${e.code || "?"}: ${e.message}`);
          const reject = readyReject;
          readyResolve = null;
          readyReject = null;
          readyPromise = null;
          reject?.(new Error(e.message));
          if (webLoginOpen()) siteViewFailure.set(`${e.code ? `${e.code}：` : ""}${e.message}`);
        }}
        onMessage={(e: { data: string }) => {
          diagLog("msg", e.data.length > 200 ? `${e.data.slice(0, 200)}…` : e.data);
          handleMessage(e.data);
        }}
      />
    </View>
  );
}
