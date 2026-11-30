import { Scroll, signal, Text, View, windowSize } from "nsh";
import { builtinChannels } from "../discuz/channels";
import { SITES, fidOfChannel, siteOfChannel, type Site } from "../discuz/site";
import type { Channel } from "../discuz/parse";
import { palette } from "./appearance";
import { channelIcon } from "./channelIcon";
import { LineIcon } from "./lineIcons";

/**
 * A card, shown from the manage button beside a forum's heading, that lets the reader choose
 * which of that forum's boards the column shows. Every board is listed whether picked or not, so
 * the card is also the way to add one back. Nothing is fetched here: names come from the column's
 * already-loaded list and the built-in home-page board set; the list scrolls so a forum with many
 * boards is not cut off on a short screen.
 */
export function ChannelPickerSheet(props: {
  site: Site;
  channels: Channel[] | null;
  picked: string[];
  onSave: (ids: string[]) => void;
  onClose: () => void;
}) {
  // Every board of the forum is offered, not only the ones a cached list happens to carry:
  // the built-in list is the full home-page board set, and a served page can only add to it.
  // A stale cache of two boards used to leave the picker with two choices.
  const loaded = (props.channels ?? []).filter((c) => siteOfChannel(c.id) === props.site);
  const known = new Set(loaded.map((c) => c.id));
  const boards = [
    ...loaded,
    ...builtinChannels(props.site).filter((c) => !known.has(c.id) && !loaded.some((l) => fidOfChannel(l.id) === fidOfChannel(c.id))),
  ];
  // Work on a copy: a press on 取消 must leave the column exactly as it was.
  const chosen = signal<string[]>([...props.picked]);
  const toggle = (id: string) => {
    const cur = chosen();
    chosen.set(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  };

  return (
    <View
      onPress={props.onClose}
      style={{
        position: "absolute", left: 0, top: 0, right: 0, bottom: 0,
        alignItems: "center", justifyContent: "center",
        backgroundColor: "rgba(0, 0, 0, 0.32)", zIndex: 46,
      }}
    >
      <View
        onPress={() => undefined}
        style={{
          width: Math.min(340, windowSize().width - 28),
          maxHeight: windowSize().height - 120,
          padding: 16, borderRadius: 14, borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surface,
        }}
      >
        <Text style={{ fontSize: 15, fontWeight: 600, color: palette().text }}>
          {SITES[props.site].name} · 板块管理
        </Text>
        <Text style={{ fontSize: 11.5, color: palette().muted }}>
          勾选要在板块栏显示的板块
        </Text>
        <Scroll style={{ maxHeight: windowSize().height - 250 }}>
          <View style={{ height: 1, backgroundColor: palette().border }} />
          {boards.map((board) => {
            const on = chosen().includes(board.id);
            const icon = channelIcon(board.title);
            return (
              <View
                onPress={() => toggle(board.id)}
                accessibilityLabel={`${board.title}${on ? "，已选择" : "，未选择"}`}
                style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 }}
              >
                <View style={{
                  width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center",
                  borderWidth: 1, borderColor: on ? palette().link : palette().border,
                  backgroundColor: on ? palette().link : "transparent",
                }}>
                  {on ? <Text style={{ fontSize: 12, color: "#ffffff", lineHeight: 16 }}>✓</Text> : null}
                </View>
                <View style={{ width: 20, height: 20, alignItems: "center", justifyContent: "center" }}><LineIcon name={icon} size={16} /></View>
                <Text style={{ flex: 1, fontSize: 13, color: palette().text }}>{board.title}</Text>
              </View>
            );
          })}
          <View style={{ height: 1, backgroundColor: palette().border }} />
        </Scroll>
        <View style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end", paddingTop: 10 }}>
          <View
            onPress={props.onClose}
            accessibilityLabel="取消板块选择"
            style={{ paddingVertical: 7, paddingHorizontal: 14, borderRadius: 8, borderWidth: 1, borderColor: palette().border }}
          >
            <Text style={{ fontSize: 13, color: palette().text }}>取消</Text>
          </View>
          <View
            onPress={() => props.onSave(chosen())}
            accessibilityLabel="保存板块选择"
            style={{ paddingVertical: 7, paddingHorizontal: 16, borderRadius: 8, backgroundColor: palette().link }}
          >
            <Text style={{ fontSize: 13, color: "#ffffff" }}>确定</Text>
          </View>
        </View>
      </View>
    </View>
  );
}
