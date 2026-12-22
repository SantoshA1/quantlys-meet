/**
 * Agent persona: name, preset, sanitising, expressions, voice, PRD label.
 *
 * Run: node --experimental-strip-types lib/agent-persona.test.mjs
 */
import { readFileSync, existsSync } from "node:fs";
import {
  DEFAULT_PERSONA, PRESET_IDS, PRESETS, NAME_MAX,
  validateAgentName, resolvePersona, sanitizeIncomingPersona, agentLabel,
  displayAgentName, expressionFor, stillFor, pickNaturalVoice, isAgentEcho,
  tonePromptLine, acceptTone, CAUGHT_MS, cleanAgentName,
} from "./agent-persona.ts";
import {
  readHostDefault, writeHostDefault, readVoiceOn, writeVoiceOn, loadResolvedPersona,
  writeMeetingOverride, HOST_PERSONA_KEY, readTileHidden, writeTileHidden,
} from "./agent-persona-store.ts";
import { waitForVoices, SPEECH_START_GRACE_MS } from "./agent-voice.ts";
import { agentMotion, gridShape, mouthAnchor } from "./agent-stage.ts";
import { matchLabel, normalizeAttributions, scrubInlineNames } from "./prd-speakers.ts";
import { agentQuestionPrompt } from "./agent.ts";

let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log("  ok  -", n); } else { fail++; console.error("  FAIL -", n); } };

// ── preset ids and default Q ─────────────────────────────────────────────
ok(PRESET_IDS.join(",") === "q,moss,blink,orbit,puff", "preset ids are q, moss, blink, orbit, puff");
ok(!PRESET_IDS.includes("pebble") && !PRESET_IDS.includes("f1") && !PRESET_IDS.includes("ava"),
  "Pebble and the v2 Creatify ids are not in the set");
ok(DEFAULT_PERSONA.preset === "q" && DEFAULT_PERSONA.name === "Quantlys" && DEFAULT_PERSONA.voice === false,
  "hosts who never pick start on the Quantlys Q monogram, voice off");
ok(PRESETS.moss.defaultName === "Moss" && PRESETS.blink.defaultName === "Blink"
  && PRESETS.orbit.defaultName === "Orbit" && PRESETS.puff.defaultName === "Puff",
  "default names are the character names");
ok(resolvePersona(null, null).preset === "q" && resolvePersona(null, null).name === "Quantlys",
  "resolvePersona with nothing stored is the Q default");
ok(resolvePersona({ preset: "moss", name: "Moss", tone: "friendly" }, { preset: "blink", name: "Blink" }).preset === "blink",
  "meeting override wins over the host default");
ok(resolvePersona({ preset: "orbit", name: "Orbit", tone: "direct" }, null).tone === "direct",
  "host default is used when there is no meeting override");

// ── name validation ──────────────────────────────────────────────────────
ok(validateAgentName("Moss").ok === true, "a character name is valid");
ok(validateAgentName("").ok === false, "empty name is refused");
ok(validateAgentName("A".repeat(NAME_MAX)).ok === true, "24 characters is allowed");
ok(validateAgentName("A".repeat(NAME_MAX + 1)).ok === false, "25 characters is refused");
ok(validateAgentName("Moss!").ok === false, "punctuation outside . ' - is refused");
ok(validateAgentName("123").ok === false, "a name must contain a letter");
ok(validateAgentName("Host").ok === false && validateAgentName("Speaker 2").ok === false,
  "reserved and generic labels are refused");
ok(validateAgentName("Moss", ["moss"]).ok === false, "a room-name clash is refused, case-insensitively");
ok(validateAgentName("  Moss  ").ok === true && validateAgentName("  Moss  ").name === "Moss",
  "leading and trailing space is cleaned");
ok(validateAgentName("Moss: decided").ok === false || cleanAgentName("Moss: decided") === "Moss decided",
  "cleanName strips transcript punctuation before the length check");

// ── sanitising hostile frames ────────────────────────────────────────────
ok(sanitizeIncomingPersona({ preset: "moss", name: "Moss", tone: "direct" }).preset === "moss",
  "a well-formed persona survives sanitising");
ok(sanitizeIncomingPersona({ preset: "f1", name: "Ava", tone: "neutral" }).preset === "q",
  "an unknown preset becomes q");
ok(sanitizeIncomingPersona({ preset: "puff", name: "<script>alert(1)</script>", tone: "friendly" }).name === "Quantlys",
  "a markup name falls back to Quantlys");
