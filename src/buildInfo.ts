/**
 * The build stamped into the bundle. `Updater.aboutInfo()` is not implemented by the Android
 * runtime this app ships with (it answers `{}`), so the field log's first line read
 * `running=? build=?` and could not tell which APK was installed. These two values are compiled
 * in instead — keep them equal to `nsh.json` (the tests cannot check it: the sandbox denies reads
 * outside the app's directories, so `scripts/release.sh`-style packaging must compare the two).
 */
export const BUILD_INFO = { version: "1.3.0", build: 160 } as const;
