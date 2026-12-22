"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { mouthAnchor, agentMotion, gridShape, type AgentMotion } from "@/lib/agent-stage";
import type { Expression, PresetId } from "@/lib/agent-persona";
import AgentFace from "./AgentFace";

function layoutHost(): HTMLElement | null {
  return (
    document.querySelector(".lk-grid-layout") ||
    document.querySelector(".lk-carousel") ||
    document.querySelector(".lk-focus-layout")
  ) as HTMLElement | null;
}

function fitGrid(host: HTMLElement) {
  if (!host.classList.contains("lk-grid-layout")) return;
  const tiles = host.querySelectorAll(":scope > .lk-participant-tile").length;
  const shape = gridShape(tiles, host.clientWidth, host.clientHeight);
  host.style.setProperty("--lk-col-count", String(shape.columns));
  host.style.setProperty("--lk-row-count", String(shape.rows));
}

export default function AgentParticipantWindow({
  preset,
  name,
  expression,
  questionShowing,
  speaking,
  voiceOn,
  reducedMotion,
  onHide,
}: {
  preset: PresetId;
  name: string;
  expression: Expression;
  questionShowing: boolean;
  speaking: boolean;
  voiceOn: boolean;
  reducedMotion: boolean;
  onHide: () => void;
}) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const motion: AgentMotion = agentMotion({ expression, questionShowing, reducedMotion });
  const mouth = mouthAnchor(preset);
  // Gestures follow the question. The mouth follows speech when voice is on,
  // and stays with the question card when voice is off.
  const mouthMoving = motion === "talk" && (voiceOn ? speaking : questionShowing);

  useEffect(() => {
    const sync = () => {
      const next = layoutHost();
      setHost((prev) => (prev === next ? prev : next));
      if (next) fitGrid(next);
    };
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", sync);
    const iv = window.setInterval(sync, 500);
    return () => {
      mo.disconnect();
      window.removeEventListener("resize", sync);
      window.clearInterval(iv);
    };
  }, []);

  useEffect(() => {
    if (host) fitGrid(host);
  }, [host, preset, expression, motion]);

  if (!host) return null;

  return createPortal(
    <div
      className={`lk-participant-tile qa-participant${motion === "talk" ? " is-talking" : ""}`}
      data-lk-speaking={motion === "talk" ? "true" : "false"}
      data-lk-source="camera"
      data-qa-motion={motion}
      aria-label={`${name}, AI agent`}
    >
      <div className={`qa-participant-stage is-${motion} is-${preset}`}>
        <div className="qa-participant-figure">
          <AgentFace preset={preset} expression={reducedMotion ? "listen" : expression} size={320} name={name} />
          {mouthMoving ? (
            <span
              className="qa-mouth"
              style={{ left: `${mouth.x}%`, top: `${mouth.y}%`, width: `${mouth.w}%` }}
              aria-hidden="true"
            />
          ) : null}
        </div>
      </div>
      <div className="lk-participant-metadata">
        <div className="lk-participant-metadata-item">
          <span className="lk-participant-name">{name}</span>
          <span className="qa-ai">AI</span>
        </div>
        <button type="button" className="qa-participant-hide" onClick={onHide}>
          Hide
        </button>
      </div>
    </div>,
    host
  );
}
