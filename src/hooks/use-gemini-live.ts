import { useCallback, useEffect, useRef, useState } from "react";
import type { LiveEvent } from "./use-live-voice";
import { pcm16, resampleAudio } from "@/lib/gemini-live-protocol";

type Status = "idle" | "connecting" | "connected" | "stopping" | "closed";
const initial = { status: "idle" as Status, error: null as string | null, hasConnected: false, muted: false, playbackBlocked: false };

/** Native streaming audio, not a transcription → text chat → TTS chain. */
export function useGeminiLive(options: { getStartParams: () => { companion: string; language: string }; onEvent: (event: LiveEvent) => void }) {
  const [state, setState] = useState(initial);
  const audioRef = useRef<HTMLAudioElement>(null);
  const latest = useRef(options);
  latest.current = options;
  const active = useRef<ReturnType<typeof createCall> | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; active.current?.stop(); active.current = null; };
  }, []);
  const start = useCallback(() => {
    if (!mounted.current || active.current || !audioRef.current) return;
    const call = createCall(audioRef.current, latest.current.getStartParams(), (event) => {
      if (!mounted.current || active.current !== call) return;
      if (event.type === "app.connected") setState((prev) => ({ ...prev, status: "connected", hasConnected: true }));
      if (event.type === "app.closed") { active.current = null; setState((prev) => ({ ...prev, status: "closed", muted: false, playbackBlocked: false })); }
      if (event.type === "app.error") setState((prev) => ({ ...prev, error: event.error?.message ?? "Google-Verbindung fehlgeschlagen." }));
      if (event.type === "app.playback.blocked") setState((prev) => ({ ...prev, playbackBlocked: true }));
      if (event.type === "app.playback.resumed") setState((prev) => ({ ...prev, playbackBlocked: false }));
      latest.current.onEvent(event);
    });
    active.current = call;
    setState({ ...initial, status: "connecting" });
    void call.start();
  }, []);
  const stop = useCallback(() => { active.current?.stop(); }, []);
  const setMuted = useCallback((muted: boolean) => { if (active.current) { active.current.setMuted(muted); setState((prev) => ({ ...prev, muted })); } }, []);
  const resumePlayback = useCallback(() => { void active.current?.resumePlayback(); }, []);
  return { ...state, audioRef, start, stop, setMuted, resumePlayback };
}

