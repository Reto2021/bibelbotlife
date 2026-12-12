import { useCallback, useEffect, useRef, useState } from "react";

const STT_URL = `${import.meta.env["VITE_SUPABASE_URL"]}/functions/v1/elevenlabs-stt`;
const MAX_SECONDS = 120;

export type DictationError = "unsupported" | "blocked" | "failed" | "empty";

type Options = {
  language: string;
  onText: (text: string) => void;
  onError: (error: DictationError) => void;
};

/** Record a voice note, transcribe it and hand back the text (dictation mode). */
export function useDictation({ language, onText, onError }: Options) {
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const callbacks = useRef({ onText, onError, language });
  callbacks.current = { onText, onError, language };

  const clearTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const stop = useCallback(() => {
    clearTimer();
    setIsRecording(false);
    setSeconds(0);
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }, []);

  const start = useCallback(async () => {
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      callbacks.current.onError("unsupported");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      callbacks.current.onError("blocked");
      return;
    }
    const mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/mp4";
    const recorder = new MediaRecorder(stream, { mimeType });
    chunksRef.current = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = async () => {
      stream.getTracks().forEach((track) => track.stop());
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType });
      if (blob.size < 1000) {
        callbacks.current.onError("empty");
        return;
      }
      setIsTranscribing(true);
      try {
        const form = new FormData();
        form.append("audio", blob, mimeType === "audio/webm" ? "recording.webm" : "recording.mp4");
        form.append("language", callbacks.current.language);
        const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
        const resp = await fetch(STT_URL, {
          method: "POST",
          headers: { apikey: key, Authorization: `Bearer ${key}` },
          body: form,
        });
        if (!resp.ok) throw new Error(String(resp.status));
        const data = (await resp.json()) as { text?: string };
        const text = data.text?.trim();
        if (text) callbacks.current.onText(text);
        else callbacks.current.onError("empty");
      } catch {
        callbacks.current.onError("failed");
      } finally {
        setIsTranscribing(false);
      }
    };
    recorderRef.current = recorder;
    recorder.start();
    setSeconds(0);
    setIsRecording(true);
    timerRef.current = setInterval(() => {
      setSeconds((s) => {
        if (s + 1 >= MAX_SECONDS) stop();
        return s + 1;
      });
    }, 1000);
  }, [stop]);

  useEffect(
    () => () => {
      clearTimer();
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    },
    [],
  );

  return { isRecording, isTranscribing, seconds, start, stop };
}
