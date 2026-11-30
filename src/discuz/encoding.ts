import { Gb18030 } from "../nativeStub";
import { fetchLogged } from "../net/traffic";
import { webBridgeReady, webChannelOn, webFetch } from "./webBridge";
import { currentSite, SITES, type Site } from "./site";

export const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.1 Safari/605.1.15";

/** Decodes UTF-8 bytes (the runtime's TextDecoder is not guaranteed on this host). */
export function decodeUtf8(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i++];
    if (b < 0x80) {
      out += String.fromCharCode(b);
      continue;
    }
    let cp = 0;
    let more = 0;
    if (b >= 0xf0) { cp = b & 0x07; more = 3; }
    else if (b >= 0xe0) { cp = b & 0x0f; more = 2; }
    else if (b >= 0xc0) { cp = b & 0x1f; more = 1; }
    else { out += "\ufffd"; continue; }
    if (i + more > bytes.length) { out += "\ufffd"; break; }
    for (let k = 0; k < more; k++) {
      const c = bytes[i++];
      if ((c & 0xc0) !== 0x80) { cp = 0xfffd; break; }
      cp = (cp << 6) | (c & 0x3f);
    }
    out += String.fromCodePoint(cp);
  }
  return out;
}

/** Decodes the bytes of a page served by the site in question. */
export function decodePage(bytes: Uint8Array, charset = SITES[currentSite()].charset): string {
  return charset === "utf8" ? decodeUtf8(bytes) : Gb18030.decode(bytes);
}

/** UTF-8 bytes of a string, for a form body a UTF-8 site expects. */
export function encodeUtf8(text: string): Uint8Array {
  const out = new Uint8Array(text.length * 4);
  let n = 0;
  for (const ch of text) {
    let cp = ch.codePointAt(0) ?? 0;
    if (cp < 0x80) out[n++] = cp;
    else if (cp < 0x800) { out[n++] = 0xc0 | (cp >> 6); out[n++] = 0x80 | (cp & 0x3f); }
    else if (cp < 0x10000) { out[n++] = 0xe0 | (cp >> 12); out[n++] = 0x80 | ((cp >> 6) & 0x3f); out[n++] = 0x80 | (cp & 0x3f); }
    else {
      out[n++] = 0xf0 | (cp >> 18); out[n++] = 0x80 | ((cp >> 12) & 0x3f);
      out[n++] = 0x80 | ((cp >> 6) & 0x3f); out[n++] = 0x80 | (cp & 0x3f);
    }
  }
  return out.slice(0, n);
}

/** A form value percent-encoded in the site's charset. */
export function formEncode(value: string, site: Site = currentSite()): string {
  const bytes = SITES[site].charset === "utf8" ? encodeUtf8(value) : Gb18030.encode(value);
  let out = "";
  for (const byte of bytes) {
    const c = String.fromCharCode(byte);
    out += /[A-Za-z0-9*\-._~]/.test(c) ? c : "%" + byte.toString(16).toUpperCase().padStart(2, "0");
  }
  return out;
}

/**
 * The address the page asks for. The web view loads the site over https (cleartext is refused,
 * mixed content is blocked), while the plain stack of this runtime reaches it over http.
 */
function bridgeUrl(url: string): string {
  return url.replace(/^http:\/\/www\.chiphell\.com/i, "https://www.chiphell.com");
}

/** Whether the app's web view, not the plain stack, has to carry this address. */
function carriedByWebView(url: string): boolean {
  // Once the reader signed in on the site's own page, the session is the web view's, so the
  // web view carries its requests; otherwise the plain stack does, and brings back `Set-Cookie`.
  if (webChannelOn() && webBridgeReady() && /chiphell\.com/i.test(url)) return true;
  // Every request goes out over the platform's own HTTP client now: the forum answers over
  // http, so there is no certificate to work around, and a native request brings back
  // `Set-Cookie` and the reply's status instead of a page that may navigate away from under
  // an in-page fetch (which aborted the login reply).
  return false;
}