ok(sanitizeIncomingPersona({ preset: "blink", name: "Host", tone: "neutral" }).name === "Quantlys",
  "a reserved name falls back to Quantlys");
ok(sanitizeIncomingPersona({ preset: "orbit", name: "x".repeat(400), tone: "nope" }).name === "Quantlys"
  && sanitizeIncomingPersona({ tone: "nope" }).tone === "neutral",
  "an oversized name and an unknown tone are rejected");
ok(sanitizeIncomingPersona({ preset: "moss", name: "Moss", voice: true }).voice === false,
  "voice is never taken from a broadcast frame");
ok(sanitizeIncomingPersona(null).preset === "q", "a missing frame is the default persona");

// ── expressions and reduced motion ───────────────────────────────────────
const t0 = 1_700_000_000_000;
ok(expressionFor({ agentOn: true, questionShowing: false, caughtAt: null, now: t0, reducedMotion: false }) === "listen",
  "listening: agent on and no question showing");
ok(expressionFor({ agentOn: true, questionShowing: true, caughtAt: null, now: t0, reducedMotion: false }) === "ask",
  "asking: a question card is on screen");
ok(expressionFor({ agentOn: true, questionShowing: false, caughtAt: t0, now: t0 + 1000, reducedMotion: false }) === "caught",
  "caught: a decision or answer was just captured");
ok(expressionFor({ agentOn: true, questionShowing: false, caughtAt: t0, now: t0 + CAUGHT_MS, reducedMotion: false }) === "listen",
  "caught lasts about 3 seconds, then listening");
ok(expressionFor({ agentOn: true, questionShowing: true, caughtAt: t0, now: t0 + 10, reducedMotion: true }) === "listen",
  "reduced motion stays on listening even while a question is showing");
ok(stillFor("blink", "ask") === "/character-avatars/blink-ask.jpg",
  "Blink asking still is the cropped asking face");
ok(stillFor("q", "listen") === null, "Q uses the monogram, not a character still");
ok(existsSync(new URL("../public/character-avatars/blink-ask.jpg", import.meta.url)),
  "Blink asking still is on disk");

// ── natural voice preference, voice off by default ───────────────────────
ok(DEFAULT_PERSONA.voice === false, "voice is off by default");
const voices = [
  { name: "Google US English", lang: "en-US", default: true, localService: true },
  { name: "Microsoft David", lang: "en-US", localService: true },
  { name: "Microsoft Aria Online (Natural)", lang: "en-US", localService: false },
  { name: "Google Deutsch", lang: "de-DE" },
  { name: "Samantha Enhanced", lang: "en-GB" },
];
ok(pickNaturalVoice(voices)?.name === "Microsoft Aria Online (Natural)",
  "prefers an English voice whose name indicates Natural/Online quality");
ok(pickNaturalVoice([{ name: "Fred", lang: "en-US" }, { name: "Amelie", lang: "fr-FR" }])?.name === "Fred",
  "falls back to an English voice when no quality name is present");
ok(pickNaturalVoice([]) === null, "no voices means no pick");
ok(pickNaturalVoice([{ name: "Kyoko", lang: "ja-JP", default: true }])?.name === "Kyoko",
  "if nothing English exists, the system default is used");

const mem = () => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
};
const store = mem();
ok(readVoiceOn(store) === false, "a fresh device has voice off");
writeVoiceOn(true, store);
ok(readVoiceOn(store) === true, "the listener can turn voice on for this device");
writeHostDefault({ preset: "puff", name: "Puff", tone: "friendly", voice: true }, store);
ok(readHostDefault(store).preset === "puff" && readHostDefault(store).voice === false,
  "saved host default keeps preset and name; voice stays a device toggle");
writeMeetingOverride("room1", { preset: "moss", name: "Moss", tone: "direct", voice: false }, store);
ok(loadResolvedPersona.length >= 0, "store helpers exist");
ok(HOST_PERSONA_KEY === "qm.agent.persona", "host default key is stable");
ok(readTileHidden(store) === false, "a fresh device shows the agent tile");
writeTileHidden(true, store);
ok(readTileHidden(store) === true, "Hide stores a local flag");
writeTileHidden(false, store);
ok(readTileHidden(store) === false, "the tile can be shown again after Hide");

