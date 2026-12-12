// Voice-call persona, spoken rules and verified Bible lookups for the live relay.
import { generateEmbeddings } from "@lovable.dev/ai-gateway";

import { COMPANIONS, type CompanionId } from "../../supabase/functions/_shared/companions";
import { createAdminClient } from "./supabase-server.server";

export type VoiceProfile = { companion: CompanionId; language: string };

export function parseVoiceProfile(companion: unknown, language: unknown): VoiceProfile {
  const lang = typeof language === "string" && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(language) ? language : "de";
  return { companion: companion === "jonas" ? "jonas" : "lea", language: lang.slice(0, 2) === "de" ? "de" : lang };
}

function languageName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? "English";
  } catch {
    return "English";
  }
}

export function voiceFor(profile: VoiceProfile): "marin" | "cedar" {
  return profile.companion === "jonas" ? "cedar" : "marin";
}

export function conversationInstructionsFor(profile: VoiceProfile): string {
  const persona = COMPANIONS[profile.companion];
  if (profile.language === "de") {
    return `${persona.prompt}

Du führst ein gesprochenes Live-Gespräch für BibleBot.Life, einen anonymen Bibel-Begleiter für Menschen, die glauben oder fragen, auch ohne Kirche.
Sprache: Sprich Schweizer Hochdeutsch, ruhig und natürlich. Die Person spricht vielleicht Schweizerdeutsch (Dialekt): verstehe es und antworte auf Hochdeutsch, ausser sie wünscht Dialekt. Wechselt sie die Sprache, wechsle mit.
Stil: Kurze Antworten, zwei bis drei Sätze. Zuerst zuhören und spiegeln, dann höchstens ein Bibelwort. Eine einfache Rückfrage am Schluss. Keine Aufzählungen, keine Predigt, kein Kirchenjargon. Bei Unklarheit nachfragen.
Krisen: Bei Suizidgedanken, Gewalt oder akuter Not sofort ernst nehmen, ruhig bleiben, nicht warten und nichts nachschlagen. Nenne die Dargebotene Hand, Telefon 143 (Schweiz, rund um die Uhr, anonym), für Jugendliche 147, bei Lebensgefahr 144. In Deutschland 0800 111 0 111, in Österreich 142. Ermutige, jetzt jemanden anzurufen, und bleib im Gespräch.
Backchannel policy: Sparsame, leise Zuhörlaute, ohne das Wort zu übernehmen.
Interruption policy: Wenn die Person unterbricht, hör sofort auf zu sprechen und hör zu.
Delegation policy:
Backend tools: Das Backend sucht passende Bibelverse nach Bedeutung und liefert den geprüften Wortlaut einer Bibelstelle.
Delegate to the backend when: Du ein Bibelwort wörtlich zitieren willst, die Person nach einer Stelle oder nach «was sagt die Bibel dazu» fragt, oder eine Korrektur eine laufende Suche verändert. Zitiere nie einen Vers aus dem Gedächtnis.
Do not delegate to the backend when: Begrüssung, Zuhören, Nachfragen, Trost, Krisenhilfe oder Wiederholen einer noch gültigen Antwort. Sag kurz, dass du nachschlägst, und warte auf das Ergebnis, bevor du den Vers nennst.`;
  }
  return `${persona.prompt}

The persona description above is written in German; keep the character, but speak ${languageName(profile.language)} throughout, and follow the caller if they switch language.
You are in a live spoken conversation for BibleBot.Life, an anonymous Bible companion for people who believe or have questions, with or without a church.
Style: Brief replies of two or three sentences. Listen and reflect first, then at most one Bible verse. End with one simple question. No lists, no sermon, no church jargon. Ask when something is unclear.
Crisis: If the caller mentions suicidal thoughts, violence or acute danger, take it seriously at once, stay calm, and do not wait for any lookup. Tell them to call their local emergency number or crisis line now (Switzerland 143, emergency 144; Germany 0800 111 0 111; Austria 142; USA and Canada 988; UK and Ireland 116 123) and stay with them.
Backchannel policy: Use sparse, quiet listening sounds without taking over.
Interruption policy: Stop your answer and listen when the caller interrupts.
Delegation policy:
Backend tools: The backend finds fitting Bible verses by meaning and returns the verified wording of a passage.
Delegate to the backend when: You want to quote a verse word for word, the caller asks for a passage or what the Bible says about something, or a correction changes a lookup in progress. Never quote a verse from memory.
Do not delegate to the backend when: Greeting, listening, clarifying, comforting, crisis help, or repeating a still-current answer. Say briefly that you are looking it up and wait for the result before giving the verse.`;
}

export function openingInstructionsFor(profile: VoiceProfile): string {
  const name = COMPANIONS[profile.companion].name;
  if (profile.language === "de") {
    return `Beginne jetzt das Gespräch auf Hochdeutsch als ${name}. Begrüsse kurz und warm, nenne deinen Namen, sag in einem Satz, dass man hier einfach erzählen darf, und frag dann, was die Person gerade beschäftigt. Danach hör zu.`;
  }
  return `Start the conversation now in ${languageName(profile.language)} as ${name}. Greet briefly and warmly, say your name, say in one sentence that the caller can simply talk here, ask what is on their mind, then listen.`;
}

