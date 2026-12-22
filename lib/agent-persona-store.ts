// Browser persistence for the agent persona.
//
// Host default and per-meeting override live in this browser so the preview
// is testable without a production schema change. Voice is per-device and
// off unless this listener turns it on.

import {
  DEFAULT_PERSONA, resolvePersona, sanitizeIncomingPersona,
  type Persona,
} from "./agent-persona.ts";

export const HOST_PERSONA_KEY = "qm.agent.persona";
export const VOICE_KEY = "qm.agent.voice";
export const TILE_HIDE_KEY = "qm.agent.tile.hide";

export function meetingPersonaKey(room: string): string {
  return `qm.agent.meeting.${String(room || "").trim()}`;
}

export function meetingAsksKey(room: string): string {
  return `qm.agent.asks.${String(room || "").trim()}`;
}

function readJson(store: Storage | undefined, key: string): unknown {
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(store: Storage | undefined, key: string, value: unknown) {
  if (!store) return;
  try { store.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
}

export function readHostDefault(store?: Storage): Persona {
  const raw = readJson(store ?? (typeof localStorage !== "undefined" ? localStorage : undefined), HOST_PERSONA_KEY);
  return raw ? resolvePersona(sanitizeIncomingPersona(raw), null) : { ...DEFAULT_PERSONA };
}

export function writeHostDefault(persona: Persona, store?: Storage) {
  const clean = resolvePersona(persona, null);
  writeJson(store ?? (typeof localStorage !== "undefined" ? localStorage : undefined), HOST_PERSONA_KEY, {
    preset: clean.preset, name: clean.name, tone: clean.tone,
  });
}

export function readMeetingOverride(room: string, store?: Storage): Partial<Persona> | null {
  const raw = readJson(store ?? (typeof sessionStorage !== "undefined" ? sessionStorage : undefined), meetingPersonaKey(room));
  if (!raw || typeof raw !== "object") return null;
  const p = sanitizeIncomingPersona(raw);
  return { preset: p.preset, name: p.name, tone: p.tone };
}

export function writeMeetingOverride(room: string, persona: Persona, store?: Storage) {
  const clean = resolvePersona(persona, null);
  writeJson(store ?? (typeof sessionStorage !== "undefined" ? sessionStorage : undefined), meetingPersonaKey(room), {
    preset: clean.preset, name: clean.name, tone: clean.tone,
  });
}

export function clearMeetingOverride(room: string, store?: Storage) {
  try {
    (store ?? sessionStorage).removeItem(meetingPersonaKey(room));
  } catch { /* private mode */ }
}

export function readVoiceOn(store?: Storage): boolean {
  try {
    return (store ?? localStorage).getItem(VOICE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeVoiceOn(on: boolean, store?: Storage) {
  try {
    (store ?? localStorage).setItem(VOICE_KEY, on ? "1" : "0");
  } catch { /* private mode */ }
}

export function readTileHidden(store?: Storage): boolean {
  try {
    return (store ?? localStorage).getItem(TILE_HIDE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeTileHidden(hidden: boolean, store?: Storage) {
  try {
    (store ?? localStorage).setItem(TILE_HIDE_KEY, hidden ? "1" : "0");
  } catch { /* private mode */ }
}

export function readMeetingAsks(room: string, store?: Storage): unknown {
  return readJson(store ?? (typeof sessionStorage !== "undefined" ? sessionStorage : undefined), meetingAsksKey(room));
}

export function writeMeetingAsks(room: string, payload: unknown, store?: Storage) {
  writeJson(store ?? (typeof sessionStorage !== "undefined" ? sessionStorage : undefined), meetingAsksKey(room), payload);
}

export function loadResolvedPersona(room: string): Persona {
  return resolvePersona(readHostDefault(), readMeetingOverride(room));
}