function createCall(audio: HTMLAudioElement, params: { companion: string; language: string }, emit: (event: LiveEvent) => void) {
  let closed = false;
  let connected = false;
  let socket: WebSocket | undefined;
  let microphone: MediaStream | undefined;
  let context: AudioContext | undefined;
  let inputContext: AudioContext | undefined;
  let worklet: AudioWorkletNode | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let nextPlayback = 0;
  const sources = new Set<AudioBufferSourceNode>();
  let destination: MediaStreamAudioDestinationNode | undefined;
  let muted = false;

  function clearPlayback() {
    for (const source of sources) { try { source.stop(); } catch { /* already ended */ } }
    sources.clear();
    nextPlayback = 0;
  }
  function stop() {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    clearPlayback();
    worklet?.disconnect();
    microphone?.getTracks().forEach((track) => track.stop());
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "stop" }));
    socket?.close();
    void context?.close().catch(() => {});
    void inputContext?.close().catch(() => {});
    audio.pause();
    audio.srcObject = null;
    window.removeEventListener("pagehide", stop);
    emit({ type: "app.closed" });
  }
  function fail(message: string) { if (!closed) emit({ type: "app.error", error: { message } }); stop(); }
  async function resumePlayback() {
    try {
      await context?.resume();
      await inputContext?.resume();
      await audio.play();
      emit({ type: "app.playback.resumed" });
    } catch { emit({ type: "app.playback.blocked" }); }
  }
  function playChunk(data: string, rate: number) {
    if (!context || !destination || closed) return;
    const bytes = atob(data);
    const buffer = context.createBuffer(1, Math.floor(bytes.length / 2), rate);
    const output = buffer.getChannelData(0);
    for (let i = 0; i < output.length; i++) {
      const value = bytes.charCodeAt(i * 2) | (bytes.charCodeAt(i * 2 + 1) << 8);
      output[i] = (value >= 32768 ? value - 65536 : value) / 32768;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(destination);
    sources.add(source);
    source.onended = () => sources.delete(source);
    const when = Math.max(context.currentTime + 0.015, nextPlayback);
    source.start(when);
    nextPlayback = when + buffer.duration;
    if (audio.paused) void resumePlayback();
  }
  async function start() {
    window.addEventListener("pagehide", stop);
    try {
      // Audio permission and contexts start from the user's button press.
      context = new AudioContext({ sampleRate: 24000 });
      inputContext = new AudioContext({ sampleRate: 16000 });
      await Promise.all([context.resume(), inputContext.resume()]);
      if (closed) return;
      destination = context.createMediaStreamDestination();
      audio.srcObject = destination.stream;
      void resumePlayback();
      microphone = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      if (closed) { microphone.getTracks().forEach((track) => track.stop()); return; }
      // Chunked capture in a worklet; a muted track sends silence for interruption detection.
      const processor = `class Capture extends AudioWorkletProcessor {
        constructor() { super(); this.chunk = new Float32Array(1024); this.offset = 0; }
        process(inputs) {
          const input = inputs[0]?.[0];
          if (input) for (const sample of input) {
            this.chunk[this.offset++] = sample;
            if (this.offset === 1024) { this.port.postMessage(this.chunk); this.chunk = new Float32Array(1024); this.offset = 0; }
          }
          return true;
        }
      } registerProcessor('bible-gemini-capture', Capture);`;
      const url = URL.createObjectURL(new Blob([processor], { type: "text/javascript" }));
      try { await inputContext.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
      if (closed) return;
      worklet = new AudioWorkletNode(inputContext, "bible-gemini-capture");
      inputContext.createMediaStreamSource(microphone).connect(worklet);
      const silent = inputContext.createGain();
      silent.gain.value = 0;
      worklet.connect(silent).connect(inputContext.destination);
      worklet.port.onmessage = (event: MessageEvent<Float32Array>) => {
        if (!connected || closed || socket?.readyState !== WebSocket.OPEN) return;
        if (socket.bufferedAmount > 256 * 1024) { fail("Die Verbindung ist zu langsam. Bitte starte das Gespräch erneut."); return; }
        const samples = resampleAudio(event.data, inputContext?.sampleRate ?? 16000);
        const pcm = pcm16(muted ? new Float32Array(samples.length) : samples);
        let binary = "";
        for (const value of pcm) binary += String.fromCharCode(value & 255, (value >> 8) & 255);
        socket.send(JSON.stringify({ type: "audio", data: btoa(binary), rate: 16000 }));
      };
      const endpoint = new URL("/api/live-gemini", window.location.href);
      endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(endpoint);
      socket.onopen = () => {
        if (closed) return;
        socket?.send(JSON.stringify({ type: "start", ...params }));
        heartbeat = setInterval(() => {
          if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "heartbeat" }));
        }, 1000);
      };
      socket.onmessage = (message) => {
        if (closed) return;
        try {
          const event = JSON.parse(String(message.data)) as LiveEvent;
          if (event.type === "app.connected") connected = true;
          if (event.type === "audio.interrupted") clearPlayback();
          if (event.type === "audio.chunk" && typeof event["data"] === "string") playChunk(event["data"], 24000);
          if (event.type === "app.closed") { stop(); return; }
          emit(event);
        } catch { fail("Die Sprachverbindung konnte nicht fortgesetzt werden."); }
      };
      socket.onerror = () => fail("Google konnte nicht verbunden werden. Bitte prüfe deinen Zugang und versuche es erneut.");
      socket.onclose = () => { if (!closed) { if (!connected) fail("Google hat die Verbindung nicht angenommen."); else stop(); } };
    } catch { fail("Das Gespräch konnte nicht starten. Bitte erlaube den Mikrofonzugriff und prüfe deine Verbindung."); }
  }
  return { start, stop, setMuted(value: boolean) { muted = value; microphone?.getAudioTracks().forEach((track) => { track.enabled = !value; }); }, resumePlayback };
}