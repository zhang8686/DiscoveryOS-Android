import { signal, Image, View, Text } from "nsh";
import { Input } from "nsh/base";
import { palette } from "./appearance";
import { loadSeccodeHash, loginNeedsSlider, seccodeImage, setSeccodeAnswer } from "../discuz/client";
import { siteBase } from "../discuz/site";
import { openUrl } from "nsh";

/**
 * The forum's picture captcha, drawn with the app's own image view: the simple login page asks
 * for four characters from a picture, and the picture is fetched as bytes and shown as a data
 * URL. No web view is involved, since a page inside one does not paint on this platform.
 */
export const captchaOpen = signal(false);
export const captchaState = signal<"idle" | "loading" | "ready" | "ok" | "failed">("idle");
export const captchaNote = signal("");

let idHash = "";
let imagePath = "";
const picture = signal("");
const code = signal("");

export function openCaptcha(): void {
  captchaState.set("loading");
  captchaNote.set("正在取验证码…");
  idHash = "";
  imagePath = "";
  picture.set("");
  code.set("");
  captchaOpen.set(true);
  void fetchPicture();
}

async function fetchPicture(): Promise<void> {
  try {
    if (!idHash) {
      const fresh = await loadSeccodeHash();
      if (!fresh) {
        captchaState.set("failed");
        captchaNote.set(
          loginNeedsSlider()
            ? "站点这次给的是腾讯滑块页，图片验证码没有出现"
            : "登录页没有给出图片验证码",
        );
        return;
      }
      idHash = fresh.idHash;
      imagePath = fresh.imagePath ?? "";
    }
    const url = await seccodeImage(idHash, imagePath);
    picture.set(url);
    captchaState.set("ready");
    captchaNote.set("请输入图片里的 4 个字符");
  } catch (e) {
    captchaState.set("failed");
    captchaNote.set(`验证码加载失败：${e instanceof Error ? e.message : String(e)}`);
  }
}

export function CaptchaScreen() {
  function submit(): void {
    if (!idHash || code().trim().length === 0) return;
    setSeccodeAnswer(idHash, code().trim());
    captchaState.set("ok");
    captchaNote.set("验证码已记录，回到登录框点登录");
    setTimeout(() => captchaOpen.set(false), 500);
  }

  return (
    <View style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, backgroundColor: palette().bg }}>
      <View
        style={{
          height: 48,
          paddingHorizontal: 10,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
          backgroundColor: palette().surface,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14, color: palette().text }}>人机验证</Text>
          <Text style={{ fontSize: 11, color: palette().muted }}>{captchaNote()}</Text>
        </View>
        <View
          onPress={() => { captchaState.set("idle"); captchaOpen.set(false); }}
          accessibilityLabel="关闭人机验证"
          style={{ paddingHorizontal: 12, height: 30, borderRadius: 8, borderWidth: 1, borderColor: palette().border, alignItems: "center", justifyContent: "center" }}
        >
          <Text style={{ fontSize: 13, color: palette().muted }}>取消</Text>
        </View>
        <View
          onPress={submit}
          accessibilityLabel="确认验证码"
          style={{ paddingHorizontal: 12, height: 30, borderRadius: 8, backgroundColor: palette().text, alignItems: "center", justifyContent: "center" }}
        >
          <Text style={{ fontSize: 13, color: palette().surface }}>确认</Text>
        </View>
      </View>

      <View style={{ padding: 16, gap: 12, alignItems: "center" }}>
        {picture() ? (
          <Image src={picture()} style={{ width: 220, height: 80, borderRadius: 6, borderWidth: 1, borderColor: palette().border }} />
        ) : (
          <View style={{ width: 220, height: 80, borderRadius: 6, borderWidth: 1, borderColor: palette().border, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontSize: 12, color: palette().muted }}>{captchaState() === "failed" ? "没有取到图片" : "正在取图片…"}</Text>
          </View>
        )}
        <View
          onPress={() => { idHash = ""; code.set(""); void fetchPicture(); }}
          accessibilityLabel="换一张验证码"
          style={{ height: 28, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: palette().border, alignItems: "center", justifyContent: "center" }}
        >
          <Text style={{ fontSize: 12, color: palette().text }}>换一张</Text>
        </View>
        <Input
          placeholder="图片里的 4 个字符"
          value={code()}
          onChange={({ value: text }: { value: string }) => code.set(text)}
          onSubmit={submit}
          style={{
            width: 220, height: 38, paddingHorizontal: 10, fontSize: 15,
            color: palette().text, placeholderColor: palette().muted, caretColor: palette().link,
            borderRadius: 8, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().bg,
          }}
        />
        <Text style={{ fontSize: 11.5, color: palette().muted, textAlign: "center", paddingHorizontal: 8 }}>
          这是 Chiphell 登录页自带的图片验证码。输完点右上角「确认」，再回登录框点「登录」。
        </Text>
        {captchaState() === "failed" ? (
          <Text
            onPress={() => openUrl(`${siteBase()}member.php?mod=logging&action=login&mobile=2`)}
            style={{ fontSize: 11.5, color: palette().link }}
          >
            在浏览器里打开登录页看看
          </Text>
        ) : null}
      </View>
    </View>
  );
}
