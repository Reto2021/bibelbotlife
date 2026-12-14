import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, PhoneOff, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import leaImg from "@/assets/companions/lea.jpg";
import jonasImg from "@/assets/companions/jonas.jpg";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useLiveVoice, type LiveEvent } from "@/hooks/use-live-voice";
import { useGeminiLive } from "@/hooks/use-gemini-live";

const STORAGE_KEY = "bibelbot-companion";
type Persona = "lea" | "jonas";
const PERSONAS: Record<Persona, { name: string; img: string }> = {
  lea: { name: "Lea", img: leaImg },
  jonas: { name: "Jonas", img: jonasImg },
};

interface VoiceModeProps {
  open: boolean;
  onClose: () => void;
  /** Kept for existing callers; the call always speaks as Lea or Jonas. */
  botName?: string;
}

/** Live spoken conversation with Lea or Jonas (GPT Live over WebRTC). */
export function VoiceMode({ open, onClose }: VoiceModeProps) {
  const { t, i18n } = useTranslation();
  const [persona, setPersona] = useState<Persona>("lea");
  const [provider, setProvider] = useState<"gpt" | "gemini">("gpt");
  const [userText, setUserText] = useState("");
  const [botText, setBotText] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const lastSpeaker = useRef<"user" | "assistant" | null>(null);
  const personaRef = useRef(persona);
  personaRef.current = persona;

  useEffect(() => {
    if (!open) return;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === "lea" || saved === "jonas") setPersona(saved);
    } catch {
      /* storage unavailable */
    }
  }, [open]);

  const onEvent = useCallback((event: LiveEvent) => {
    const delta = typeof event["delta"] === "string" ? event["delta"] : "";
    if (event.type === "session.input_transcript.delta" && delta) {
      setUserText((prev) => (lastSpeaker.current === "user" ? prev + delta : delta));
      lastSpeaker.current = "user";
    } else if (event.type === "session.output_transcript.delta" && delta) {
      setBotText((prev) => (lastSpeaker.current === "assistant" ? prev + delta : delta));
      lastSpeaker.current = "assistant";
    } else if (event.type === "app.delegation.pending") {
      setLookingUp(true);
    } else if (event.type === "app.delegation.done") {
      setLookingUp(false);
    } else if (event.type === "app.greeting.error") {
      setNotice("greeting");
    }
  }, []);

  const gptVoice = useLiveVoice({
    onEvent,
    getStartParams: () => ({ companion: personaRef.current, language: i18n.language || "de" }),
  });
  const geminiVoice = useGeminiLive({
    onEvent,
    getStartParams: () => ({ companion: personaRef.current, language: i18n.language || "de" }),
  });
  const voice = provider === "gemini" ? geminiVoice : gptVoice;
  const { status, stop } = voice;
  const idle = status === "idle" || status === "closed";

  // Closing the overlay ends the call.
  useEffect(() => {
    if (!open) stop();
  }, [open, stop]);

  // Drive the orb from the companion's real voice level.
  useEffect(() => {
    if (status !== "connected") {
      setLevel(0);
      return;
    }
    const stream = voice.audioRef.current?.srcObject;
    if (!(stream instanceof MediaStream)) return;
    let frame = 0;
    let context: AudioContext | undefined;
    try {
      context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      context.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const value of data) sum += (value - 128) ** 2;
        setLevel(Math.min(1, Math.sqrt(sum / data.length) / 40));
        frame = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      /* visual only */
    }
    return () => {
      cancelAnimationFrame(frame);
      void context?.close().catch(() => {});
    };
  }, [status, voice.audioRef]);

  const startCall = () => {
    setUserText("");
    setBotText("");
    setLookingUp(false);
    setNotice(null);
    lastSpeaker.current = null;
    try {
      localStorage.setItem(STORAGE_KEY, persona);
    } catch {
      /* storage unavailable */
    }
    voice.start();
  };

  const name = PERSONAS[persona].name;
  const statusText = (() => {
    if (status === "connecting") return t("liveVoice.connecting", { defaultValue: "Verbindung wird aufgebaut …" });
    if (status === "stopping") return t("liveVoice.ending", { defaultValue: "Gespräch wird beendet …" });
    if (status === "connected") {
      if (voice.muted) return t("liveVoice.muted", { defaultValue: "Mikrofon ist stumm" });
      if (lookingUp) return t("liveVoice.lookingUp", { defaultValue: "{{name}} schlägt in der Bibel nach …", name });
      return botText || t("liveVoice.listening", { defaultValue: "{{name}} hört dir zu. Sprich einfach.", name });
    }
    if (status === "closed" && voice.hasConnected && !voice.error)
      return t("liveVoice.ended", { defaultValue: "Gespräch beendet. Schön, dass du da warst." });
    return t("liveVoice.intro", {
      defaultValue: "Ein echtes Gespräch: Du sprichst, {{name}} antwortet sofort. Du kannst jederzeit unterbrechen.",
      name,
    });
  })();

  return (
    <>
      {/* Stays mounted so the call's sound is never cut off by a re-render. */}
      <audio ref={gptVoice.audioRef} autoPlay playsInline className="hidden" />
      <audio ref={geminiVoice.audioRef} autoPlay playsInline className="hidden" />
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("liveVoice.title", { defaultValue: "Gespräch mit {{name}}", name })}
          className="fixed inset-0 z-[60] bg-background/95 backdrop-blur-md flex flex-col items-center justify-center p-6 animate-in fade-in duration-300"
        >
          <button
            onClick={onClose}
            className="absolute top-6 right-6 text-muted-foreground hover:text-foreground transition-colors"
            aria-label={t("liveVoice.close", { defaultValue: "Sprachgespräch schliessen" })}
          >
            <X className="h-6 w-6" />
          </button>

          <div className="flex flex-col items-center text-center max-w-md w-full gap-7">
            <h2 className="text-2xl font-semibold text-foreground">
              {t("liveVoice.title", { defaultValue: "Gespräch mit {{name}}", name })}
            </h2>

            {idle && (
              <fieldset className="w-full space-y-2">
                <legend className="w-full text-sm text-muted-foreground mb-2">
                  {t("liveVoice.provider", { defaultValue: "Gesprächstechnologie" })}
                </legend>
                <div className="grid grid-cols-2 gap-2">
                  {(["gpt", "gemini"] as const).map((id) => (
                    <label key={id} className={cn("cursor-pointer rounded-xl border px-3 py-3 text-sm", provider === id ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground")}>
                      <input type="radio" name="live-provider" value={id} checked={provider === id} onChange={() => { setProvider(id); setUserText(""); setBotText(""); setLookingUp(false); }} className="mr-2 accent-primary" />
                      {id === "gpt" ? "GPT Live" : "Gemini Live"}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <p className="text-xs text-muted-foreground -mt-3">
              {provider === "gemini"
                ? t("liveVoice.googleNotice", { defaultValue: "Gemini 4 Live · Mit dem Start wird dein Audio an Google gesendet. Abrechnung über das Google-Konto des Betreibers." })
                : t("liveVoice.gptNotice", { defaultValue: "GPT Live 1.1 · Das bisherige Sprachgespräch bleibt verfügbar." })}
            </p>

            {idle && (
              <div
                className="flex gap-2"
                role="radiogroup"
                aria-label={t("companion.choose", { defaultValue: "Wer soll dich begleiten?" })}
              >
                {(Object.keys(PERSONAS) as Persona[]).map((id) => (
                  <button
                    key={id}
                    role="radio"
                    aria-checked={persona === id}
                    onClick={() => setPersona(id)}
                    className={cn(
                      "rounded-full border px-4 py-1.5 text-sm transition-colors",
                      persona === id
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {PERSONAS[id].name}
                  </button>
                ))}
              </div>
            )}

            <div className="relative h-52 w-52 flex items-center justify-center" aria-hidden="true">
              <div
                className={cn(
                  "absolute inset-0 rounded-full bg-primary/25 blur-2xl transition-transform duration-150",
                  status === "connecting" && "animate-pulse",
                )}
                style={{ transform: `scale(${0.85 + level * 0.7})` }}
              />
              <div
                className="absolute inset-5 rounded-full bg-primary/30 blur-md transition-transform duration-100"
                style={{ transform: `scale(${0.95 + level * 0.35})` }}
              />
              <img
                src={PERSONAS[persona].img}
                alt=""
                className="relative h-32 w-32 rounded-full object-cover object-top shadow-[0_8px_40px_hsl(var(--primary)/0.45)] ring-2 ring-primary/40"
              />
            </div>

            <div className="min-h-[5.5rem] w-full" aria-live="polite">
              {userText && status === "connected" && (
                <p className="text-xs text-muted-foreground mb-2 line-clamp-2">
                  {t("liveVoice.you", { defaultValue: "Du" })}: {userText}
                </p>
              )}
              <p role="status" className="text-foreground leading-relaxed line-clamp-5">
                {statusText}
              </p>
              {voice.error && (
                <p role="alert" className="mt-3 text-sm text-destructive">
                  {t("liveVoice.error", {
                    defaultValue: "Das Gespräch konnte nicht verbunden werden. Bitte nochmals starten.",
                  })}
                </p>
              )}
              {notice === "greeting" && !voice.error && status === "connected" && !botText && (
                <p className="mt-3 text-sm text-muted-foreground">
                  {t("liveVoice.speakFirst", { defaultValue: "Sag einfach Hallo, dann geht es los." })}
                </p>
              )}
            </div>

            <div className="flex items-center gap-4">
              {idle ? (
                <Button onClick={startCall} size="lg" className="rounded-full px-7">
                  <Mic className="h-5 w-5 mr-2" />
                  {voice.hasConnected || voice.error
                    ? t("liveVoice.restart", { defaultValue: "Neues Gespräch starten" })
                    : t("liveVoice.start", { defaultValue: "Gespräch starten" })}
                </Button>
              ) : (
                <>
                  {voice.playbackBlocked && (
                    <Button onClick={voice.resumePlayback} size="lg" className="rounded-full">
                      {t("liveVoice.play", { defaultValue: "Ton einschalten" })}
                    </Button>
                  )}
                  <Button
                    variant={voice.muted ? "secondary" : "outline"}
                    size="lg"
                    onClick={() => voice.setMuted(!voice.muted)}
                    disabled={status !== "connected"}
                    className="rounded-full h-14 w-14 p-0"
                    aria-label={
                      voice.muted
                        ? t("liveVoice.unmute", { defaultValue: "Mikrofon einschalten" })
                        : t("liveVoice.mute", { defaultValue: "Mikrofon stumm schalten" })
                    }
                  >
                    {voice.muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                  </Button>
                  <Button
                    variant="destructive"
                    size="lg"
                    onClick={voice.stop}
                    disabled={status === "stopping"}
                    className="rounded-full h-14 w-14 p-0"
                    aria-label={t("liveVoice.end", { defaultValue: "Gespräch beenden" })}
                  >
                    <PhoneOff className="h-5 w-5" />
                  </Button>
                </>
              )}
            </div>

            <p className="text-[11px] text-muted-foreground/80 max-w-xs">
              {t("liveVoice.footer", {
                defaultValue:
                  "{{name}} ist eine erfundene Figur, die Stimme kommt von einem Computerprogramm. Anonym, ohne Anmeldung. In Not: Telefon 143.",
                name,
              })}
            </p>
          </div>
        </div>
      )}
    </>
  );
}
