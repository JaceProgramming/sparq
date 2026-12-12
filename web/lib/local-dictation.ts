/** Optional text input. There is no path here to a remote recognizer or a language pack download. */
interface ResultEvent {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}

interface Recognition {
  processLocally: boolean;
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: ResultEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export interface RecognitionAPI {
  new (): Recognition;
  available?(options: { langs: string[]; quality: "dictation"; processLocally: true }): Promise<string>;
}

export type DictationState = "asking" | "listening" | "stopping" | "ready" | "empty" | "unavailable" | "limit";
export type DictationSession = { stop(): void; cancel(): void };
export type StartDictation = (draft: string, write: (draft: string) => void, status: (state: DictationState) => void) => DictationSession;

const LANGUAGE = "en-US";
export const MAX_DRAFT = 12000;

function configured(API: RecognitionAPI) {
  const microphone = new API();
  // Test before assigning. A browser without this property could accept an ordinary JS
  // property of the same name and still send audio to its default recognition service.
  if (!("processLocally" in microphone)) throw new Error("Local processing is unsupported");
  microphone.lang = LANGUAGE;
  microphone.continuous = true;
  microphone.interimResults = false;
  microphone.processLocally = true;
  if (microphone.processLocally !== true) throw new Error("Local processing is unavailable");
  return microphone;
}

/** The probe never requests a microphone. Only an explicit button press runs the returned function. */
export async function localDictation(API: RecognitionAPI | undefined): Promise<StartDictation | null> {
  if (typeof API?.available !== "function") return null;
  try {
    if ((await API.available({ langs: [LANGUAGE], quality: "dictation", processLocally: true })) !== "available") return null;
    configured(API);
  } catch {
    return null;
  }
  return (draft, write, status) => {
    let current: Recognition | null = null;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let next = 0;
    let words = draft;
    const finish = (state?: DictationState) => {
      clearTimeout(timeout);
      const recognizer = current;
      current = null;
      if (recognizer) {
        recognizer.onstart = recognizer.onend = recognizer.onerror = recognizer.onresult = null;
        try { recognizer.abort(); } catch { /* Already stopped. */ }
      }
      if (state) status(state);
    };
    try {
      current = configured(API);
      current.onstart = () => { if (current) status("listening"); };
      current.onresult = (event) => {
        if (!current) return;
        for (let i = Math.max(next, event.resultIndex); i < event.results.length; i++) {
          const row = event.results[i];
          if (!row?.isFinal) break;
          next = i + 1;
          const phrase = row[0].transcript.trim();
          if (!phrase) continue;
          const updated = words + (words && !/\s$/.test(words) ? " " : "") + phrase;
          if (updated.length > MAX_DRAFT) return finish("limit");
          words = updated;
          write(words);
        }
      };
      current.onerror = () => { if (current) finish("unavailable"); };
      current.onend = () => { if (current) finish(words === draft ? "empty" : "ready"); };
      status("asking");
      current.start();
    } catch {
      finish("unavailable");
    }
    return {
      stop() {
        if (!current || timeout) return;
        status("stopping");
        timeout = setTimeout(() => finish("unavailable"), 3000);
        try { current.stop(); } catch { finish("unavailable"); }
      },
      cancel: () => finish(),
    };
  };
}
