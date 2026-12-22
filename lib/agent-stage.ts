// How the agent window moves. Pure, so the meeting UI and the tests share it.
// Stills stay the approved character art. Motion is CSS on those stills.

import type { Expression, PresetId } from "./agent-persona.ts";

export type AgentMotion = "still" | "idle" | "talk";

/** Listening is a small idle motion. Asking talks and gestures. Reduced motion is still. */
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

/** Column and row counts for a grid that includes the agent window. */
export function gridShape(tileCount: number, width: number, height: number): { columns: number; rows: number } {
  const n = Math.max(1, Math.floor(tileCount) || 1);
  const aspect = width > 0 && height > 0 ? width / height : 16 / 9;
  let columns = Math.ceil(Math.sqrt(n * aspect));
  columns = Math.max(1, Math.min(n, columns));
  return { columns, rows: Math.ceil(n / columns) };
}
