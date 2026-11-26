export interface GenerateVideoResponse {
  success: boolean;
  video_id: string;
  concept_id: string;
  status: string;
  source: string;
  video_url: string;
  template_name: string;
  duration_sec: number;
  cached: boolean;
}

export type VideoGenErrorCode =
  | "videoTimeout"
  | "videoNetworkError"
  | "videoFailed";

export class VideoGenerationError extends Error {
  readonly code: VideoGenErrorCode;
  readonly isServerDetail: boolean;

  constructor(
    code: VideoGenErrorCode,
    message: string,
    isServerDetail = false,
  ) {
    super(message);
    this.code = code;
    this.isServerDetail = isServerDetail;
  }
}

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, "");
const VIDEO_GEN_TIMEOUT_MS = 95_000;

export function resolveVideoStreamUrl(videoUrl: string): string {
  if (/^https?:\/\//i.test(videoUrl)) {
    return videoUrl;
  }
  if (videoUrl.startsWith("/videos/")) {
    // Legacy Next.js static public video path
    return videoUrl;
  }
  const normalizedPath = videoUrl.startsWith("/") ? videoUrl : `/${videoUrl}`;
  return `${API_URL}${normalizedPath}`;
}

export async function requestConceptVideo({
  conceptId,
  forceRegenerate = false,
  signal,
}: {
  conceptId: string;
  forceRegenerate?: boolean;
  signal?: AbortSignal;
}): Promise<GenerateVideoResponse> {
  const timeoutController = new AbortController();
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    timeoutController.abort();
  }, VIDEO_GEN_TIMEOUT_MS);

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
    response = await fetch(`${API_URL}/api/videos/generate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        concept_id: conceptId,
        force_regenerate: forceRegenerate,
      }),
      signal: timeoutController.signal,
    });
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === "AbortError") {
      if (timedOut) {
        throw new VideoGenerationError(
          "videoTimeout",
          "Guru took a little too long drawing that cartoon video. Please try again!",
        );
      }
      throw err;
    }
    throw new VideoGenerationError(
      "videoNetworkError",
      "Guru couldn't reach the video helper right now. Please try again!",
    );
  } finally {
    window.clearTimeout(timer);
    if (signal) {
      signal.removeEventListener("abort", forwardAbort);
    }
  }

  let payload: Partial<GenerateVideoResponse> & { detail?: string } = {};
  try {
    payload = (await response.json()) as Partial<GenerateVideoResponse> & {
      detail?: string;
    };
  } catch {
    // Non-JSON response handled below.
  }

  if (
    !response.ok ||
    !payload.success ||
    !payload.video_url ||
    payload.status !== "ready"
  ) {
    const serverDetail =
      typeof payload.detail === "string" && payload.detail.trim()
        ? payload.detail
        : null;
    if (response.status === 504) {
      throw new VideoGenerationError(
        "videoTimeout",
        serverDetail ??
          "Guru took a little too long drawing that cartoon video. Please try again!",
        Boolean(serverDetail),
      );
    }
    throw new VideoGenerationError(
      "videoFailed",
      serverDetail ??
        "Guru couldn't finish the cartoon right now. Please try again!",
      Boolean(serverDetail),
    );
  }

  return {
    success: true,
    video_id: payload.video_id ?? "",
    concept_id: payload.concept_id ?? conceptId,
    status: payload.status,
    source: payload.source ?? "generated",
    video_url: payload.video_url,
    template_name: payload.template_name ?? "storybook_process_fallback",
    duration_sec: payload.duration_sec ?? 13,
    cached: Boolean(payload.cached),
  };
}
