import { appInfo, createAnimatedValue, effect, Image, LayoutAnimation, mount, Overlay, reduceMotion, Scroll, signal, Storage, Text, untracked, View, windowSize, type ImageAsset, type JSX, type ViewRef } from "nsh";
import { Input } from "nsh/base";
import { adoptWebSession, currentUser, lastLoginMessage, loadLoginQuestions, login, logout, restoreSession } from "./src/discuz/client";
import { loadProfile } from "./src/discuz/forum";
import type { Profile } from "./src/discuz/parse";
import { clearCredentials, loadCredentials, saveCredentials } from "./src/discuz/credentials";
import { hasSavedCookies, reloadCookies } from "./src/discuz/cookies";
import { initVault } from "./src/discuz/vault";
import { ImageViewer, viewerOpen } from "./src/ui/imageViewer";
import { Forum } from "./src/ui/Forum";
import { notify, Toaster } from "./src/ui/toast";
import { DownloadIcon, ThemeIcon, UsersIcon } from "./src/ui/icons";
import { LineIcon, type IconName } from "./src/ui/lineIcons";
import { hint } from "./src/ui/Hint";
import { hideSystemTitleBar } from "./src/ui/TitleBar";
import { SettingsSheet } from "./src/ui/SettingsSheet";
import { GearIcon } from "./src/ui/icons";
import { isPhoneDevice, keyboardInset } from "./src/ui/keyboard";
import { availableUpdate, checkForUpdate, installUpdate, skipUpdate, startUpdateCheck, updateLabel, type AvailableUpdate } from "./src/update";
import { appearanceMode, appearanceName, cycleAppearance, palette, restoreAppearance } from "./src/ui/appearance";
import { installMenu } from "./src/ui/commands";
import { CookieImportDialog, cookieImportOpen, setOnCookiesImported } from "./src/ui/CookieImport";
import { WebBridgeHost } from "./src/ui/WebBridge";
import { imageSource } from "./src/discuz/avatarImage";
import { profileLabel } from "./src/ui/profileLabels";
import { cardReturn, isSameTap, keepCardOnSiteChange } from "./src/ui/cardReturn";
import { setWebChannel, webBridgeReady } from "./src/discuz/webBridge";
import { WebLogin, webLoginDone, webLoginOpen } from "./src/ui/WebLogin";
import { ChiphellLoginPage, chhLoginOpen, openChiphellLogin } from "./src/ui/ChiphellLogin";
import { AboutDialog, aboutOpen } from "./src/ui/AboutDialog";
import { debugEnabled } from "./src/debugLog";
import { SITE_ORDER, SITES, currentSite, onSiteChange, setCurrentSite, type Site } from "./src/discuz/site";
import chiphellLogo from "./src/ui/chiphell-logo.png";
import discoveryLogo from "./src/ui/discovery-logo.png";


function Button(props: { label: string; disabled?: boolean; secondary?: boolean; onPress: () => void }) {
  const secondary = props.secondary === true;
  return (
    <View
      onPress={props.disabled ? undefined : props.onPress}
      style={{
        backgroundColor: secondary ? palette().surface : props.disabled ? palette().buttonDisabled : palette().button,
        borderWidth: secondary ? 1 : 0,
        borderColor: palette().border,
        borderRadius: 8,
        paddingVertical: 8,
        paddingHorizontal: 16,
        alignItems: "center",
      }}
    >
      <Text
        style={{
          color: secondary ? palette().text : palette().buttonText,
          fontSize: 14,
        }}
      >
        {props.label}
      </Text>
    </View>
  );
}


function IconButton(props: { icon: JSX.Element; title: string; disabled?: boolean; onPress: () => void }) {
  return (
    <View
      onPress={props.disabled ? undefined : props.onPress}
      accessibilityLabel={props.title}
      tooltip={hint(props.title)}
      style={{
        width: 28,
        height: 28,
        borderRadius: 6,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "transparent",
      }}
    >
      {props.icon}
    </View>
  );
}

const DEFAULT_LOGIN_QUESTIONS = [
  { id: 0, text: "安全提问（未设置请忽略）" },
  { id: 1, text: "母亲的名字" },
  { id: 2, text: "爷爷的名字" },
  { id: 3, text: "父亲出生的城市" },
  { id: 4, text: "您其中一位老师的名字" },
  { id: 5, text: "您个人计算机的型号" },
  { id: 6, text: "您最喜欢的餐馆名称" },
  { id: 7, text: "驾驶执照最后四位数字" },
];

const MENU_ROWS: [string, keyof Profile][] = [
  ["用户组", "group"],
  ["注册日期", "registered"],
  ["上次访问", "lastVisit"],
  ["最后发表", "lastPost"],
  ["帖子级别", "postLevel"],
  ["阅读权限", "readPermission"],
  ["帖子数", "posts"],
  ["日均发帖", "dailyPosts"],
  ["精华", "essence"],
  ["页面访问量", "pageViews"],
  ["总计在线（小时）", "onlineTotal"],
  ["本月在线（小时）", "onlineThisMonth"],
  ["积分", "credits"],
  ["威望", "prestige"],
  ["金钱", "money"],
];

function MenuRow(props: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
      <Text style={{ fontSize: 12, color: palette().muted }}>{props.label}</Text>
      <Text style={{ fontSize: 12, color: palette().text }}>{props.value}</Text>
    </View>
  );
}

const APP_VERSION_LABEL = (() => {
  try {
    const version = appInfo().version;
    return version ? `V${version}` : "";
  } catch {
    return "";
  }
})();

