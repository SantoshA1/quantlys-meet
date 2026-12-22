"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { mouthAnchor, agentMotion, gridShape, type AgentMotion } from "@/lib/agent-stage";
import type { Expression, PresetId } from "@/lib/agent-persona";
import type { AgentAsk } from "@/lib/agent";
import AgentFace from "./AgentFace";

function layoutHost(): HTMLElement | null {
  return (
    document.querySelector(".lk-grid-layout") ||
    document.querySelector(".lk-carousel") ||
    document.querySelector(".lk-focus-layout")
  ) as HTMLElement | null;
}

function clearGrid(host: HTMLElement) {
  host.removeAttribute("data-qa-tiles");
  host.style.removeProperty("--qa-col-count");
  host.style.removeProperty("--qa-row-count");
}

function fitGrid(host: HTMLElement) {
  if (!host.classList.contains("lk-grid-layout")) return;
  const tiles = host.querySelectorAll(":scope > .lk-participant-tile").length;
  const shape = gridShape(tiles, host.clientWidth, host.clientHeight);
  const cols = String(shape.columns);
  const rows = String(shape.rows);
  // LiveKit writes --lk-col-count from its track count, which leaves the
  // agent out. These attributes are what the meeting CSS actually lays out.
  // Write only when something changed, so correcting LiveKit cannot loop.
  if (host.getAttribute("data-qa-tiles") !== String(tiles)) host.setAttribute("data-qa-tiles", String(tiles));
  if (host.style.getPropertyValue("--qa-col-count") !== cols) host.style.setProperty("--qa-col-count", cols);
  if (host.style.getPropertyValue("--qa-row-count") !== rows) host.style.setProperty("--qa-row-count", rows);
  if (host.style.getPropertyValue("--lk-col-count") !== cols) host.style.setProperty("--lk-col-count", cols);
  if (host.style.getPropertyValue("--lk-row-count") !== rows) host.style.setProperty("--lk-row-count", rows);
}

export default function AgentParticipantWindow({
  preset,
  name,
  expression,
  questionShowing,
  speaking,
  voiceOn,
  reducedMotion,
  ask,
  memory,
  onPick,
  onDismiss,
  onHide,
}: {
  preset: PresetId;
  name: string;
  expression: Expression;
  questionShowing: boolean;
  speaking: boolean;
  voiceOn: boolean;
  reducedMotion: boolean;
  ask: AgentAsk | null;
  memory: boolean;
  onPick: (option: string) => void;
  onDismiss: () => void;
  onHide: () => void;
}) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [slot, setSlot] = useState(0);
  const restoring = useRef(false);
  const motion: AgentMotion = agentMotion({ expression, questionShowing, reducedMotion });
  const mouth = mouthAnchor(preset);
  // Gestures follow the question. The mouth follows speech when voice is on,
  // and stays with the question when voice is off.
  const mouthMoving = motion === "talk" && (voiceOn ? speaking : questionShowing);

  useEffect(() => {
    let watched: HTMLElement | null = null;
    const styleWatch = new MutationObserver(() => {
      if (watched) fitGrid(watched);
    });
    const sync = () => {
      const next = layoutHost();
      setHost((prev) => (prev === next ? prev : next));
      if (next !== watched) {
        styleWatch.disconnect();
        watched = next;
        if (next) styleWatch.observe(next, { attributes: true, attributeFilter: ["style"] });
      }
      if (!next) return;
      // A LiveKit re-render can drop a node it did not create. Put the
      // window back instead of leaving the grid to jump.
      if (!next.querySelector(":scope > .qa-participant")) {
        if (!restoring.current) {
          restoring.current = true;
          setSlot((n) => n + 1);
        }
      } else {
        restoring.current = false;
      }
      fitGrid(next);
    };
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", sync);
    return () => {
      mo.disconnect();
      styleWatch.disconnect();
      window.removeEventListener("resize", sync);
      const current = layoutHost();
      if (current?.classList.contains("lk-grid-layout")) clearGrid(current);
    };
  }, []);

  useEffect(() => {
    if (host) fitGrid(host);
  }, [host, preset, expression, motion, ask, slot]);

  if (!host) return null;

  return createPortal(
    <div
      key={slot}
      className={`lk-participant-tile qa-participant${motion === "talk" ? " is-talking" : ""}${motion === "idle" ? " is-listening" : ""}${ask ? " is-asking" : ""}`}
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
      {ask ? (
        <div className="qa-participant-ask" role="status">
          <div className="qa-head">
            <span className="qa-tag">
              <AgentFace preset={preset} expression={reducedMotion ? "listen" : "ask"} size={22} name={name} />
              <b className="qa-who">{name}</b>
              <span className="qa-ai">AI</span>
              <span> · {ask.label}</span>
            </span>
            <button className="qa-x" type="button" aria-label="Dismiss" onClick={onDismiss}>×</button>
          </div>
          <p className="qa-q">{ask.question}</p>
          <div className="qa-opts">
            {ask.options.map((option, i) => (
              <button key={i} type="button" className="qa-opt" onClick={() => onPick(option)}>{option}</button>
            ))}
          </div>
          {ask.why ? <p className="qa-why">{ask.why}</p> : null}
          <p className="qa-fine">
            {memory
              ? "Answer out loud and it goes in the story — the buttons are for when you would rather not say it."
              : "Answer out loud and it goes in the notes — the buttons are for when you would rather not say it."}
          </p>
        </div>
      ) : null}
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
