import type { AppLanguage } from "@/lib/i18n";

export type NarrationSection =
  | "title"
  | "explanation"
  | "example"
  | "story"
  | "full";

export interface SpeakNarrationResponse {
  success: boolean;
  audio_id: string;
  concept_id: string;
  language_code: AppLanguage;
  section: NarrationSection;
  audio_url: string;
  mime_type: string;
  cached: boolean;
  voice_name: string;
  model_used: string;
}

export type NarrationErrorCode =
  | "narrationQuotaError"
  | "narrationTimeoutError"
  | "narrationNetworkError"
  | "narrationFailedError";

export class NarrationRequestError extends Error {
  readonly code: NarrationErrorCode;
  readonly isServerDetail: boolean;

  constructor(
    code: NarrationErrorCode,
    message: string,
    isServerDetail = false,
  ) {
    super(message);
    this.code = code;
    this.isServerDetail = isServerDetail;
  }
}

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, "");
const SPEAK_TIMEOUT_MS = 25_000;

export function resolveBackendAudioUrl(audioUrl: string): string {
  if (/^https?:\/\//i.test(audioUrl)) {
    return audioUrl;
  }
  const normalizedPath = audioUrl.startsWith("/") ? audioUrl : `/${audioUrl}`;
  return `${API_URL}${normalizedPath}`;
}

export async function requestConceptNarration({
  conceptId,
  languageCode,
  section,
  signal,
}: {
  conceptId: string;
  languageCode: AppLanguage;
  section: NarrationSection;
  signal?: AbortSignal;
}): Promise<string> {
  const timeoutController = new AbortController();
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    timeoutController.abort();
  }, SPEAK_TIMEOUT_MS);

  const forwardAbort = () => timeoutController.abort();
  if (signal) {
    if (signal.aborted) {
      window.clearTimeout(timer);
      throw new DOMException("Aborted", "AbortError");
    }
    signal.addEventListener("abort", forwardAbort, { once: true });
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}/api/narrations/speak`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        concept_id: conceptId,
        language_code: languageCode,
        section,
      }),
      signal: timeoutController.signal,
    });
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === "AbortError") {
      if (timedOut) {
        throw new NarrationRequestError(
          "narrationTimeoutError",
          "Guru took a little too long preparing the voice clip. Please try again!",
        );
      }
      throw err;
    }
    throw new NarrationRequestError(
      "narrationNetworkError",
      "Guru couldn't reach the voice helper right now. Please try again!",
    );
  } finally {
    window.clearTimeout(timer);
    if (signal) {
      signal.removeEventListener("abort", forwardAbort);
    }
  }

  let payload: Partial<SpeakNarrationResponse> & { detail?: string } = {};
  try {
    payload = (await response.json()) as Partial<SpeakNarrationResponse> & {
      detail?: string;
    };
  } catch {
    // Non-JSON response handled below.
  }

  if (!response.ok || !payload.success || !payload.audio_url) {
    if (response.status === 429) {
      throw new NarrationRequestError(
        "narrationQuotaError",
        payload.detail ||
          "Guru's voice needs a short rest right now. Please try again shortly!",
        Boolean(payload.detail?.trim()),
      );
    }
    if (response.status === 504) {
      throw new NarrationRequestError(
        "narrationTimeoutError",
        payload.detail ||
          "Guru took a little too long preparing the voice clip. Please try again!",
        Boolean(payload.detail?.trim()),
      );
    }
    const serverDetail =
      typeof payload.detail === "string" && payload.detail.trim()
        ? payload.detail
        : null;
    throw new NarrationRequestError(
      "narrationFailedError",
      serverDetail ??
        "Guru couldn't play that voice clip right now. Please try again!",
      Boolean(serverDetail),
    );
  }

  return resolveBackendAudioUrl(payload.audio_url);
}
