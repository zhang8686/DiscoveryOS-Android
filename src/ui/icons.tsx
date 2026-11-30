import { Canvas, cleanup, createMotion, effect, Image, signal, View } from "nsh";
import { palette } from "./appearance";
import refreshSvg from "./refresh.svg";
import sidebarSvg from "./sidebar.svg";
import searchSvg from "./search.svg";
import pencilSvg from "./pencil.svg";
import themeSystemSvg from "./theme-system.svg";
import themeLightSvg from "./theme-light.svg";
import themeDarkSvg from "./theme-dark.svg";
import themeWarmSvg from "./theme-warm.svg";
import downloadSvg from "./download.svg";
import chromeSvg from "./chrome.svg";
import linkSvg from "./link.svg";
import type { AppearanceMode } from "./appearance";

/** The open-in-browser icon, in `chrome.svg`: the Chrome logo (Simple Icons, CC0), in the muted theme color. */
export function BrowserIcon(props: { size: number }) {
  return <Image src={chromeSvg} style={{ width: props.size, height: props.size }} />;
}

/** The copy-link icon, in `link.svg`: the same thin line as the refresh arrow. */
export function LinkIcon(props: { size: number }) {
  return <Image src={linkSvg} style={{ width: props.size, height: props.size }} />;
}

/** The update button's icon, in `download.svg`: a blue disc with a white down arrow. */
export function DownloadIcon(props: { size: number }) {
  return <Image src={downloadSvg} style={{ width: props.size, height: props.size }} />;
}

/** The search icon, in `search.svg`: the same thin line as the refresh arrow. */
export function SearchIcon(props: { size: number }) {
  return <Image src={searchSvg} style={{ width: props.size, height: props.size }} />;
}

/** The theme's current setting: a half circle (system), a sun (light) or a moon (dark). */
export function ThemeIcon(props: { size: number; mode: () => AppearanceMode }) {
  return (
    <>
      {props.mode() === "system" ? <Image src={themeSystemSvg} style={{ width: props.size, height: props.size }} /> : null}
      {props.mode() === "light" ? <Image src={themeLightSvg} style={{ width: props.size, height: props.size }} /> : null}
      {props.mode() === "dark" ? <Image src={themeDarkSvg} style={{ width: props.size, height: props.size }} /> : null}
      {props.mode() === "warm" ? <Image src={themeWarmSvg} style={{ width: props.size, height: props.size }} /> : null}
    </>
  );
}

/** The new-thread pencil, in `pencil.svg`: the same thin line as the refresh arrow. */
export function PencilIcon(props: { size: number }) {
  return <Image src={pencilSvg} style={{ width: props.size, height: props.size }} />;
}

/** The sidebar toggle: a panel with its left column, in `sidebar.svg`. */
export function SidebarIcon(props: { size: number }) {
  return <Image src={sidebarSvg} style={{ width: props.size, height: props.size }} />;
}

/**
 * The 用户 button's face while no board is open: a head and shoulders with three short rules.
 * It is drawn like the rail's other line icons — in `palette().muted`, never a fixed grey — so a
 * theme change recolours it with the clock and the gear. The old `user.svg` baked `#6b6b70` into
 * the picture, which is why this one icon stayed grey in every theme.
 */
export function UsersIcon(props: { size: number }) {
  return (
    <Canvas
      style={{ width: props.size, height: props.size }}
      draw={(cx) => {
        // The source artwork is a 24-unit square; scale every coordinate from it, not from the
        // canvas's device-pixel size, or the glyph would be drawn several times too large.
        const s = props.size / 24;
        cx.strokeStyle = palette().muted;
        cx.lineWidth = 1.8 * s;
        cx.lineCap = "round";
        cx.lineJoin = "round";
        cx.beginPath();
        cx.arc(8 * s, 7.5 * s, 3.6 * s, 0, Math.PI * 2);
        cx.stroke();
        cx.beginPath();
        cx.moveTo(1.8 * s, 20.4 * s);
        cx.quadraticCurveTo(1.8 * s, 14.8 * s, 8 * s, 14.8 * s);
        cx.quadraticCurveTo(14.2 * s, 14.8 * s, 14.2 * s, 20.4 * s);
        cx.stroke();
        for (const [from, to, y] of [[16.6, 22.2, 7.2], [16.6, 22.2, 11.6], [16.6, 20.4, 16]]) {
          cx.beginPath();
          cx.moveTo(from * s, y * s);
          cx.lineTo(to * s, y * s);
          cx.stroke();
        }
      }}
    />
  );
}

