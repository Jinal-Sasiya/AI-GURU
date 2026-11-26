export type SupportedLanguage = "en" | "hi" | "gu";

export interface LocalizedLessonText {
  subject_name: string;
  chapter_or_topic: string;
  chapter_overview: string;
}

export type LessonTranslations = Record<SupportedLanguage, LocalizedLessonText>;

export interface LocalizedConceptText {
  title: string;
  explanation: string;
  real_life_example: string;
  story_narration: string;
}

export type ConceptTranslations = Record<
  SupportedLanguage,
  LocalizedConceptText
>;

export interface ConversionExampleSpec {
  label_en: string;
  label_hi: string;
  label_gu: string;
  conversion_direction: string;
  whole_large: number;
  part_small: number;
  total_small: number;
}

export interface ConceptAnimationSpec {
  archetype: string;
  setting: string;
  prop_kind: string;
  equation_text: string;
  left_value: number;
  right_value: number;
  result_value: number;
  group_count: number;
  items_per_group: number;
  left_tens: number;
  left_ones: number;
  right_tens: number;
  right_ones: number;
  secondary_left: number;
  secondary_right: number;
  secondary_prop_kind: string;
  unit_large?: string;
  unit_small?: string;
  conversion_factor?: number;
  conversion_direction?: string;
  examples?: ConversionExampleSpec[];
  visual_instructions: string;
}

export interface LocalizedActivityText {
  prompt: string;
  success_feedback: string;
}

export interface ConceptActivitySpec {
  activity_type: string;
  target_count: number;
  translations: Record<SupportedLanguage, LocalizedActivityText>;
}

export interface LocalizedQAText {
  question: string;
  options: string[];
  answer: string;
  explanation: string;
}

export interface ConceptQAItem {
  translations: Record<SupportedLanguage, LocalizedQAText>;
}

export interface LocalizedMicroBeats {
  beat1_intro: string;
  beat2_action: string;
  beat3_count: string;
  beat4_equation: string;
  beat5_celebrate: string;
}

export type MicroBeatTranslations = Record<
  SupportedLanguage,
  LocalizedMicroBeats
>;

export interface ChapterPageInfo {
  page_order: number;
  image_id: string;
  filename: string;
  image_url: string;
}

export interface ChapterSummaryItem {
  chapter_id: string;
  lesson_id: string;
  is_builtin: boolean;
  subject_name: string;
  chapter_or_topic: string;
  chapter_overview: string;
  translations: LessonTranslations;
  concept_count: number;
  page_count: number;
  primary_image_id: string;
  primary_image_url: string;
  created_at: string;
  last_opened_at: string;
}

export interface ConceptLesson {
  concept_id?: string | null;
  canonical_title_en?: string | null;
  title: string;
  explanation: string;
  real_life_example: string;
  story_narration: string;
  suggested_characters: string[];
  suggested_scenes: string[];
  video_url?: string | null;
  video_source?: string | null;
  video_status?: string | null;
  translations?: ConceptTranslations | null;
  animation_spec?: ConceptAnimationSpec | null;
  interactive_activity?: ConceptActivitySpec | null;
  qa_items?: ConceptQAItem[];
  micro_beats?: MicroBeatTranslations | null;
}

export interface ImageAnalysisResult {
  success: boolean;
  image_id: string;
  chapter_id?: string | null;
  chapter_hash?: string | null;
  cached?: boolean;
  is_builtin?: boolean;
  readable: boolean;
  message: string;
  subject_name: string;
  chapter_or_topic: string;
  chapter_overview: string;
  translations?: LessonTranslations | null;
  pages?: ChapterPageInfo[];
  concepts: ConceptLesson[];
}

export type AnalyzeErrorCode =
  | "analyzeTimeout"
  | "analyzeNetworkError"
  | "analyzeFailed";

export class AnalyzeRequestError extends Error {
  readonly code: AnalyzeErrorCode;
  readonly isServerDetail: boolean;

  constructor(code: AnalyzeErrorCode, message: string, isServerDetail = false) {
    super(message);
    this.code = code;
    this.isServerDetail = isServerDetail;
  }
}

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, "");
const ANALYZE_TIMEOUT_MS = 55_000;

export async function analyzeUploadedImage(
  imageId: string,
): Promise<ImageAnalysisResult> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), ANALYZE_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(`${API_URL}/api/images/analyze`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ image_id: imageId }),
      signal: controller.signal,
    });
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new AnalyzeRequestError(
        "analyzeTimeout",
        "Guru took a little too long reading that page. Please try again!",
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
      "Oops! Guru couldn't read that page right now. Please try again!",
    );
  }

  return {
    success: true,
    image_id: payload.image_id ?? imageId,
    readable: Boolean(payload.readable),
    message: payload.message ?? "Guru read your book!",
    subject_name: payload.subject_name ?? "Learning Time",
    chapter_or_topic: payload.chapter_or_topic ?? "Your Book Page",
    chapter_overview: payload.chapter_overview ?? "",
    translations: payload.translations ?? null,
    concepts: Array.isArray(payload.concepts) ? payload.concepts : [],
  };
}