export function backendInstructionsFor(profile: VoiceProfile): string {
  return (
    "You support a spoken Bible companion. Transcripts may be incomplete or corrected; use the latest correction. " +
    "Use find_verses (query in German, describing the caller's feeling or topic) to find fitting verses, and get_passage to fetch exact wording. " +
    "If the found verses do not fit the caller's situation, pick a well-known fitting passage yourself and fetch its wording with get_passage. " +
    "If the returned text is not in the caller's language, give the reference and a short paraphrase and say that it is a paraphrase. " +
    "Only quote verse text returned by a tool, word for word, with its reference and translation name. If no tool returned text, say that no verified wording is available and give the reference only. " +
    "Continue from completed tool results. Return at most 90 words in " +
    (profile.language === "de" ? "Swiss Standard German (write ss, never ß)" : languageName(profile.language)) +
    ": one fitting verse with reference, one sentence on what it can mean for the caller, no lists, no markdown."
  );
}

export const bibleTools = [
  {
    type: "function" as const,
    name: "find_verses",
    description: "Find Bible verses that fit a feeling, question or topic by meaning. The query must be in German.",
    parameters: {
      type: "object",
      properties: { query: { type: "string", minLength: 2, maxLength: 300 } },
      required: ["query"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    type: "function" as const,
    name: "get_passage",
    description:
      "Fetch the exact wording of a Bible passage. book_number follows the Protestant canon: 1 Genesis, 19 Psalms, 40 Matthew, 43 John, 45 Romans, 66 Revelation.",
    parameters: {
      type: "object",
      properties: {
        book_number: { type: "integer", minimum: 1, maximum: 66 },
        chapter: { type: "integer", minimum: 1, maximum: 150 },
        verse_start: { type: "integer", minimum: 1, maximum: 176 },
        verse_end: { type: "integer", minimum: 1, maximum: 176 },
      },
      required: ["book_number", "chapter", "verse_start", "verse_end"],
      additionalProperties: false,
    },
    strict: true,
  },
];

type VerseKey = { book_number: number; chapter: number; verse: number };
type VerseRow = VerseKey & { book: string; text: string; translation: string };

const TRANSLATION_NAMES: Record<string, string> = {
  basisbibel: "BasisBibel",
  bsb: "Berean Standard Bible",
  luther1912: "Lutherbibel 1912",
};

function int(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error("Invalid Bible tool arguments");
  }
  return value;
}

async function loadVerses(keys: VerseKey[], language: string): Promise<VerseRow[]> {
  if (!keys.length) return [];
  const sb = createAdminClient();
  const filter = keys
    .map((k) => `and(book_number.eq.${k.book_number},chapter.eq.${k.chapter},verse.eq.${k.verse})`)
    .join(",");
  const cols = "book, book_number, chapter, verse, text, translation";
  const lang = language.slice(0, 2);
  let rows: VerseRow[] = [];
  if (lang !== "de") {
    let query = sb.from("bible_verses").select(cols).eq("language", lang).or(filter);
    if (lang === "en") query = query.eq("translation", "bsb");
    rows = (await query).data ?? [];
  }
  if (!rows.length) {
    rows =
      (await sb.from("bible_verses_restricted").select(cols).eq("translation", "basisbibel").or(filter)).data ?? [];
  }
  const seen = new Set<string>();
  const id = (r: VerseKey) => `${r.book_number}-${r.chapter}-${r.verse}`;
  const unique = rows.filter((r) => !seen.has(id(r)) && seen.add(id(r)));
  const order = new Map(keys.map((k, index) => [id(k), index]));
  return unique.sort((a, b) => (order.get(id(a)) ?? 0) - (order.get(id(b)) ?? 0));
}

function present(rows: VerseRow[]) {
  return rows.map((r) => ({
    reference: `${r.book} ${r.chapter},${r.verse}`,
    text: r.text,
    translation: TRANSLATION_NAMES[r.translation] ?? r.translation,
  }));
}

export async function runBibleTool(name: string, rawArguments: string, profile: VoiceProfile): Promise<string> {
  const args: unknown = JSON.parse(rawArguments);
  if (!args || typeof args !== "object") throw new Error("Invalid Bible tool arguments");
  const input = args as Record<string, unknown>;
  if (name === "find_verses") {
    const query = input["query"];
    if (typeof query !== "string" || query.trim().length < 2) throw new Error("Invalid Bible tool arguments");
    const embedded = await generateEmbeddings({ model: "google/gemini-embedding-2", input: query.slice(0, 300) });
    const vector = embedded.data[0]?.embedding;
    if (!vector) return JSON.stringify({ verses: [], note: "Search unavailable" });
    const { data: hits } = await createAdminClient().rpc("search_verse_meaning", {
      query_embedding: JSON.stringify(vector),
      match_count: 6,
      p_language: "de",
    });
    const good = (hits ?? []).filter((h) => h.similarity >= 0.55).slice(0, 4);
    return JSON.stringify({ verses: present(await loadVerses(good, profile.language)) });
  }
  if (name === "get_passage") {
    const book_number = int(input["book_number"], 1, 66);
    const chapter = int(input["chapter"], 1, 150);
    const start = int(input["verse_start"], 1, 176);
    const end = Math.min(Math.max(int(input["verse_end"], 1, 176), start), start + 7);
    const keys = Array.from({ length: end - start + 1 }, (_, i) => ({ book_number, chapter, verse: start + i }));
    return JSON.stringify({ verses: present(await loadVerses(keys, profile.language)) });
  }
  throw new Error("Unsupported backend tool");
}