/** A GB18030 page as text, the `Set-Cookie` values it came with, and the URL it finally came from (after any redirect). */
export async function fetchGbRequest(
  method: "GET" | "POST",
  url: string,
  body?: string,
  cookie?: string,
  timeoutMs?: number,
  site: Site = currentSite(),
): Promise<{ html: string; setCookies: string[]; url: string }> {
  // Chiphell answers only the app's web view: its sign-in needs a slider captcha, and its
  // certificate chain is not one the plain stack trusts (see `webBridge.ts`).
  if (carriedByWebView(url)) {
    const answer = await webFetch({ url: bridgeUrl(url), method, body });
    return { html: answer.text, setCookies: [], url: answer.url };
  }
  const { response, bytes } = await fetchLogged(
    url,
    {
      method,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": USER_AGENT,
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body,
    },
    (b) => decodePage(b, SITES[site].charset),
    timeoutMs,
  );
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const html = decodePage(bytes, SITES[site].charset);
  return { html, setCookies: response.headers.getSetCookie(), url: response.url };
}

/**
 * A GB18030 form POST that does not follow its redirect, so the answer's own status and `Location`
 * are read. A saved edit answers with a redirect to the thread. `opaque` is true when the runtime
 * hides the redirect (then the status and location are unknown).
 */
export async function postGbNoRedirect(
  url: string,
  body: string,
  cookie?: string,
  site: Site = currentSite(),
): Promise<{ status: number; location: string | null; opaque: boolean; html: string; setCookies: string[] }> {
  if (carriedByWebView(url)) {
    // A browser's POST: the redirect is followed, so its final address stands in for `Location`.
    const answer = await webFetch({ url: bridgeUrl(url), method: "POST", body });
    return { status: answer.status, location: answer.url, opaque: false, html: answer.text, setCookies: [] };
  }
  const { response, bytes } = await fetchLogged(
    url,
    {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": USER_AGENT,
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body,
    },
    (b) => decodePage(b, SITES[site].charset),
  );
  // The runtime's typings omit "opaqueredirect" from `Response.type`, so it is compared as a string.
  const opaque = (response.type as string) === "opaqueredirect";
  const html = opaque ? "" : decodePage(bytes, SITES[site].charset);
  return { status: response.status, location: response.headers.get("location"), opaque, html, setCookies: response.headers.getSetCookie() };
}

/** A multipart POST (an attachment upload). Its reply is GB18030 text; the
 * `Content-Type` with the boundary is the platform's to set. */
export async function postFormGb(
  url: string,
  form: FormData,
  cookie?: string,
  site: Site = currentSite(),
): Promise<{ text: string; setCookies: string[] }> {
  const { response, bytes } = await fetchLogged(
    url,
    {
      method: "POST",
      headers: { "User-Agent": USER_AGENT, ...(cookie ? { Cookie: cookie } : {}) },
      body: form,
    },
    (b) => Gb18030.decode(b),
    // An upload carries a file: give it room on a slow connection.
    180_000,
  );
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const text = decodePage(bytes, SITES[site].charset);
  return { text, setCookies: response.headers.getSetCookie() };
}

/** A form value as `application/x-www-form-urlencoded` bytes in the site's charset
 *  (4d4y is GB18030, Chiphell is UTF-8). */
export function formEncodeGb(value: string, site: Site = currentSite()): string {
  return formEncode(value, site);
}

/** `DiscuzAPI.htmlEntities`: characters outside the CJK range become numeric
 * references, so the form body is plain ASCII where GB18030 would be ambiguous. */
export function htmlEntities(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    out += (code > 127 && code < 0x3000) || code > 0x9fff ? `&#${code};` : ch;
  }
  return out;
}

/** The text of a page's `<title>`. */
export function pageTitle(html: string): string | undefined {
  return html.match(/<title>([\s\S]*?)<\/title>/i)?.[1]?.trim();
}
