import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LiveSocket } from "../lib/live-relay.server";

vi.mock("../lib/live-relay.server", () => ({ validateLiveUpgrade: vi.fn(() => null) }));
vi.mock("../lib/live-bible.server", () => ({
  parseVoiceProfile: (companion: string, language: string) => ({ companion, language }),
  conversationInstructionsFor: () => "Only quote verified verses.",
  openingInstructionsFor: () => "Introduce yourself as Jonas in German.",
  bibleTools: [{ name: "get_passage", description: "Look up a verse", parameters: { type: "object", required: ["chapter"], additionalProperties: false, properties: { chapter: { type: "integer", minimum: 1 } } } }],
  runBibleTool: vi.fn(async () => JSON.stringify({ verses: [{ text: "Verified wording" }] })),
}));
import { bindGeminiConnection } from "../lib/gemini-live.server";
import { runBibleTool } from "../lib/live-bible.server";

class Socket implements LiveSocket {
  readyState = 1;
  sent: Array<Record<string, unknown>> = [];
  handler: (data: unknown) => void = () => {};
  closeHandler = () => {};
  errorHandler = () => {};
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close() { this.readyState = 3; }
  onMessage(handler: (data: unknown) => void) { this.handler = handler; }
  onClose(handler: () => void) { this.closeHandler = handler; }
  onError(handler: () => void) { this.errorHandler = handler; }
  receive(event: object) { this.handler(JSON.stringify(event)); }
}

describe("Gemini relay", () => {
  beforeEach(() => vi.clearAllMocks());
  it("sets server-owned model and voice, accepts binary setup, greets and closes both sockets", async () => {
    const browser = new Socket(); const provider = new Socket();
    bindGeminiConnection(browser, async () => provider);
    browser.receive({ type: "start", companion: "jonas", language: "de", model: "untrusted" });
    await vi.waitFor(() => expect(provider.sent.length).toBe(1));
    expect(provider.sent[0]).toMatchObject({ setup: {
      model: "models/gemini-4-live",
      generationConfig: { speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Charon" } } } },
      tools: [{ functionDeclarations: [{ parameters: { type: "OBJECT", required: ["chapter"], properties: { chapter: { type: "INTEGER" } } } }] }],
    } });
    expect(JSON.stringify(provider.sent[0])).not.toContain("additionalProperties");
    provider.handler(new TextEncoder().encode(JSON.stringify({ setupComplete: {} })));
    await vi.waitFor(() => expect(browser.sent.some((event) => event['type'] === "app.connected")).toBe(true));
    expect(provider.sent[1]).toMatchObject({ clientContent: { turns: [{ parts: [{ text: "Introduce yourself as Jonas in German." }] }] } });
    browser.receive({ type: "stop" });
    expect(provider.readyState).toBe(3);
    expect(browser.readyState).toBe(3);
  });
  it("runs Bible lookups on the server and returns only verified tool results", async () => {
    const browser = new Socket(); const provider = new Socket();
    bindGeminiConnection(browser, async () => provider);
    browser.receive({ type: "start", companion: "lea", language: "de" });
    await vi.waitFor(() => expect(provider.sent.length).toBe(1));
    provider.receive({ toolCall: { functionCalls: [{ id: "lookup-1", name: "get_passage", args: { chapter: 23 } }] } });
    await vi.waitFor(() => expect(provider.sent.some((event) => event['toolResponse'])).toBe(true));
    expect(runBibleTool).toHaveBeenCalledWith("get_passage", '{"chapter":23}', { companion: "lea", language: "de" });
    expect(provider.sent[1]).toMatchObject({ toolResponse: { functionResponses: [{ response: { verses: [{ text: "Verified wording" }] } }] } });
    browser.receive({ type: "stop" });
  });
  it("closes an upstream connection that arrives after Stop during startup", async () => {
    const browser = new Socket(); const provider = new Socket();
    let resolve!: (socket: LiveSocket) => void;
    bindGeminiConnection(browser, () => new Promise((r) => { resolve = r; }));
    browser.receive({ type: "start", companion: "lea", language: "de" });
    browser.receive({ type: "stop" });
    resolve(provider);
    await vi.waitFor(() => expect(provider.readyState).toBe(3));
    expect(provider.sent).toHaveLength(0);
  });
});