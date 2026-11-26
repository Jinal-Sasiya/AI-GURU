import {
  AnalyzeRequestError,
  type ChapterPageInfo,
  type ChapterSummaryItem,
  type ImageAnalysisResult,
} from "@/lib/analyzeImage";
import {
  type Chapter3Progress,
  CHAPTER3_PREVIEW_URL,
  readChapter3Progress,
  saveChapter3Progress,
} from "@/lib/loadChapter3";

export const BUILTIN_CHAPTER3_ID = "chapter-3-addition";
const CHAPTER_PROGRESS_PREFIX = "ai-guru-progress-v2:";
const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, "");
const CHAPTER_ANALYZE_TIMEOUT_MS = 65_000;

export function resolveBackendImageUrl(
  imageUrlOrPath?: string | null,
  isBuiltin?: boolean,
): string {
  if (!imageUrlOrPath) {
    return isBuiltin ? CHAPTER3_PREVIEW_URL : CHAPTER3_PREVIEW_URL;
  }
  if (imageUrlOrPath.startsWith("http://") || imageUrlOrPath.startsWith("https://")) {
    return imageUrlOrPath;
  }
  if (imageUrlOrPath.startsWith("/lessons/")) {
    return imageUrlOrPath;
  }
  if (isBuiltin && imageUrlOrPath.includes("c6a18bf0635c44ffbb2610f45b457922")) {
    return CHAPTER3_PREVIEW_URL;
  }
  return `${API_URL}${imageUrlOrPath.startsWith("/") ? "" : "/"}${imageUrlOrPath}`;
}

export function readChapterProgress(
  chapterId: string | null | undefined,
  maxConcepts: number,
): Chapter3Progress {
  if (!chapterId || chapterId === BUILTIN_CHAPTER3_ID) {
    return readChapter3Progress(maxConcepts);
  }
  const fallback: Chapter3Progress = {
    conceptIndex: 0,
    visitedIndices: maxConcepts > 0 ? [0] : [],
  };
  if (typeof window === "undefined" || maxConcepts <= 0) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(`${CHAPTER_PROGRESS_PREFIX}${chapterId}`);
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

export function saveChapterProgress(
  chapterId: string | null | undefined,
  progress: Chapter3Progress,
): void {
  if (!chapterId || chapterId === BUILTIN_CHAPTER3_ID) {
    saveChapter3Progress(progress);
    return;
  }
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(
      `${CHAPTER_PROGRESS_PREFIX}${chapterId}`,
      JSON.stringify(progress),
    );
  } catch {
    // Ignore private mode / quota errors.
  }
}

function normalizeChapterPayload(
  payload: Partial<ImageAnalysisResult> & {
    chapter_id?: string | null;
    pages?: ChapterPageInfo[];
  },
): ImageAnalysisResult {
  const firstPageImageId =
    Array.isArray(payload.pages) && payload.pages.length > 0
      ? payload.pages[0].image_id
      : payload.image_id ?? "";
  return {
    success: Boolean(payload.success),
    image_id: firstPageImageId,
    chapter_id: payload.chapter_id ?? null,
    chapter_hash: payload.chapter_hash ?? null,
    cached: Boolean(payload.cached),
    is_builtin: Boolean(payload.is_builtin),
    readable: Boolean(payload.readable),
    message: payload.message ?? "Guru read your book!",
    subject_name: payload.subject_name ?? "Learning Time",
    chapter_or_topic: payload.chapter_or_topic ?? "Your Book Chapter",
    chapter_overview: payload.chapter_overview ?? "",
    translations: payload.translations ?? null,
    pages: Array.isArray(payload.pages) ? payload.pages : [],
    concepts: Array.isArray(payload.concepts) ? payload.concepts : [],
  };
}

export async function fetchSavedChapters(
  signal?: AbortSignal,
): Promise<ChapterSummaryItem[]> {
  try {
    const response = await fetch(`${API_URL}/api/chapters`, {
      method: "GET",
      signal,
    });
    if (!response.ok) {
      return [];
    }
    const payload = (await response.json()) as {
      success?: boolean;
      chapters?: ChapterSummaryItem[];
    };
    return Array.isArray(payload.chapters) ? payload.chapters : [];
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    return [];
  }
}

export async function fetchSavedChapterById(
  chapterId: string,
  signal?: AbortSignal,
): Promise<ImageAnalysisResult | null> {
  const response = await fetch(
    `${API_URL}/api/chapters/${encodeURIComponent(chapterId)}`,
    { method: "GET", signal },
  );
  if (!response.ok) {
    return null;
  }
  const payload = (await response.json()) as Partial<ImageAnalysisResult>;
  if (!payload.success || !payload.readable) {
    return null;
  }
  return normalizeChapterPayload(payload);
}

export async function analyzeChapterPages(
  imageIds: string[],
): Promise<ImageAnalysisResult> {
  const controller = new AbortController();
  const timer = window.setTimeout(
    () => controller.abort(),
    CHAPTER_ANALYZE_TIMEOUT_MS,
  );

  let response: Response;
  try {
    response = await fetch(`${API_URL}/api/chapters/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image_ids: imageIds }),
      signal: controller.signal,
    });
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new AnalyzeRequestError(
        "analyzeTimeout",
        "Guru took a little too long reading those pages. Please try again!",
      );
    }
    throw new AnalyzeRequestError(
      "analyzeNetworkError",
      "Oops! Guru couldn't reach the helper server to read your book. Please try again!",
    );
  } finally {
    window.clearTimeout(timer);
  }

  let payload: Partial<ImageAnalysisResult> & { detail?: string } = {};
  try {
    payload = (await response.json()) as Partial<ImageAnalysisResult> & {
      detail?: string;
    };
  } catch {
    // Non-JSON response handled below.
  }

  if (!response.ok || !payload.success) {
    const serverDetail =
      typeof payload.detail === "string" && payload.detail.trim()
        ? payload.detail
        : typeof payload.message === "string" && payload.message.trim()
          ? payload.message
          : null;
    if (serverDetail) {
      throw new AnalyzeRequestError("analyzeFailed", serverDetail, true);
    }
    throw new AnalyzeRequestError(
      "analyzeFailed",
      "Oops! Guru couldn't read those textbook pages right now. Please try again!",
    );
  }

  return normalizeChapterPayload(payload);
}
