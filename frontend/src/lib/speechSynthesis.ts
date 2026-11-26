import type { AppLanguage } from "@/lib/i18n";
import type { NarrationBeat } from "@/lib/microNarration";

const PREFERRED_LOCALES: Record<AppLanguage, readonly string[]> = {
  en: ["en-in", "en-us", "en-gb", "en"],
  hi: ["hi-in", "hi"],
  gu: ["gu-in", "gu"],
};

const TARGET_LOCALE_TAG: Record<AppLanguage, string> = {
  en: "en-IN",
  hi: "hi-IN",
  gu: "gu-IN",
};

const LANGUAGE_NAME_HINTS: Record<AppLanguage, readonly string[]> = {
  en: ["english"],
  hi: ["hindi", "हिन्दी"],
  gu: ["gujarati", "ગુજરાતી"],
};

export interface SpeechCapabilities {
  supported: boolean;
  voicesLoaded: boolean;
  availableByLang: Record<AppLanguage, boolean>;
}

const DEFAULT_CAPABILITIES: SpeechCapabilities = {
  supported: false,
  voicesLoaded: false,
  availableByLang: {
    en: false,
    hi: false,
    gu: false,
  },
};

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof SpeechSynthesisUtterance !== "undefined"
  );
}

/**
 * Find the best matching browser voice strictly for `language`.
 * Never substitutes an unrelated language voice (e.g. English for Gujarati/Hindi).
 */
export function selectVoiceForLanguage(
  voices: readonly SpeechSynthesisVoice[],
  language: AppLanguage,
): SpeechSynthesisVoice | null {
  const prefixes = PREFERRED_LOCALES[language];
  const hints = LANGUAGE_NAME_HINTS[language];

  const matching = voices.filter((voice) => {
    const langLower = (voice.lang || "").toLowerCase().replace("_", "-");
    const nameLower = (voice.name || "").toLowerCase();
    return (
      langLower === language ||
      langLower.startsWith(`${language}-`) ||
      hints.some((h) => nameLower.includes(h))
    );
  });

  if (matching.length === 0) {
    return null;
  }

  for (const preferred of prefixes) {
    const exactOrPrefix = matching.find((voice) => {
      const langLower = (voice.lang || "").toLowerCase().replace("_", "-");
      return langLower === preferred || langLower.startsWith(`${preferred}-`);
    });
    if (exactOrPrefix) {
      return exactOrPrefix;
    }
  }

  return matching[0];
}

let cachedSnapshot: SpeechCapabilities = DEFAULT_CAPABILITIES;

export function getSpeechCapabilitiesSnapshot(): SpeechCapabilities {
  if (!isSpeechSynthesisSupported()) {
    return DEFAULT_CAPABILITIES;
  }
  const voices = window.speechSynthesis.getVoices();
  const voicesLoaded = voices.length > 0;
  const enAvail = voicesLoaded ? selectVoiceForLanguage(voices, "en") !== null : false;
  const hiAvail = voicesLoaded ? selectVoiceForLanguage(voices, "hi") !== null : false;
  const guAvail = voicesLoaded ? selectVoiceForLanguage(voices, "gu") !== null : false;

  if (
    cachedSnapshot.supported === true &&
    cachedSnapshot.voicesLoaded === voicesLoaded &&
    cachedSnapshot.availableByLang.en === enAvail &&
    cachedSnapshot.availableByLang.hi === hiAvail &&
    cachedSnapshot.availableByLang.gu === guAvail
  ) {
    return cachedSnapshot;
  }

  cachedSnapshot = {
    supported: true,
    voicesLoaded,
    availableByLang: {
      en: enAvail,
      hi: hiAvail,
      gu: guAvail,
    },
  };
  return cachedSnapshot;
}

export function getServerSpeechCapabilitiesSnapshot(): SpeechCapabilities {
  return DEFAULT_CAPABILITIES;
}

export function subscribeSpeechCapabilities(callback: () => void): () => void {
  if (!isSpeechSynthesisSupported()) {
    return () => {};
  }
  const synth = window.speechSynthesis;
  const onChange = () => callback();
  if (typeof synth.addEventListener === "function") {
    synth.addEventListener("voiceschanged", onChange);
    return () => synth.removeEventListener("voiceschanged", onChange);
  }
  return () => {};
}

let activeUtteranceToken = 0;

export function stopBrowserSpeech(): void {
  activeUtteranceToken += 1;
  if (!isSpeechSynthesisSupported()) {
    return;
  }
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore browser speechSynthesis errors during teardown.
  }
}

export type SpeakOutcome =
  | { started: true }
  | { started: false; reason: "unsupported" | "missing_voice" | "empty_text" | "error" };

