import { z } from "zod";

export const GEMINI_LIVE_MODEL = "models/gemini-4-live";
export const geminiClientMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("start"), companion: z.enum(["lea", "jonas"]), language: z.string().regex(/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/) }),
  z.object({ type: z.literal("audio"), data: z.string().min(1).max(16000).regex(/^[A-Za-z0-9+/]+={0,2}$/), rate: z.literal(16000) }),
  z.object({ type: z.literal("heartbeat") }),
  z.object({ type: z.literal("stop") }),
]);

export function geminiVoice(companion: string): string {
  return companion === "jonas" ? "Charon" : "Aoede";
}

export function pcm16(samples: Float32Array): Int16Array {
  return Int16Array.from(samples, (sample) => {
    const clamped = Math.max(-1, Math.min(1, sample));
    return Math.round(clamped * (clamped < 0 ? 32768 : 32767));
  });
}

export function resampleAudio(samples: Float32Array, inputRate: number, outputRate = 16000): Float32Array {
  if (inputRate === outputRate) return samples;
  const ratio = inputRate / outputRate;
  const result = new Float32Array(Math.floor(samples.length / ratio));
  for (let i = 0; i < result.length; i++) {
    const index = i * ratio;
    const low = Math.floor(index);
    const fraction = index - low;
    result[i] = (samples[low] ?? 0) * (1 - fraction) + (samples[low + 1] ?? samples[low] ?? 0) * fraction;
  }
  return result;
}