const LINE = 1.25;

/** A five-pointed star; `filled` paints it solid, otherwise it is an outline. */
export function StarIcon(props: { size: number; filled?: boolean }) {
  return (
    <Canvas
      style={{ width: props.size, height: props.size }}
      draw={(cx, size) => {
        const s = size.width;
        const mid = s / 2;
        const outer = s * 0.48;
        const inner = s * 0.2;
        cx.beginPath();
        for (let i = 0; i < 10; i++) {
          const r = i % 2 === 0 ? outer : inner;
          const angle = -Math.PI / 2 + (i * Math.PI) / 5;
          const x = mid + r * Math.cos(angle);
          const y = mid + r * Math.sin(angle);
          if (i === 0) cx.moveTo(x, y);
          else cx.lineTo(x, y);
        }
        cx.closePath();
        const color = palette().muted;
        if (props.filled) {
          cx.fillStyle = color;
          cx.fill();
        } else {
          cx.strokeStyle = color;
          cx.lineWidth = LINE;
          cx.lineJoin = "round";
          cx.stroke();
        }
      }}
    />
  );
}

/** A clockwise refresh arrow, drawn in `refresh.svg`; dimmed when `enabled` is false.
 * `spinning` turns it round and round while work is under way. When `spinning` ends, the
 * arrow finishes the turn it is in, then stops. Components run once, so the switch happens
 * inside JSX, not by an early return. */
export function RefreshIcon(props: { size: number; enabled?: boolean; spinning?: boolean }) {
  const turning = signal(!!props.spinning);
  effect(() => {
    if (props.spinning) turning.set(true);
  });
  return (
    <>
      {turning() ? (
        <SpinningRefresh size={props.size} spinning={() => !!props.spinning} onIdle={() => turning.set(false)} />
      ) : (
        <Image
          src={refreshSvg}
          style={{ width: props.size, height: props.size, opacity: props.enabled === false ? 0.4 : 1 }}
        />
      )}
    </>
  );
}

function SpinningRefresh(props: { size: number; spinning: () => boolean; onIdle: () => void }) {
  const motion = createMotion();
  let disposed = false;
  cleanup(() => {
    disposed = true;
    motion.stop();
  });
  (async () => {
    do {
      await motion.play("spin", { duration: 900, iterations: 1, easing: "linear" });
    } while (!disposed && props.spinning());
    if (!disposed) props.onIdle();
  })().catch(() => {
    if (!disposed) props.onIdle();
  });
  return (
    <View style={{ width: props.size, height: props.size, ...motion.style }}>
      <Image src={refreshSvg} style={{ width: props.size, height: props.size }} />
    </View>
  );
}

/** A speech bubble with a tail at its lower left, as an outline. */
/** A bin, drawn in the same thin line as the bubble: its lid with a handle, and its body. */
export function TrashIcon(props: { size: number }) {
  return (
    <Canvas
      style={{ width: props.size, height: props.size }}
      draw={(cx, size) => {
        const s = size.width;
        cx.beginPath();
        cx.moveTo(s * 0.16, s * 0.28);
        cx.lineTo(s * 0.84, s * 0.28);
        cx.moveTo(s * 0.4, s * 0.28);
        cx.lineTo(s * 0.4, s * 0.14);
        cx.lineTo(s * 0.6, s * 0.14);
        cx.lineTo(s * 0.6, s * 0.28);
        cx.moveTo(s * 0.26, s * 0.28);
        cx.lineTo(s * 0.3, s * 0.86);
        cx.lineTo(s * 0.7, s * 0.86);
        cx.lineTo(s * 0.74, s * 0.28);
        cx.strokeStyle = palette().muted;
        cx.lineWidth = LINE;
        cx.lineJoin = "round";
        cx.stroke();
      }}
    />
  );
}

