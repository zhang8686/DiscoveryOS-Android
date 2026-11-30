import { createAnimatedValue, createMotion, effect, List, signal, Storage, Text, untracked, View, windowSize } from "nsh";
import { settleBack, settleExit, slideIn } from "./pageSlide";
import { TextView } from "nsh/base";
import { groupMessageId, loadPmConversation, sendPm } from "../discuz/forum";
import { absoluteAvatar, absolutize, fixImages, linkifyBareUrls, threadIdFromLink, trimLeadingBlanks, type PmMessage, type Post } from "../discuz/parse";
import { siteBase, type Site } from "../discuz/site";
import { palette } from "./appearance";
import { notify } from "./toast";
import { openLink } from "./links";
import { ReplyBox } from "./ReplyBox";
import { ReplyCard } from "./ReplyCard";
import { LineIcon } from "./lineIcons";
import { hint } from "./Hint";

const draftKey = (uid: string) => `pm-draft:${uid}`;

// `onOpenThread` takes a press on a link to a 4d4y thread, which the thread column then shows.
// `onSwipeBack` returns to the list on a right swipe, as a thread does.
export function Conversation(props: {
  peer: () => Post;
  /** The forum the conversation belongs to: its message page, its base for relative links. */
  site: Site;
  onOpenThread?: (tid: string) => void;
  onSwipeBack?: () => void;
  /** Portrait: opens the boards and message list, which stay out of the body's way there. */
  onOpenSidebars?: () => void;
}) {
  const messages = signal<PmMessage[] | null>(null);
  const draft = signal("");
  const sending = signal(false);
  // Chiphell files group messages (`gpm:N`) in the same list, but a group has no single person to
  // write back to: those open read-only.
  const group = () => groupMessageId(props.peer().id) !== undefined;
  // Each load gets a number; a reply to an earlier load is dropped when a newer one started.
  let latest = 0;

  // The conversation enters like any other detail page (M3 forward: short slide + fade) and the
  // body follows the back-swipe finger; on release it either carries out the same way or springs
  // back. Navigation (which peer/thread the forum shows) is unchanged — only the motion is shared.
  const entrance = createMotion();
  effect(() => { void slideIn(entrance); });
  const backPan = createAnimatedValue(0);
  let leaving = false;
  async function leave(direction: number) {
    if (leaving) return;
    leaving = true;
    try {
      await settleExit(backPan, entrance.opacity, windowSize().width, direction);
    } finally {
      // Same as the thread page: in portrait the conversation stays mounted under the list pane
      // and the next correspondent reuses this instance, so the flag must re-arm after the exit.
      leaving = false;
    }
    props.onSwipeBack?.();
  }
  const onSwipeEnd = (e: any) => {
    const dx = e?.translation?.x ?? 0;
    const vx = e?.velocity?.x ?? 0;
    // The same default-level gesture as a thread's body: a short drag or a light flick goes back.
    if (!e?.cancelled && (dx > 60 || vx > 700)) void leave(1);
    else if (!e?.cancelled && (dx < -60 || vx < -700)) void leave(-1);
    else void settleBack(backPan);
  };

  function load(uid: string) {
    const token = ++latest;
    messages.set(null);
    loadPmConversation(uid, props.site)
      .then((list) => {
        if (token === latest) messages.set(list);
      })
      .catch(() => {
        if (token === latest) notify("pm-load", "私信加载失败，点此重试。", () => load(uid));
      });
    // The draft saved for this correspondent comes back with the conversation.
    Storage.getItem(draftKey(uid))
      .then((text) => {
        if (token === latest) draft.set(text ?? "");
      })
      .catch(() => undefined);
  }

  async function setDraft(text: string) {
    draft.set(text);
    // A draft that cannot be saved (storage full) is a convenience lost, not a failed action.
    await Storage.setItem(draftKey(props.peer().id), text).catch(() => undefined);
  }

  async function send() {
    const uid = props.peer().id;
    const list = messages() ?? [];
    const lastDay = list.length > 0 ? list[list.length - 1].at.split(" ")[0] : "";
    sending.set(true);
    try {
      const fresh = await sendPm(uid, lastDay, draft(), props.site);
      if (uid === props.peer().id) messages.set(fresh);
      await setDraft("");
    } catch (e) {
      notify("pm-send", `私信发送失败。 ${e instanceof Error ? e.message : ""}`.trim());
    } finally {
      sending.set(false);
    }
  }

  // Opening another correspondent loads its messages; the list is replaced, not merged.
  effect(() => {
    const uid = props.peer().id;
    untracked(() => load(uid));
  });

  return (
    <View
      pan={props.onSwipeBack ? { x: backPan } : undefined}
      panActivation={props.onSwipeBack ? { activeOffsetX: 18, failOffsetY: 10 } : undefined}
      onPanEnd={props.onSwipeBack ? onSwipeEnd : undefined}
      style={{
        flex: 1,
        opacity: entrance.opacity,
        // Entrance slide + live back-swipe on one translateX channel, so the page tracks the finger.
        transform: [{ translateX: entrance.translateX.add(backPan) }, ...entrance.transform.slice(1)],
      }}
    >
      <View style={{ padding: 12, flexDirection: "row", alignItems: "center", justifyContent: "center" }}>
        {/* Portrait: the two list columns are hidden, so this opens them as an overlay. */}
        {props.onOpenSidebars ? (
          <View
            onPress={props.onOpenSidebars}
            accessibilityLabel="版块与私信列表"
            tooltip={hint("版块与私信列表")}
            style={{ position: "absolute", left: 12, top: 8, width: 30, height: 30, alignItems: "center", justifyContent: "center", borderRadius: 6 }}
          >
            <LineIcon name="grip" size={17} />
          </View>
        ) : null}
        <Text style={{ fontSize: 22, fontWeight: 600, color: palette().text }}>
          {group() ? props.peer().title : `和 ${props.peer().title} 的对话`}
        </Text>
      </View>
      {messages() === null ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: 13, color: palette().muted }}>加载中…</Text>
        </View>
      ) : null}
      {messages() !== null && messages()!.length === 0 ? (
        <Text style={{ fontSize: 13, color: palette().muted, textAlign: "center", padding: 16 }}>暂无私信。</Text>
      ) : null}
      {messages() !== null && messages()!.length > 0 ? (
        <List
          style={{ flex: 1 }}
          contentStyle={{ padding: 12, gap: 12 }}
          each={messages()!}
          estimatedItemSize={180}
        >
          {(item) => (
            <ReplyCard
              avatar={item().avatar ? absoluteAvatar(item().avatar!, siteBase(props.site)) : undefined}
              name={item().author}
              meta={item().at}
              body={
                <TextView
                  html={absolutize(linkifyBareUrls(trimLeadingBlanks(fixImages(item().body, 0, props.site))), siteBase(props.site))}
                  onLinkPress={(e) => {
                    const tid = threadIdFromLink(e.url);
                    if (tid && props.onOpenThread) props.onOpenThread(tid);
                    else void openLink(e.url);
                  }}
                />
              }
            />
          )}
        </List>
      ) : null}
      {/* A group message has no single correspondent to write back to, so it is read-only. */}
      {group() ? null : (
        <ReplyBox draft={() => draft()} onDraft={(text) => setDraft(text)} sending={() => sending()} onSend={send} />
      )}
    </View>
  );
}
