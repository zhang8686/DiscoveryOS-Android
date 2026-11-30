import { Overlay, signal, Text, View, type ViewRef } from "nsh";
import { Updater } from "../nativeStub";
import { BUILD_INFO } from "../buildInfo";
import { palette } from "./appearance";

/** Whether the About dialog is shown. Set from the menu; read by the app root. */
export const aboutOpen = signal(false);

function closeAbout(): void {
  aboutOpen.set(false);
}

function hexBuild(value: unknown): string {
  return Number(value ?? 0).toString(16).toUpperCase();
}

function aboutLines(): string[] {
  let info: Record<string, unknown> = {};
  try {
    info = JSON.parse(Updater.aboutInfo()) as Record<string, unknown>;
  } catch {
    info = {};
  }
  // The shipped runtime answers `{}` here, so the stamped build is what the reader sees.
  const source = info.runningSource === "package" ? "热更新包" : "embedded";
  const lines = [
    `Version ${String(info.runningVersion ?? BUILD_INFO.version)}`,
    `Running build ${info.runningBuild === undefined ? BUILD_INFO.build : hexBuild(info.runningBuild)} (${source})`,
    `Embedded: ${String(info.embeddedVersion ?? BUILD_INFO.version)} · build ${info.embeddedBuild === undefined ? BUILD_INFO.build : hexBuild(info.embeddedBuild)}`,
  ];
  const pkg = info.package as Record<string, unknown> | null | undefined;
  if (pkg && typeof pkg === "object") {
    lines.push(`Package: ${String(pkg.version ?? "?")} · build ${hexBuild(pkg.build)}`);
    const sha = typeof pkg.sha256 === "string" ? pkg.sha256 : "";
    lines.push(`SHA-256: ${sha.slice(0, 16)}…`);
    lines.push(`Key: ${String(pkg.keyId ?? "?")}`);
  } else if (info.pendingSwap === true) {
    lines.push("更新包已载入，等待健康检查");
  }
  const last = typeof info.lastCheck === "string" ? info.lastCheck : "";
  lines.push(`Last check: ${last || "尚未检查"}`);
  return lines;
}

export function AboutDialog() {
  // The card's place, which the outside-press overlay is anchored to.
  const card = signal<ViewRef | null>(null);
  return (
    <>
      <View
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "rgba(0,0,0,0.35)",
        }}
      >
        <View
          ref={(n: ViewRef | null) => card.set(n)}
          accessibilityLabel="关于 DiscoveryOSX"
          style={{
            width: 360,
            padding: 20,
            gap: 10,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
          }}
        >
          <Text style={{ fontSize: 15, fontWeight: 600, color: palette().text }}>DiscoveryOSX</Text>
          {aboutLines().map((line) => (
            <Text style={{ fontSize: 12, color: palette().muted }}>{line}</Text>
          ))}
          <View
            onPress={closeAbout}
            accessibilityLabel="关闭"
            style={{
              alignSelf: "flex-end",
              marginTop: 8,
              paddingVertical: 6,
              paddingHorizontal: 14,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: palette().border,
            }}
          >
            <Text style={{ fontSize: 13, color: palette().text }}>关闭</Text>
          </View>
        </View>
      </View>
      {card() ? (
        <Overlay anchor={card()} onPressOutside={closeAbout}>
          <View style={{ width: 0, height: 0 }} />
        </Overlay>
      ) : null}
    </>
  );
}