export function speakBrowserNarration({
  text,
  language,
  rate = 0.92,
  pitch = 1.04,
  onStart,
  onEnd,
  onError,
}: {
  text: string;
  language: AppLanguage;
  rate?: number;
  pitch?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (reason: "not_allowed" | "synth_error") => void;
}): SpeakOutcome {
  const cleanText = text.trim();
  if (!cleanText) {
    return { started: false, reason: "empty_text" };
  }
  if (!isSpeechSynthesisSupported()) {
    return { started: false, reason: "unsupported" };
  }

  const synth = window.speechSynthesis;
  const voices = synth.getVoices();
  const matchedVoice = selectVoiceForLanguage(voices, language);

  // If voices finished loading and no voice supports this language,
  // refuse to silently speak Hindi/Gujarati with an unrelated English voice.
  if (voices.length > 0 && matchedVoice === null) {
    return { started: false, reason: "missing_voice" };
  }

  stopBrowserSpeech();
  const myToken = activeUtteranceToken;

  const utterance = new SpeechSynthesisUtterance(cleanText);
  utterance.lang = matchedVoice?.lang || TARGET_LOCALE_TAG[language];
  if (matchedVoice) {
    utterance.voice = matchedVoice;
  }
  utterance.rate = rate;
  utterance.pitch = pitch;

  utterance.onstart = () => {
    if (myToken !== activeUtteranceToken) {
      return;
    }
    onStart?.();
  };

  utterance.onend = () => {
    if (myToken !== activeUtteranceToken) {
      return;
    }
    onEnd?.();
  };

  utterance.onerror = (event) => {
    if (myToken !== activeUtteranceToken) {
      return;
    }
    const errType = (event as SpeechSynthesisErrorEvent | undefined)?.error;
    if (errType === "canceled" || errType === "interrupted") {
      onEnd?.();
      return;
    }
    if (errType === "not-allowed") {
      onError?.("not_allowed");
      return;
    }
    onError?.("synth_error");
  };

  try {
    synth.speak(utterance);
    return { started: true };
  } catch {
    return { started: false, reason: "error" };
  }
}

export function speakBeatSequence({
  beats,
  language,
  rate = 1.0,
  pitch = 1.04,
  startBeatIndex = 0,
  onBeatStart,
  onComplete,
  onError,
}: {
  beats: readonly NarrationBeat[];
  language: AppLanguage;
  rate?: number;
  pitch?: number;
  startBeatIndex?: number;
  onBeatStart?: (beatIndex: number, elapsedMs: number) => void;
  onComplete?: (stats: {
    actualDurationMs: number;
    beatDurationsMs: number[];
    voiceName: string | null;
  }) => void;
  onError?: (reason: "not_allowed" | "synth_error") => void;
}): SpeakOutcome {
  if (beats.length === 0 || startBeatIndex >= beats.length) {
    return { started: false, reason: "empty_text" };
  }
  if (!isSpeechSynthesisSupported()) {
    return { started: false, reason: "unsupported" };
  }

  const synth = window.speechSynthesis;
  const voices = synth.getVoices();
  const matchedVoice = selectVoiceForLanguage(voices, language);
  if (voices.length > 0 && matchedVoice === null) {
    return { started: false, reason: "missing_voice" };
  }

  stopBrowserSpeech();
  const myToken = activeUtteranceToken;
  const seqInitMs =
    typeof performance !== "undefined" ? performance.now() : Date.now();
  let firstSpeakStartMs: number | null = null;
  const beatDurationsMs: number[] = [];

  const speakAt = (idx: number): boolean => {
    if (myToken !== activeUtteranceToken || idx >= beats.length) {
      return false;
    }
    const beat = beats[idx];
    const cleanText = beat.text.trim();
    if (!cleanText) {
      if (idx + 1 < beats.length) {
        return speakAt(idx + 1);
      }
      const now =
        typeof performance !== "undefined" ? performance.now() : Date.now();
      onComplete?.({
        actualDurationMs: Math.round(now - (firstSpeakStartMs ?? seqInitMs)),
        beatDurationsMs,
        voiceName: matchedVoice?.name ?? null,
      });
      return true;
    }

    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.lang = matchedVoice?.lang || TARGET_LOCALE_TAG[language];
    if (matchedVoice) {
      utterance.voice = matchedVoice;
    }
    utterance.rate = rate;
    utterance.pitch = pitch;

    let beatStartMs =
      typeof performance !== "undefined" ? performance.now() : Date.now();

    utterance.onstart = () => {
      if (myToken !== activeUtteranceToken) {
        return;
      }
      const now =
        typeof performance !== "undefined" ? performance.now() : Date.now();
      beatStartMs = now;
      if (firstSpeakStartMs === null) {
        firstSpeakStartMs = now;
      }
      onBeatStart?.(idx, Math.round(now - firstSpeakStartMs));
    };

    utterance.onend = () => {
      if (myToken !== activeUtteranceToken) {
        return;
      }
      const now =
        typeof performance !== "undefined" ? performance.now() : Date.now();
      beatDurationsMs.push(Math.max(0, Math.round(now - beatStartMs)));
      if (idx + 1 < beats.length) {
        speakAt(idx + 1);
      } else {
        onComplete?.({
          actualDurationMs: Math.max(
            0,
            Math.round(now - (firstSpeakStartMs ?? seqInitMs)),
          ),
          beatDurationsMs,
          voiceName: matchedVoice?.name ?? null,
        });
      }
    };

    utterance.onerror = (event) => {
      if (myToken !== activeUtteranceToken) {
        return;
      }
      const errType = (event as SpeechSynthesisErrorEvent | undefined)?.error;
      if (errType === "canceled" || errType === "interrupted") {
        return;
      }
      if (errType === "not-allowed") {
        onError?.("not_allowed");
        return;
      }
      onError?.("synth_error");
    };

    try {
      synth.speak(utterance);
      return true;
    } catch {
      return false;
    }
  };

  const ok = speakAt(startBeatIndex);
  return ok ? { started: true } : { started: false, reason: "error" };
}