const silent = {
  listeners: [],
  getVoices() { return []; },
  addEventListener(_t, fn) { this.listeners.push(fn); },
  removeEventListener() {},
};
const loaded = await waitForVoices(silent, 40);
ok(loaded.length === 0, "waitForVoices returns the list it has when the timeout fires first");
const emptyThenReady = {
  ready: false,
  listeners: [],
  getVoices() {
    return this.ready ? [{ name: "Microsoft Aria Online (Natural)", lang: "en-US" }] : [];
  },
  addEventListener(_t, fn) { this.listeners.push(fn); },
  removeEventListener() {},
};
const pending = waitForVoices(emptyThenReady, 200);
emptyThenReady.ready = true;
emptyThenReady.listeners.forEach((fn) => fn());
const afterEvent = await pending;
ok(afterEvent[0]?.name === "Microsoft Aria Online (Natural)",
  "an empty first getVoices() waits for voiceschanged and then prefers the natural voice");
ok(SPEECH_START_GRACE_MS > 0 && SPEECH_START_GRACE_MS < 3000,
  "held speech is cancelled quickly, before a later Leave click");

const agentSrc = readFileSync(new URL("../app/room/[room]/Agent.tsx", import.meta.url), "utf8");
ok(/Show agent/.test(agentSrc) && /writeTileHidden\(false\)/.test(agentSrc),
  "after Hide, the room offers Show agent");
