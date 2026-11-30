import { signal } from "nsh";

/**
 * WebView diagnostics you can actually read. nsh's own DebugLog is a no-op stub in this build, so
 * it cannot tell us anything; instead every WebView event appends a timestamped line here, which
 * the sign-in sheet shows on screen and can copy to the clipboard in one tap. That is the only way
 * to learn why the shared WebView never navigates on the field device.
 *
 * Lines are kept in a plain array, NOT a signal: WebView events (postMessage page heartbeats,
 * MutationObserver) can fire very frequently, and setting a signal from them would re-render the
 * sheet on every event. A snapshot signal is published only when the sheet is drawn or a probe is
 * pressed, so logging never drives rendering.
 */
const MAX_LINES = 200;
let lines: string[] = [];

/** Snapshot refreshed on demand, read by the sheet's JSX. */
export const webDiagView = signal<string[]>([]);

export function diagLog(tag: string, message: string): void {
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}.${String(now.getMilliseconds()).padStart(3, "0")}`;
  const line = `${time} [${tag}] ${message}`;
  lines = lines.length >= MAX_LINES ? [...lines.slice(lines.length - (MAX_LINES - 1)), line] : [...lines, line];
}

/** Publish the current lines to the view signal; call from a press handler, never from a WebView event. */
export function diagPublish(): void {
  webDiagView.set([...lines]);
}

export function diagText(): string {
  return lines.join("\n");
}

export function diagClear(): void {
  lines = [];
  webDiagView.set([]);
}