function MenuAction(props: { label: string; trailing?: string; dot?: () => boolean; onPress: () => void }) {
  const hover = createAnimatedValue(0);
  return (
    <View
      onPress={props.onPress}
      onMouseEnter={() => {
        hover.timing(1, { duration: 120 }).catch(() => undefined);
      }}
      onMouseLeave={() => {
        hover.timing(0, { duration: 120 }).catch(() => undefined);
      }}
      accessibilityLabel={props.label}
      style={{ paddingVertical: 6, paddingHorizontal: 6, marginHorizontal: -6, borderRadius: 6 }}
    >
      <View
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          borderRadius: 6,
          backgroundColor: palette().border,
          opacity: hover.interpolate({ inputRange: [0, 1], outputRange: [0, 0.6] }),
        }}
      />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={{ fontSize: 13, color: palette().text, flex: 1 }}>{props.label}</Text>
        {/* The build, dimmed, to the right of the row it belongs to. A red dot marks a release
            the reader has not answered yet; it sits on the version so the badge itself carries it. */}
        {props.trailing ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Text style={{ fontSize: 11, color: palette().muted }}>{props.trailing}</Text>
            {props.dot?.() ? (
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: "#e5484d" }} />
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

function App() {
  // Nothing touches the network until the saved cookies are back in memory.
  const ready = signal(false);
  const user = signal<string | null>(currentUser());
  const name = signal("");
  const pass = signal("");
  const busy = signal(false);
  // The site the sign-in dialog signs into: both forums keep their own account and cookies,
  // so one dialog serves either one, and a Chiphell login no longer replaces the 4d4y one.
  const signInSite = signal<Site>(currentSite());
  // The security question a member may have set: 0 is none (Discuz's "未设置请忽略").
  const questionId = signal(0);
  const answer = signal("");
  const questionsOpen = signal(false);
  const questions = signal(DEFAULT_LOGIN_QUESTIONS);
  const avatar = signal<string | null>(null);
  // Each board keeps its own displayed identity. The single `user/avatar/profile` signals below
  // stay as the *active* view the rest of the app already reads; this record is the second face
  // shown in the footer so switching boards needs no extra sign-in.
  type Identity = { name: string | null; avatar: string | null; profile: Profile | null };
  const identities = signal<Record<Site, Identity>>({
    "4d4y": { name: currentUser("4d4y"), avatar: null, profile: null },
    chiphell: { name: currentUser("chiphell"), avatar: null, profile: null },
  });
  const profileTokens: Record<Site, number> = { "4d4y": 0, chiphell: 0 };
  // The sign-in dialog, opened from the blank avatar while signed out.
  const dialogOpen = signal(false);
  // The account menu, opened from the 用户 button (or the account's name): the signed-in user's
  // profile fields, the five personal lists, and sign-out. `usersNode` is that button's node: both
  // overlays here are placed against it, and sit above the whole window (a sibling column drawn
  // later would otherwise cover a menu that is only absolute).
  const menuOpen = signal(false);
  // Opening the card for the other forum changes the board underneath in the same tap, and a
  // background page load can flip the board a moment later. Neither may close a card that was
  // just opened: the site-follower below ignores site changes inside this window.
  let menuOpenedAt = 0;
  const CARD_OPEN_GRACE_MS = 600;
  // The forum whose account the open card belongs to. Its five list buttons open THAT forum's
  // lists; without it they followed the app's shared "current site", which a background notices
  // poll could leave on 4D4Y while the reader was in a Chiphell account.
  const menuSite = signal<Site>("4d4y");
  const profile = signal<Profile | null>(null);
  const usersNode = signal<ViewRef | null>(null);
  // The two-face popover the 用户 button opens: 4D4Y's face and Chiphell's, one tap each.
  const usersOpen = signal(false);
  // The forum whose BOARD is on screen, reported by the forum itself. The 用户 button wears that
  // forum's face while a board is open and its plain user icon everywhere else (the front page,
  // a personal list, a search): "where am I" is the board, not the account.
  const boardSite = signal<Site | null>(null);
  // The sign-out confirmation, opened from the menu's Sign Out.
  const confirmOpen = signal(false);
  // The release offer: opened from the version badge, closed by 「是」 or 「忽略」.
  const updateOpen = signal(false);
  // The display settings panel, opened from the gear between the account and the theme.
  const settingsOpen = signal(false);
  // The forum's own openers for the five personal lists, handed up so the account card can call
  // them directly: the card lives here, but those lists belong to the forum.
  const forumActions = signal<{
    openNotices: (site: Site) => void;
    openMessages: (site: Site) => void;
    openFavorites: (site: Site) => void;
    openMine: (site: Site) => void;
    openReplies: (site: Site) => void;
  } | null>(null);
  // Unread notices, reported by the forum: a red dot on the 用户 button is the only place they
  // show now that 提醒 has left the column's own rows.
  const noticesUnread = signal(0);
  // The same for private messages, so the card's two openers carry the dots the column does not.
  const messagesUnread = signal(0);

  // The last profile asked for. A slow answer for the previous account must not land on the
  // current one: signing out and in again would otherwise show the old name's avatar and fields.
  function refreshProfile(name: string, site: Site = currentSite()) {
    const token = ++profileTokens[site];
    loadProfile(name, site)
      .then((p) => {
        if (token !== profileTokens[site]) return;
        identities.set({
          ...identities(),
          [site]: { name, avatar: p.avatar ?? null, profile: p },
        });
        if (site === currentSite()) {
          avatar.set(p.avatar ?? null);
          profile.set(p);
        }
      })
      .catch(() => {
        if (token !== profileTokens[site]) return;
        // No profile to show: the menu stops saying it is loading, and shows only Sign Out.
        identities.set({
          ...identities(),
          [site]: { name, avatar: null, profile: {} },
        });
        if (site === currentSite()) {
          avatar.set(null);
          profile.set({});
        }
      });
  }

  // The corner belongs to the forum being read: opening a Chiphell board shows Chiphell's account
  // (and its face) instead of the 4d4y account left over from the last board. A site with nobody
  // signed in shows the blank avatar, which opens the sign-in dialog.
  let followedSite: Site | null = null;
  function followSite(site: Site) {
    if (site === followedSite) return;
    followedSite = site;
    const who = currentUser(site) ?? identities()[site].name;
    // A board change normally retires the account card: it would be showing the previous
    // forum's account. The tap that opens a card for the *other* forum also changes the board
    // (openSiteAccount), so that site change arrives before the card is up — and an in-flight
    // reply/board load can arrive just after it. Keep a freshly opened card alive.
    if (!keepCardOnSiteChange(Date.now(), menuOpenedAt, CARD_OPEN_GRACE_MS, menuOpen())) menuOpen.set(false);
    if (who) {
      user.set(who);
      const saved = identities()[site];
      avatar.set(saved.name === who ? saved.avatar : null);
      profile.set(saved.name === who ? saved.profile : null);
      refreshProfile(who, site);
    } else {
      user.set(null);
      avatar.set(null);
      profile.set(null);
    }
  }
  onSiteChange(followSite);

  function showProfile(name: string, site: Site = currentSite()) {
    user.set(name);
    identities.set({ ...identities(), [site]: { name, avatar: identities()[site].avatar, profile: identities()[site].profile } });
    // Remembered so the next launch shows the account at once, without waiting for the forum.
    Storage.setItem("visual:lastUser", name).catch(() => undefined);
    refreshProfile(name, site);
  }

  function openMenu(site: Site = currentSite(), who?: string | null) {
    menuSite.set(site);
    cardReturn.set(null);
    menuOpenedAt = Date.now();
    menuOpen.set(true);
    const name = who ?? currentUser(site) ?? identities()[site].name ?? "";
    if (name) refreshProfile(name, site);
  }

  function closeMenu() {
    menuOpen.set(false);
  }

  // The 用户 button and the account name both toggle the card. nsh's Overlay lets a press reach the
  // control underneath as well as firing onPressOutside, so tapping either can run both handlers
  // for one tap. Whichever runs first, the card must end up closed. The outside handler stamps the
  // time when it closes the card; a toggle arriving for that same tap then stands down instead of
  // reopening it. The two-face popover follows the same rule, with its own stamp.
  let outsideClosedAt = 0;
  function outsideCloseMenu() {
    if (!menuOpen()) return;
    outsideClosedAt = Date.now();
    closeMenu();
  }
  function toggleMenu() {
    // A press on the button/name may also have been reported as an outside press; if that
    // already closed the card for this tap, don't turn straight around and open it again.
    if (isSameTap(Date.now(), outsideClosedAt)) return;
    if (menuOpen()) closeMenu();
    else openMenu();
  }

  let usersClosedAt = 0;
  function outsideCloseUsers() {
    if (!usersOpen()) return;
    usersClosedAt = Date.now();
    usersOpen.set(false);
  }
  function toggleUsers() {
    if (isSameTap(Date.now(), usersClosedAt)) return;
    if (usersOpen()) {
      usersOpen.set(false);
      return;
    }
    // Only one card at a time: the popover is the way in, the card is what it leads to.
    menuOpen.set(false);
    usersOpen.set(true);
  }

  async function signIn() {
    busy.set(true);
    try {
      // The login form, cookie jar and form hash all belong to one site.
      setCurrentSite(signInSite());
      const ok = await login(name(), pass(), questionId(), answer());
      if (ok) {
        saveCredentials({ name: name(), pass: pass() });
        user.set(name());
        showProfile(name());
        pass.set("");
        answer.set("");
        dialogOpen.set(false);
      } else {
        // The site's own words, when it gave any, say what it wants (a captcha, a wrong password).
        const why = lastLoginMessage();
        notify("sign-in", why ? `登录失败：${why}` : "登录失败。");
      }
    } catch (e) {
      notify("sign-in", `登录失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      busy.set(false);
    }
  }

  async function signOut() {
    busy.set(true);
    try {
      await logout();
    } catch {
      // The local session ends either way; the server's answer is not needed.
    }
    clearCredentials();
    const site = currentSite();
    identities.set({ ...identities(), [site]: { name: null, avatar: null, profile: null } });
    avatar.set(null);
    profile.set(null);
    menuOpen.set(false);
    user.set(null);
    Storage.removeItem("visual:lastUser").catch(() => undefined);
    name.set("");
    pass.set("");
    busy.set(false);
  }

  restoreAppearance();
  installMenu();

  // Restores the session: the saved cookies first, then the saved password. Only a
  // refused password clears what is saved. With nothing saved, or a login that no
  // longer works, the sign-in dialog opens. Runs on launch and after a cookie import.
  function restoreLogin() {
    const saved = loadCredentials();
    busy.set(true);
    restoreSession(saved)
      .then((state) => {
        if (state === "signed-in") {
          // The same completion as a sign-in: the profile shows and the sign-in dialog closes.
          showProfile(currentUser() ?? saved?.name ?? "");
          dialogOpen.set(false);
        }
        else if (state === "signed-out") {
          if (saved) clearCredentials();
        } else if (state === "offline") notify("restore", "当前离线，已保留已保存的登录信息。");
      })
      .catch((e) => notify("restore", `恢复登录失败：${e instanceof Error ? e.message : String(e)}`))
      .finally(() => busy.set(false));
  }

  // The web view's own sign-in: once the reader says they solved the captcha, the session it
  // left behind is read from the site's front page, and the shell shows that account.
  effect(() => {
    const done = webLoginDone();
    if (done === 0) return;
    untracked(() => {
      // The web sheet sat over the native Chiphell sheet; the native one must go now that the
      // web layer is closing, or it would flash back on screen after a successful sign-in.
      chhLoginOpen.set(false);
      // The session now belongs to the web view, so its traffic is handed to that page from here on.
      setWebChannel(true);
      Storage.setItem("visual:chhWeb", "1").catch(() => undefined);
      const adoptWithRetry = (attempt: number): Promise<string | null> =>
        adoptWebSession("chiphell").then((who) => {
          if (who || attempt >= 2) return who;
          // A just-finished login often lands on a redirect before the member header paints.
          // Give the page one more beat instead of stranding the reader with an open web channel
          // and no account shown.
          return new Promise<string | null>((resolve) => {
            setTimeout(() => { void adoptWithRetry(attempt + 1).then(resolve); }, 1200);
          });
        });
      void adoptWithRetry(1)
        .then((who) => {
          if (!who) {
            notify("sign-in", "还没有读到 Chiphell 的登录状态，请在同一页面登录后再点完成。");
            return;
          }
          setCurrentSite("chiphell");
          user.set(who);
          showProfile(who);
          dialogOpen.set(false);
          notify("sign-in", `已登录 Chiphell：${who}`);
        })
        .catch((e) => notify("sign-in", `读取 Chiphell 登录状态失败：${e instanceof Error ? e.message : String(e)}`));
    });
  });

  // Debug: an import of cookies signs in with them at once.
  setOnCookiesImported(restoreLogin);

  // The window opens at once: the vault (an encrypted cookie store) is read in the background and
  // the session restored after it, instead of holding the first screen until the forum answers.
  ready.set(true);
  // The last account shows in the corner at once; the session check follows and corrects it.
  Storage.getItem("visual:lastUser")
    .then((saved: string | null) => { if (saved && !user()) user.set(saved); })
    .catch(() => undefined);
  void initVault().then(() => {
    reloadCookies();
    if (hasSavedCookies()) restoreLogin();
  });

  // Chiphell's session lives in the app's web view, and the web view keeps its cookies across
  // restarts: the name is read back on launch, so a live session is never shown as signed out.
  //
  // Three things used to keep this from working on a cold start, and all three are fixed here:
  //   1. it bailed out when ANY account was signed in (`|| user()`), so with 4D4Y restored first
  //      Chiphell's own session was never looked for at all;
  //   2. the web channel was switched on in a promise racing the probe below, so the probe could
  //      go out on the plain HTTP stack — which carries none of the web view's cookies and always
  //      answered "nobody";
  //   3. a fixed 2.5 s timer fired before the hidden web view had finished its front page on a
  //      slow launch.
  // The probe now waits for the channel, then for the bridge, then retries: a just-restored web
  // view paints the member header a beat after its front page.
  async function restoreChiphellSession(): Promise<void> {
    if (currentUser("chiphell")) return;
    const flag = await Storage.getItem("visual:chhWeb").catch(() => null);
    // Never signed in on Chiphell's own page: there is no web session to read back, and switching
    // the web channel on anyway would make every Chiphell request wait for the hidden page.
    if (flag !== "1") return;
    // Let the first screen finish first: the channel list is fetched on the plain stack, and
    // switching Chiphell's traffic to the web view before it lands would hold that list until the
    // hidden page has loaded.
    await new Promise<void>((resolve) => setTimeout(resolve, 1200));
    if (currentUser("chiphell")) return;
    setWebChannel(true);
    const readyBy = Date.now() + 4000;
    while (!webBridgeReady() && Date.now() < readyBy) {
      await new Promise<void>((resolve) => setTimeout(resolve, 120));
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      // `adoptWebSession` moves the app to Chiphell for the length of its requests. The board the
      // reader is looking at is put back after each try — including a board picked while a slow
      // probe was still running, which must not be yanked away a second later.
      const before = currentSite();
      const who = await adoptWebSession("chiphell").catch(() => null);
      if (currentSite() === "chiphell") setCurrentSite(before);
      if (who) {
        identities.set({
          ...identities(),
          chiphell: { name: who, avatar: identities().chiphell.avatar, profile: identities().chiphell.profile },
        });
        // A session read back is a session to keep: the next launch goes straight to it.
        Storage.setItem("visual:chhWeb", "1").catch(() => undefined);
        // The portrait is fetched for the account either way: switching to a Chiphell board
        // later must not find a name with no face (the 用户 button wears that face). Only the
        // board being read drives the corner, so a 4D4Y launch keeps its own account there.
        if (before === "chiphell") user.set(who);
        refreshProfile(who, "chiphell");
        return;
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 1200));
    }
  }

  void restoreChiphellSession();

  // A button inside the account card: icon, label, and an optional unread dot in its corner —
  // the shape 提醒 and 短消息 already had, now shared by the three lists that joined them.
  // A personal list opened from this card: the list's back arrow comes back here (see
  // `cardReturn`), so the card is a level of its own rather than something the list wipes away.
  function openCardList(open?: (site: Site) => void) {
    if (!open) return;
    const site = menuSite();
    // The card is an Overlay anchored to the 用户 button, and a press on one of its rows also
    // reaches that button. Without this stamp `toggleMenu` opened the card straight back up for
    // the *board's* site (4d4y) and cleared `cardReturn`, so the list's back arrow had nowhere to
    // return — or returned to 4d4y's card. Stamp the close exactly as `outsideCloseMenu` does.
    outsideClosedAt = Date.now();
    closeMenu();
    cardReturn.set(site);
    open(site);
  }

  const cardButton = (o: { icon: IconName; label: string; badge?: () => boolean; onPress: () => void }): JSX.Element => (
    <View
      onPress={o.onPress}
      accessibilityLabel={o.label}
      style={{ flex: 1, position: "relative", flexDirection: "row", alignItems: "center",
               justifyContent: "center", gap: 4, paddingVertical: 6, borderRadius: 8,
               borderWidth: 1, borderColor: palette().border }}
    >
      <LineIcon name={o.icon} size={13} />
      <Text style={{ fontSize: 11.5, color: palette().text, numberOfLines: 1 }}>{o.label}</Text>
      {o.badge?.() ? (
        <View style={{ position: "absolute", top: 3, right: 4, width: 6, height: 6,
                       borderRadius: 3, backgroundColor: "#e5484d" }} />
      ) : null}
    </View>
  );

  // The account menu, above the 用户 button: the signed-in user's profile fields, the five personal
  // lists, then Sign Out. Fields the page lacks are left out; until the profile arrives the menu
  // says it is loading.
  const accountMenu = (): JSX.Element => {
    // The card belongs to `menuSite`, which need not be the board's site: the shared `user` and
    // `profile` signals follow the board, and 4d4y only looked right because the two coincided.
    // Read this forum's own identity so a Chiphell card never shows 4d4y's account after a return.
    const identity = identities()[menuSite()];
    const who = identity.name ?? currentUser(menuSite()) ?? "";
    const p = identity.profile ?? (menuSite() === currentSite() ? profile() : null);
    return (
      <View
        style={{
          width: 240,
          padding: 12,
          gap: 6,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surface,
        }}
      >
        <Text style={{ fontSize: 14, fontWeight: 600, color: palette().text }}>{who}</Text>
        {p ? (
          <Each
            of={MENU_ROWS.flatMap(([label, key]) => {
              const value = p[key];
              return value ? [{ label, value }] : [];
            })}
            key={(row: { label: string; value: string }) => row.label}
          >
            {(row) => <MenuRow label={profileLabel(row().label, menuSite())} value={row().value} />}
          </Each>
        ) : (
          <Text style={{ fontSize: 12, color: palette().muted }}>加载中…</Text>
        )}
        {/* 提醒 / 短消息 / 收藏 / 我的主题 / 我的回复: the five personal lists, in the card the
            member already has open. The forum owns them, so a press leaves a request for it and
            closes the card. Two rows: the two the column used to carry, then the three that
            joined them here (they are about the member, not about the boards). */}
        <View style={{ flexDirection: "row", gap: 6, marginTop: 2 }}>
          {cardButton({ icon: "bell", label: "提醒", badge: () => noticesUnread() > 0,
            onPress: () => openCardList(forumActions()?.openNotices) })}
          {cardButton({ icon: "mail", label: "短消息", badge: () => messagesUnread() > 0,
            onPress: () => openCardList(forumActions()?.openMessages) })}
        </View>
        <View style={{ flexDirection: "row", gap: 6 }}>
          {cardButton({ icon: "star", label: "收藏",
            onPress: () => openCardList(forumActions()?.openFavorites) })}
          {cardButton({ icon: "doc", label: "我的主题",
            onPress: () => openCardList(forumActions()?.openMine) })}
          {cardButton({ icon: "bubble", label: "我的回复",
            onPress: () => openCardList(forumActions()?.openReplies) })}
        </View>
        {/* 检查更新 lives in 设置 now, beside 清除缓存: the card is about the account, the panel
            about the app. The rule still parts the card's lists from 退出登录, the one row here
            that cannot be undone by pressing again. */}
        <View style={{ height: 1, backgroundColor: palette().border, marginVertical: 4 }} />
        <MenuAction
          label="退出登录"
          onPress={() => {
            closeMenu();
            confirmOpen.set(true);
          }}
        />
      </View>
    );
  };

  // Android installs nothing by itself, so applying an update is opening the release page, where
  // the browser downloads the APK and the system installs it over this one (same key: the sign-in
  // and the settings stay). The badge's press reaches the same place.
  const applyUpdate = () => {
    const update: AvailableUpdate | null = availableUpdate();
    if (!update) return;
    installUpdate(update)
      .then((result) => {
        if (result !== "opened") notify("update", "无法打开下载页，请稍后再试");
      })
      .catch(() => notify("update", "无法打开下载页，请稍后再试"));
  };

  // The version badge's press: offer the release the check already found, or look now when the
  // dot is off (the reader asked, so this one answers either way).
  const openUpdate = () => {
    if (availableUpdate()) {
      updateOpen.set(true);
      return;
    }
    notify("update", "正在检查新版本…");
    checkForUpdate(true)
      .then((found) => {
        if (found) updateOpen.set(true);
        else notify("update", "已是最新版本");
      })
      .catch(() => notify("update", "检查失败，请稍后再试"));
  };

  // One site's account, opened from its face in the popover. A face with nobody behind it is that
  // site's sign-in entry, exactly as the old per-site avatars were: 4D4Y's own panel, Chiphell's
  // page (its slider captcha cannot be answered by a form POST).
  function beginSignIn(site: Site) {
    setCurrentSite(site);
    if (site === "chiphell") {
      notify("chh-login", "正在打开 Chiphell 登录页…");
      openChiphellLogin((who, secret) => {
        saveCredentials({ name: who, pass: secret });
        user.set(who);
        showProfile(who, "chiphell");
      });
      return;
    }
    dialogOpen.set(true);
  }

  // A face in the popover opens that site's account card. The card's five lists belong to the
  // forum being read, so the board switches with the face: the lists then open the right site's.
  function openSiteAccount(site: Site) {
    // One tap on a face reaches the 用户 button underneath as well as the face (the nsh
    // Overlay passes presses through). Closing the popover here without stamping left
    // `toggleUsers` free to close the card just opened and put the popover back — the
    // "card flashes up and vanishes" report. Stamp BOTH guards before any state change,
    // since either handler may run first.
    const now = Date.now();
    usersClosedAt = now;
    outsideClosedAt = now;
    usersOpen.set(false);
    if (currentSite() !== site) setCurrentSite(site);
    const who = currentUser(site) ?? identities()[site].name;
    if (!who) {
      beginSignIn(site);
      return;
    }
    openMenu(site, who);
  }

  // A stable ref callback: an inline arrow is a new function on every render, which makes the
  // runtime detach and re-attach the node (and the overlays anchored to it blink).
  const setUsersRef = (node: ViewRef | null) => usersNode.set(node);

  // The face the 用户 button wears: the open board's forum (its avatar once known, its logo until
  // then), and no face at all off a board.
  const boardFace = (): string | ImageAsset | null => {
    const site = boardSite();
    if (!site) return null;
    return identities()[site].avatar || (site === "chiphell" ? chiphellLogo : discoveryLogo);
  };
  // A Chiphell face is drawn from the data URL its own page hands over; a local logo is used as is.
  const boardFaceSrc = (): string | ImageAsset | null => {
    const face = boardFace();
    return typeof face === "string" ? imageSource(face) : face;
  };

  // The 用户 button sits at the bottom of the channel column, collecting both forums' faces in one
  // popover. `compact` is the rail width.
  const accountFooter = (compact: boolean): JSX.Element => (
    <View style={{ borderTopWidth: 1, borderColor: palette().border }}>
      <View style={{ padding: compact ? 6 : 10, flexDirection: compact ? "column" : "row", alignItems: "center", gap: 8 }}>
        <View
          ref={setUsersRef}
          onPress={toggleUsers}
          accessibilityLabel="用户"
          tooltip={hint("用户")}
          style={{
            position: "relative", width: 32, height: 32, borderRadius: 16,
            alignItems: "center", justifyContent: "center",
            // A portrait keeps its round frame; without one this is a plain rail icon, like the
            // clock and the gear: no permanently lit disc and no ring, and the glyph inherits the
            // theme's muted line colour instead of the fixed grey the old SVG baked in.
            borderWidth: boardFace() ? 1 : 0,
            borderColor: palette().border,
            backgroundColor: boardFace() ? palette().surface : "transparent",
            flexShrink: 0,
            // A face fills the circle and is clipped into it; the glyph must not be clipped by
            // the round corner, so only a picture turns the clipping on.
            overflow: boardFace() ? "hidden" : "visible",
          }}
        >
          {boardFace() ? (
            <Image src={boardFaceSrc()!} style={{ width: 32, height: 32, borderRadius: 16 }} />
          ) : (
            <UsersIcon size={21} />
          )}
          {noticesUnread() + messagesUnread() > 0 ? (
            <View
              accessibilityLabel="有未读提醒或短消息"
              style={{ position: "absolute", top: 0, right: 0, width: 8, height: 8, borderRadius: 4,
                       backgroundColor: "#e5484d", borderWidth: 1, borderColor: palette().surface }}
            />
          ) : null}
        </View>
        {compact ? null : user() ? (
          <View onPress={toggleMenu} accessibilityLabel="账户菜单" style={{ flex: 1 }}>
            <Text style={{ fontSize: 13, color: palette().text, numberOfLines: 1 }}>{user()!}</Text>
          </View>
        ) : (
          <View onPress={() => beginSignIn(currentSite())} accessibilityLabel="登录" style={{ flex: 1 }}>
            <Text style={{ fontSize: 13, color: palette().text }}>登录</Text>
          </View>
        )}
        {availableUpdate() ? (
          <IconButton
            icon={<DownloadIcon size={18} />}
            title={updateLabel(availableUpdate()!)}
            onPress={applyUpdate}
          />
        ) : null}
        <IconButton
          icon={<GearIcon size={17} />}
          title="显示设置"
          onPress={() => settingsOpen.set(true)}
        />
        <IconButton icon={<ThemeIcon size={16} mode={appearanceMode} />} title={`Theme: ${appearanceName(appearanceMode())}`} onPress={cycleAppearance} />
      </View>
      {/* The two faces, one tap apart. Drawn as an overlay so it rises above the whole window
          instead of being clipped by the column it is anchored in. */}
      {usersOpen() && usersNode() ? (
        <Overlay anchor={usersNode()!} placement="top" align="start" offset={8} onPressOutside={outsideCloseUsers}>
          {siteFaces()}
        </Overlay>
      ) : null}
      {menuOpen() ? (
        usersNode() ? (
          <Overlay anchor={usersNode()!} placement="top" align="start" offset={8} onPressOutside={outsideCloseMenu}>
            {accountMenu()}
          </Overlay>
        ) : (
          // The button the card hangs from is not mounted at this instant (the column is being
          // swapped by a pane step). The card is the level the reader asked to come back to, so
          // it must not vanish with it: drawn centred over everything until the anchor is back.
          <View
            onPress={outsideCloseMenu}
            style={{
              position: "absolute", left: 0, top: 0, right: 0, bottom: 0, zIndex: 45,
              alignItems: "center", justifyContent: "center",
              backgroundColor: "rgba(0, 0, 0, 0.25)",
            }}
          >
            <View onPress={() => undefined}>{accountMenu()}</View>
          </View>
        )
      ) : null}
    </View>
  );

  // The popover: 4D4Y's face and Chiphell's, round, with the account's name under each (or the
  // forum's own short name while nobody is signed in there). The ring marks the forum being read.
  const siteFaces = (): JSX.Element => (
    <View
      style={{
        flexDirection: "row", gap: 14, padding: 12, borderRadius: 14,
        borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface,
      }}
    >
      {SITE_ORDER.map((site) => {
        const identity = identities()[site];
        const logo = site === "chiphell" ? chiphellLogo : discoveryLogo;
        // The ring follows the forum whose board is open: that is the one the reader is reading,
        // while the app's current site can be left on the other one by a background load.
        const active = (boardSite() ?? currentSite()) === site;
        return (
          <View
            onPress={() => openSiteAccount(site)}
            accessibilityLabel={identity.name ? `${SITES[site].name} 账号` : site === "4d4y" ? "登录" : "登录 Chiphell"}
            style={{ alignItems: "center", gap: 4 }}
          >
            <View
              style={{
                width: 42, height: 42, borderRadius: 21, overflow: "hidden",
                borderWidth: active ? 2 : 1,
                borderColor: active ? palette().link : palette().border,
              }}
            >
              {/* The forum's own icon, not the member's face: this popover chooses a forum. The
                  account's portrait belongs to the 用户 button while its board is open. Signed out
                  the logo greys out so the two forums' states read at a glance; 4d4y's own artwork
                  is a rounded square with clear margins, so cover crops it into the same full
                  circle Chiphell's already fills. */}
              <Image src={logo} style={{
                width: 42, height: 42, borderRadius: 21,
                objectFit: site === "4d4y" ? "cover" : "contain",
                filter: identity.name ? undefined : "grayscale(1) opacity(0.5)",
              }} />
            </View>
            <Text style={{ fontSize: 10, maxWidth: 52, numberOfLines: 1, color: active ? palette().text : palette().muted }}>
              {identity.name ?? (site === "chiphell" ? "CHH" : "4D4Y")}
            </Text>
          </View>
        );
      })}
    </View>
  );

  // The forum's login page names the security questions it accepts; its list replaces the
  // client's default one when it loads. A failure keeps the default list.
  effect(() => {
    if (!dialogOpen()) return;
    untracked(() => {
      // The panel signs into 4d4y only: Chiphell has a page of its own.
      signInSite.set("4d4y");
      void loadLoginQuestions().then((list) => {
        if (list.length > 0) questions.set(list);
      }).catch(() => undefined);
    });
  });

  // The sign-in dialog: a panel over the forum, with Cancel and Sign in.
  const signInDialog: JSX.Element = (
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
        style={{
          width: Math.min(320, windowSize().width - 40),
          padding: 16,
          gap: 10,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surface,
        }}
      >
        <Text style={{ fontSize: 15, fontWeight: 600, color: palette().text }}>账户</Text>
        <>
        <Input
          placeholder="用户名"
          value={name()}
          onChange={({ value: text }: { value: string }) => name.set(text)}
          style={{ height: 36, paddingHorizontal: 10, fontSize: 14, color: palette().text, placeholderColor: palette().muted, caretColor: palette().link, borderRadius: 8, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().bg }}
        />
        <Input
          placeholder="密码"
          masked={true}
          value={pass()}
          onChange={({ value: text }: { value: string }) => pass.set(text)}
          // Return in the password field signs in, like the default button in the Swift sheet.
          onSubmit={() => {
            if (!busy() && name().length > 0 && pass().length > 0) void signIn();
          }}
          style={{ height: 36, paddingHorizontal: 10, fontSize: 14, color: palette().text, placeholderColor: palette().muted, caretColor: palette().link, borderRadius: 8, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().bg }}
        />
        {/* A member who set a security question answers it here; id 0 posts none. */}
        <View
          onPress={() => questionsOpen.set(!questionsOpen())}
          accessibilityLabel="安全提问"
          style={{
            height: 30, paddingHorizontal: 8, borderRadius: 6, borderWidth: 1,
            borderColor: palette().border, backgroundColor: palette().bg,
            flexDirection: "row", alignItems: "center", gap: 6,
          }}
        >
          <Text style={{ fontSize: 13, color: questionId() === 0 ? palette().muted : palette().text, flex: 1, numberOfLines: 1 }}>
            {questions().find((q) => q.id === questionId())?.text ?? "安全提问（未设置请忽略）"}
          </Text>
          <Text style={{ fontSize: 11, color: palette().muted }}>▾</Text>
        </View>
        {questionsOpen() ? (
          <Scroll style={{ maxHeight: 168 }} contentStyle={{ gap: 1 }}>
            <View style={{ borderRadius: 6, borderWidth: 1, borderColor: palette().border, overflow: "hidden" }}>
              {questions().map((q) => (
                <View
                  onPress={() => {
                    questionId.set(q.id);
                    if (q.id === 0) answer.set("");
                    questionsOpen.set(false);
                  }}
                  style={{ paddingVertical: 7, paddingHorizontal: 8, backgroundColor: q.id === questionId() ? palette().selected : palette().bg }}
                >
                  <Text style={{ fontSize: 12.5, color: palette().text }}>{q.text}</Text>
                </View>
              ))}
            </View>
          </Scroll>
        ) : null}
        {questionId() > 0 ? (
          <Input
            placeholder="安全提问的答案"
            value={answer()}
            onChange={({ value: text }: { value: string }) => answer.set(text)}
            style={{ height: 36, paddingHorizontal: 10, fontSize: 14, color: palette().text, placeholderColor: palette().muted, caretColor: palette().link, borderRadius: 8, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().bg }}
          />
        ) : null}

        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
          <Button label="取消" secondary={true} onPress={() => dialogOpen.set(false)} />
          <Button
            label={busy() ? "正在登录…" : "登录"}
            disabled={busy() || name().length === 0 || pass().length === 0}
            onPress={signIn}
          />
        </View>
        </>
      </View>
    </View>
  );

  // The sign-out confirmation: a panel over the forum, with Cancel and Sign Out.
  const signOutDialog: JSX.Element = (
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
        style={{
          width: 280,
          padding: 16,
          gap: 10,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surface,
        }}
      >
        <Text style={{ fontSize: 15, fontWeight: 600, color: palette().text }}>退出登录？</Text>
        <Text style={{ fontSize: 13, color: palette().text }}>{`退出登录 ${user() ?? "此账户"}？`}</Text>
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
          <Button label="取消" secondary={true} onPress={() => confirmOpen.set(false)} />
          <Button
            label={busy() ? "正在退出…" : "退出登录"}
            disabled={busy()}
            onPress={() => {
              confirmOpen.set(false);
              signOut();
            }}
          />
        </View>
      </View>
    </View>
  );

  // The release offer: the version the check found, what it says, and the two answers. 「忽略」
  // keeps the version out of the badge until the next one; 「是」 opens the release page.
  // A function, not an element: the app's body runs once, so an element built here would hold
  // whatever the signal said at start-up. Called where the dialog is mounted.
  const updateDialog = (): JSX.Element | null => {
    const update = availableUpdate();
    if (!update) return null;
    return (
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
          style={{
            width: Math.min(320, windowSize().width - 40),
            padding: 16,
            gap: 10,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
          }}
        >
          <Text style={{ fontSize: 15, fontWeight: 600, color: palette().text }}>
            {`发现新版本 V${update.version}`}
          </Text>
          {update.notes ? (
            <Text style={{ fontSize: 13, color: palette().text }}>{update.notes}</Text>
          ) : null}
          <Text style={{ fontSize: 12, color: palette().muted }}>点「是」打开下载页，覆盖安装后登录状态不变。</Text>
          <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
            <Button
              label="忽略"
              secondary={true}
              onPress={() => {
                updateOpen.set(false);
                void skipUpdate();
              }}
            />
            <Button
              label="是"
              onPress={() => {
                updateOpen.set(false);
                applyUpdate();
              }}
            />
          </View>
        </View>
      </View>
    );
  };

  // The whole interface used to be one `selectable` view so every text could be copied.
  // On Android that makes NSH wrap the entire window in a `SelectableView` selection layer
  // (it captures ACTION_DOWN to start a long-press text-selection gesture). That layer sits
  // above every child and swallows the single-tap (onPress) dispatch, so buttons and thread
  // rows stop responding and taps feel "off" (only the control's non-text area still fires).
  // Selection is therefore scoped off the root; if copy is wanted later, mark the specific
  // read-only text blocks `selectable` instead of the whole window.
  // Keep the content above the keyboard. The decision lives in keyboard.ts so the root's inset and
  // the reply box's own height cap read the same state — a single source of truth for both, in
  // portrait on a phone and in the tablet's split view alike.

  // The keyboard lifts the reply box by padding the root. Without an announced animation the
  // inset arrives as one step, so the bar teleports while the keyboard itself glides — and a
  // focused field yanked around mid-show can make Android retry the IME, which reads as "the
  // keyboard takes forever". Announcing a layout animation first turns the lift into a glide.
  // One APK, two device paths: on a phone the system's adjustResize moves the whole window,
  // `keyboardInset()` stays 0 and there is nothing to animate; on a tablet a reported IME
  // height can still change the inset, which keeps the verified 220 ms ease-in-out glide.
  let lastInset: number | null = null;
  effect(() => {
    const inset = keyboardInset();
    untracked(() => {
      // A phone device leaves the lift to the system's own adjustment (as the mobile app
      // does): its inset stays 0, so there is nothing to animate. The pad keeps the glide
      // that was verified in both orientations.
      if (lastInset !== null && inset !== lastInset && !reduceMotion() && !isPhoneDevice()) {
        LayoutAnimation.configureNext({ duration: 220, update: { type: "easeInEaseOut" } });
      }
      lastInset = inset;
    });
  });


  // The site's own pages take the whole screen: a native web view inside a stack of app layers is
  // where the blank pages came from, so this is a route of its own rather than an overlay.

  return (
    <View
      style={{
        flex: 1,
        paddingTop: "env(safe-area-inset-top)",
        paddingRight: "env(safe-area-inset-right)",
        paddingBottom: "env(safe-area-inset-bottom)",
        paddingLeft: "env(safe-area-inset-left)",
        alignItems: "stretch",
        justifyContent: "flex-start",
        backgroundColor: palette().bg,
      }}
    >
      <View style={{ flex: 1, alignSelf: "stretch", paddingBottom: keyboardInset() }}>
        {ready() ? (
          <Forum
          user={user}
          signedInForSite={(site) => !!identities()[site].name}
          footer={(compact) => accountFooter(compact)}
          onSignInNeeded={(site) => {
            // Chiphell has its own sign-in page; 4d4y keeps the account panel it always had.
            if ((site ?? currentSite()) === "chiphell") {
              setCurrentSite("chiphell");
              notify("chh-login", "正在打开 Chiphell 登录页…");
              openChiphellLogin((who, secret) => {
                saveCredentials({ name: who, pass: secret });
                user.set(who);
                showProfile(who);
              });
              return;
            }
            if (site) setCurrentSite(site);
            dialogOpen.set(true);
          }}
          onActions={(api) => forumActions.set(api)}
          onBoardSite={(site) => boardSite.set(site)}
          onReturnToCard={(site) => openMenu(site ?? menuSite())}
          noticesUnread={noticesUnread}
          messagesUnread={messagesUnread}
        />
        ) : (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontSize: 14, color: palette().muted }}>正在恢复登录状态…</Text>
          </View>
        )}
      </View>
      {dialogOpen() ? signInDialog : null}
      {confirmOpen() ? signOutDialog : null}
      {updateOpen() ? updateDialog() : null}
      {debugEnabled && cookieImportOpen() ? <CookieImportDialog /> : null}
      {aboutOpen() ? <AboutDialog /> : null}
      {/* Mounted only while a picture is shown: the read has to happen in this
          reactive child position, not inside the viewer's own body, or the
          overlay never appears when `openImageViewer` sets it later. */}
      {settingsOpen() ? (
        <SettingsSheet
          onClose={() => settingsOpen.set(false)}
          version={APP_VERSION_LABEL}
          hasUpdate={() => availableUpdate() !== null}
          onCheckUpdate={() => {
            settingsOpen.set(false);
            openUpdate();
          }}
        />
      ) : null}
      {viewerOpen() ? <ImageViewer /> : null}
      {/* Chiphell signs in on a page of its own, drawn as a layer over everything: that is the
          shape this stack actually shows, while returning another whole tree from the root does not
          take effect. The board that asked for it opens once the account is in. */}
      {chhLoginOpen() && webLoginOpen() === null ? (
        <View
          style={{
            position: "absolute", left: 0, top: 0, right: 0, bottom: 0,
            // Explicit pixels: on Android an absolute layer sized only by
            // left/top/right/bottom gives its flex:1 child no height, and the
            // whole sign-in page renders blank.
            width: windowSize().width, height: windowSize().height,
            paddingTop: "env(safe-area-inset-top)",
            paddingBottom: "env(safe-area-inset-bottom)",
            backgroundColor: palette().bg,
          }}
        >
          <ChiphellLoginPage />
        </View>
      ) : null}
      {/* ONE WebView for the whole app, mounted once at startup: the invisible bridge when idle,
          the visible sign-in page while the sheet is open. A second WebView created on tap never
          navigates on the field runtime (stuck on about:blank), so the sheet navigates this one
          in place instead. It must mount before the sheet chrome so the header draws on top. */}
      <WebBridgeHost />
      {/* The sheet is only chrome above the shared WebView: header, status, controls. The full-
          screen container takes no touches itself (`box-none`) so the login form under it stays
          usable; only the header bar and buttons accept input. */}
      {webLoginOpen() ? (
        <View
          style={{
            position: "absolute", left: 0, top: 0, right: 0, bottom: 0,
            width: windowSize().width, height: windowSize().height,
            pointerEvents: "box-none",
          }}
        >
          <WebLogin />
        </View>
      ) : null}
      {/* After the viewer, so a message about saving a picture shows over it. */}
      <Toaster />

    </View>
  );
}

hideSystemTitleBar();
mount(App);
startUpdateCheck();
