import { Clipboard, signal, Scroll, View, Text } from "nsh";
import { Input } from "nsh/base";
import { palette } from "./appearance";
import { verifySession } from "../discuz/client";
import { setCurrentSite } from "../discuz/site";
import { importCookies } from "../discuz/cookies";
import { webLoginOpen } from "./loginState";

/**
 * Chiphell's sign-in is a page of its own rather than a panel over the forum: opening a Chiphell
 * board while signed out lands here. The site guards sign-in with Tencent's slider, so the only
 * reliable route is its own page inside the app's WebView. Typing account details here used to
 * ask for the same information twice and could not answer the captcha; it is gone. A pasted
 * browser cookie remains a fallback for readers who are already signed in elsewhere.
 */
export const chhLoginOpen = signal(false);

const note = signal("");
const busy = signal(false);
export const cookieOpen = signal(false);
const cookieText = signal("");
const cookieNote = signal("");

let asker: { onSignedIn: (name: string, pass: string) => void } | null = null;

export function openChiphellLogin(onSignedIn: (name: string, pass: string) => void): void {
  asker = { onSignedIn };
  chhLoginOpen.set(true);
  note.set("");
  cookieNote.set("");
}

/** Takes a pasted Cookie header as Chiphell's session, and proves it before believing it. */
async function adoptCookies(): Promise<void> {
  const text = cookieText().trim();
  if (!text) { cookieNote.set("先粘贴浏览器里的 Cookie。"); return; }
  if (busy()) return;
  busy.set(true);
  cookieNote.set("正在验证这段 Cookie…");
  try {
    setCurrentSite("chiphell");
    const count = importCookies(text, "chiphell");
    if (count === 0) {
      cookieNote.set("这段文本里没有认出 Cookie，应形如 auth=…; saltkey=…");
      return;
    }
    const ok = await verifySession("chiphell");
    if (!ok) {
      cookieNote.set("Cookie 无效或已过期，重新从浏览器复制一次。");
      return;
    }
    cookieNote.set(`已接管会话（${count} 个 Cookie）。`);
    asker?.onSignedIn("Chiphell", "");
    chhLoginOpen.set(false);
  } catch (e) {
    cookieNote.set(`验证失败：${e instanceof Error ? e.message : String(e)}`);
  } finally {
    busy.set(false);
  }
}

const fieldStyle = () => ({
  height: 72,
  paddingHorizontal: 10,
  paddingVertical: 8,
  fontSize: 13,
  color: palette().text,
  placeholderColor: palette().muted,
  caretColor: palette().link,
  borderRadius: 8,
  borderWidth: 1,
  borderColor: palette().border,
  backgroundColor: palette().surface,
});

/**
 * Cookie takeover, usable from two places: the sign-in page's card and the web sheet's header.
 *
 * This is the one route that needs no web view at all: Discuz keeps a session in `auth` and
 * `saltkey`, so a pasted header is a complete sign-in, verified against the site before it is
 * believed (`adoptCookies`).
 */
export function CookieLoginCard() {
  return (
    <View
      style={{
        borderRadius: 10, borderWidth: 1, borderColor: palette().border,
        backgroundColor: palette().surface, padding: 12, gap: 8,
      }}
    >
      <View
        onPress={() => cookieOpen.set(!cookieOpen())}
        accessibilityLabel="粘贴 Cookie 登录"
        style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
      >
        <Text style={{ fontSize: 12.5, color: palette().text, flex: 1 }}>浏览器已经登录？粘贴 Cookie 接管</Text>
        <Text style={{ fontSize: 11, color: palette().muted }}>{cookieOpen() ? "收起" : "展开"}</Text>
      </View>
      {cookieOpen() ? (
        <>
          <Text style={{ fontSize: 11, color: palette().muted, lineHeight: 16 }}>
            电脑浏览器登录 chiphell.com 后，按 F12 → Application → Cookies，把 auth、saltkey 等整行「name=value; …」粘到这里。注意 cookie 等同密码。
          </Text>
          <Input
            placeholder="auth=…; saltkey=…; …"
            value={cookieText()}
            onChange={({ value: text }: { value: string }) => cookieText.set(text)}
            style={fieldStyle()}
          />
          <View
            onPress={() => Clipboard.readText().then((t: string) => cookieText.set(t)).catch(() => undefined)}
            accessibilityLabel="从剪贴板粘贴 Cookie"
            style={{ height: 32, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ fontSize: 12, color: palette().link }}>从剪贴板粘贴</Text>
          </View>
          <View
            onPress={() => void adoptCookies()}
            accessibilityLabel="用这段 Cookie 登录"
            style={{
              height: 38, borderRadius: 8, alignItems: "center", justifyContent: "center",
              backgroundColor: palette().bg, borderWidth: 1, borderColor: palette().border,
            }}
          >
            <Text style={{ fontSize: 13, color: palette().text }}>用这段 Cookie 登录</Text>
          </View>
          {cookieNote() ? (
            <Text style={{ fontSize: 11.5, color: palette().link, lineHeight: 17 }}>{cookieNote()}</Text>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

export function ChiphellLoginPage() {
  return (
    <View style={{ flex: 1, backgroundColor: palette().bg }}>
      <View
        style={{
          height: 48, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 10,
          borderBottomWidth: 1, borderBottomColor: palette().border, backgroundColor: palette().surface,
        }}
      >
        <View
          onPress={() => { chhLoginOpen.set(false); note.set(""); }}
          accessibilityLabel="返回"
          style={{ width: 34, height: 34, alignItems: "center", justifyContent: "center" }}
        >
          <Text style={{ fontSize: 18, color: palette().text }}>‹</Text>
        </View>
        <Text style={{ fontSize: 15, color: palette().text, flex: 1 }}>登录 Chiphell</Text>
        <Text style={{ fontSize: 11.5, color: palette().muted }}>www.chiphell.com</Text>
      </View>

      <Scroll style={{ flex: 1 }}>
        <View style={{ padding: 16, gap: 12 }}>
          <View
            // Keep the native sheet mounted underneath: the web layer draws over it, and closing
            // it here used to leave a white window whenever the web layer also closed early.
            onPress={() => { webLoginOpen.set("chiphell"); }}
            accessibilityLabel="打开站内登录页"
            style={{
              minHeight: 64, borderRadius: 10, alignItems: "center", justifyContent: "center",
              backgroundColor: palette().text, paddingHorizontal: 12,
            }}
          >
            <Text style={{ fontSize: 15, color: palette().surface, fontWeight: 600 }}>在 App 内登录（推荐）</Text>
            <Text style={{ fontSize: 11.5, color: palette().surface, opacity: 0.78, marginTop: 4 }}>
              打开站点登录页，滑块可直接拖动，登录状态自动保留
            </Text>
          </View>

          <View
            style={{
              borderRadius: 10, borderWidth: 1, borderColor: palette().border,
              backgroundColor: palette().surface, padding: 12, gap: 8,
            }}
          >
            <Text style={{ fontSize: 12.5, color: palette().text }}>这一步只需登录一次</Text>
            <Text style={{ fontSize: 11.5, color: palette().muted, lineHeight: 17 }}>
              账号、密码和人机验证都在站内页面里完成；通过后 App 会记住会话，之后打开 CHH 版块不再要求登录。系统浏览器与 App 的 Cookie 相互隔离，因此不再提供浏览器登录入口。
            </Text>
          </View>

          <CookieLoginCard />
          {note() ? (
            <Text style={{ fontSize: 12, color: palette().link, lineHeight: 18 }}>{note()}</Text>
          ) : null}
        </View>
      </Scroll>
    </View>
  );
}
