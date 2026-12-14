import { GEMINI_LIVE_MODEL, geminiClientMessage, geminiVoice } from "./gemini-live-protocol";
import { bibleTools, conversationInstructionsFor, openingInstructionsFor, parseVoiceProfile, runBibleTool, type VoiceProfile } from "./live-bible.server";
import { validateLiveUpgrade, type LiveSocket, type LiveExecutionContext } from "./live-relay.server";

export const GEMINI_SOCKET_URL = "https://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
export type GeminiConnector = () => Promise<LiveSocket>;
type WorkerSocket = WebSocket & { accept(): void };
declare const WebSocketPair: { new (): { 0: WorkerSocket; 1: WorkerSocket } };

function wrapSocket(socket: WorkerSocket): LiveSocket {
  return {
    get readyState() { return socket.readyState; },
    send: (data) => socket.send(data),
    close: (code, reason) => socket.close(code, reason),
    onMessage: (handler) => socket.addEventListener("message", (event) => handler(event.data)),
    onClose: (handler) => socket.addEventListener("close", handler),
    onError: (handler) => socket.addEventListener("error", handler),
  };
}

async function connectWorker(): Promise<LiveSocket> {
  const key = process.env["GOOGLE_API_KEY"];
  if (!key) throw new Error("Google Live is not configured");
  const response = await fetch(GEMINI_SOCKET_URL, { headers: { Upgrade: "websocket", "x-goog-api-key": key } });
  const socket = (response as Response & { webSocket?: WorkerSocket }).webSocket;
  if (!socket) throw new Error("Google Live connection rejected");
  socket.accept();
  return wrapSocket(socket);
}

export function handleGeminiRequest(request: Request): Response {
  const rejected = validateLiveUpgrade(request);
  if (rejected) return rejected;
  if (!process.env["GOOGLE_API_KEY"]) return new Response("Google Live is not configured", { status: 503 });
  const pair = new WebSocketPair();
  pair[1].accept();
  const waitUntil = (request as Request & Partial<LiveExecutionContext>).waitUntil;
  bindGeminiConnection(wrapSocket(pair[1]), connectWorker, waitUntil ? { waitUntil } : undefined);
  return new Response(null, { status: 101, webSocket: pair[0] } as ResponseInit & { webSocket: WebSocket });
}

