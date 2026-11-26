import type { ImageAnalysisResult } from "@/lib/analyzeImage";

export const CHAPTER3_PREVIEW_URL = "/lessons/chapter3-addition.png";
export const CHAPTER3_STORAGE_KEY = "ai-guru-chapter3-lesson-v1";
export const CHAPTER3_PROGRESS_KEY = "ai-guru-chapter3-progress-v1";

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, "");

export interface Chapter3Progress {
  conceptIndex: number;
  visitedIndices: number[];
}

export function readCachedChapter3Lesson(): ImageAnalysisResult | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(CHAPTER3_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as ImageAnalysisResult;
    if (!parsed?.success || !Array.isArray(parsed.concepts) || parsed.concepts.length === 0) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveCachedChapter3Lesson(lesson: ImageAnalysisResult): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(CHAPTER3_STORAGE_KEY, JSON.stringify(lesson));
  } catch {
    // Ignore quota/private mode storage errors.
  }
}

export function readChapter3Progress(maxConcepts: number): Chapter3Progress {
  const fallback: Chapter3Progress = {
    conceptIndex: 0,
    visitedIndices: maxConcepts > 0 ? [0] : [],
  };
  if (typeof window === "undefined" || maxConcepts <= 0) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(CHAPTER3_PROGRESS_KEY);
    if (!raw) {
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<Chapter3Progress>;
    const idx =
      typeof parsed.conceptIndex === "number" &&
      Number.isInteger(parsed.conceptIndex) &&
      parsed.conceptIndex >= 0 &&
      parsed.conceptIndex < maxConcepts
        ? parsed.conceptIndex
        : 0;
    const visited = Array.isArray(parsed.visitedIndices)
      ? parsed.visitedIndices.filter(
          (v): v is number =>
            typeof v === "number" && Number.isInteger(v) && v >= 0 && v < maxConcepts,
        )
      : [];
    if (!visited.includes(idx)) {
      visited.push(idx);
    }
    return { conceptIndex: idx, visitedIndices: visited };
  } catch {
    return fallback;
  }
}

export function saveChapter3Progress(progress: Chapter3Progress): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(CHAPTER3_PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Ignore quota/private mode storage errors.
  }
}

export async function fetchLocalChapter3Lesson(
  signal?: AbortSignal,
): Promise<ImageAnalysisResult | null> {
  try {
    const response = await fetch(`${API_URL}/api/lessons/chapter-3`, {
      method: "GET",
      signal,
    });
    if (response.ok) {
      const payload = (await response.json()) as ImageAnalysisResult;
      if (
        payload?.success &&
        payload.readable &&
        Array.isArray(payload.concepts) &&
        payload.concepts.length > 0
      ) {
        saveCachedChapter3Lesson(payload);
        return payload;
      }
    }
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
  }

  return readCachedChapter3Lesson();
}
