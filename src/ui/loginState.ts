import { signal } from "nsh";

/** Which site's in-app sign-in sheet is open. Shared by the shell, the sheet UI and the web view. */
export const webLoginOpen = signal<"chiphell" | null>(null);

/** Bumped when the reader explicitly confirms sign-in is complete. */
export const webLoginDone = signal(0);
