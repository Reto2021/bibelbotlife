import { describe, expect, it } from "vitest";
import { geminiClientMessage, geminiVoice, pcm16, resampleAudio } from "../lib/gemini-live-protocol";

describe("Gemini Live audio and caller boundaries", () => {
  it("keeps Lea and Jonas on distinct voices", () => {
    expect(geminiVoice("lea")).toBe("Aoede");
    expect(geminiVoice("jonas")).toBe("Charon");
  });
  it("accepts persona and language but rejects unknown companions", () => {
    expect(geminiClientMessage.safeParse({ type: "start", companion: "jonas", language: "de-CH" }).success).toBe(true);
    expect(geminiClientMessage.safeParse({ type: "start", companion: "unknown", language: "de" }).success).toBe(false);
  });
  it("clips input PCM to the signed 16 bit range", () => {
    expect(Array.from(pcm16(new Float32Array([-2, -1, 0, 1, 2])))).toEqual([-32768, -32768, 0, 32767, 32767]);
  });
  it("resamples 48 kHz microphone input to 16 kHz", () => {
    expect(Array.from(resampleAudio(new Float32Array([0, 1, 2, 3, 4, 5]), 48000))).toEqual([0, 3]);
  });
  it("rejects arbitrary provider commands and oversized audio", () => {
    expect(geminiClientMessage.safeParse({ type: "setup", model: "other" }).success).toBe(false);
    expect(geminiClientMessage.safeParse({ type: "audio", data: "A".repeat(16001), rate: 16000 }).success).toBe(false);
  });
});