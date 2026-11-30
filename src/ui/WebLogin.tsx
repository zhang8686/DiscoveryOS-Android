import { Clipboard, effect, signal, View, Text } from "nsh";
import { palette } from "./appearance";
import {
  loginTemplate,
  navigateSiteView,
  runWebDiagProbe,
  siteViewFailure,
  siteViewPageSeen,
  siteViewReport,
  siteViewDiagOpen,
  siteViewPanelOpen,
  siteViewVerifiedHint,
  syncPageSeenFromView,
} from "./WebBridge";
import { diagClear, diagPublish, diagText, webDiagView } from "./webDiag";
import { webLoginDone, webLoginOpen } from "./loginState";
import { CookieLoginCard, cookieOpen } from "./ChiphellLogin";
import { LOGIN_HEADER_H, LOGIN_TOP_INSET } from "./loginLayout";

export { webLoginDone, webLoginOpen } from "./loginState";

/**
 * The sign-in sheet is now only chrome: header, status and controls. The page itself is drawn by
 * the app's single, startup-mounted WebView (ui/WebBridge.tsx), which this sheet navigates in
 * place. Creating a fresh WebView here was the bug — on the field runtime a late second WebView
 * never leaves about:blank no matter which props or sizes it is given.
 */

function closeSheet(): void {
  // The cards above the page are reset too: a stale `true` would keep the page aside for good.
  siteViewPanelOpen.set(false);
  webLoginOpen.set(null);
}

function finish(): void {
  webLoginDone.set(webLoginDone() + 1);
  closeSheet();
}