/** The client can send audio, never provider settings, keys or arbitrary tools. */
export function bindGeminiConnection(browser: LiveSocket, connect: GeminiConnector, execution?: LiveExecutionContext): void {
  let upstream: LiveSocket | undefined;
  let starting = false;
  let ready = false;
  let closed = false;
  let profile: VoiceProfile = parseVoiceProfile(undefined, undefined);
  const cancelled = new Set<string>();
  let lastHeartbeat = Date.now();
  const watchdog = setInterval(() => {
    if (Date.now() - lastHeartbeat > 15000) finish();
  }, 5000);
  const send = (event: Record<string, unknown>) => {
    if (!closed && browser.readyState === 1) browser.send(JSON.stringify(event));
  };
  const run = (task: Promise<unknown>) => { if (execution) execution.waitUntil(task); else void task; };
  function finish(error?: string) {
    if (closed) return;
    if (error) send({ type: "app.error", error: { message: error } });
    send({ type: "app.closed" });
    closed = true;
    clearInterval(watchdog);
    upstream?.close(1000, "Call ended");
    browser.close(1000, "Call ended");
  }

  async function providerMessage(raw: unknown) {
    if (closed) return;
    const data = typeof raw === "string" ? raw : ArrayBuffer.isView(raw) ? new TextDecoder().decode(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)) : raw instanceof ArrayBuffer ? new TextDecoder().decode(raw) : raw instanceof Blob ? await raw.text() : "";
    const event = JSON.parse(data) as {
      setupComplete?: object;
      error?: object;
      goAway?: object;
      toolCallCancellation?: { ids?: string[] };
      toolCall?: { functionCalls?: Array<{ id?: string; name?: string; args?: unknown }> };
      serverContent?: { interrupted?: boolean; turnComplete?: boolean; inputTranscription?: { text?: string }; outputTranscription?: { text?: string }; modelTurn?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> } };
    };
    if (event.error) return finish("Google konnte das Gespräch nicht starten. Prüfe den Zugang und das Kontingent bei Google.");
    if (event.goAway) return finish("Google hat das Gespräch beendet. Du kannst ein neues Gespräch starten.");
    if (event.setupComplete) {
      ready = true;
      send({ type: "app.connected" });
      upstream?.send(JSON.stringify({ clientContent: { turns: [{ role: "user", parts: [{ text: openingInstructionsFor(profile) }] }], turnComplete: true } }));
    }
    const content = event.serverContent;
    if (content?.interrupted) send({ type: "audio.interrupted" });
    if (content?.inputTranscription?.text) send({ type: "session.input_transcript.delta", delta: content.inputTranscription.text });
    if (content?.outputTranscription?.text) send({ type: "session.output_transcript.delta", delta: content.outputTranscription.text });
    for (const part of content?.modelTurn?.parts ?? []) {
      if (part.inlineData?.data && part.inlineData.mimeType?.startsWith("audio/pcm")) send({ type: "audio.chunk", data: part.inlineData.data, rate: 24000 });
    }
    if (content?.turnComplete) send({ type: "audio.turn.complete" });
    for (const id of event.toolCallCancellation?.ids ?? []) cancelled.add(id);
    const calls = event.toolCall?.functionCalls ?? [];
    if (calls.length) {
      send({ type: "app.delegation.pending" });
      for (const call of calls) {
        if (!call.id || !call.name || closed) continue;
        let response: unknown;
        try { response = JSON.parse(await runBibleTool(call.name, JSON.stringify(call.args ?? {}), profile)); }
        catch { response = { verses: [], note: "Lookup failed. No verified wording available; do not quote from memory." }; }
        if (!closed && !cancelled.has(call.id)) upstream?.send(JSON.stringify({ toolResponse: { functionResponses: [{ id: call.id, name: call.name, response }] } }));
        cancelled.delete(call.id);
      }
      send({ type: "app.delegation.done" });
    }
  }

  browser.onMessage((raw) => {
    run((async () => {
      if (closed || typeof raw !== "string" || raw.length > 20000) return;
      const parsed = geminiClientMessage.safeParse(JSON.parse(raw));
      if (!parsed.success) return finish("Ungültige Sprachnachricht.");
      const message = parsed.data;
      if (message.type === "stop") return finish();
      if (message.type === "heartbeat") { lastHeartbeat = Date.now(); return; }
      if (message.type === "audio") {
        if (ready) upstream?.send(JSON.stringify({ realtimeInput: { audio: { data: message.data, mimeType: "audio/pcm;rate=16000" } } }));
        return;
      }
      if (starting) return;
      starting = true;
      profile = parseVoiceProfile(message.companion, message.language);
      const socket = await connect();
      if (closed) { socket.close(1000, "Call ended during startup"); return; }
      upstream = socket;
      socket.onClose(() => finish(ready ? undefined : "Google hat die Verbindung abgelehnt. Prüfe deinen Zugang und das Kontingent."));
      socket.onError(() => finish("Die Verbindung zu Google wurde unterbrochen."));
      socket.onMessage((data) => { run(providerMessage(data).catch(() => finish("Das Google-Gespräch konnte nicht fortgesetzt werden."))); });
      // Google Schema is a subset of JSON Schema; validation limits remain in runBibleTool.
      const tools = bibleTools.map(({ name, description, parameters }) => ({
        name, description,
        parameters: { type: "OBJECT", required: parameters.required,
          properties: Object.fromEntries(Object.entries(parameters.properties).map(([key, value]) => [key, { type: value.type.toUpperCase() }])) },
      }));
      socket.send(JSON.stringify({ setup: {
        model: GEMINI_LIVE_MODEL,
        generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: geminiVoice(profile.companion) } } } },
        systemInstruction: { parts: [{ text: conversationInstructionsFor(profile) + "\nUse find_verses and get_passage directly for the backend lookups described above. Only quote wording returned by those tools. If no matching translation is returned, clearly label your paraphrase." }] },
        tools: [{ functionDeclarations: tools }],
        inputAudioTranscription: {}, outputAudioTranscription: {},
      } }));
    })().catch(() => finish("Google konnte nicht verbunden werden. Prüfe den Google-Zugang und versuche es erneut.")));
  });
  browser.onClose(() => finish());
  browser.onError(() => finish());
}