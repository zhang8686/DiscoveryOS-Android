/**
 * Chiphell's traffic goes through the app's own web view.
 *
 * Two reasons, both of them the site's: its sign-in now needs Tencent's slider captcha
 * (TCaptcha), which no form POST can answer, and its certificate chain is one the plain HTTP
 * stack refuses ("Trust anchor for certification path not found") while the system web view,
 * which keeps its own root store and fetches missing intermediates, serves it fine. A `fetch`
 * made inside a page of the site itself has the solved session's cookies, the browser's TLS
 * and the site's own same-origin rules, so it stands in for every request the app makes there.
 *
 * The driver is the hidden <WebView> the shell mounts (`ui/WebBridge.tsx`); until it reports
 * ready, requests fall back to the plain stack.
 */

export type BridgeRequest = { url: string; method: "GET" | "POST"; body?: string;
  /** `image` asks the page for a picture as a data URL instead of a page as text (Chiphell
   *  serves its pictures only to a browser; see `avatarImage.ts`). */
  kind?: "page" | "image" };
export type BridgeResponse = { status: number; url: string; text: string };

type Driver = (request: BridgeRequest) => Promise<BridgeResponse>;

let driver: Driver | null = null;
let queue: { request: BridgeRequest; resolve: (r: BridgeResponse) => void; reject: (e: Error) => void }[] = [];
let pumping = false;

/** Registers (or clears) the web view that carries the requests. */
export function setWebBridge(next: Driver | null): void {
  driver = next;
  if (next) void pump();
}

export function webBridgeReady(): boolean {
  return driver !== null;
}

/**
 * Whether Chiphell's traffic goes through the web view. It is switched on once the reader signs
 * in on the site's own page: that session lives in the web view's cookies, which a plain HTTP
 * request of the app does not carry.
 */
let channelOn = false;

export function setWebChannel(on: boolean): void {
  channelOn = on;
}

export function webChannelOn(): boolean {
  return channelOn;
}

/** Runs `request` in the site's own page; the answer is the page's text and its final address. */
export function webFetch(request: BridgeRequest): Promise<BridgeResponse> {
  return new Promise<BridgeResponse>((resolve, reject) => {
    queue.push({ request, resolve, reject });
    void pump();
  });
}

async function pump(): Promise<void> {
  if (pumping) return;
  pumping = true;
  try {
    while (queue.length > 0 && driver) {
      const job = queue[0];
      try {
        const answer = await driver(job.request);
        queue.shift();
        job.resolve(answer);
      } catch (e) {
        queue.shift();
        job.reject(e instanceof Error ? e : new Error(String(e)));
      }
    }
  } finally {
    pumping = false;
  }
}
