// Local speech for the agent's question. $0: the browser's speechSynthesis
// on this device. Off unless the listener turned it on.

import { pickNaturalVoice, isAgentEcho, ECHO_WINDOW_MS } from "./agent-persona.ts";

let lastSpoken: { question: string; at: number } | null = null;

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

export function speakQuestionAloud(question: string): boolean {
  const text = String(question || "").trim();
  if (!text) return false;
  if (typeof window === "undefined" || !window.speechSynthesis) return false;
  try {
    const voices = window.speechSynthesis.getVoices() || [];
    const pick = pickNaturalVoice(voices);
    const utter = new SpeechSynthesisUtterance(text);
    if (pick) utter.voice = pick as SpeechSynthesisVoice;
    utter.lang = (pick && pick.lang) || "en-US";
    utter.rate = 1;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
    markSpokenQuestion(text);
    return true;
  } catch {
    return false;
  }
}