export function WebLogin() {
  const busy = signal(false);
  const retryNote = signal("");
  // The diagnostics card used to be always on, at `left:12 right:12` over the shared WebView, with
  // an opaque background and long URLs that wrapped to several lines each — on a 360x800 screen it
  // filled everything below the header and hid the sign-in form completely. It is now opt-in: the
  // 诊断 button toggles it, and the sheet shows the page and nothing else. The signal lives in
  // WebBridge because the page's frame has to step aside for it (that frame is mounted above the
  // surface, so a card drawn here would otherwise be underneath the page).
  const diagOpen = siteViewDiagOpen;
  // Cookie takeover, one tap from this header: the runtime has no other sign-in mechanism (its
  // web view exposes no cookie API, `sendInput` does nothing on Android, and `openUrl` cannot pass
  // a session back), so this is the fallback that does not depend on the page painting at all.
  const cookiePanel = signal(false);
  function toggleCookie(): void {
    const next = !cookiePanel();
    cookiePanel.set(next);
    siteViewPanelOpen.set(next);
    if (next) { cookieOpen.set(true); diagOpen.set(false); }
  }
  // The page itself tells us when it sees a member header; the button turns green then, so the
  // reader knows the session is live before leaving the sheet.
  const signed = () => siteViewVerifiedHint().length > 0;

  const HEADER_H = LOGIN_HEADER_H;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let retries = 0;

  function clearWatchdog(): void {
    if (watchdog !== undefined) { clearTimeout(watchdog); watchdog = undefined; }
  }
  function armWatchdog(): void {
    clearWatchdog();
    watchdog = setTimeout(() => {
      watchdog = undefined;
      if (!webLoginOpen() || siteViewPageSeen() || siteViewFailure()) return;
      // A page can be up while its report never reached us (an injected script replaced by the
      // site's own, a message dropped). Ask the document before throwing away a working form —
      // the field logs show the watchdog reloading a page that was already showing.
      void syncPageSeenFromView().then((painted) => {
        if (painted || !webLoginOpen() || siteViewPageSeen() || siteViewFailure()) {
          clearWatchdog();
          retryNote.set("");
          return;
        }
        if (retries >= 2) {
          siteViewFailure.set(`登录页长时间没有显示内容；请点「刷新」重试（页面报告：${siteViewReport() || "无"}）`);
          return;
        }
        retries++;
        retryNote.set(`登录页没有响应，正在重试（${retries}/2）…`);
        siteViewPageSeen.set(false);
        navigateSiteView("login", true, "watchdog");
        armWatchdog();
      });
    }, 10000);
  }

  effect(() => {
    if (!webLoginOpen()) return;
    retries = 0;
    retryNote.set("");
    armWatchdog();
  });
  effect(() => {
    if (!webLoginOpen()) return;
    if (siteViewPageSeen()) { clearWatchdog(); retryNote.set(""); }
  });
  // Refresh the on-screen diagnostic snapshot at a low rate; logging itself never re-renders.
  effect(() => {
    if (!webLoginOpen()) return;
    diagPublish();
    const timer = setInterval(() => diagPublish(), 1500);
    return () => clearInterval(timer);
  });

  function reload(kind: "login" | "home", from = "btn"): void {
    retryNote.set("");
    siteViewFailure.set("");
    // Clear the page state only when the navigation actually goes out. Clearing it first meant a
    // tap inside the 1.5 s throttle window wiped `pageSeen` while nothing reloaded — and since the
    // injected script reports a document only once, nothing ever set it back, leaving the sheet in
    // its "still loading" state with the diagnostics card over the form for the whole session.
    const issued = navigateSiteView(kind, true, from);
    if (issued) {
      siteViewPageSeen.set(false);
      siteViewReport.set("");
    }
    armWatchdog();
  }

  function status(): string {
    if (siteViewFailure()) return `加载失败：${siteViewFailure()}`;
    // Plain language once the page is up: the long title/DOM report is diagnostic noise for a
    // reader who now only needs to know what to do next. It stays in the panel below.
    if (signed()) return siteViewVerifiedHint();
    if (siteViewPageSeen()) {
      const which = loginTemplate() === "desktop" ? "桌面版" : "手机版";
      // One line, always: this string is short by design, and the row that holds it clips rather
      // than wraps, so a long failure note can never push the buttons off the header.
      return signed() ? siteViewVerifiedHint() : `已就绪（${which}）· 填账号密码并点页面里的「登录」`;
    }
    // The address is long enough to push the header's two lines apart on a 360-wide screen; the
    // log lines carry it for anyone who wants it.
    return retryNote() || "正在加载登录页…";
  }

  return (
    <View style={{ flex: 1, pointerEvents: "box-none" }}>
      {/* The shared WebView is mounted by WebBridgeHost at the shell level, behind this sheet's
          chrome. Only the header is always drawn; the diagnostics card is opt-in (诊断 button),
          because as a default it covered the form it was meant to help load. */}
      {diagOpen() ? (
        <View
          style={{
            position: "absolute", left: 12, right: 12, top: HEADER_H + 8,
            padding: 10, borderRadius: 12, backgroundColor: palette().surface,
            borderWidth: 1, borderColor: palette().border,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
            <Text style={{ fontSize: 13, color: palette().text }}>诊断信息</Text>
            <View
              onPress={() => diagOpen.set(false)}
              accessibilityLabel="收起诊断信息"
              style={{ paddingHorizontal: 8, height: 22, borderRadius: 6, backgroundColor: palette().bg, borderWidth: 1, borderColor: palette().border, alignItems: "center", justifyContent: "center" }}
            >
              <Text style={{ fontSize: 11, color: palette().muted }}>收起</Text>
            </View>
          </View>
          <Text style={{ fontSize: 11, color: palette().muted }}>{status()}</Text>
          <View style={{ height: 1, marginVertical: 6, backgroundColor: palette().border }} />
          <View style={{ flexDirection: "row", gap: 6, marginBottom: 6 }}>
            <View
              onPress={() => { void runWebDiagProbe().then(() => diagPublish()); }}
              accessibilityLabel="运行诊断"
              style={{ paddingHorizontal: 10, height: 28, borderRadius: 7, backgroundColor: palette().bg, borderWidth: 1, borderColor: palette().border, alignItems: "center", justifyContent: "center" }}
            >
              <Text style={{ fontSize: 11, color: palette().text }}>运行检测</Text>
            </View>
            <View
              onPress={() => { diagPublish(); void Clipboard.writeText(diagText()); }}
              accessibilityLabel="复制诊断日志"
              style={{ paddingHorizontal: 10, height: 28, borderRadius: 7, backgroundColor: palette().bg, borderWidth: 1, borderColor: palette().border, alignItems: "center", justifyContent: "center" }}
            >
              <Text style={{ fontSize: 11, color: palette().text }}>复制诊断</Text>
            </View>
            <View
              onPress={() => diagClear()}
              accessibilityLabel="清空诊断日志"
              style={{ paddingHorizontal: 10, height: 28, borderRadius: 7, backgroundColor: palette().bg, borderWidth: 1, borderColor: palette().border, alignItems: "center", justifyContent: "center" }}
            >
              <Text style={{ fontSize: 11, color: palette().muted }}>清空</Text>
            </View>
          </View>
          {webDiagView().length ? (
            <Text style={{ fontSize: 9, color: palette().muted, lineHeight: 13 }}>
              {webDiagView().slice(-8).join("\n")}
            </Text>
          ) : (
            <Text style={{ fontSize: 10, color: palette().muted }}>暂无诊断事件</Text>
          )}
        </View>
      ) : null}
      <View
        style={{
          position: "absolute", left: 0, top: 0, right: 0, height: HEADER_H,
          paddingHorizontal: 10, paddingTop: LOGIN_TOP_INSET + 4,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
          backgroundColor: palette().surface,
        }}
      >
        <View style={{ height: 32, flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View style={{ flex: 1, justifyContent: "center" }}>
            <Text style={{ fontSize: 13, color: palette().text, numberOfLines: 1, textOverflow: "ellipsis" }}>登录 Chiphell</Text>
            <Text style={{ fontSize: 10, color: signed() ? "#2e7d32" : palette().muted, numberOfLines: 1, textOverflow: "ellipsis" }}>
              {status()}
            </Text>
          </View>
          <View
            onPress={toggleCookie}
            accessibilityLabel="用浏览器 Cookie 登录"
            style={{ paddingHorizontal: 8, height: 24, borderRadius: 7, borderWidth: 1, borderColor: cookiePanel() ? palette().text : palette().border, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ fontSize: 11, color: cookiePanel() ? palette().text : palette().muted }}>Cookie</Text>
          </View>
        </View>
        <View style={{ height: 40, flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View
            onPress={() => {
              loginTemplate.set(loginTemplate() === "mobile" ? "desktop" : "mobile");
              reload("login", "btn:template");
            }}
            accessibilityLabel="切换登录页模板"
            style={{ paddingHorizontal: 8, height: 30, borderRadius: 8, borderWidth: 1, borderColor: palette().border, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ fontSize: 12, color: palette().text }}>{loginTemplate() === "mobile" ? "桌面版" : "手机版"}</Text>
          </View>
          <View
            onPress={() => reload("login", "btn:refresh")}
            accessibilityLabel="重新加载登录页"
            style={{ paddingHorizontal: 8, height: 30, borderRadius: 8, borderWidth: 1, borderColor: palette().border, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ fontSize: 12, color: palette().muted }}>刷新</Text>
          </View>
          <View
            onPress={closeSheet}
            accessibilityLabel="关闭登录页"
            style={{ paddingHorizontal: 8, height: 30, borderRadius: 8, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ fontSize: 12, color: palette().muted }}>取消</Text>
          </View>
          <View
            onPress={() => {
              if (busy()) return;
              busy.set(true);
              finish();
            }}
            accessibilityLabel="完成登录"
            // Outlined until the page reports a member header, then green: as a filled dark button
            // it read as the main action and closed the sheet before the form was ever filled.
            style={{ paddingHorizontal: 10, height: 30, borderRadius: 8, backgroundColor: signed() ? "#2e7d32" : palette().surface, borderWidth: 1, borderColor: signed() ? "#2e7d32" : palette().border, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ fontSize: 12, color: signed() ? "#ffffff" : palette().text }}>已完成登录</Text>
          </View>
          <View
            onPress={() => diagOpen.set(!diagOpen())}
            accessibilityLabel="显示或隐藏诊断信息"
            style={{ paddingHorizontal: 6, height: 30, borderRadius: 8, borderWidth: 1, borderColor: palette().border, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ fontSize: 12, color: diagOpen() ? palette().text : palette().muted }}>诊断</Text>
          </View>
        </View>
      </View>
      {cookiePanel() ? (
        <View style={{ position: "absolute", left: 12, right: 12, top: HEADER_H + 8 }}>
          <CookieLoginCard />
          <View
            onPress={() => { cookiePanel.set(false); siteViewPanelOpen.set(false); }}
            accessibilityLabel="收起 Cookie 登录"
            style={{ marginTop: 6, height: 30, borderRadius: 8, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ fontSize: 12, color: palette().muted }}>收起，回到页面登录</Text>
          </View>
        </View>
      ) : null}
      {siteViewFailure() ? (
        <View
          onPress={() => reload("login", "btn:reload")}
          accessibilityLabel="重新加载登录页"
          style={{
            position: "absolute",
            left: 24,
            right: 24,
            bottom: 40,
            height: 44,
            borderRadius: 12,
            backgroundColor: palette().text,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 14, color: palette().surface }}>重新加载登录页</Text>
        </View>
      ) : null}
    </View>
  );
}
