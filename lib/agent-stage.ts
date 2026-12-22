// How the agent window moves and where it sits in the meeting grid.
// Stills stay the approved character art. Motion is CSS on those stills.

import type { Expression, PresetId } from "./agent-persona.ts";

export type AgentMotion = "still" | "idle" | "talk";

/** Listening is a visible attentive motion. Asking talks and gestures. Reduced motion is still. */
export function agentMotion(opts: {
  expression: Expression;
  questionShowing: boolean;
  reducedMotion: boolean;
}): AgentMotion {
  if (opts.reducedMotion) return "still";
  if (opts.questionShowing || opts.expression === "ask") return "talk";
  return "idle";
}

/** Mouth placement on each character still, as percentages of the picture. */
export function mouthAnchor(preset: PresetId): { x: number; y: number; w: number } {
  if (preset === "blink") return { x: 50, y: 40, w: 10 };
  if (preset === "orbit") return { x: 50, y: 52, w: 8 };
  if (preset === "puff") return { x: 50, y: 58, w: 9 };
  if (preset === "moss") return { x: 50, y: 36, w: 8 };
  return { x: 50, y: 62, w: 14 };
}

/**
 * Column and row counts for a grid that includes the agent window.
 *
 * LiveKit sizes `.lk-grid-layout` from its own track count and does not see
 * the portaled agent tile. With one person that layout is 1×1, so the agent
 * drops underneath. Count the agent the same way LiveKit counts a second
 * invitee: two windows sit side by side on a landscape stage.
 */
export function gridShape(tileCount: number, width: number, height: number): { columns: number; rows: number } {
  const n = Math.max(1, Math.floor(tileCount) || 1);
  const w = width > 0 ? width : 1280;
  const h = height > 0 ? height : 720;
  const landscape = w / h > 1;

  if (n <= 1) return { columns: 1, rows: 1 };
  if (n === 2) return landscape ? { columns: 2, rows: 1 } : { columns: 1, rows: 2 };

  // LiveKit's next layouts, with the agent included in the tile count.
  if (n <= 4 && w >= 560) return { columns: 2, rows: 2 };
  if (n <= 4) return landscape ? { columns: 2, rows: Math.ceil(n / 2) } : { columns: 1, rows: n };
  if (n <= 9 && w >= 700) return { columns: 3, rows: 3 };
  if (n <= 9 && w >= 560) return { columns: 2, rows: Math.ceil(n / 2) };
  if (n <= 16 && w >= 960) return { columns: 4, rows: 4 };
  if (n <= 16 && w >= 700) return { columns: 3, rows: Math.ceil(n / 3) };
  const columns = w >= 960 ? 4 : w >= 700 ? 3 : w >= 560 ? 2 : 1;
  return { columns, rows: Math.ceil(n / columns) };
}
