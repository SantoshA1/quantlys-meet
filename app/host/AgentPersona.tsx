"use client";

import { useEffect, useState } from "react";
import AgentPicker from "@/app/room/[room]/AgentPicker";
import { DEFAULT_PERSONA, type Persona } from "@/lib/agent-persona";
import { readHostDefault, writeHostDefault, readVoiceOn, writeVoiceOn } from "@/lib/agent-persona-store";
import { unlockAgentSpeech } from "@/lib/agent-voice";

export default function AgentPersonaSettings() {
  const [persona, setPersona] = useState<Persona>(DEFAULT_PERSONA);
  const [voiceOn, setVoiceOn] = useState(false);
  const [saved, setSaved] = useState("");

  useEffect(() => {
    setPersona(readHostDefault());
    setVoiceOn(readVoiceOn());
  }, []);

  return (
    <section className="qh-panel" aria-labelledby="qh-agent-persona">
      <p className="qh-eyebrow">AI AGENT</p>
      <h2 id="qh-agent-persona" className="qh-h1" style={{ fontSize: 22 }}>Avatar and name</h2>
      <p className="qh-dim">
        Pick a face, name it, and set a tone. This is your default for meetings.
        Voice stays off until someone turns it on for their own device.
      </p>
      <AgentPicker
        value={persona}
        roomNames={[]}
        voiceOn={voiceOn}
        onVoice={(on) => { setVoiceOn(on); writeVoiceOn(on); if (on) unlockAgentSpeech(); }}
        saveLabel="Save default"
        onSave={(next) => {
          writeHostDefault(next);
          setPersona(next);
          setSaved("Saved. New meetings will start with this agent.");
        }}
      />
      {saved ? <p className="qh-note">{saved}</p> : null}
      <style>{`
        .qh-panel .qa-picker { display:flex; flex-direction:column; gap:10px; color:inherit; }
        .qh-panel .qa-picker-kicker { margin:0; font-size:10.5px; letter-spacing:.13em; text-transform:uppercase; color:var(--accent2,#4DD7CF); }
        .qh-panel .qa-presets { display:grid; grid-template-columns:repeat(5, minmax(0, 1fr)); gap:8px; }
        .qh-panel .qa-preset { font:inherit; cursor:pointer; background:transparent; border:1px solid var(--fieldline,#1e2937);
          border-radius:10px; padding:8px 4px; color:inherit; display:flex; flex-direction:column; align-items:center; gap:4px; font-size:12px; }
        .qh-panel .qa-preset.is-on, .qh-panel .qa-tone.is-on { border-color:var(--accent,#00A99D); }
        .qh-panel .qa-face { object-fit:cover; border-radius:8px; display:block; }
        .qh-panel .qa-field { display:flex; flex-direction:column; gap:4px; font-size:12px; }
        .qh-panel .qa-input { font:inherit; color:inherit; background:transparent; border:1px solid var(--fieldline,#1e2937); border-radius:8px; padding:7px 9px; }
        .qh-panel .qa-err { margin:0; color:#f0d9a6; font-size:12px; }
        .qh-panel .qa-tones { display:flex; gap:6px; }
        .qh-panel .qa-tone, .qh-panel .qa-save { font:inherit; cursor:pointer; border-radius:8px; padding:7px 12px; }
        .qh-panel .qa-tone { background:transparent; border:1px solid var(--fieldline,#1e2937); color:inherit; }
        .qh-panel .qa-save { background:var(--accent,#00A99D); color:#031310; border:0; font-weight:600; }
        .qh-panel .qa-voice, .qh-panel .qa-fine { font-size:12px; }
        .qh-panel .qa-voice { display:flex; align-items:center; gap:8px; }
        .qh-panel .qa-picker-actions { display:flex; justify-content:flex-end; }
        .qh-panel .qa-ai { display:none; }
        @media (max-width: 720px) { .qh-panel .qa-presets { grid-template-columns:repeat(3, minmax(0, 1fr)); } }
      `}</style>
    </section>
  );
}