ok(/AgentParticipantWindow/.test(agentSrc) && !/className=\{`qa-tile/.test(agentSrc),
  "the corner tile is replaced by a participant window");
ok(agentMotion({ expression: "listen", questionShowing: false, reducedMotion: false }) === "idle",
  "listening uses visible listening movement");
ok(agentMotion({ expression: "ask", questionShowing: true, reducedMotion: false }) === "talk",
  "asking talks and gestures");
ok(agentMotion({ expression: "ask", questionShowing: true, reducedMotion: true }) === "still",
  "reduced motion turns talking and gestures off");
ok(gridShape(1, 1280, 720).columns === 1, "one window stays one column");
ok(gridShape(2, 1280, 720).columns === 2 && gridShape(2, 1280, 720).rows === 1,
  "one person plus the agent stay side by side on a landscape stage");
ok(gridShape(2, 390, 844).columns === 1, "a portrait phone may stack two windows");
ok(gridShape(3, 1280, 720).columns === 2, "three windows, including the agent, use a two-column grid");
ok(mouthAnchor("blink").y > 0 && mouthAnchor("moss").x === 50,
  "each character has a mouth anchor on its still");
const windowSrc = readFileSync(new URL("../app/room/[room]/AgentParticipantWindow.tsx", import.meta.url), "utf8");
ok(/lk-participant-tile/.test(windowSrc) && /lk-participant-name/.test(windowSrc) && /qa-ai/.test(windowSrc),
  "the agent window uses the same participant frame, name label, and AI badge");
ok(/lk-grid-layout/.test(windowSrc),
  "the window is placed in the meeting grid");
ok(/data-qa-tiles/.test(windowSrc) && /--qa-col-count/.test(windowSrc),
  "the grid counts the agent window, which LiveKit's track list leaves out");
ok(/qa-participant-ask/.test(windowSrc) && /ask\.options/.test(windowSrc),
  "the question and its answers sit inside the agent window");
ok(/qa-listen/.test(agentSrc) && /qa-blink-listen/.test(agentSrc) && !/qa-idle 3\.6s/.test(agentSrc),
  "listening motion is a visible lean and nod, not the old 4px bob");
ok(/current && !tileVisible/.test(agentSrc),
  "the floating question card is only the fallback when the agent window is hidden");
ok(/grid-template-columns: repeat\(var\(--qa-col-count/.test(agentSrc),
  "meeting CSS lays the grid out from the tiles on screen, including the agent");
ok(/cancelAgentSpeech/.test(agentSrc),
  "the meeting view cancels speech when the question leaves or the view unmounts");
const confSrc = readFileSync(new URL("../app/room/[room]/Conference.tsx", import.meta.url), "utf8");
ok(/cancelAgentSpeech\(\)/.test(confSrc) && /onPointerDown=\{\(\) => cancelAgentSpeech\(\)\}/.test(confSrc),
  "Leave cancels speech so a held question cannot start on that click");

// ── echo filter ──────────────────────────────────────────────────────────
ok(isAgentEcho("How will you know it worked?", "How will you know it worked?") === true,
  "an identical caption is the spoken question echoing back");
ok(isAgentEcho("how will you know it worked", "How will you know it worked?") === true,
  "punctuation and case do not hide the echo");
ok(isAgentEcho("we will know it worked when people come back", "How will you know it worked?") === false,
  "NEGATIVE CONTROL: a real answer is not treated as echo");

// ── tone lines ───────────────────────────────────────────────────────────
ok(tonePromptLine("neutral") === "", "neutral adds no extra prompt line");
ok(/warmly/.test(tonePromptLine("friendly")) && /plainly/.test(tonePromptLine("direct")),
  "friendly and direct each add one wording line");
ok(acceptTone("shout") === "neutral", "tone is allow-listed");
const base = { projectName: "Apollo", artifact: "PRD", key: "users", label: "Target users",
  desc: "Who it is for.", recent: "Kiran: right.", alreadyAsked: [] };
const bare = agentQuestionPrompt(base);
const named = agentQuestionPrompt({ ...base, name: "Moss", tone: "neutral" });
ok(named.includes("Your name in this meeting is Moss") && /Never claim to be human/.test(named),
  "the prompt names the agent and forbids claiming to be human");
ok(!/warmly/.test(named) && !/No softeners/.test(named),
  "neutral does not add a tone line");
ok(agentQuestionPrompt({ ...base, name: "Moss", tone: "friendly" }).includes("Phrase it warmly"),
  "friendly adds exactly the warm line");
ok(bare.includes("Apollo") && !bare.includes("Never claim to be human"),
  "a caller that omits persona keeps today's prompt");

// ── PRD attribution on open questions only ───────────────────────────────
ok(agentLabel({ name: "Moss" }) === "Moss (AI agent)", "agent label is built after cleaning");
ok(agentLabel("Moss") === "Moss (AI agent)", "a bare name becomes the agent label");
const allowed = ["Kiran", "Priya"];
ok(matchLabel("Moss (AI agent)", [...allowed, "Moss (AI agent)"]) === "Moss (AI agent)",
  "matchLabel compares the built agent label without re-cleaning away the parentheses");
ok(matchLabel("Moss", [...allowed, "Moss (AI agent)"]) === "",
  "a human named Moss and the agent Moss (AI agent) stay distinct");
const atts = normalizeAttributions([
  { kind: "open_question", text: "How will we know it worked?", by: ["Moss (AI agent)"] },
  { kind: "decision", text: "Ship Friday", by: ["Moss (AI agent)"] },
  { kind: "requirement", text: "Receipts only", by: ["Moss (AI agent)", "Kiran"] },
  { kind: "action_item", text: "Write the copy", by: ["Moss (AI agent)"], owner: "Moss (AI agent)" },
  { kind: "open_question", text: "Who is this for?", by: ["Kiran"] },
], allowed, "Moss (AI agent)");
ok(atts.find((a) => a.text.startsWith("How will"))?.by.join() === "Moss (AI agent)",
  "the agent label is accepted on an open question");
ok(atts.find((a) => a.text === "Ship Friday")?.by.length === 0,
  "NEGATIVE CONTROL: the agent label is rejected on a decision");
ok(atts.find((a) => a.text === "Receipts only")?.by.join() === "Kiran",
  "NEGATIVE CONTROL: the agent is stripped from a requirement; the human stays");
ok(!atts.find((a) => a.text === "Write the copy")?.owner,
  "NEGATIVE CONTROL: the agent cannot own an action item");
ok(atts.find((a) => a.text.startsWith("Who is"))?.by.join() === "Kiran",
  "a human open question is unchanged");
const md = scrubInlineNames(
  "- How will we know _(raised by Moss (AI agent))_\n- Ship Friday _(raised by Moss (AI agent))_",
  allowed,
  "Moss (AI agent)"
);
ok(md.includes("raised by Moss (AI agent)"), "inline open-question mark can keep the agent label");

ok(displayAgentName({ preset: "moss", name: "Moss", tone: "neutral", voice: false }, ["Moss"]) === "Moss (AI agent) 2",
  "if someone named Moss joins later, the agent shows as Moss (AI agent) 2");

const spec = readFileSync(new URL("../docs/designs/agent-avatar-spec-v3-characters.md", import.meta.url), "utf8");
ok(/Moss/.test(spec) && /Blink keeps the question mark/.test(spec),
  "the approved v3 spec is in docs/designs");

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
