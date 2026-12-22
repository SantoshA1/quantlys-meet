// Agent persona: a face, a name, a tone, and an optional spoken question.
//
// ZERO-IMPORT, like lib/agent.ts, so every judgement here can be argued with
// in a test. The room UI, the host console, and the PRD all read this file.
//
// v3 characters (approved 2026-12-19): q, moss, blink, orbit, puff.
// Hosts who never pick start on the Quantlys "Q" monogram.

export type PresetId = "q" | "moss" | "blink" | "orbit" | "puff";
export type Tone = "neutral" | "friendly" | "direct";
export type Expression = "listen" | "ask" | "caught";

export type Persona = {
  preset: PresetId;
  name: string;
  tone: Tone;
  voice: boolean;
};

export const PRESET_IDS: PresetId[] = ["q", "moss", "blink", "orbit", "puff"];
export const TONES: Tone[] = ["neutral", "friendly", "direct"];

export const NAME_MIN = 1;
export const NAME_MAX = 24;
export const CAUGHT_MS = 3000;
export const ECHO_WINDOW_MS = 15000;

export const DEFAULT_PERSONA: Persona = {
  preset: "q",
  name: "Quantlys",
  tone: "neutral",
  voice: false,
};

export type PresetInfo = {
  id: PresetId;
  defaultName: string;
  alt: string;
  thumb: string | null;
  listen: string | null;
  ask: string | null;
  caught: string | null;
};

export const PRESETS: Record<PresetId, PresetInfo> = {
  q: {
    id: "q",
    defaultName: "Quantlys",
    alt: "Quantlys, AI agent monogram",
    thumb: null,
    listen: null,
    ask: null,
    caught: null,
  },
  moss: {
    id: "moss",
    defaultName: "Moss",
    alt: "Moss, teal plush AI agent",
    thumb: "/character-avatars/moss-thumb.jpg",
    listen: "/character-avatars/moss-listen.jpg",
    ask: "/character-avatars/moss-ask.jpg",
    caught: "/character-avatars/moss-caught.jpg",
  },
  blink: {
    id: "blink",
    defaultName: "Blink",
    alt: "Blink, graphite desk-robot AI agent",
    thumb: "/character-avatars/blink-thumb.jpg",
    listen: "/character-avatars/blink-listen.jpg",
    ask: "/character-avatars/blink-ask.jpg",
    caught: "/character-avatars/blink-caught.jpg",
  },
  orbit: {
    id: "orbit",
    defaultName: "Orbit",
    alt: "Orbit, deep-teal planet AI agent",
    thumb: "/character-avatars/orbit-thumb.jpg",
    listen: "/character-avatars/orbit-listen.jpg",
    ask: "/character-avatars/orbit-ask.jpg",
    caught: "/character-avatars/orbit-caught.jpg",
  },
  puff: {
    id: "puff",
    defaultName: "Puff",
    alt: "Puff, pale cloud AI agent",
    thumb: "/character-avatars/puff-thumb.jpg",
    listen: "/character-avatars/puff-listen.jpg",
    ask: "/character-avatars/puff-ask.jpg",
    caught: "/character-avatars/puff-caught.jpg",
  },
};

