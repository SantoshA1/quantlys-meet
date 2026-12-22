"use client";
import { useDataChannel } from "@/lib/use-data-channel";

// The agent in the room.
//
// FIELD 2026-08-24: "build an AI agent for asking questions during the
// meeting, where a virtual agent can be enabled with a click of a button when
// the meeting starts, so live meetings are prompted with questions based on
// the project — Conclave follow-up questions to ensure the PRD is 100%
// complete."
//
// The whole design problem is that this feature's failure mode is not being
// wrong, it is being ANNOYING. A question that arrives over somebody's
// sentence is turned off in the first two minutes and never turned back on,
// and then the eight dimensions it existed to close stay open for ever. So
// the decision to speak is made by lib/agent.ts — pure, guarded, and biased
// hard toward silence — and this component only carries it out.
//
// WHAT IT ACTUALLY DOES, once a minute:
//   · reads the live captions (no new transcription — it rides the ones the
//     meeting already produces, so it costs nothing when captions are off);
//   · asks lib/agent.ts whether this is a moment; almost always: no;
//   · when it is, asks ONE question of the model and puts it on everybody's
//     screen through the room's own data channel, so the question is part of
//     the meeting rather than a private note to the host.
//
// Answers are captions like any other: somebody says one out loud, and the
// PRD reads it in the transcript afterwards. The buttons exist for the case
// where nobody wants to say it out loud — a tap writes the answer into the
// record so it reaches /api/prd the same way.

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocalParticipant } from "@livekit/components-react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { finals, type Caption } from "@/lib/captions";
import { cardPlacement } from "@/lib/agent-card";
import {
  shouldAsk, statusLine, openingLine, specOpeningLine, looksAnswered, observe,
  dropCoveredByRecent, specGapStrip, gapChipLabel,
  MAX_QUESTIONS, SPEC_MAX_QUESTIONS, type AgentAsk, type AgentState,
} from "@/lib/agent";
import { rubricFor, metaFor, detectMode } from "@/lib/prd";
import {
  memoryRubric, memoryOpeningLine, memoryStatusLine, MEMORY_META,
  type SessionMode,
} from "@/lib/memory";
import {
  gapStripKicker, gapStripAria, gapStripCollapsedLabel,
} from "@/lib/session-ui";
import {
  DEFAULT_PERSONA, agentLabel, displayAgentName, expressionFor, sanitizeIncomingPersona,
  type Persona,
} from "@/lib/agent-persona";
import {
  loadResolvedPersona, writeHostDefault, writeMeetingOverride,
  readVoiceOn, writeVoiceOn, readTileHidden, writeTileHidden, writeMeetingAsks,
  HOST_PERSONA_KEY,
} from "@/lib/agent-persona-store";
import { speakQuestionAloud, cancelAgentSpeech, unlockAgentSpeech, subscribeAgentSpeech } from "@/lib/agent-voice";
import AgentParticipantWindow from "./AgentParticipantWindow";
import AgentFace from "./AgentFace";
import AgentPicker from "./AgentPicker";

/** Its own topic. Captions are a firehose and the agent speaks eight times an
 *  hour; sharing a channel would mean parsing every caption to find them. */
export const AGENT_TOPIC = "qm-agent";

type GapDim = { key: string; label: string; status: string };

type Broadcast =
  | { kind: "ask"; ask: AgentAsk; open?: GapDim[]; highlightKey?: string }
  | { kind: "answer"; key: string; text: string; who: string; open?: GapDim[] }
  | { kind: "dismiss"; key: string; at: number }
  | { kind: "gaps"; open: GapDim[]; highlightKey: string; agentOn: boolean; persona?: Persona; tileHidden?: boolean }
  | { kind: "persona"; persona: Persona; tileHidden?: boolean };

function normalizeGaps(list: unknown): GapDim[] {
  const seen = new Set<string>();
  const out: GapDim[] = [];
  for (const d of Array.isArray(list) ? list : []) {
    const row = d as { key?: string; label?: string; status?: string };
    const key = String(row?.key || "").trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      label: gapChipLabel({ key, label: row?.label }),
      status: String(row?.status || "missing"),
    });
  }
  return out;
}

