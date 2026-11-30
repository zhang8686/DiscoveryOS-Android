import { signal } from "nsh";
import { webBridgeReady, webChannelOn, webFetch } from "./webBridge";

/**
 * Faces fetched through the site's own page.
 *
 * Chiphell answers a picture request from a plain HTTP client with a bot-check page instead of the
 * image (`Content-Type: text/html`, a 987-byte script), which is why its avatars never drew even
 * when their address was right. Inside a page of the site itself the same request carries the
 * cookies and passes that check, so a Chiphell picture is loaded there — as an <img>, drawn into a
 * canvas — and handed back as a data URL, which the app's Image can show.
 */

/** Addresses already asked for, so a re-render does not ask again. */
const asked = new Set<string>();
/** Addresses the page could not load: kept so a broken face does not retry on every scroll. */
const failed = new Set<string>();
/** The pictures, by address. Faces are small (a few KB); the oldest are dropped past the cap. */
const MAX = 80;
let images: Record<string, string> = {};
const revision = signal(0);

/** Whether this address belongs to a host that only serves pictures to a browser. */
export function needsWebImage(url: string): boolean {
  return /^https?:\/\/([a-z0-9-]+\.)*chiphell\.com\//i.test(url);
}

/**
 * The address to draw for `url`: the picture itself, or its data URL once the site's page has
 * fetched it. Called from JSX, so the re-render that follows the fetch shows the face.
 */
export function imageSource(url: string): string {
  revision();
  const ready = images[url];
  if (ready) return ready;
  if (url && needsWebImage(url) && webChannelOn() && webBridgeReady() && !asked.has(url) && !failed.has(url)) {
    asked.add(url);
    // Started outside the render pass that asked for it: the answer sets a signal.
    setTimeout(() => {
      void webFetch({ url: url.replace(/^http:/, "https:"), method: "GET", kind: "image" })
        .then((answer) => {
          if (!answer.text.startsWith("data:image/")) throw new Error("not an image");
          const entries = Object.entries(images);
          if (entries.length >= MAX) images = Object.fromEntries(entries.slice(entries.length - MAX + 1));
          images = { ...images, [url]: answer.text };
          revision.set(revision() + 1);
        })
        .catch(() => {
          failed.add(url);
        });
    }, 0);
  }
  return url;
}
