import { mount, View, WebView } from "nsh";

/** What the web views' own `onLayout` reported, keyed by which case it is. */
export const seen: { unsized: { w: number; h: number } | null; sized: { w: number; h: number } | null } = {
  unsized: null,
  sized: null,
};

function Probe() {
  return (
    <View style={{ flexDirection: "column", width: 360, height: 700 }}>
      <View style={{ width: 360, height: 300 }}>
        <WebView
          src="about:blank"
          onLayout={(e: { bounds: { size: { width: number; height: number } } }) => {
            seen.unsized = { w: e.bounds.size.width, h: e.bounds.size.height };
          }}
        />
      </View>
      <View style={{ width: 360, height: 300 }}>
        <WebView
          src="about:blank"
          style={{ width: 360, height: 300 }}
          onLayout={(e: { bounds: { size: { width: number; height: number } } }) => {
            seen.sized = { w: e.bounds.size.width, h: e.bounds.size.height };
          }}
        />
      </View>
    </View>
  );
}

mount(Probe);
