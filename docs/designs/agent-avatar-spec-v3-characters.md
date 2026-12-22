# Agent persona for Quantlys Meeting, v3: character avatars

*   **Author:** Grok Bot for Santosh Adari
*   **Status:** Approved for build on Dec 19, 2026 at 9:05 PM ET. Santosh said: "i am okay with it. go ahead and build it so i can test". Supersedes the Creatify human presets in `agent-avatar-spec.md` (v2, 2026-11-29).
*   **Date:** 2026-12-16
*   **Why it changed:** On Dec 16 Santosh attached a fluffy green creature and a small robot with green screen eyes, and asked for creative, expressive, emoji-like avatars that people are happy to see when the agent is on and asking questions. He reviewed five concepts, then expression sheets for four of them, and said "looks good".

## What stays from v2

The product behaviour in v2 stays the same unless a line below changes it:

*   The host picks a preset, names it (1–24 characters, same validation), and can set a tone of Neutral, Friendly or Direct.
*   The host default and the per-meeting override work the same way, and guests still receive the persona on the `qm-agent` data channel with `sanitizeIncomingPersona()`.
*   The agent tile is still an overlay, not a LiveKit participant, and it keeps the permanent `AI` badge.
*   PRD attribution stays "raised by <Name> (AI agent)", and only on open questions.
*   Voice: on Dec 19, 2026 at 9:06 PM ET Santosh said "Voice should be human like voice when agent ask questions". When the agent asks a question, the spoken voice should sound human-like rather than robotic. The voice remains off by default and opt-in, as in v2, unless he says it should always speak. Running cost stays $0, so use the most natural English voice available on the listener's device through the browser, preferring voices whose names indicate natural, neural, premium, or enhanced quality. Do not add a paid text-to-speech service.
*   The data model sketch is unchanged except for the preset ids.
*   The persona stays free for everyone.

## The four characters

All four are original soft-3D characters generated for this project. They are not Creatify stock, and they are not photographs of people. Default names are the character names. The host can rename any of them.

| Preset id | Default name | Look | Files |
|---|---|---|---|
| `moss` | **Moss** | Teal plush creature, cream face, two antennae tipped in amber | `character-avatars/moss.jpg`, `moss-expressions.jpg` |
| `blink` | **Blink** | Graphite desk robot, black screen, two teal eyes, amber antenna ball | `character-avatars/blink.jpg`, `blink-expressions.jpg` |
| `orbit` | **Orbit** | Deep-teal planet with an amber ring | `character-avatars/orbit.jpg`, `orbit-expressions.jpg` |
| `puff` | **Puff** | Pale cloud with a teal tint | `character-avatars/puff.jpg`, `puff-expressions.jpg` |
| `q` (default) | **Quantlys** | Neutral "Q" monogram, unchanged from v2. On Dec 19, 2026 Santosh chose this as the starting avatar for hosts who never pick one. | inline SVG |

**Alternate, not in the set:** Pebble, a sand-coloured stone (`character-avatars/pebble-alternate.jpg`). Santosh's "looks good" was on the four expression sheets, so Pebble stays out unless he swaps it in.

The old two-female, two-male split does not apply to these characters.

## Expressions

Each character has three stills, left to right on its expression sheet:

1.  **Listening.** The agent is on and no question is showing. This is the resting face.
2.  **Asking.** A question card is on screen.
3.  **Caught.** A decision or an answer was just captured. Show this for about 3 seconds, then return to listening.

These are still images swapped by state. There is no video, no lip-sync, and no per-meeting generation. If the viewer has reduced motion turned on, the tile stays on the listening still and only the existing teal ring marks a question.

Blink's asking still has a small question mark on its screen. On Dec 19, 2026 Santosh said "Blink keeps the question mark on its asking face", so it stays.

## Cost and licensing

*   **Running cost: $0.** No Creatify call happens because a meeting took place.
*   **Creatify permission is no longer a blocker** for the pictures, because these characters are not Creatify stock.
*   The concept images were generated with an image model. Before they are committed to the public MIT repo, check that the generator's terms let us redistribute them. If that check is unclear, host the files the same way v2 planned, outside git, and keep only the monogram in the repo.
*   Self-hosters should get the four characters if we can ship them. If the files stay out of the repo, self-host falls back to the monogram, as v2 described.

## Preset ids

```ts
export type PresetId = "q" | "moss" | "blink" | "orbit" | "puff";
```

The database check becomes `preset in ('q','moss','blink','orbit','puff')`. Nothing has been migrated.

Each preset points at three stills: `listen`, `ask`, and `caught`, plus a small thumbnail for the picker.

## Where the face shows

Same surfaces as v2: the host button, the guest chip, the question card, and the agent tile. The tile uses the expression that matches the moment. The picker shows the listening still and the default name. There is no "hear this voice" sample, because there is no recorded character voice.

## Open before build

1.  Approve this v3 for build: decided on Dec 19, 2026. Santosh approved it and asked to build it so he can test.
2.  Default for hosts who never choose: decided on Dec 19, 2026. Santosh said "Start on 'Q'", so they start on the "Quantlys" monogram.
3.  Voice in v1: on Dec 19, 2026 at 9:06 PM ET Santosh said "Voice should be human like voice when agent ask questions". Use a human-like voice when the agent asks questions. Keep it opt-in and off by default. Stay within the $0 budget by choosing the most natural available browser voice.
4.  Blink's question mark on the asking face: decided on Dec 19, 2026. Santosh said to keep it.

Santosh approved the build on Dec 19, 2026 so he can test it.
