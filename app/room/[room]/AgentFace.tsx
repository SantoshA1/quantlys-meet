"use client";

import { PRESETS, stillFor, type Expression, type PresetId } from "@/lib/agent-persona";

export function QMonogram({ size = 32 }: { size?: number }) {
  return (
    <svg
      className="qa-face qa-mono"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label="Quantlys, AI agent monogram"
    >
      <rect width="64" height="64" rx="14" fill="#0d3d3a" />
      <text
        x="32"
        y="42"
        textAnchor="middle"
        fill="#7fe0d6"
        fontFamily="IBM Plex Sans, system-ui, sans-serif"
        fontSize="32"
        fontWeight="700"
      >
        Q
      </text>
    </svg>
  );
}

export default function AgentFace({
  preset,
  expression = "listen",
  size = 32,
  name,
}: {
  preset: PresetId;
  expression?: Expression;
  size?: number;
  name: string;
}) {
  const src = stillFor(preset, expression);
  const alt = `${name}, AI agent avatar`;
  if (!src) return <QMonogram size={size} />;
  return (
    <img
      className="qa-face"
      src={src}
      alt={alt}
      width={size}
      height={size}
      draggable={false}
    />
  );
}

export function pickerThumb(preset: PresetId): string | null {
  return PRESETS[preset]?.thumb || null;
}
