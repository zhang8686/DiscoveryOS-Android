import { Text, View, type JSX } from "nsh";
import { palette } from "./appearance";
import { PixelDino } from "./PixelArt";

export function Placeholder(props: { title: string; detail?: string; above?: JSX.Element }) {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 6, padding: 24 }}>
      {/* Drawn above the mark: a way in that does not need a trip to the account menu. */}
      {props.above ?? null}
      <PixelDino size={72} />
      <Text style={{ fontSize: 14, color: palette().text, textAlign: "center" }}>{props.title}</Text>
      {props.detail ? <Text style={{ fontSize: 13, color: palette().muted, textAlign: "center" }}>{props.detail}</Text> : null}
    </View>
  );
}