export function BubbleIcon(props: { size: number }) {
  return (
    <Canvas
      style={{ width: props.size, height: props.size }}
      draw={(cx, size) => {
        const s = size.width;
        const left = s * 0.12;
        const right = s * 0.88;
        const top = s * 0.14;
        const bottom = s * 0.7;
        const r = s * 0.16;
        cx.beginPath();
        cx.moveTo(left + r, top);
        cx.lineTo(right - r, top);
        cx.quadraticCurveTo(right, top, right, top + r);
        cx.lineTo(right, bottom - r);
        cx.quadraticCurveTo(right, bottom, right - r, bottom);
        cx.lineTo(s * 0.42, bottom);
        cx.lineTo(s * 0.26, s * 0.88);
        cx.lineTo(s * 0.28, bottom);
        cx.lineTo(left + r, bottom);
        cx.quadraticCurveTo(left, bottom, left, bottom - r);
        cx.lineTo(left, top + r);
        cx.quadraticCurveTo(left, top, left + r, top);
        cx.closePath();
        cx.strokeStyle = palette().muted;
        cx.lineWidth = LINE;
        cx.lineJoin = "round";
        cx.stroke();
      }}
    />
  );
}

/** Two hollow lower quotation marks ("99" style), in the same muted colour and bounds as the reply bubble. */
export function QuoteIcon(props: { size: number }) {
  return (
    <Canvas
      style={{ width: props.size, height: props.size }}
      draw={(cx, size) => {
        const s = size.width;
        cx.strokeStyle = palette().muted;
        cx.lineWidth = Math.max(1.1, s * 0.085);
        cx.lineCap = "round";
        cx.lineJoin = "round";
        // Each mark is a rounded loop with a tail sweeping down to the left, like a "9".
        const mark = (mx: number) => {
          cx.beginPath();
          cx.arc(mx, s * 0.39, s * 0.145, 0, Math.PI * 2);
          cx.stroke();
          cx.beginPath();
          cx.moveTo(mx + s * 0.1, s * 0.48);
          cx.quadraticCurveTo(mx + s * 0.07, s * 0.72, mx - s * 0.13, s * 0.82);
          cx.stroke();
        };
        mark(s * 0.3);
        mark(s * 0.7);
      }}
    />
  );
}

/** A paper plane as a thin outline; `enabled` reads true for the link blue, false for the muted one. */
export function PlaneIcon(props: { size: number; enabled: () => boolean }) {
  return (
    <Canvas
      style={{ width: props.size, height: props.size, opacity: props.enabled() ? 1 : 0.4 }}
      draw={(cx, size) => {
        const s = size.width;
        cx.beginPath();
        cx.moveTo(s * 0.9, s * 0.1);
        cx.lineTo(s * 0.08, s * 0.46);
        cx.lineTo(s * 0.4, s * 0.6);
        cx.lineTo(s * 0.6, s * 0.92);
        cx.closePath();
        cx.moveTo(s * 0.4, s * 0.6);
        cx.lineTo(s * 0.9, s * 0.1);
        cx.strokeStyle = props.enabled() ? palette().link : palette().muted;
        cx.lineWidth = LINE;
        cx.lineJoin = "round";
        cx.stroke();
      }}
    />
  );
}

/** A gear, drawn in the muted colour: the settings entry. */
export function GearIcon(props: { size: number }) {
  return (
    <Canvas
      style={{ width: props.size, height: props.size }}
      draw={(cx) => {
        const s = props.size;
        const c = s / 2;
        cx.strokeStyle = palette().muted;
        cx.lineWidth = Math.max(1.2, s * 0.09);
        cx.beginPath();
        cx.arc(c, c, s * 0.29, 0, Math.PI * 2);
        cx.stroke();
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4;
          cx.beginPath();
          cx.moveTo(c + Math.cos(a) * s * 0.29, c + Math.sin(a) * s * 0.29);
          cx.lineTo(c + Math.cos(a) * s * 0.45, c + Math.sin(a) * s * 0.45);
          cx.stroke();
        }
        cx.beginPath();
        cx.arc(c, c, s * 0.1, 0, Math.PI * 2);
        cx.stroke();
      }}
    />
  );
}

/** A closed envelope, drawn in white: the private-message button's glyph. */
export function EnvelopeIcon(props: { size: number }) {
  return (
    <Canvas
      style={{ width: props.size, height: props.size }}
      draw={(cx) => {
        const s = props.size;
        cx.strokeStyle = "#ffffff";
        cx.lineWidth = Math.max(1.1, s * 0.09);
        const x = s * 0.08;
        const y = s * 0.22;
        const w = s * 0.84;
        const h = s * 0.56;
        cx.beginPath();
        cx.roundRect(x, y, w, h, Math.max(1, s * 0.08));
        cx.stroke();
        cx.beginPath();
        cx.moveTo(x, y);
        cx.lineTo(x + w / 2, y + h * 0.6);
        cx.lineTo(x + w, y);
        cx.stroke();
      }}
    />
  );
}
