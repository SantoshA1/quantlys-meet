// Local speech for the agent's question. $0: the browser's speechSynthesis
// on this device. Off unless the listener turned it on.

import { pickNaturalVoice, isAgentEcho, ECHO_WINDOW_MS, type VoiceLike } from "./agent-persona.ts";

let lastSpoken: { question: string; at: number } | null = null;
let speakGen = 0;
const speechListeners = new Set<(speaking: boolean) => void>();

function setSpeaking(speaking: boolean) {
  for (const fn of speechListeners) fn(speaking);
}

export function subscribeAgentSpeech(fn: (speaking: boolean) => void): () => void {
  speechListeners.add(fn);
  return () => { speechListeners.delete(fn); };
}

/** How long to wait for the browser to publish its voice list. */
export const VOICE_LOAD_MS = 1200;
/** If speech has not started by then, the browser held it. Cancel so a later
 *  click, such as Leave, cannot play the question. */
export const SPEECH_START_GRACE_MS = 1400;

export function markSpokenQuestion(question: string, at = Date.now()) {
  lastSpoken = { question: String(question || ""), at };
}

export function spokenQuestion(): { question: string; at: number } | null {
  return lastSpoken;
}

/** Drop a local final caption that repeats the question just spoken here. */
export function shouldDropEchoCaption(text: string, final: boolean, now = Date.now()): boolean {
  if (!final || !lastSpoken) return false;
  if (now - lastSpoken.at > ECHO_WINDOW_MS || now < lastSpoken.at) return false;
  return isAgentEcho(text, lastSpoken.question);
}

export function cancelAgentSpeech() {
  speakGen += 1;
  setSpeaking(false);
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  try { window.speechSynthesis.cancel(); } catch { /* already stopped */ }
}

type SynthLike = {
  getVoices: () => VoiceLike[];
  addEventListener?: (type: string, fn: () => void) => void;
  removeEventListener?: (type: string, fn: () => void) => void;
  onvoiceschanged?: ((ev: Event) => void) | null;
};

/** getVoices() is often empty on the first call. Wait for voiceschanged. */
export function waitForVoices(
  synth: SynthLike | null | undefined,
  timeoutMs = VOICE_LOAD_MS
): Promise<VoiceLike[]> {
  if (!synth) return Promise.resolve([]);
  const ready = synth.getVoices() || [];
  if (ready.length) return Promise.resolve(ready);
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      synth.removeEventListener?.("voiceschanged", finish);
      resolve(synth.getVoices() || []);
    };
    synth.addEventListener?.("voiceschanged", finish);
    setTimeout(finish, timeoutMs);
  });
}

/** Call from the click that turns voice on, so a later question can speak
 *  without waiting for an unrelated gesture. Speaks nothing audible. */
export function unlockAgentSpeech() {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  try {
    const utter = new SpeechSynthesisUtterance(" ");
    utter.volume = 0;
    window.speechSynthesis.speak(utter);
  } catch { /* the question path still tries */ }
}

export async function speakQuestionAloud(
  question: string,
  stillWanted: () => boolean = () => true
): Promise<boolean> {
  const text = String(question || "").trim();
  if (!text) return false;
  if (typeof window === "undefined" || !window.speechSynthesis) return false;
  const gen = ++speakGen;
  try {
    const voices = await waitForVoices(window.speechSynthesis);
    if (gen !== speakGen || !stillWanted()) return false;
    const pick = pickNaturalVoice(voices);
    const utter = new SpeechSynthesisUtterance(text);
    if (pick) utter.voice = pick as SpeechSynthesisVoice;
    utter.lang = (pick && pick.lang) || "en-US";
    utter.rate = 1;
    let started = false;
    utter.onstart = () => {
      if (gen !== speakGen) return;
      started = true;
      markSpokenQuestion(text);
      setSpeaking(true);
    };
    utter.onend = () => { if (gen === speakGen) setSpeaking(false); };
    utter.onerror = () => { if (gen === speakGen) setSpeaking(false); };
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
    window.setTimeout(() => {
      if (gen !== speakGen || started) return;
      // Held speech must not survive until Leave or another click.
      try { window.speechSynthesis.cancel(); } catch { /* already stopped */ }
    }, SPEECH_START_GRACE_MS);
    return true;
  } catch {
    return false;
  }
}
