"use client";

import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { CameraModal } from "@/components/CameraModal";
import { GuruMascot } from "@/components/GuruMascot";
import { useLanguage } from "@/components/LanguageProvider";
import { LanguageSelector } from "@/components/LanguageSelector";
import { LessonViewer } from "@/components/LessonViewer";
import { MagicalBookIllustration } from "@/components/MagicalBookIllustration";
import { PastelBackdrop } from "@/components/PastelBackdrop";
import {
  AnalyzeRequestError,
  type ImageAnalysisResult,
} from "@/lib/analyzeImage";
import {
  analyzeChapterPages,
  BUILTIN_CHAPTER3_ID,
  resolveBackendImageUrl,
  saveChapterProgress,
} from "@/lib/chaptersApi";
import {
  type AppMessageKey,
  getLocalizedConceptFields,
  getLocalizedLessonFields,
} from "@/lib/i18n";
import {
  CHAPTER3_PREVIEW_URL,
  fetchLocalChapter3Lesson,
  readChapter3Progress,
  saveCachedChapter3Lesson,
} from "@/lib/loadChapter3";
import {
  uploadImageToBackend,
  UploadRequestError,
  validateImageFileCode,
} from "@/lib/uploadImage";

interface QueuedPageItem {
  file: File;
  previewUrl: string;
}

type WorkflowState =
  | { stage: "idle" }
  | { stage: "uploading"; previewUrl: string; filename: string }
  | { stage: "analyzing"; previewUrl: string; imageId: string; filename: string }
  | {
      stage: "reviewing";
      previewUrl: string;
      analysis: ImageAnalysisResult;
    }
  | {
      stage: "ready";
      previewUrl: string;
      analysis: ImageAnalysisResult;
      viewerOpen: boolean;
      conceptIndex: number;
      visitedIndices: number[];
    }
  | { stage: "unreadable"; previewUrl: string; message: string }
  | {
      stage: "error";
      previewUrl: string | null;
      retryUploadFile: File | null;
      retryAnalyzeImageId: string | null;
      errorCode: AppMessageKey | null;
      serverMessage: string | null;
    };

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Could not preview image."));
      }
    };
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.readAsDataURL(file);
  });
}

