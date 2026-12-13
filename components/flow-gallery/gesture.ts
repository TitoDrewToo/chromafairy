// Tap-vs-drag classification for the Flow Gallery canvas. Pure (no DOM): unit-tested in scripts/tests.
//
// A pointer press becomes a drag (walking) only once it has moved further than the slop for its pointer type.
// Fingers wobble, most of all as they land and lift, so touch gets a larger slop, and a larger one again during
// the first moments of the press. A press that never became a drag is a tap when it is released (pointerup)
// within the tap window; a cancelled press (pointercancel: the browser or OS took the gesture) is never a tap.

export type PointerKind = "mouse" | "pen" | "touch" | string;

/** Movement (CSS px) beyond which a press becomes a drag. */
export const TAP_SLOP: Record<"mouse" | "pen" | "touch", number> = { mouse: 7, pen: 10, touch: 14 };
/** Extra-forgiving slop for touch during the first TOUCH_SETTLE_MS of a press (the finger settling). */
export const TOUCH_SETTLE_SLOP = 22;
export const TOUCH_SETTLE_MS = 160;
/** A press held longer than this without moving is not a tap (the visitor was resting a finger). */
export const TAP_MAX_MS: Record<"mouse" | "pen" | "touch", number> = { mouse: 1200, pen: 900, touch: 900 };

const kindOf = (pointerType: PointerKind): "mouse" | "pen" | "touch" => (pointerType === "mouse" || pointerType === "pen" ? pointerType : "touch");

/** The slop in force `elapsedMs` after the press began. */
export function dragSlop(pointerType: PointerKind, elapsedMs: number) {
  const kind = kindOf(pointerType);
  if (kind === "touch" && elapsedMs < TOUCH_SETTLE_MS) return TOUCH_SETTLE_SLOP;
  return TAP_SLOP[kind];
}

/** Whether a press that has moved `distance` px from where it began, `elapsedMs` in, has become a drag. */
export function isDragStart(pointerType: PointerKind, distance: number, elapsedMs: number) {
  return distance > dragSlop(pointerType, elapsedMs);
}

export type ReleaseInput = {
  pointerType: PointerKind;
  /** The press already turned into a drag. */
  dragged: boolean;
  /** Distance (px) between press and release points. */
  distance: number;
  /** Time from press to release (ms). */
  durationMs: number;
  /** pointercancel rather than pointerup. */
  cancelled: boolean;
};

export type Release = "tap" | "drag" | "none";

export function classifyRelease({ pointerType, dragged, distance, durationMs, cancelled }: ReleaseInput): Release {
  if (dragged) return "drag";
  if (cancelled) return "none";
  if (isDragStart(pointerType, distance, durationMs)) return "none"; // moved too far at the last moment: neither
  return durationMs <= TAP_MAX_MS[kindOf(pointerType)] ? "tap" : "none";
}
