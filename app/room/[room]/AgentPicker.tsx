"use client";

import { useMemo, useState } from "react";
import {
  PRESET_IDS, PRESETS, TONES, defaultNameFor, validateAgentName,
  type Persona, type PresetId, type Tone,
} from "@/lib/agent-persona";
import AgentFace from "./AgentFace";

export default function AgentPicker({
  value,
  roomNames,
  voiceOn,
  onVoice,
  saveLabel,
  onSave,
  onCancel,
  showScope,
  scope,
  onScope,
}: {
  value: Persona;
  roomNames: string[];
  voiceOn: boolean;
  onVoice: (on: boolean) => void;
  saveLabel: string;
  onSave: (next: Persona) => void;
  onCancel?: () => void;
  showScope?: boolean;
  scope?: "meeting" | "default";
  onScope?: (s: "meeting" | "default") => void;
}) {
  const [preset, setPreset] = useState<PresetId>(value.preset);
  const [name, setName] = useState(value.name);
  const [tone, setTone] = useState<Tone>(value.tone);
  const [edited, setEdited] = useState(value.name !== defaultNameFor(value.preset));
  const [err, setErr] = useState("");

  const pick = (id: PresetId) => {
    setPreset(id);
    if (!edited) setName(defaultNameFor(id));
  };

  const save = () => {
    const checked = validateAgentName(name, roomNames);
    if (!checked.ok) { setErr(checked.reason); return; }
    setErr("");
    onSave({ preset, name: checked.name, tone, voice: false });
  };

  const cards = useMemo(() => PRESET_IDS.map((id) => PRESETS[id]), []);

  return (
    <div className="qa-picker" role="dialog" aria-label="AI agent persona">
      <p className="qa-picker-kicker">AI agent</p>
      <div className="qa-presets" role="radiogroup" aria-label="Avatar">
        {cards.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={preset === p.id}
            className={`qa-preset${preset === p.id ? " is-on" : ""}`}
            onClick={() => pick(p.id)}
          >
            <AgentFace preset={p.id} expression="listen" size={56} name={p.defaultName} />
            <span>{p.defaultName}</span>
          </button>
        ))}
      </div>
      <label className="qa-field">
        Name
        <input
          className="qa-input"
          value={name}
          maxLength={24}
          onChange={(e) => { setEdited(true); setName(e.target.value); setErr(""); }}
          aria-invalid={Boolean(err)}
        />
      </label>
      {err ? <p className="qa-err" role="alert">{err}</p> : null}
      <div className="qa-tones" role="radiogroup" aria-label="Tone">
        {TONES.map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={tone === t}
            className={`qa-tone${tone === t ? " is-on" : ""}`}
            onClick={() => setTone(t)}
          >
            {t[0].toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>
      <label className="qa-voice">
        <input
          type="checkbox"
          checked={voiceOn}
          onChange={(e) => onVoice(e.target.checked)}
        />
        Read questions aloud on my device
      </label>
      <p className="qa-fine">
        Works best with headphones. The spoken voice is the most natural English
        voice this browser and operating system provide. Quality depends on the
        voices installed here. Only the question is spoken, never the options.
      </p>
      {showScope ? (
        <div className="qa-scope" role="radiogroup" aria-label="Where to save">
          <label>
            <input type="radio" name="qa-scope" checked={scope !== "default"} onChange={() => onScope?.("meeting")} />
            This meeting only
          </label>
          <label>
            <input type="radio" name="qa-scope" checked={scope === "default"} onChange={() => onScope?.("default")} />
            Make this my default
          </label>
        </div>
      ) : null}
      <div className="qa-picker-actions">
        {onCancel ? <button type="button" className="qa-tone" onClick={onCancel}>Cancel</button> : null}
        <button type="button" className="qa-save" onClick={save}>{saveLabel}</button>
      </div>
    </div>
  );
}