export default function Home() {
  const { language, copy } = useLanguage();
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [workflow, setWorkflow] = useState<WorkflowState>({ stage: "idle" });
  const [queuedPages, setQueuedPages] = useState<QueuedPageItem[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    const loadInitialChapters = async () => {
      try {
        const localLesson = await fetchLocalChapter3Lesson(controller.signal);
        if (cancelled || !localLesson) {
          return;
        }
        const progress = readChapter3Progress(localLesson.concepts.length);
        setWorkflow((prev) => {
          if (prev.stage !== "idle") {
            return prev;
          }
          return {
            stage: "ready",
            previewUrl: CHAPTER3_PREVIEW_URL,
            analysis: {
              ...localLesson,
              chapter_id: localLesson.chapter_id ?? BUILTIN_CHAPTER3_ID,
              is_builtin: true,
            },
            viewerOpen: false,
            conceptIndex: progress.conceptIndex,
            visitedIndices: progress.visitedIndices,
          };
        });
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
      }
    };

    void loadInitialChapters();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  const runChapterAnalysis = async (
    imageIds: string[],
    previewUrl: string,
    filename: string,
  ) => {
    setWorkflow({
      stage: "analyzing",
      previewUrl,
      imageId: imageIds[0] ?? "",
      filename,
    });

    try {
      const analysis = await analyzeChapterPages(imageIds);
      if (!analysis.readable) {
        setWorkflow({
          stage: "unreadable",
          previewUrl,
          message: analysis.message,
        });
        return;
      }

      setQueuedPages([]);
      const firstPageUrl =
        analysis.pages && analysis.pages.length > 0
          ? resolveBackendImageUrl(analysis.pages[0].image_url, analysis.is_builtin)
          : previewUrl;

      setWorkflow({
        stage: "reviewing",
        previewUrl: firstPageUrl,
        analysis,
      });
    } catch (err: unknown) {
      if (err instanceof AnalyzeRequestError) {
        setWorkflow({
          stage: "error",
          previewUrl,
          retryUploadFile: null,
          retryAnalyzeImageId: imageIds[0] ?? null,
          errorCode: err.isServerDetail ? null : err.code,
          serverMessage: err.isServerDetail ? err.message : null,
        });
        return;
      }

      setWorkflow({
        stage: "error",
        previewUrl,
        retryUploadFile: null,
        retryAnalyzeImageId: imageIds[0] ?? null,
        errorCode: "analyzeFailed",
        serverMessage: err instanceof Error ? err.message : null,
      });
    }
  };

  const submitQueuedChapter = async (pagesToSubmit: QueuedPageItem[]) => {
    if (pagesToSubmit.length === 0) {
      return;
    }
    const first = pagesToSubmit[0];
    setWorkflow({
      stage: "uploading",
      previewUrl: first.previewUrl,
      filename:
        pagesToSubmit.length === 1
          ? first.file.name
          : `${pagesToSubmit.length} pages`,
    });

    try {
      const uploadedIds: string[] = [];
      for (const item of pagesToSubmit) {
        const up = await uploadImageToBackend(item.file);
        uploadedIds.push(up.image_id);
      }
      await runChapterAnalysis(
        uploadedIds,
        first.previewUrl,
        pagesToSubmit.map((p) => p.file.name).join(", "),
      );
    } catch (err: unknown) {
      if (err instanceof UploadRequestError) {
        setWorkflow({
          stage: "error",
          previewUrl: first.previewUrl,
          retryUploadFile: first.file,
          retryAnalyzeImageId: null,
          errorCode: err.isServerDetail ? null : err.code,
          serverMessage: err.isServerDetail ? err.message : null,
        });
        return;
      }
      setWorkflow({
        stage: "error",
        previewUrl: first.previewUrl,
        retryUploadFile: first.file,
        retryAnalyzeImageId: null,
        errorCode: "uploadFailed",
        serverMessage: err instanceof Error ? err.message : null,
      });
    }
  };

  const handleUploadPicked = async (event: ChangeEvent<HTMLInputElement>) => {
    const pickedFiles = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (pickedFiles.length === 0) {
      return;
    }

    const newItems: QueuedPageItem[] = [];
    for (const file of pickedFiles) {
      const validationFailure = validateImageFileCode(file);
      if (validationFailure) {
        setWorkflow({
          stage: "error",
          previewUrl: null,
          retryUploadFile: null,
          retryAnalyzeImageId: null,
          errorCode: validationFailure.code,
          serverMessage: null,
        });
        return;
      }
      try {
        const previewUrl = await readFileAsDataUrl(file);
        newItems.push({ file, previewUrl });
      } catch {
        setWorkflow({
          stage: "error",
          previewUrl: null,
          retryUploadFile: null,
          retryAnalyzeImageId: null,
          errorCode: "uploadPreviewFailed",
          serverMessage: null,
        });
        return;
      }
    }

    setQueuedPages((prev) => [...prev, ...newItems]);
  };

  const handleCameraConfirm = ({
    file,
    previewUrl,
  }: {
    file: File;
    previewUrl: string;
  }) => {
    setIsCameraOpen(false);
    setQueuedPages((prev) => [...prev, { file, previewUrl }]);
  };

  const isBusy =
    workflow.stage === "uploading" || workflow.stage === "analyzing";

  const readyLessonText =
    workflow.stage === "ready"
      ? getLocalizedLessonFields(workflow.analysis, language)
      : null;

  const resolvedErrorText =
    workflow.stage === "error"
      ? workflow.serverMessage ??
        copy.messages[workflow.errorCode ?? "analyzeFailed"]
      : "";

  return (
    <div className="relative flex min-h-dvh w-full flex-1 flex-col overflow-x-hidden">
      <PastelBackdrop />

      <main className="relative z-10 mx-auto flex w-full max-w-4xl min-w-0 flex-1 flex-col items-center justify-center px-4 py-4 text-center sm:px-8 sm:py-6">
        {/* Animated Mascot: Guru */}
        <div className="mb-1.5 sm:mb-2">
          <GuruMascot />
        </div>

        {/* Playful Storybook Heading & Subtitle */}
        <header className="w-full max-w-2xl space-y-1 sm:space-y-1.5">
          <h1 className="text-[1.65rem] leading-tight font-black tracking-tight text-[#2d2654] drop-shadow-[0_2px_0_rgba(255,255,255,0.85)] sm:text-5xl">
            {copy.homeTitle}
          </h1>
          <p className="text-base font-extrabold text-[#5d538a] sm:text-2xl">
            {copy.homeSubtitle}
          </p>
        </header>

        {/* Large Child-Friendly Language Selector */}
        <LanguageSelector variant="home" />

        {/* Large Central Magical Open Book Illustration */}
        <section
          aria-label={copy.magicalBookAria}
          className="my-2 w-full sm:my-2.5"
        >
          <MagicalBookIllustration />
        </section>

        {/* Primary & Secondary Action Buttons */}
        <div className="flex w-full max-w-xl flex-col items-center justify-center gap-3.5 sm:flex-row sm:gap-5">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setIsCameraOpen(true)}
            className="group relative inline-flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-full border-2 border-white/90 border-b-[5px] border-b-[#eb9f6e] bg-gradient-to-r from-[#ffc5a8] via-[#ffe08c] to-[#fff0a6] px-8 py-4 text-lg font-black text-[#3b2957] shadow-[0_12px_26px_rgba(241,168,118,0.34)] transition-all duration-200 hover:-translate-y-1 hover:shadow-[0_16px_32px_rgba(241,168,118,0.45)] active:translate-y-0.5 active:border-b-2 disabled:cursor-not-allowed disabled:opacity-65 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#a8dcff] sm:w-auto sm:min-w-[240px] sm:text-xl"
          >
            <span
              aria-hidden="true"
              className="inline-block text-2xl transition-transform duration-200 group-hover:scale-115 group-hover:-rotate-12"
            >
              📸
            </span>
            <span>{copy.takePicture}</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => uploadInputRef.current?.click()}
            className="group inline-flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-full border-2 border-[#d8c8ff] border-b-[5px] border-b-[#bfa8f7] bg-white/85 px-7 py-3.5 text-base font-extrabold text-[#4c3f7e] shadow-[0_8px_20px_rgba(147,125,214,0.16)] backdrop-blur-sm transition-all duration-200 hover:-translate-y-1 hover:bg-[#f4eeff] hover:shadow-[0_12px_24px_rgba(147,125,214,0.24)] active:translate-y-0.5 active:border-b-2 disabled:cursor-not-allowed disabled:opacity-65 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#ffd980] sm:w-auto sm:text-lg"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-5 w-5 text-[#8870d6] transition-transform duration-200 group-hover:-translate-y-0.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 16V4" />
              <path d="m7 9 5-5 5 5" />
              <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
            </svg>
            <span>{copy.uploadPicture}</span>
          </button>

          <input
            ref={uploadInputRef}
            type="file"
            multiple
            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
            aria-label={copy.uploadPictureAria}
            className="hidden"
            onChange={(e) => {
              void handleUploadPicked(e);
            }}
          />
        </div>

        {/* Multi-page textbook staging tray */}
        {queuedPages.length > 0 && !isBusy && (
          <div className="mt-4 w-full max-w-xl rounded-3xl border-2 border-white/95 bg-white/90 p-3.5 text-left shadow-md backdrop-blur-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-black text-[#423278] sm:text-sm">
                📚 {copy.pagesQueuedLabel(queuedPages.length)}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => uploadInputRef.current?.click()}
                  className="cursor-pointer rounded-full border border-[#d6c8fb] bg-[#f8f5ff] px-3 py-1 text-xs font-black text-[#4c3f7e] hover:bg-[#efe8ff]"
                >
                  {copy.addMorePages}
                </button>
                <button
                  type="button"
                  onClick={() => setQueuedPages([])}
                  className="cursor-pointer rounded-full px-2.5 py-1 text-xs font-bold text-[#8b7ab8] hover:bg-[#f6f1ff]"
                >
                  {copy.clearPages}
                </button>
              </div>
            </div>

            <div className="mt-2.5 flex items-center gap-2 overflow-x-auto pb-1">
              {queuedPages.map((pg, idx) => (
                <div
                  key={`${pg.file.name}-${idx}`}
                  className="relative shrink-0 overflow-hidden rounded-xl border-2 border-[#e0d4ff] bg-white"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={pg.previewUrl}
                    alt={`Page ${idx + 1}`}
                    className="h-16 w-14 object-cover"
                  />
                  <span className="absolute top-1 left-1 rounded-full bg-[#3b2957]/85 px-1.5 py-0.5 text-[10px] font-black text-white">
                    {idx + 1}
                  </span>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                void submitQueuedChapter(queuedPages);
              }}
              className="mt-3 w-full cursor-pointer rounded-full border-2 border-white border-b-4 border-b-[#eb9f6e] bg-gradient-to-r from-[#ffc5a8] via-[#ffe08c] to-[#fff0a6] px-5 py-2.5 text-sm font-black text-[#3b2957] shadow-sm transition-transform hover:-translate-y-0.5 active:scale-95"
            >
              ✨ {copy.createChapterLesson}
            </button>
          </div>
        )}

        {/* Upload / Reading / Unreadable / Error Feedback */}
        {workflow.stage === "uploading" && (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 inline-flex max-w-md items-center gap-3 rounded-full border-2 border-white/95 bg-white/90 py-2 pr-5 pl-2.5 text-sm font-extrabold text-[#4e4280] shadow-md backdrop-blur-sm"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={workflow.previewUrl}
              alt={copy.sendingAlt}
              className="h-9 w-9 shrink-0 rounded-full border-2 border-[#ffe28a] object-cover"
            />
            <span
              aria-hidden="true"
              className="h-5 w-5 shrink-0 animate-spin rounded-full border-[3px] border-[#d8c8ff] border-t-[#ff9f7f]"
            />
            <span>{copy.sendingPicture}</span>
          </div>
        )}

        {workflow.stage === "analyzing" && (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 inline-flex max-w-md items-center gap-3 rounded-full border-2 border-white/95 bg-gradient-to-r from-[#eef8ff] via-[#f6f0ff] to-[#fff7db] py-2 pr-5 pl-2.5 text-sm font-extrabold text-[#443875] shadow-md backdrop-blur-sm"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={workflow.previewUrl}
              alt={copy.readingAlt}
              className="h-10 w-10 shrink-0 rounded-full border-2 border-[#a8dcff] object-cover"
            />
            <span className="animate-bounce text-lg" aria-hidden="true">
              📖
            </span>
            <span>{copy.guruReading}</span>
          </div>
        )}

        {workflow.stage === "ready" && !workflow.viewerOpen && readyLessonText && (
          <div
            role="status"
            className="mt-4 inline-flex max-w-lg items-center gap-3 rounded-full border-2 border-white/95 bg-gradient-to-r from-[#eefbf5] via-[#fffbe8] to-[#f4efff] py-2 pr-3 pl-2.5 text-left text-sm font-bold text-[#3f356e] shadow-md backdrop-blur-sm"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={workflow.previewUrl}
              alt={copy.readyLessonAlt}
              className="h-10 w-10 shrink-0 rounded-full border-2 border-[#a7e9cb] object-cover"
            />
            <div className="min-w-0">
              <p className="truncate font-black text-[#2d6a4f]">
                🎉 {readyLessonText.chapter_or_topic}
              </p>
              <p className="truncate text-xs font-bold text-[#665b94]">
                {copy.conceptsReady(workflow.analysis.concepts.length)}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setWorkflow({ ...workflow, viewerOpen: true })
              }
              className="shrink-0 cursor-pointer rounded-full border border-[#c8b8f8] bg-white px-4 py-2 text-xs font-black text-[#4c3f7e] shadow-sm transition-colors hover:bg-[#f4eeff]"
            >
              {copy.openLesson}
            </button>
          </div>
        )}

        {workflow.stage === "unreadable" && (
          <div
            role="alert"
            className="mt-4 flex max-w-lg flex-col items-center gap-2.5 rounded-3xl border-2 border-[#ffe0b2] bg-[#fffaf0]/95 px-5 py-3.5 text-sm font-bold text-[#664422] shadow-sm backdrop-blur-sm"
          >
            <div className="flex items-center gap-3 text-left">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={workflow.previewUrl}
                alt={copy.unreadableAlt}
                className="h-11 w-11 shrink-0 rounded-2xl border-2 border-[#ffd49e] object-cover"
              />
              <p>🦉 {workflow.message}</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setIsCameraOpen(true)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#f5b49b] bg-white px-4 py-2 text-xs font-black text-[#6c3124] transition-colors hover:bg-[#ffefe6]"
              >
                <span aria-hidden="true">📸</span>
                <span>{copy.retakePicture}</span>
              </button>
              <button
                type="button"
                onClick={() => setWorkflow({ stage: "idle" })}
                className="cursor-pointer rounded-full px-3.5 py-2 text-xs font-black text-[#8f6d46] transition-colors hover:bg-[#fff0d9]"
              >
                {copy.dismiss}
              </button>
            </div>
          </div>
        )}

        {workflow.stage === "error" && (
          <div
            role="alert"
            className="mt-4 inline-flex max-w-lg flex-wrap items-center justify-center gap-2.5 rounded-3xl border-2 border-[#ffd4c2] bg-[#fff5f0]/95 px-4 py-2.5 text-sm font-bold text-[#7a3b2e] shadow-sm backdrop-blur-sm"
          >
            <span>🦉 {resolvedErrorText}</span>
            {workflow.retryUploadFile && workflow.previewUrl && (
              <button
                type="button"
                onClick={() => {
                  if (workflow.retryUploadFile && workflow.previewUrl) {
                    void submitQueuedChapter([
                      {
                        file: workflow.retryUploadFile,
                        previewUrl: workflow.previewUrl,
                      },
                    ]);
                  }
                }}
                className="cursor-pointer rounded-full border border-[#f5b49b] bg-white px-3.5 py-1.5 text-xs font-black text-[#6c3124] transition-colors hover:bg-[#ffe8de]"
              >
                {copy.tryAgain}
              </button>
            )}
            {workflow.retryAnalyzeImageId && workflow.previewUrl && (
              <button
                type="button"
                onClick={() => {
                  if (workflow.retryAnalyzeImageId && workflow.previewUrl) {
                    void runChapterAnalysis(
                      [workflow.retryAnalyzeImageId],
                      workflow.previewUrl,
                      copy.fallbackPageLabel,
                    );
                  }
                }}
                className="cursor-pointer rounded-full border border-[#f5b49b] bg-white px-3.5 py-1.5 text-xs font-black text-[#6c3124] transition-colors hover:bg-[#ffe8de]"
              >
                {copy.tryReadingAgain}
              </button>
            )}
            <button
              type="button"
              onClick={() => setWorkflow({ stage: "idle" })}
              aria-label={copy.dismissErrorAria}
              className="cursor-pointer rounded-full px-1.5 py-0.5 text-xs font-black text-[#a66658] transition-colors hover:bg-[#ffe8de]"
            >
              ✕
            </button>
          </div>
        )}

        {/* Pre-Lesson Extracted Chapter Review Card */}
        {workflow.stage === "reviewing" && (
          <section
            aria-label={copy.chapterReviewTitle}
            className="mt-4 w-full max-w-xl rounded-3xl border-2 border-white/95 bg-white/95 p-4 text-left shadow-lg backdrop-blur-sm"
          >
            <div className="flex items-start gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={workflow.previewUrl}
                alt={copy.readyLessonAlt}
                className="h-14 w-14 shrink-0 rounded-2xl border-2 border-[#a7e9cb] object-cover"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-black tracking-wide text-[#5d429c] uppercase">
                  ✨ {copy.chapterReviewTitle}
                </p>
                <h2 className="text-lg font-black text-[#2d2654]">
                  {getLocalizedLessonFields(workflow.analysis, language).chapter_or_topic}
                </h2>
                <p className="mt-0.5 text-xs font-bold text-[#5d538a] sm:text-sm">
                  {getLocalizedLessonFields(workflow.analysis, language).chapter_overview}
                </p>
              </div>
            </div>

            <p className="mt-2.5 text-xs font-extrabold text-[#6b6099]">
              {copy.chapterReviewSubtitle}
            </p>
            <div className="mt-2 space-y-1.5">
              {workflow.analysis.concepts.map((c, idx) => {
                const loc = getLocalizedConceptFields(c, language);
                return (
                  <div
                    key={c.concept_id ?? idx}
                    className="flex items-center gap-2 rounded-xl border border-[#ece4ff] bg-[#f9f6ff] px-3 py-1.5 text-xs font-extrabold text-[#3b2957] sm:text-sm"
                  >
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#ffcf9e] text-[11px] font-black">
                      {idx + 1}
                    </span>
                    <span className="truncate">{loc.title}</span>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() =>
                setWorkflow({
                  stage: "ready",
                  previewUrl: workflow.previewUrl,
                  analysis: workflow.analysis,
                  viewerOpen: true,
                  conceptIndex: 0,
                  visitedIndices:
                    workflow.analysis.concepts.length > 0 ? [0] : [],
                })
              }
              className="mt-3.5 w-full cursor-pointer rounded-full border-2 border-white border-b-4 border-b-[#eb9f6e] bg-gradient-to-r from-[#ffc5a8] via-[#ffe08c] to-[#fff0a6] px-6 py-2.5 text-sm font-black text-[#3b2957] shadow-sm transition-transform hover:-translate-y-0.5 active:scale-95 sm:text-base"
            >
              🚀 {copy.chapterReviewStart}
            </button>
          </section>
        )}

        {/* Friendly Footer Message */}
        <p className="mt-5 inline-flex items-center gap-2 text-sm font-extrabold tracking-wide text-[#6b6099] sm:mt-6 sm:text-base">
          <span aria-hidden="true">✨</span>
          <span>{copy.footerMagic}</span>
          <span aria-hidden="true">✨</span>
        </p>
      </main>

      {isCameraOpen && (
        <CameraModal
          onClose={() => setIsCameraOpen(false)}
          onConfirm={handleCameraConfirm}
        />
      )}

      {workflow.stage === "ready" && workflow.viewerOpen && (
        <LessonViewer
          analysis={workflow.analysis}
          previewUrl={workflow.previewUrl}
          currentIndex={workflow.conceptIndex}
          visitedIndices={workflow.visitedIndices}
          onSelectIndex={(nextIndex) =>
            setWorkflow((prev) => {
              if (prev.stage !== "ready") {
                return prev;
              }
              const visitedIndices = prev.visitedIndices.includes(nextIndex)
                ? prev.visitedIndices
                : [...prev.visitedIndices, nextIndex];
              saveChapterProgress(prev.analysis.chapter_id, {
                conceptIndex: nextIndex,
                visitedIndices,
              });
              return {
                ...prev,
                conceptIndex: nextIndex,
                visitedIndices,
              };
            })
          }
          onConceptVideoUpdated={(conceptId, videoMeta) =>
            setWorkflow((prev) => {
              if (prev.stage !== "ready") {
                return prev;
              }
              const updatedAnalysis: ImageAnalysisResult = {
                ...prev.analysis,
                concepts: prev.analysis.concepts.map((concept) =>
                  concept.concept_id === conceptId
                    ? {
                        ...concept,
                        video_url: videoMeta.videoUrl,
                        video_source: videoMeta.videoSource,
                        video_status: videoMeta.videoStatus,
                      }
                    : concept,
                ),
              };
              saveCachedChapter3Lesson(updatedAnalysis);
              return {
                ...prev,
                analysis: updatedAnalysis,
              };
            })
          }
          onClose={() =>
            setWorkflow((prev) =>
              prev.stage === "ready" ? { ...prev, viewerOpen: false } : prev,
            )
          }
        />
      )}
    </div>
  );
}