const GENERIC = /^(speaker\s*\d+|someone|unknown(\s+speaker)?|guest|participant)$/i;
const RESERVED = /^(host|admin|moderator|system)$/i;
const NAME_OK = /^[A-Za-z0-9 .'-]+$/;
const DENY = [
  "fuck", "shit", "bitch", "asshole", "bastard", "cunt", "dick", "slut",
  "nigger", "nigga", "faggot", "retard",
];

/** Same cleaning prd-speakers uses: one line, no transcript punctuation. */
export function cleanAgentName(s: unknown): string {
  return String(s ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/[:\[\]()_*`#<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isPresetId(x: unknown): x is PresetId {
  return PRESET_IDS.includes(String(x) as PresetId);
}

export function isTone(x: unknown): x is Tone {
  return TONES.includes(String(x) as Tone);
}

export function defaultNameFor(preset: PresetId): string {
  return PRESETS[preset]?.defaultName || DEFAULT_PERSONA.name;
}

export function validateAgentName(
  raw: string,
  roomNames: string[] = []
): { ok: true; name: string } | { ok: false; reason: string } {
  const name = cleanAgentName(raw);
  if (name.length < NAME_MIN || name.length > NAME_MAX) {
    return { ok: false, reason: "Name must be 1–24 characters." };
  }
  if (!NAME_OK.test(name) || !/[A-Za-z]/.test(name)) {
    return { ok: false, reason: "Use letters, and optionally digits, spaces, . ' or -." };
  }
  if (GENERIC.test(name) || RESERVED.test(name)) {
    return { ok: false, reason: "That name is reserved." };
  }
  const lower = name.toLowerCase();
  if (DENY.some((w) => lower === w || lower.split(" ").includes(w))) {
    return { ok: false, reason: "Pick a different name." };
  }
  const clash = (roomNames || []).some((n) => cleanAgentName(n).toLowerCase() === lower);
  if (clash) {
    return { ok: false, reason: `Someone in this meeting is already called ${name}.` };
  }
  return { ok: true, name };
}

export function resolvePersona(
  hostDefault?: Partial<Persona> | null,
  meetingOverride?: Partial<Persona> | null
): Persona {
  const merged: Partial<Persona> = { ...(hostDefault || {}), ...(meetingOverride || {}) };
  const preset = isPresetId(merged.preset) ? merged.preset : DEFAULT_PERSONA.preset;
  const tone = isTone(merged.tone) ? merged.tone : DEFAULT_PERSONA.tone;
  const checked = validateAgentName(String(merged.name || defaultNameFor(preset)));
  const name = checked.ok ? checked.name : defaultNameFor(preset);
  // Voice is per-device and never taken from a stored persona blob that
  // another person could have written. Callers apply the local toggle.
  return { preset, name, tone, voice: false };
}

/** Label the PRD may use. Built AFTER cleaning, because cleanName strips "()". */
export function agentLabel(p: Pick<Persona, "name"> | string): string {
  const raw = typeof p === "string" ? p : p?.name;
  const stripped = String(raw ?? "").replace(/\s*\(AI agent\)\s*$/i, "");
  const name = cleanAgentName(stripped) || DEFAULT_PERSONA.name;
  return `${name} (AI agent)`;
}

export function displayAgentName(p: Persona, roomNames: string[] = []): string {
  const clash = (roomNames || []).some(
    (n) => cleanAgentName(n).toLowerCase() === cleanAgentName(p.name).toLowerCase()
  );
  return clash ? `${agentLabel(p)} 2` : p.name;
}

/** Guests never trust a data-channel frame blindly. */
export function sanitizeIncomingPersona(x: unknown): Persona {
  const raw = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
  const preset = isPresetId(raw.preset) ? raw.preset : DEFAULT_PERSONA.preset;
  const tone = isTone(raw.tone) ? raw.tone : DEFAULT_PERSONA.tone;
  const checked = validateAgentName(String(raw.name ?? ""));
  const name = checked.ok ? checked.name : DEFAULT_PERSONA.name;
  return { preset, name, tone, voice: false };
}

export function stillFor(preset: PresetId, expression: Expression): string | null {
  const p = PRESETS[isPresetId(preset) ? preset : "q"];
  if (!p) return null;
  if (expression === "ask") return p.ask;
  if (expression === "caught") return p.caught;
  return p.listen;
}

export function expressionFor(opts: {
  agentOn: boolean;
  questionShowing: boolean;
  caughtAt: number | null;
  now: number;
  reducedMotion: boolean;
}): Expression {
  if (!opts.agentOn && !opts.questionShowing) return "listen";
  // Reduced motion stays on the listening still. The teal ring marks a question.
  if (opts.reducedMotion) return "listen";
  if (opts.questionShowing) return "ask";
  if (opts.caughtAt && opts.now - opts.caughtAt < CAUGHT_MS && opts.now >= opts.caughtAt) {
    return "caught";
  }
  return "listen";
}

export type VoiceLike = {
  name?: string;
  lang?: string;
  default?: boolean;
  localService?: boolean;
  voiceURI?: string;
};

const QUALITY = /\b(natural|neural|premium|enhanced|online)\b/i;

function englishVoice(v: VoiceLike): boolean {
  const lang = String(v?.lang || "").toLowerCase();
  return lang === "en" || lang.startsWith("en-") || lang.startsWith("en_");
}

/** Prefer the most natural English voice the listener's browser actually has. */
export function pickNaturalVoice<T extends VoiceLike>(voices: T[] | null | undefined): T | null {
  const list = Array.isArray(voices) ? voices.filter(Boolean) : [];
  if (!list.length) return null;
  const scored = list
    .map((v, i) => {
      if (!englishVoice(v)) return { v, i, s: -1 };
      let s = 10;
      if (QUALITY.test(String(v.name || ""))) s += 50;
      if (/en-us/i.test(String(v.lang || ""))) s += 5;
      if (v.localService === false) s += 4;
      if (v.default) s += 1;
      return { v, i, s };
    })
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s || a.i - b.i);
  if (scored.length) return scored[0].v;
  return list.find((v) => v.default) || list[0] || null;
}

function normSpeech(s: string): string {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Local caption that is the spoken question bouncing back through the mic. */
export function isAgentEcho(text: string, question: string): boolean {
  const a = normSpeech(text);
  const b = normSpeech(question);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.includes(b) || b.includes(a)) return true;
  const stop = new Set(["the", "and", "for", "you", "your", "this", "that", "with", "what", "will"]);
  const ta = new Set(a.split(" ").filter((w) => w.length > 2 && !stop.has(w)));
  const tb = b.split(" ").filter((w) => w.length > 2 && !stop.has(w));
  if (tb.length < 3) return false;
  const hit = tb.filter((w) => ta.has(w)).length;
  return hit / tb.length >= 0.8;
}

export function tonePromptLine(tone: Tone): string {
  if (tone === "friendly") return "Phrase it warmly and briefly, like a helpful colleague.";
  if (tone === "direct") return "Phrase it plainly and briefly. No softeners.";
  return "";
}

export function acceptTone(x: unknown): Tone {
  return isTone(x) ? x : "neutral";
}

export type AgentAskRecord = {
  key: string;
  label: string;
  question: string;
  at: number;
  answered: boolean;
};

export function sanitizeAgentAsks(raw: unknown): AgentAskRecord[] {
  const rows = Array.isArray(raw) ? raw : [];
  const out: AgentAskRecord[] = [];
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const row = r as Record<string, unknown>;
    const question = String(row.question || "").replace(/\s+/g, " ").trim().slice(0, 300);
    const key = String(row.key || "").trim().slice(0, 40);
    if (!question || !key) continue;
    out.push({
      key,
      label: String(row.label || key).trim().slice(0, 80),
      question,
      at: Number(row.at) || 0,
      answered: Boolean(row.answered),
    });
    if (out.length >= 24) break;
  }
  return out;
}

export function agentAsksPromptBlock(
  asks: Array<{ personaName?: string; question: string; answered?: boolean }>
): string {
  const rows = (asks || []).filter((a) => String(a?.question || "").trim());
  if (!rows.length) return "";
  const lines = [
    "Questions the AI agent asked (not spoken by a person):",
    "Credit an unanswered one only as an open question, raised by the agent label.",
    "Never credit a decision, requirement, or action item to the agent.",
    "",
  ];
  for (const a of rows.slice(0, 24)) {
    const who = agentLabel(a.personaName || DEFAULT_PERSONA.name);
    const state = a.answered ? "answered in the room" : "still open";
    lines.push(`- ${who}: "${String(a.question).trim().slice(0, 300)}" (${state})`);
  }
  return lines.join("\n");
}