export default function Agent({
  room, project, log, myName, spec = false, isHost = false,
  captionsOn, enableCaptions, captionEpoch, captionNote,
  sessionMode = "meeting",
  gapsTop = 64,
  roomNames = [],
}: {
  room: string;
  /** the project this meeting belongs to, from /api/room/info */
  project: string;
  /** the live caption log — the agent never transcribes anything itself */
  log: Caption[];
  myName: string;
  /** a spec session starts the interviewer on */
  spec?: boolean;
  /** only the host may enable generation — guests still see & answer the card */
  isHost?: boolean;
  captionsOn: boolean;
  enableCaptions: () => void;
  captionEpoch?: number;
  captionNote?: string;
  /** Meeting (PRD) vs Memory (oral historian). Default Meeting. */
  sessionMode?: SessionMode;
  /** Pixels from viewport top to sit BELOW the chrome bar — never over Leave / Settings. */
  gapsTop?: number;
  /** Display names currently in the room, for the agent-name clash check. */
  roomNames?: string[];
}) {
  const [on, setOn] = useState(!!spec);
  const [asked, setAsked] = useState<AgentAsk[]>([]);
  const [current, setCurrent] = useState<AgentAsk | null>(null);
  const [status, setStatus] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Array<{ key: string; label: string; status: string }>>([]);
  const [vp, setVp] = useState<{ w: number; h: number }>({ w: 1280, h: 720 });
  useEffect(() => {
    const read = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);
  // The gaps strip wraps to two rows on narrow screens — measure where it ends.
  const gapsRef = useRef<HTMLDivElement | null>(null);
  const [stripBottom, setStripBottom] = useState(0);
  useEffect(() => {
    const read = () => setStripBottom(Math.round(gapsRef.current?.getBoundingClientRect().bottom || 0));
    read();
    const t = setInterval(read, 1000);
    return () => clearInterval(t);
  }, []);
  const place = cardPlacement(gapsTop, vp.w, vp.h, stripBottom);
  // Guests do not generate. They learn that the host's agent is on — and which
  // dims are still open — from the room broadcast, so the strip is the same
  // for everyone.
  const [roomOn, setRoomOn] = useState(false);
  const [remoteHighlight, setRemoteHighlight] = useState("");
  // Gap strip starts collapsed so chips never cover chrome; expand below the bar.
  const [gapsExpanded, setGapsExpanded] = useState(false);
  const [persona, setPersona] = useState<Persona>(DEFAULT_PERSONA);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerScope, setPickerScope] = useState<"meeting" | "default">("meeting");
  const [voiceOn, setVoiceOn] = useState(false);
  const [caughtAt, setCaughtAt] = useState<number | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [tileHiddenLocal, setTileHiddenLocal] = useState(false);
  const [tileHiddenRoom, setTileHiddenRoom] = useState(false);
  const [nowTick, setNowTick] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const personaRef = useRef(persona);
  personaRef.current = persona;
  const spokenAt = useRef(0);

  const startedAt = useRef(0);
  const lastAskAt = useRef(0);
  const wordsAtLastAsk = useRef(0);
  const lastWordsAt = useRef<number | null>(null);
  const wordsSeen = useRef(0);
  const sinceMark = useRef(0);
  const inFlight = useRef(false);
  const isHostRef = useRef(isHost);
  isHostRef.current = isHost;
  const openRef = useRef(open);
  openRef.current = open;
  const { localParticipant } = useLocalParticipant();

  const memory = sessionMode === "memory";
  const mode = detectMode(`${project} ${room}`);
  const meta = memory
    ? { artifact: MEMORY_META.artifact, gate: MEMORY_META.gate, crew: MEMORY_META.crew }
    : metaFor(mode);
  const rubric = memory ? memoryRubric() : rubricFor(mode);

  // Everyone in the room sees the same question at the same time. An agent
  // that whispers to the host is a note-taking tool; one that speaks into the
  // room is a participant, and only the second one gets answered out loud.
  const { send } = useDataChannel(AGENT_TOPIC, (msg) => {
    try {
      const b: Broadcast = JSON.parse(new TextDecoder().decode(msg.payload));
      if (b?.kind === "ask" && b.ask?.key) {
        setCurrent(b.ask);
        setAsked((a) => (a.some((x) => x.at === b.ask.at) ? a : [...a, b.ask]));
        setRemoteHighlight(b.ask.key);
        // Guests take the open list that travelled with the ask so the
        // highlighted chip and the question arrive together.
        if (!isHostRef.current) {
          setRoomOn(true);
          if (Array.isArray(b.open)) setOpen(normalizeGaps(b.open));
        }
      } else if (b?.kind === "dismiss") {
        setCurrent((c) => (c && c.key === b.key ? null : c));
        setRemoteHighlight((h) => (h === b.key ? "" : h));
      } else if (b?.kind === "answer") {
        setCurrent((c) => (c && c.key === b.key ? null : c));
        setAsked((a) => a.map((x) => (x.key === b.key ? { ...x, answered: true } : x)));
        setRemoteHighlight((h) => (h === b.key ? "" : h));
        setCaughtAt(Date.now());
        // Live answer closes that dim for the next ask — do not re-ask it.
        // Guests apply the host's remaining list when it rode along; otherwise
        // drop the answered key locally so the chip still leaves the strip.
        if (!isHostRef.current && Array.isArray(b.open)) setOpen(normalizeGaps(b.open));
        else setOpen((o) => o.filter((d) => d.key !== b.key));
      } else if (b?.kind === "gaps") {
        // Host is the source of truth for the open list. Applying our own
        // echo can resurrect a dim a local answer already dropped.
        if (!isHostRef.current) {
          setOpen(normalizeGaps(b.open));
          setRoomOn(Boolean(b.agentOn));
          setRemoteHighlight(String(b.highlightKey || ""));
          if (b.persona) setPersona(sanitizeIncomingPersona(b.persona));
          if (typeof b.tileHidden === "boolean") setTileHiddenRoom(b.tileHidden);
        }
      } else if (b?.kind === "persona") {
        if (!isHostRef.current) {
          setPersona(sanitizeIncomingPersona(b.persona));
          if (typeof b.tileHidden === "boolean") setTileHiddenRoom(b.tileHidden);
        }
      }
    } catch { /* a malformed frame is not worth a broken panel */ }
  });

  const shout = useCallback((b: Broadcast) => {
    try { send(new TextEncoder().encode(JSON.stringify(b)), { reliable: true }); } catch { /* local still updates */ }
  }, [send]);

  // What is still open comes from the project's LAST assessment, so the agent
  // does not re-ask what a previous meeting already settled. No assessment
  // yet — a project's first meeting — means everything is open, which is
  // exactly right.
  useEffect(() => {
    // Only the host loads the assessment. Guests paint the strip from the
    // broadcast so they never need to generate, and they still see the same chips.
    if (!isHost || !on) return;
    // Memory mode: oral-historian dims, not the PRD assessment.
    if (memory) {
      setOpen(rubric.map((d) => ({ key: d.key, label: d.label, status: "missing" })));
      return;
    }
    // No project yet still means the whole rubric is open — otherwise shouldAsk
    // sees an empty list and says nothing is left to ask, so a spec session
    // never interviews.
    if (!project) {
      setOpen(rubric.map((d) => ({ key: d.key, label: d.label, status: "missing" })));
      return;
    }
    let alive = true;
    (async () => {
      try {
        const { data: s } = await supabaseBrowser().auth.getSession();
        const token = s?.session?.access_token;
        if (!token) { if (alive) setOpen(rubric.map((d) => ({ key: d.key, label: d.label, status: "missing" }))); return; }
        const r = await fetch(`/api/prd?project=${encodeURIComponent(project)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const j = await r.json().catch(() => null);
        if (!alive) return;
        const dims = Array.isArray(j?.dimensions) ? j.dimensions : [];
        const answered = new Set(
          (Array.isArray(j?.answered) ? j.answered : []).map((k: any) => String(k || "")).filter(Boolean)
        );
        const openDims = dims.length
          ? dims.filter((d: any) => d?.status !== "present").map((d: any) => ({ key: d.key, label: d.label, status: d.status }))
          : rubric.map((d) => ({ key: d.key, label: d.label, status: "missing" }));
        setOpen(openDims.filter((d: { key: string }) => !answered.has(d.key)));
      } catch {
        if (alive) setOpen(rubric.map((d) => ({ key: d.key, label: d.label, status: "missing" })));
      }
    })();
    return () => { alive = false; };
  }, [isHost, on, project, rubric, memory]);

  useEffect(() => {
    setPersona(loadResolvedPersona(room));
    setVoiceOn(readVoiceOn());
    setTileHiddenLocal(readTileHidden());
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const read = () => setReducedMotion(Boolean(mq.matches));
    read();
    mq.addEventListener?.("change", read);
    return () => mq.removeEventListener?.("change", read);
  }, [room]);

  useEffect(() => {
    if (!caughtAt) return;
    const t = window.setTimeout(() => setNowTick(Date.now()), 3000);
    return () => window.clearTimeout(t);
  }, [caughtAt]);

  useEffect(() => {
    writeMeetingAsks(room, {
      persona: { preset: persona.preset, name: persona.name, tone: persona.tone },
      asks: asked.map((a) => ({
        key: a.key, label: a.label, question: a.question, at: a.at, answered: Boolean(a.answered),
      })),
    });
  }, [room, persona, asked]);

  // Spec sessions start with the agent already on, so the opening line has to
  // land without a click. Captions are the ears — turn them on if they aren't.
  useEffect(() => {
    if (!spec) return;
    setNote(specOpeningLine(project, rubric.length));
    if (!startedAt.current) startedAt.current = Date.now();
    if (!captionsOn) enableCaptions();
  }, [spec, project, rubric.length, captionsOn, enableCaptions]);

  const ask = useCallback(async (state: AgentState, key: string, recent: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const { data: s } = await supabaseBrowser().auth.getSession();
      const token = s?.session?.access_token;
      if (!token) {
        setNote("Sign in on this device to let the agent ask questions — it speaks as the host.");
        setOn(false);
        return;
      }
      const r = await fetch("/api/agent/question", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          project, mode,
          recent,
          open: state.open,
          asked: state.asked.map((a) => a.question),
          askedKeys: state.asked.map((a) => a.key),
          spec: Boolean(spec),
          sessionMode,
          persona: { preset: personaRef.current.preset, name: personaRef.current.name, tone: personaRef.current.tone },
          tone: personaRef.current.tone,
        }),
      });
      const j = await r.json().catch(() => null);
      if (!j) { setNote("The agent couldn't reach the server — it will try again."); return; }
      if (j.error) { setNote(j.error); setOn(false); return; }
      if (!j.ask) { setNote(String(j.reason || "")); return; }
      const item: AgentAsk = {
        key: String(j.key), label: String(j.label || j.key),
        question: String(j.question), options: Array.isArray(j.options) ? j.options.map(String) : [],
        why: String(j.why || ""), at: Date.now(),
      };
      lastAskAt.current = Date.now();
      wordsAtLastAsk.current = words(log);
      sinceMark.current = finals(log).length;
      setAsked((a) => [...a, item]);
      setCurrent(item);
      setNote(String(j.model_note || ""));
      shout({ kind: "ask", ask: item, open: openRef.current, highlightKey: item.key });
    } catch (e: any) {
      setNote(`The agent hit an error: ${e?.message || String(e)}`);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, [project, mode, log, shout, spec, sessionMode]);

  // The clock. Once every five seconds is enough for a decision whose
  // shortest interval is three minutes, and it keeps the status line honest
  // rather than frozen.
  useEffect(() => {
    // Generation is host-only. Guests still receive ask broadcasts and can
    // answer the card — they must never burn /api/agent/question.
    if (!isHost || !on) { setStatus(""); return; }
    if (!startedAt.current) startedAt.current = Date.now();
    const tick = () => {
      const n = words(log);
      if (n > wordsSeen.current) {
        lastWordsAt.current = Date.now();
        wordsSeen.current = n;
      } else if (n < wordsSeen.current) {
        wordsSeen.current = n;
      }
      const clock = observe({
        now: Date.now(),
        lastWordsAt: lastWordsAt.current,
        lastAskAt: lastAskAt.current,
        startedAt: startedAt.current,
        wordsNow: n,
        wordsAtAsk: wordsAtLastAsk.current,
      });
      // Same anti-reask the next question uses: a dim the room just covered
      // in substance leaves the open list, so the chip leaves the strip for
      // everyone. Never drop the dim whose card is still up — that chip stays
      // highlighted until the answer lands.
      const covered = dropCoveredByRecent(open, recentText(log));
      let liveOpen = covered;
      if (current?.key && open.some((d) => d.key === current.key) && !covered.some((d) => d.key === current.key)) {
        const held = open.find((d) => d.key === current.key);
        liveOpen = held ? [held, ...covered] : covered;
      }
      if (liveOpen.map((d) => d.key).join("|") !== open.map((d) => d.key).join("|")) {
        setOpen(liveOpen);
      }
      const state: AgentState = {
        on: true,
        ...clock,
        asked,
        open: liveOpen,
        pending: Boolean(current),
        spec: Boolean(spec),
        hearing: Boolean(captionsOn),
      };
      const verdict = shouldAsk(state);
      // Memory: oral-historian status copy (not "parts of the PRD").
      if (memory) {
        const reason = String(verdict.reason || "")
          .replace(/every open part has been covered/i, "the story dimensions are covered")
          .replace(/parts? still open/i, "parts of the story still open");
        setStatus(memoryStatusLine(state.asked.length, (state.open || []).map((d) => d.label).filter(Boolean), reason));
      } else {
        setStatus(statusLine(state, verdict));
      }
      if (verdict.ask && verdict.key && !inFlight.current) {
        ask(state, verdict.key, recentText(log));
      }
    };
    tick();
    const iv = window.setInterval(tick, 5000);
    return () => window.clearInterval(iv);
  }, [isHost, on, log, asked, open, current, ask, spec, captionsOn, memory]);

  // A question the room talked straight past is not a question that needs
  // repeating on the screen for ever.
  useEffect(() => {
    if (!current) return;
    const since = finals(log).slice(sinceMark.current).map((c) => c.text).join(" ");
    if (looksAnswered(current, since)) {
      const key = current.key;
      const nextOpen = openRef.current.filter((d) => d.key !== key);
      shout({ kind: "answer", key, text: since.slice(-400), who: "the room", open: nextOpen });
      setCurrent(null);
      setAsked((a) => a.map((x) => (x.key === key ? { ...x, answered: true } : x)));
      setOpen(nextOpen);
      setCaughtAt(Date.now());
    }
  }, [log, current, shout]);

  function pick(option: string) {
    if (!current) return;
    // The answer becomes part of the record the same way a spoken one does —
    // the PRD is built from the transcript, so an answer that only lived in a
    // React state would be an answer the PRD never sees.
    const line = `${myName || "Someone"} answered ${agentLabel(persona)}'s question "${current.question}": ${option}`;
    try {
      localParticipant?.publishData?.(
        new TextEncoder().encode(JSON.stringify({
          id: `agent-${current.at}`, who: myName || "Agent answer",
          text: line, final: true, at: captionEpoch ? Date.now() - captionEpoch : Date.now() - startedAt.current,
        })),
        { reliable: true, topic: "qm-cc" }
      );
    } catch { /* the broadcast below still records it for this meeting */ }
    const key = current.key;
    const nextOpen = openRef.current.filter((d) => d.key !== key);
    shout({ kind: "answer", key, text: option, who: myName, open: nextOpen });
    setAsked((a) => a.map((x) => (x.key === key ? { ...x, answered: true } : x)));
    setOpen(nextOpen);
    setCurrent(null);
    setCaughtAt(Date.now());
  }

  const doneCount = asked.filter((a) => a.answered).length;
  const agentOn = isHost ? on : roomOn;
  const highlightKey = current?.key || (!isHost ? remoteHighlight : "");
  const gaps = specGapStrip({
    open,
    highlightKey,
    agentOn,
    askOnScreen: Boolean(current),
  });

  useGapBroadcast(shout, isHost, on, open, current?.key || "", Boolean(current), persona, tileHiddenRoom);

  const shownName = displayAgentName(persona, roomNames);
  const expression = expressionFor({
    agentOn,
    questionShowing: Boolean(current),
    caughtAt,
    now: nowTick || Date.now(),
    reducedMotion,
  });
  const tileVisible = agentOn && !tileHiddenLocal && !tileHiddenRoom;

  useEffect(() => {
    if (!current?.question || !voiceOn) return;
    if (spokenAt.current === current.at) return;
    spokenAt.current = current.at;
    const at = current.at;
    void speakQuestionAloud(current.question, () => spokenAt.current === at);
  }, [current?.at, current?.question, voiceOn]);

  useEffect(() => {
    if (!current) cancelAgentSpeech();
  }, [current]);

  useEffect(() => () => { cancelAgentSpeech(); }, []);
  useEffect(() => subscribeAgentSpeech(setSpeaking), []);

  const applyPersona = (next: Persona, scope: "meeting" | "default") => {
    setPersona(next);
    if (scope === "default") writeHostDefault(next);
    else writeMeetingOverride(room, next);
    // Choosing an avatar shows that avatar's tile again after a local Hide.
    setTileHiddenLocal(false);
    writeTileHidden(false);
    shout({ kind: "persona", persona: { ...next, voice: false }, tileHidden: tileHiddenRoom });
    setPickerOpen(false);
  };

  // An ask on screen should reveal the dim it closes — still below chrome.
  useEffect(() => {
    if (current?.key) setGapsExpanded(true);
  }, [current?.key]);

  return (
    <>
      {isHost ? (
        <>
          <button
            className={`qmr-ghost qa-btn${on ? " qmr-on" : ""}`}
            onClick={() => {
              const next = !on;
              setOn(next);
              if (next && !captionsOn) enableCaptions();
              setNote(next
                ? (memory
                    ? memoryOpeningLine(project, rubric.length, { turnedCaptionsOn: !captionsOn })
                    : openingLine(project, rubric.length, { spec, turnedCaptionsOn: !captionsOn }))
                : "");
              if (next && !startedAt.current) startedAt.current = Date.now();
              if (next) {
                shout({ kind: "persona", persona: { ...personaRef.current, voice: false }, tileHidden: tileHiddenRoom });
                try {
                  if (!window.localStorage.getItem(HOST_PERSONA_KEY) && !window.sessionStorage.getItem(`qm.agent.meeting.${room}`)) {
                    setPickerOpen(true);
                  }
                } catch { setPickerOpen(true); }
              }
            }}
            aria-pressed={on}
            title={
              memory
                ? (project
                    ? `Ask oral-historian follow-ups so ${project}'s Memory package comes out rich`
                    : "Ask oral-historian questions — chronology, people, turning points, sensory detail, lessons, quotes")
                : (project
                    ? `Ask follow-up questions so ${project}'s ${meta.artifact} comes out complete`
                    : "This meeting has no project, so the agent asks the standard PRD questions")
            }
          >
            <AgentFace preset={persona.preset} expression={on ? expression : "listen"} size={20} name={shownName} />
            {on
              ? `${shownName} · ${asked.length}/${spec ? SPEC_MAX_QUESTIONS : MAX_QUESTIONS}`
              : (memory ? "Memory agent" : "PRD agent")}
          </button>
          <button
            type="button"
            className="qmr-ghost qa-gear"
            aria-label="Choose AI agent avatar and name"
            title="Choose AI agent avatar and name"
            onClick={() => setPickerOpen((v) => !v)}
          >
            ⚙
          </button>
        </>
      ) : current ? (
        <span className="qmr-ghost qa-btn qa-readonly" title={memory ? "The host's Memory agent is asking the room" : "The host's PRD agent is asking the room"}>
          <AgentFace preset={persona.preset} expression={reducedMotion ? "listen" : "ask"} size={20} name={shownName} />
          {shownName} (AI) is asking…
        </span>
      ) : null}

      {isHost && pickerOpen ? (
        <div className="qa-picker-pop">
          <AgentPicker
            value={persona}
            roomNames={roomNames}
            voiceOn={voiceOn}
            onVoice={(next) => {
              setVoiceOn(next);
              writeVoiceOn(next);
              if (next) unlockAgentSpeech();
            }}
            saveLabel="Save"
            showScope
            scope={pickerScope}
            onScope={setPickerScope}
            onCancel={() => setPickerOpen(false)}
            onSave={(next) => applyPersona(next, pickerScope)}
          />
          <label className="qa-voice">
            <input
              type="checkbox"
              checked={tileHiddenRoom}
              onChange={(e) => {
                const hidden = e.target.checked;
                setTileHiddenRoom(hidden);
                shout({ kind: "persona", persona: { ...personaRef.current, voice: false }, tileHidden: hidden });
              }}
            />
            Hide agent tile for the room
          </label>
        </div>
      ) : null}

      {/* Room-wide: everyone who received the ask broadcast sees the question —
          not only the host who toggled the agent on. Guests answer without
          auth; only generation (/api/agent/question) stays host-signed-in.
          The question sits inside the agent window. The floating card is only
          the fallback when that window is hidden, so the answers stay usable. */}
      {gaps.visible ? (
        <div
          ref={gapsRef}
          className={`qa-gaps${gapsExpanded ? " is-open" : " is-collapsed"}`}
          role="status"
          aria-label={gapStripAria(sessionMode)}
          style={{ top: Math.max(48, gapsTop) }}
        >
          {gapsExpanded ? (
            <>
              <span className="qa-gaps-kicker">{gapStripKicker(sessionMode)}</span>
              <span className="qa-gapchips">
                {gaps.chips.map((c) => (
                  <span
                    key={c.key}
                    className={`qa-gap${c.highlight ? " is-on" : ""}`}
                    title={c.highlight ? `This question closes ${c.label}` : c.label}
                  >
                    {c.label}
                  </span>
                ))}
                {gaps.more > 0 ? <span className="qa-gap qa-gapmore">+{gaps.more}</span> : null}
              </span>
              <button
                type="button"
                className="qa-gaps-toggle"
                aria-expanded="true"
                onClick={() => setGapsExpanded(false)}
                title="Collapse so chrome stays clear"
              >
                Hide
              </button>
            </>
          ) : (
            <button
              type="button"
              className="qa-gaps-toggle qa-gaps-pill"
              aria-expanded="false"
              onClick={() => setGapsExpanded(true)}
              title={gapStripAria(sessionMode)}
            >
              {gapStripCollapsedLabel(sessionMode, gaps.chips.length + gaps.more)}
            </button>
          )}
        </div>
      ) : null}

      {current && !tileVisible ? (
        <div className="qa-card" role="status" style={place}>
          <div className="qa-head">
            <span className="qa-tag">
              <AgentFace preset={persona.preset} expression={reducedMotion ? "listen" : "ask"} size={32} name={shownName} />
              <b className="qa-who">{shownName}</b>
              <span className="qa-ai">AI</span>
              <span> · {current.label}</span>
            </span>
            <button className="qa-x" aria-label="Dismiss"
              onClick={() => { shout({ kind: "dismiss", key: current.key, at: Date.now() }); setCurrent(null); }}>×</button>
          </div>
          <p className="qa-q">{current.question}</p>
          <div className="qa-opts">
            {current.options.map((o, i) => (
              <button key={i} className="qa-opt" onClick={() => pick(o)}>{o}</button>
            ))}
          </div>
          {current.why ? <p className="qa-why">{current.why}</p> : null}
          <p className="qa-fine">
            {memory
              ? "Answer out loud and it goes in the story — the buttons are for when you would rather not say it."
              : "Answer out loud and it goes in the notes — the buttons are for when you would rather not say it."}
          </p>
        </div>
      ) : null}

      {isHost && on && !current ? (
        <div className="qa-status" role="status" style={place}>
          <b>{agentLabel(persona)}{project ? ` · ${project}` : ""}</b>
          <span>{busy ? "Thinking of a question…" : status}</span>
          {/* FIELD 2026-08-25: "I clicked on PRD Agent and I'm not clear what
              it is doing." Most of that was the auth bug — it switched itself
              off without a word — but the rest is this: an agent whose whole
              job is to wait needs to show what it is waiting FOR. Naming the
              parts of the PRD still open turns a blinking box into a
              checklist somebody can see progress against. */}
          {doneCount ? <span className="qa-done">{doneCount} answered</span> : null}
          {note ? <span className="qa-note">{note}</span> : null}
          {captionNote ? <span className="qa-note">{captionNote}</span> : null}
        </div>
      ) : null}

      {tileVisible ? (
        <AgentParticipantWindow
          preset={persona.preset}
          name={shownName}
          expression={expression}
          questionShowing={Boolean(current)}
          speaking={speaking}
          voiceOn={voiceOn}
          reducedMotion={reducedMotion}
          ask={current}
          memory={memory}
          onPick={pick}
          onDismiss={() => {
            if (!current) return;
            shout({ kind: "dismiss", key: current.key, at: Date.now() });
            setCurrent(null);
          }}
          onHide={() => { setTileHiddenLocal(true); writeTileHidden(true); }}
        />
      ) : agentOn && tileHiddenLocal && !tileHiddenRoom ? (
        <button
          type="button"
          className="qa-tile-show"
          onClick={() => { setTileHiddenLocal(false); writeTileHidden(false); }}
        >
          Show agent
        </button>
      ) : null}
    </>
  );
}

function useGapBroadcast(
  shout: (b: Broadcast) => void,
  isHost: boolean,
  on: boolean,
  open: GapDim[],
  highlightKey: string,
  askOnScreen: boolean,
  persona: Persona,
  tileHidden: boolean,
) {
  const shoutRef = useRef(shout);
  shoutRef.current = shout;
  const openRef = useRef(open);
  openRef.current = open;
  const hiRef = useRef(highlightKey);
  hiRef.current = highlightKey;
  const onRef = useRef(on);
  onRef.current = on;
  const personaRef = useRef(persona);
  personaRef.current = persona;
  const hideRef = useRef(tileHidden);
  hideRef.current = tileHidden;

  const sig = `${on ? 1 : 0}|${highlightKey}|${open.map((d) => d.key).join("|")}|${persona.preset}|${persona.name}|${persona.tone}|${tileHidden ? 1 : 0}`;
  useEffect(() => {
    if (!isHost) return;
    shoutRef.current({
      kind: "gaps",
      open: openRef.current,
      highlightKey: hiRef.current,
      // An ask still on screen keeps the strip up for the room even if the
      // host just switched generation off.
      agentOn: onRef.current || Boolean(hiRef.current),
      persona: { ...personaRef.current, voice: false },
      tileHidden: hideRef.current,
    });
  }, [isHost, sig]);

  useEffect(() => {
    if (!isHost || (!on && !askOnScreen)) return;
    const iv = window.setInterval(() => {
      shoutRef.current({
        kind: "gaps",
        open: openRef.current,
        highlightKey: hiRef.current,
        agentOn: onRef.current || Boolean(hiRef.current),
        persona: { ...personaRef.current, voice: false },
        tileHidden: hideRef.current,
      });
    }, 12000);
    return () => window.clearInterval(iv);
  }, [isHost, on, askOnScreen]);
}

function words(log: Caption[]): number {
  let n = 0;
  for (const c of finals(log)) n += String(c.text || "").split(/\s+/).filter(Boolean).length;
  return n;
}

/** The last few minutes, which is the only part a live question can follow
 *  from. The whole meeting goes to /api/prd afterwards; this is the bit that
 *  has to land in the conversation happening now. */
function recentText(log: Caption[]): string {
  const f = finals(log);
  const out: string[] = [];
  let chars = 0;
  for (let i = f.length - 1; i >= 0 && chars < 6000; i--) {
    const line = `${f[i].who}: ${String(f[i].text || "").trim()}`;
    out.unshift(line);
    chars += line.length;
  }
  return out.join("\n");
}

export const AGENT_CSS = `
.qa-btn { white-space:nowrap; }
.qa-readonly { opacity:.85; cursor:default; pointer-events:none; }
/* Placement (top/left/width/maxHeight) comes from cardPlacement(): viewport-fixed,
   below the header, above the control bar. */
.qa-card { position:fixed; z-index:70; overflow-x:hidden; overflow-y:auto; box-sizing:border-box;
  background:#0d1b1a; border:1px solid #14706a; border-radius:13px; padding:13px 14px;
  display:flex; flex-direction:column; gap:9px; box-shadow:0 18px 44px rgba(0,0,0,.6); }
.qa-head { display:flex; justify-content:space-between; align-items:center; gap:8px; }
.qa-tag { font-size:10.5px; letter-spacing:.13em; text-transform:uppercase; color:#7fe0d6; }
.qa-x { font:inherit; font-size:17px; line-height:1; cursor:pointer; background:none; border:0; color:#8b93a5; padding:0 2px; }
.qa-x:hover { color:#e9edf5; }
.qa-q { margin:0; color:#e9edf5; font-size:15px; line-height:1.45; }
.qa-opts { display:flex; flex-direction:column; gap:6px; }
.qa-opt { font:inherit; font-size:13px; text-align:left; cursor:pointer; color:#cfe9e6;
  background:#123130; border:1px solid #1d4f4c; border-radius:9px; padding:8px 11px; line-height:1.4;
  white-space:normal; overflow-wrap:anywhere; max-width:100%; box-sizing:border-box; }
.qa-opt:hover { background:#17403e; border-color:#2a6f6a; }
/* The card lives inside .qmr-bar, whose ".qmr-bar button { white-space:nowrap }"
   outranks .qa-opt — long answers were cut off at the card's edge. */
.qa-card .qa-opt { white-space:normal; }
.qa-why { margin:0; color:#8b93a5; font-size:11.5px; line-height:1.5; }
.qa-fine { margin:0; color:#6c7688; font-size:10.5px; line-height:1.45; }
.qa-status { position:fixed; z-index:70; overflow-x:hidden; overflow-y:auto; box-sizing:border-box; max-width:320px;
  background:#0b0e14; border:1px solid #1c2430; border-radius:11px; padding:10px 12px;
  display:flex; flex-direction:column; gap:3px; box-shadow:0 12px 30px rgba(0,0,0,.5); }
.qa-status b { color:#7fe0d6; font-size:11px; letter-spacing:.12em; text-transform:uppercase; }
.qa-status span { color:#8b93a5; font-size:12px; line-height:1.5; }
.qa-done { color:#7fe0d6 !important; }
.qa-note { color:#f0d9a6 !important; }
.qa-open { color:#6c7688 !important; font-size:10.5px !important; letter-spacing:.06em;
  text-transform:uppercase; line-height:1.5 !important; }
/* Dock BELOW the measured chrome bar (gapsTop). Never overlay Leave / Settings /
   Meeting|Memory / Agent / Copy invite — those live in .qmr-actions above. */
.qa-gaps { position:fixed; left:12px; right:auto; transform:none; z-index:25;
  display:flex; align-items:center; gap:8px; max-width:min(520px, calc(100vw - 24px));
  padding:5px 8px 5px 10px; background:#0d1b1a; border:1px solid #14706a; border-radius:999px;
  box-shadow:0 10px 28px rgba(0,0,0,.45); pointer-events:auto; }
.qa-gaps.is-collapsed { padding:0; background:transparent; border:0; box-shadow:none; }
.qa-gaps-kicker { flex:0 0 auto; font-size:10px; letter-spacing:.12em; text-transform:uppercase;
  color:#7fe0d6; font-weight:600; }
.qa-gapchips { display:flex; gap:5px; min-width:0; overflow:hidden; flex-wrap:wrap; max-height:52px; }
.qa-gap { flex:0 1 auto; max-width:132px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
  font-size:11.5px; color:#cfe9e6; background:#123130; border:1px solid #1d4f4c;
  border-radius:999px; padding:3px 9px; line-height:1.3; }
.qa-gap.is-on { color:#06110f; background:#7fe0d6; border-color:#7fe0d6; font-weight:600; }
.qa-gapmore { flex:0 0 auto; color:#8b93a5; background:transparent; border-color:#2b3240; }
.qa-gaps-toggle { flex:0 0 auto; font:inherit; font-size:10.5px; letter-spacing:.08em; text-transform:uppercase;
  cursor:pointer; color:#7fe0d6; background:#123130; border:1px solid #1d4f4c; border-radius:999px;
  padding:5px 11px; line-height:1.2; }
.qa-gaps-toggle:hover { border-color:#2a6f6a; color:#cfe9e6; }
.qa-gaps-pill { background:#0d1b1a; border-color:#14706a; box-shadow:0 8px 20px rgba(0,0,0,.4); }
@media (max-width: 720px) {
  .qa-gaps { left:8px; max-width:calc(100vw - 16px); }
  .qa-gaps-kicker { display:none; }
}
.qa-btn { display:inline-flex; align-items:center; gap:6px; }
.qa-gear { padding:4px 8px; }
.qa-face { object-fit:cover; border-radius:8px; background:#0d1b1a; flex:0 0 auto; display:block; }
.qa-mono { border-radius:8px; }
.qa-tag { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
.qa-who { color:#e9edf5; font-size:13px; letter-spacing:0; text-transform:none; }
.qa-ai { display:inline-flex; align-items:center; justify-content:center; min-width:18px;
  padding:1px 5px; border-radius:4px; background:#7fe0d6; color:#06110f; font-size:9px;
  font-weight:700; letter-spacing:.08em; }
.qa-picker-pop { position:fixed; z-index:80; top:72px; right:12px; width:min(360px, calc(100vw - 24px));
  max-height:calc(100vh - 96px); overflow:auto; }
.qa-picker { background:#0d1b1a; border:1px solid #14706a; border-radius:13px; padding:12px;
  display:flex; flex-direction:column; gap:10px; box-shadow:0 18px 44px rgba(0,0,0,.6); color:#e9edf5; }
.qa-picker-kicker { margin:0; font-size:10.5px; letter-spacing:.13em; text-transform:uppercase; color:#7fe0d6; }
.qa-presets { display:grid; grid-template-columns:repeat(5, minmax(0, 1fr)); gap:6px; }
.qa-preset { font:inherit; cursor:pointer; background:#123130; border:1px solid #1d4f4c; border-radius:10px;
  padding:6px 4px; color:#cfe9e6; display:flex; flex-direction:column; align-items:center; gap:4px; font-size:11px; }
.qa-preset.is-on, .qa-tone.is-on { border-color:#7fe0d6; box-shadow:0 0 0 1px #7fe0d6; }
.qa-preset:focus-visible, .qa-tone:focus-visible, .qa-save:focus-visible, .qa-input:focus-visible {
  outline:2px solid #7fe0d6; outline-offset:2px; }
.qa-field { display:flex; flex-direction:column; gap:4px; font-size:12px; color:#8b93a5; }
.qa-input { font:inherit; color:#e9edf5; background:#0b0e14; border:1px solid #1d4f4c; border-radius:8px; padding:7px 9px; }
.qa-err { margin:0; color:#f0d9a6; font-size:12px; }
.qa-tones { display:flex; gap:6px; }
.qa-tone { font:inherit; font-size:12px; cursor:pointer; color:#cfe9e6; background:#123130;
  border:1px solid #1d4f4c; border-radius:999px; padding:5px 10px; }
.qa-voice, .qa-scope { display:flex; flex-direction:column; gap:4px; font-size:12px; color:#cfe9e6; }
.qa-scope label, .qa-voice { flex-direction:row; align-items:center; gap:8px; }
.qa-picker-actions { display:flex; justify-content:flex-end; gap:8px; }
.qa-save { font:inherit; cursor:pointer; background:#00A99D; color:#031310; border:0; border-radius:8px; padding:7px 12px; font-weight:600; }
/* LiveKit sets --lk-col-count from its track list and does not count the
   portaled agent window. With one person that is 1 column, so the agent
   drops under the participant. These rules lay the grid out from the tiles
   that are actually on screen, including the agent, and win over LiveKit's
   inline column count. */
.lk-grid-layout[data-qa-tiles] {
  grid-template-columns: repeat(var(--qa-col-count, 2), minmax(0, 1fr)) !important;
  grid-template-rows: repeat(var(--qa-row-count, 1), minmax(0, 1fr)) !important;
}
@media (min-width: 721px) {
  .lk-grid-layout:has(> .qa-participant):has(> .lk-participant-tile:not(.qa-participant)):not(:has(> .lk-participant-tile ~ .lk-participant-tile ~ .lk-participant-tile)) {
    grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
    grid-template-rows: minmax(0, 1fr) !important;
  }
}
.lk-grid-layout > .qa-participant { order: 2; }
.lk-grid-layout > .lk-participant-tile:not(.qa-participant) { order: 1; }
.qa-participant { background:#0b1218; min-height:0; }
.qa-participant-stage { position:relative; flex:1 1 auto; min-height:0; display:flex; align-items:center; justify-content:center;
  background:radial-gradient(circle at 50% 40%, #163330, #0b1218 70%); overflow:hidden; }
.qa-participant.is-asking .qa-participant-stage { flex:0 1 38%; min-height:96px; }
.qa-participant-figure { position:relative; height:92%; max-width:92%; display:flex; align-items:center; justify-content:center; transform-origin:50% 85%; }
.qa-participant-figure .qa-face, .qa-participant-figure .qa-mono { width:auto; height:100%; max-width:100%; object-fit:contain; border-radius:0; background:transparent; }
.qa-participant-stage.is-idle .qa-participant-figure { animation:qa-listen 4.4s ease-in-out infinite; }
.qa-participant-stage.is-idle.is-blink .qa-participant-figure { animation-name:qa-blink-listen; }
.qa-participant-stage.is-idle.is-moss .qa-participant-figure { animation-name:qa-moss-listen; }
.qa-participant-stage.is-idle.is-orbit .qa-participant-figure { animation-name:qa-orbit-listen; }
.qa-participant-stage.is-idle.is-puff .qa-participant-figure { animation-name:qa-puff-listen; }
.qa-participant-stage.is-talk .qa-participant-figure { animation:qa-talk 1.1s ease-in-out infinite; }
.qa-participant-stage.is-talk.is-moss .qa-participant-figure { animation-name:qa-moss-ask; }
.qa-participant-stage.is-talk.is-blink .qa-participant-figure { animation-name:qa-blink-wave; }
.qa-participant-stage.is-talk.is-orbit .qa-participant-figure { animation-name:qa-orbit-ask; }
.qa-participant-stage.is-talk.is-puff .qa-participant-figure { animation-name:qa-puff-ask; }
.qa-participant-stage.is-still .qa-participant-figure { animation:none; }
.qa-mouth { position:absolute; height:7%; transform:translate(-50%, -50%); border-radius:50%;
  background:#1a2422; box-shadow:inset 0 -2px 0 rgba(255,255,255,.15); animation:qa-mouth .28s ease-in-out infinite; pointer-events:none; }
.qa-participant.is-talking { box-shadow:inset 0 0 0 2px #7fe0d6; }
.qa-participant.is-listening { box-shadow:inset 0 0 0 1px rgba(127,224,214,.35); }
.qa-participant .qa-ai { margin-left:6px; }
.qa-participant-hide { font:inherit; font-size:10px; letter-spacing:.08em; text-transform:uppercase; cursor:pointer;
  color:#cfe9e6; background:rgba(0,0,0,.5); border:0; border-radius:4px; padding:3px 6px; }
.qa-participant-ask { flex:1 1 auto; min-height:0; overflow-x:hidden; overflow-y:auto; box-sizing:border-box;
  margin:0 8px; padding:8px 10px; background:#0d1b1a; border:1px solid #14706a; border-radius:10px;
  display:flex; flex-direction:column; gap:7px; }
.qa-participant-ask .qa-q { font-size:14px; }
.qa-participant-ask .qa-opt { white-space:normal; }
.qa-tile-show { position:fixed; right:16px; bottom:108px; z-index:60; font:inherit; font-size:11px;
  letter-spacing:.08em; text-transform:uppercase; cursor:pointer; color:#06110f; background:#7fe0d6;
  border:0; border-radius:999px; padding:7px 12px; box-shadow:0 8px 20px rgba(0,0,0,.4); }
@keyframes qa-listen {
  0%,100% { transform:translate(0,0) rotate(0deg) scale(1); }
  22% { transform:translate(-12px, 3px) rotate(-4deg) scale(1.02); }
  48% { transform:translate(-4px, -10px) rotate(-1deg) scale(1.035); }
  74% { transform:translate(10px, 1px) rotate(3.5deg) scale(1.015); }
}
@keyframes qa-blink-listen {
  0%,100% { transform:translate(0,0) rotate(0deg); }
  30% { transform:translate(-14px, 2px) rotate(-5deg); }
  55% { transform:translate(-6px, -8px) rotate(-2deg); }
  80% { transform:translate(8px, 0) rotate(3deg); }
}
@keyframes qa-moss-listen {
  0%,100% { transform:translateY(0) rotate(0deg); }
  35% { transform:translate(-8px, -6px) rotate(-3deg); }
  70% { transform:translate(9px, 2px) rotate(2.5deg); }
}
@keyframes qa-orbit-listen {
  0%,100% { transform:rotate(0deg) translateY(0); }
  40% { transform:rotate(-6deg) translateY(-8px); }
  75% { transform:rotate(5deg) translateY(2px); }
}
@keyframes qa-puff-listen {
  0%,100% { transform:translateY(0) scale(1); }
  40% { transform:translateY(-12px) scale(1.04); }
  70% { transform:translateY(-3px) scale(1.015); }
}
@keyframes qa-talk { 0%,100% { transform:translateY(0) rotate(0deg); } 50% { transform:translateY(-6px) rotate(-1.2deg); } }
@keyframes qa-moss-ask { 0%,100% { transform:translateY(0) rotate(0deg); } 40% { transform:translateY(-8px) rotate(-2deg); } 70% { transform:translateY(-3px) rotate(1.5deg); } }
@keyframes qa-blink-wave { 0%,100% { transform:rotate(0deg); } 35% { transform:rotate(-3deg) translateY(-4px); } 70% { transform:rotate(3deg); } }
@keyframes qa-orbit-ask { 0%,100% { transform:translateY(0) rotate(0deg); } 50% { transform:translateY(-7px) rotate(4deg); } }
@keyframes qa-puff-ask { 0%,100% { transform:translateY(0) scale(1); } 50% { transform:translateY(-8px) scale(1.03); } }
@keyframes qa-mouth { 0%,100% { transform:translate(-50%, -50%) scaleY(.35); } 50% { transform:translate(-50%, -50%) scaleY(1); } }
@media (prefers-reduced-motion: reduce) {
  .qa-participant-figure, .qa-mouth { animation:none !important; }
}
@media (max-width: 720px) {
  .qa-tile-show { right:10px; bottom:96px; }
  .qa-presets { grid-template-columns:repeat(3, minmax(0, 1fr)); }
}
.qh-panel .qa-picker { background:transparent; border:0; box-shadow:none; padding:0; }
`;
