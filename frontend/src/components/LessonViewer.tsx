"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { StorybookCanvasStage } from "@/components/StorybookCanvasStage";
import { useLanguage } from "@/components/LanguageProvider";
import { LanguageSelector } from "@/components/LanguageSelector";
import {
  SpeakerButton,
  type SpeakerControlStatus,
} from "@/components/SpeakerButton";
import type { ImageAnalysisResult } from "@/lib/analyzeImage";
import {
  requestConceptVideo,
  resolveVideoStreamUrl,
  VideoGenerationError,
  type VideoGenErrorCode,
} from "@/lib/generateVideo";
import {
  type AppLanguage,
  getLocalizedConceptFields,
  getLocalizedLessonFields,
  LANGUAGE_OPTIONS,
} from "@/lib/i18n";
import {
  buildMicroNarrationPlan,
  MAX_ANIMATION_DURATION_SEC,
  toLocalizedDigits,
} from "@/lib/microNarration";
import { type NarrationSection } from "@/lib/narrateConcept";
import {
  getServerSpeechCapabilitiesSnapshot,
  getSpeechCapabilitiesSnapshot,
  speakBeatSequence,
  speakBrowserNarration,
  stopBrowserSpeech,
  subscribeSpeechCapabilities,
} from "@/lib/speechSynthesis";

interface ConceptVideoUpdate {
  videoUrl: string;
  videoSource: string;
  videoStatus: string;
}

interface LessonViewerProps {
  analysis: ImageAnalysisResult;
  previewUrl: string;
  currentIndex: number;
  visitedIndices: number[];
  onSelectIndex: (index: number) => void;
  onConceptVideoUpdated: (
    conceptId: string,
    meta: ConceptVideoUpdate,
  ) => void;
  onClose: () => void;
}

type SpeechMode = "section" | "video";

type SpeechUiState =
  | { status: "idle" }
  | {
      status: "playing";
      mode: SpeechMode;
      section?: NarrationSection;
      conceptId: string;
      language: AppLanguage;
    }
  | {
      status: "notice";
      conceptId: string;
      language: AppLanguage;
      kind: "missing_voice" | "unsupported";
    };

type VideoRequestState =
  | { status: "idle" }
  | { status: "generating"; conceptId: string }
  | {
      status: "error";
      conceptId: string;
      errorCode: VideoGenErrorCode;
      serverMessage: string | null;
    };

export function LessonViewer({
  analysis,
  previewUrl,
  currentIndex,
  visitedIndices,
  onSelectIndex,
  onConceptVideoUpdated,
  onClose,
}: LessonViewerProps) {
  const { language, copy } = useLanguage();
  const totalConcepts = analysis.concepts.length;
  const safeIndex = Math.min(currentIndex, Math.max(totalConcepts - 1, 0));
  const activeConcept = analysis.concepts[safeIndex];
  const activeConceptId = activeConcept?.concept_id ?? null;

  const speechCaps = useSyncExternalStore(
    subscribeSpeechCapabilities,
    getSpeechCapabilitiesSnapshot,
    getServerSpeechCapabilitiesSnapshot,
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoAbortMapRef = useRef<Map<string, AbortController>>(new Map());
  const inFlightConceptVideosRef = useRef<Set<string>>(new Set());
  const autoPlayedVideosRef = useRef<Set<string>>(new Set());
  const autoPlayedStagesRef = useRef<Set<string>>(new Set());
  const rafIdRef = useRef<number | null>(null);
  const elapsedSecRef = useRef<number>(0);
  const beatIndexRef = useRef<number>(0);
  const isMountedRef = useRef(true);

  const [speechState, setSpeechState] = useState<SpeechUiState>({
    status: "idle",
  });
  const [videoRequestState, setVideoRequestState] = useState<VideoRequestState>(
    { status: "idle" },
  );
  const [stageMode, setStageMode] = useState<"interactive" | "video">(
    "interactive",
  );
  const [stageStatus, setStageStatus] = useState<
    "idle" | "playing" | "paused" | "ended"
  >("idle");
  const [stageElapsedSec, setStageElapsedSec] = useState(0);
  const [activeBeatIndex, setActiveBeatIndex] = useState(0);
  const [subSceneState, setSubSceneState] = useState<{
    key: string;
    index: number;
  }>({
    key: `${analysis.chapter_id ?? analysis.image_id}:${activeConceptId ?? safeIndex}`,
    index: 0,
  });
  const subSceneKey = `${analysis.chapter_id ?? analysis.image_id}:${activeConceptId ?? safeIndex}`;
  const subSceneIndex = subSceneState.key === subSceneKey ? subSceneState.index : 0;
  const setSubSceneIndex = useCallback(
    (nextIndex: number) => {
      setSubSceneState({ key: subSceneKey, index: nextIndex });
    },
    [subSceneKey],
  );
  const [selectedQaChoices, setSelectedQaChoices] = useState<
    Record<string, string>
  >({});
  const [replayNonce, setReplayNonce] = useState(0);
  const [measuredNarrationSec, setMeasuredNarrationSec] = useState<
    number | null
  >(null);
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);
  const [isVoiceMuted, setIsVoiceMuted] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);

  const activeMicroPlan = useMemo(
    () =>
      activeConcept
        ? buildMicroNarrationPlan(activeConcept, language, subSceneIndex)
        : null,
    [activeConcept, language, subSceneIndex],
  );
  const supportsInteractiveStage =
    activeMicroPlan !== null && activeMicroPlan.sceneKind !== "passive_video";

  const stopStageRaf = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    const abortControllers = videoAbortMapRef.current;
    return () => {
      isMountedRef.current = false;
      stopStageRaf();
      stopBrowserSpeech();
      for (const ctrl of abortControllers.values()) {
        ctrl.abort();
      }
      abortControllers.clear();
    };
  }, [stopStageRaf]);

  const stopAllSpeech = useCallback(() => {
    stopBrowserSpeech();
    setSpeechState({ status: "idle" });
  }, []);

  const pauseVideoElement = useCallback(() => {
    stopStageRaf();
    const video = videoRef.current;
    if (video && !video.paused) {
      video.pause();
    }
    setIsVideoPlaying(false);
    setStageStatus((curr) => (curr === "playing" ? "paused" : curr));
  }, [stopStageRaf]);

  const handleClose = useCallback(() => {
    stopAllSpeech();
    pauseVideoElement();
    onClose();
  }, [onClose, pauseVideoElement, stopAllSpeech]);

  const handleSelectConcept = useCallback(
    (nextIndex: number) => {
      if (nextIndex !== safeIndex) {
        stopStageRaf();
        stopAllSpeech();
        const video = videoRef.current;
        if (video) {
          video.pause();
          video.currentTime = 0;
        }
        elapsedSecRef.current = 0;
        beatIndexRef.current = 0;
        setStageStatus("idle");
        setStageElapsedSec(0);
        setActiveBeatIndex(0);
        setSubSceneIndex(0);
        setMeasuredNarrationSec(null);
        setIsVideoPlaying(false);
        setVideoProgress(0);
        setVideoRequestState({ status: "idle" });
      }
      onSelectIndex(nextIndex);
    },
    [onSelectIndex, safeIndex, setSubSceneIndex, stopAllSpeech, stopStageRaf],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        handleClose();
      } else if (event.key === "ArrowRight" && safeIndex < totalConcepts - 1) {
        handleSelectConcept(Math.min(safeIndex + 1, totalConcepts - 1));
      } else if (event.key === "ArrowLeft" && safeIndex > 0) {
        handleSelectConcept(Math.max(safeIndex - 1, 0));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleClose, handleSelectConcept, safeIndex, totalConcepts]);

  const triggerVideoGeneration = useCallback(
    async (conceptId: string, forceRegenerate = false) => {
      if (inFlightConceptVideosRef.current.has(conceptId) && !forceRegenerate) {
        return;
      }

      const prevCtrl = videoAbortMapRef.current.get(conceptId);
      if (prevCtrl) {
        prevCtrl.abort();
      }
      const controller = new AbortController();
      videoAbortMapRef.current.set(conceptId, controller);
      inFlightConceptVideosRef.current.add(conceptId);

      setVideoRequestState((curr) =>
        curr.status === "generating" && curr.conceptId === conceptId
          ? curr
          : { status: "generating", conceptId },
      );

      try {
        const res = await requestConceptVideo({
          conceptId,
          forceRegenerate,
          signal: controller.signal,
        });
        if (!isMountedRef.current) {
          return;
        }
        inFlightConceptVideosRef.current.delete(conceptId);
        videoAbortMapRef.current.delete(conceptId);

        onConceptVideoUpdated(conceptId, {
          videoUrl: res.video_url,
          videoSource: res.source,
          videoStatus: res.status,
        });
        setVideoRequestState((curr) =>
          curr.status !== "idle" &&
          "conceptId" in curr &&
          curr.conceptId === conceptId
            ? { status: "idle" }
            : curr,
        );
      } catch (err: unknown) {
        inFlightConceptVideosRef.current.delete(conceptId);
        videoAbortMapRef.current.delete(conceptId);
        if (!isMountedRef.current) {
          return;
        }
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        if (err instanceof VideoGenerationError) {
          setVideoRequestState({
            status: "error",
            conceptId,
            errorCode: err.code,
            serverMessage: err.isServerDetail ? err.message : null,
          });
          return;
        }
        setVideoRequestState({
          status: "error",
          conceptId,
          errorCode: "videoFailed",
          serverMessage: null,
        });
      }
    },
    [onConceptVideoUpdated],
  );

  // Lazily ensure the active concept has a dynamically generated video,
  // and gently warm remaining concepts in the background without blocking UI.
  useEffect(() => {
    if (!activeConcept || !activeConceptId) {
      return;
    }
    const alreadyGenerated =
      activeConcept.video_source === "generated" &&
      activeConcept.video_status === "ready" &&
      Boolean(activeConcept.video_url);

    if (!alreadyGenerated && !inFlightConceptVideosRef.current.has(activeConceptId)) {
      const timer = window.setTimeout(() => {
        void triggerVideoGeneration(activeConceptId, false);
      }, 0);
      return () => window.clearTimeout(timer);
    }

    // Sequentially warm the next un-generated concept in the lesson so navigating feels instant.
    const nextPending = analysis.concepts.find(
      (c) =>
        Boolean(c.concept_id) &&
        c.concept_id !== activeConceptId &&
        !(
          c.video_source === "generated" &&
          c.video_status === "ready" &&
          Boolean(c.video_url)
        ) &&
        !inFlightConceptVideosRef.current.has(c.concept_id!),
    );
    if (nextPending?.concept_id) {
      const timer = window.setTimeout(() => {
        if (isMountedRef.current && nextPending.concept_id) {
          void triggerVideoGeneration(nextPending.concept_id, false);
        }
      }, 350);
      return () => window.clearTimeout(timer);
    }
  }, [activeConcept, activeConceptId, analysis.concepts, triggerVideoGeneration]);

  const effectiveSpeechState = useMemo<SpeechUiState>(() => {
    if (speechState.status === "idle") {
      return speechState;
    }
    if (
      speechState.conceptId === activeConceptId &&
      speechState.language === language
    ) {
      return speechState;
    }
    return { status: "idle" };
  }, [activeConceptId, language, speechState]);

  const speakInteractivePlan = useCallback(
    (
      planToSpeak: ReturnType<typeof buildMicroNarrationPlan>,
      targetLanguage: AppLanguage,
      conceptId: string,
      startBeat: number,
    ) => {
      if (isVoiceMuted || planToSpeak.beats.length === 0) {
        return;
      }
      const clampedBeat = Math.min(
        Math.max(0, startBeat),
        planToSpeak.beats.length - 1,
      );
      const outcome = speakBeatSequence({
        beats: planToSpeak.beats,
        language: targetLanguage,
        rate: planToSpeak.speechRate,
        startBeatIndex: clampedBeat,
        onBeatStart: (beatIdx) => {
          if (!isMountedRef.current) {
            return;
          }
          beatIndexRef.current = beatIdx;
          setActiveBeatIndex(beatIdx);
          const beatStart = planToSpeak.beats[beatIdx]?.startSec ?? 0;
          if (elapsedSecRef.current < beatStart) {
            elapsedSecRef.current = beatStart;
            setStageElapsedSec(beatStart);
          }
          setSpeechState({
            status: "playing",
            mode: "video",
            conceptId,
            language: targetLanguage,
          });
        },
        onComplete: ({ actualDurationMs }) => {
          if (!isMountedRef.current) {
            return;
          }
          const sec = Number((actualDurationMs / 1000).toFixed(2));
          setMeasuredNarrationSec(sec);
          setSpeechState((prev) =>
            prev.status === "playing" && prev.mode === "video"
              ? { status: "idle" }
              : prev,
          );
        },
        onError: () => {
          if (!isMountedRef.current) {
            return;
          }
          setSpeechState({ status: "idle" });
        },
      });

      if (!outcome.started) {
        if (outcome.reason === "missing_voice") {
          setSpeechState({
            status: "notice",
            conceptId,
            language: targetLanguage,
            kind: "missing_voice",
          });
        } else if (outcome.reason === "unsupported") {
          setSpeechState({
            status: "notice",
            conceptId,
            language: targetLanguage,
            kind: "unsupported",
          });
        }
      }
    },
    [isVoiceMuted],
  );

  const startStageTimer = useCallback(
    (initialSec: number, planBeats: ReturnType<typeof buildMicroNarrationPlan>["beats"]) => {
      stopStageRaf();
      const startPerf = performance.now();
      const baseSec = Math.min(MAX_ANIMATION_DURATION_SEC, Math.max(0, initialSec));

      const tick = () => {
        if (!isMountedRef.current) {
          return;
        }
        const deltaSec = (performance.now() - startPerf) / 1000;
        const nextSec = Math.min(MAX_ANIMATION_DURATION_SEC, baseSec + deltaSec);
        elapsedSecRef.current = nextSec;
        setStageElapsedSec(nextSec);

        // Advance visual beat gently when silent or missing OS voice
        const foundIdx = planBeats.findIndex(
          (b) => nextSec >= b.startSec && nextSec <= b.endSec,
        );
        if (foundIdx >= 0 && foundIdx > beatIndexRef.current) {
          beatIndexRef.current = foundIdx;
          setActiveBeatIndex(foundIdx);
        } else if (nextSec >= MAX_ANIMATION_DURATION_SEC && planBeats.length > 0) {
          const lastIdx = planBeats.length - 1;
          beatIndexRef.current = lastIdx;
          setActiveBeatIndex(lastIdx);
        }

        if (nextSec >= MAX_ANIMATION_DURATION_SEC) {
          rafIdRef.current = null;
          setStageStatus("ended");
          return;
        }
        rafIdRef.current = window.requestAnimationFrame(tick);
      };

      rafIdRef.current = window.requestAnimationFrame(tick);
    },
    [stopStageRaf],
  );

  const handlePlayInteractiveStage = useCallback(
    (restart = false) => {
      if (!activeConcept || !activeConceptId || !activeMicroPlan) {
        return;
      }
      stopBrowserSpeech();
      let resumeFromSec = elapsedSecRef.current;
      let resumeFromBeat = beatIndexRef.current;
      if (restart || stageStatus === "ended" || resumeFromSec >= MAX_ANIMATION_DURATION_SEC) {
        resumeFromSec = 0;
        resumeFromBeat = 0;
        elapsedSecRef.current = 0;
        beatIndexRef.current = 0;
        setStageElapsedSec(0);
        setActiveBeatIndex(0);
        setMeasuredNarrationSec(null);
        setReplayNonce((n) => n + 1);
      }

      setStageStatus("playing");
      startStageTimer(resumeFromSec, activeMicroPlan.beats);
      speakInteractivePlan(
        activeMicroPlan,
        language,
        activeConceptId,
        resumeFromBeat,
      );
    },
    [
      activeConcept,
      activeConceptId,
      activeMicroPlan,
      language,
      speakInteractivePlan,
      stageStatus,
      startStageTimer,
    ],
  );

  const handlePauseInteractiveStage = useCallback(() => {
    stopStageRaf();
    stopAllSpeech();
    setStageStatus("paused");
  }, [stopAllSpeech, stopStageRaf]);

  useEffect(() => {
    if (!supportsInteractiveStage || stageMode !== "interactive" || !activeConceptId) {
      return;
    }
    if (autoPlayedStagesRef.current.has(activeConceptId)) {
      return;
    }
    autoPlayedStagesRef.current.add(activeConceptId);
    const timer = window.setTimeout(() => {
      if (isMountedRef.current) {
        handlePlayInteractiveStage(true);
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [
    activeConceptId,
    handlePlayInteractiveStage,
    stageMode,
    supportsInteractiveStage,
  ]);

  const buildVideoNarrationScript = useCallback(
    (conceptIdx: number, targetLanguage: AppLanguage, targetSubScene = 0): string => {
      const targetConcept = analysis.concepts[conceptIdx];
      if (!targetConcept) {
        return "";
      }
      const plan = buildMicroNarrationPlan(targetConcept, targetLanguage, targetSubScene);
      if (plan.fullScript.trim()) {
        return plan.fullScript;
      }
      const txt = getLocalizedConceptFields(targetConcept, targetLanguage);
      return [txt.title, txt.story_narration || txt.explanation]
        .filter((s) => s.trim().length > 0)
        .join(". ");
    },
    [analysis.concepts],
  );

  const speakForVideo = useCallback(
    (
      targetLanguage: AppLanguage,
      conceptId: string,
      script: string,
      rate = 1.0,
    ) => {
      if (isVoiceMuted || !script.trim()) {
        return;
      }
      const outcome = speakBrowserNarration({
        text: script,
        language: targetLanguage,
        rate,
        onStart: () => {
          if (!isMountedRef.current) {
            return;
          }
          setSpeechState({
            status: "playing",
            mode: "video",
            conceptId,
            language: targetLanguage,
          });
        },
        onEnd: () => {
          if (!isMountedRef.current) {
            return;
          }
          setSpeechState((prev) =>
            prev.status === "playing" && prev.mode === "video"
              ? { status: "idle" }
              : prev,
          );
        },
        onError: () => {
          if (!isMountedRef.current) {
            return;
          }
          setSpeechState({ status: "idle" });
        },
      });

      if (!outcome.started) {
        if (outcome.reason === "missing_voice") {
          setSpeechState({
            status: "notice",
            conceptId,
            language: targetLanguage,
            kind: "missing_voice",
          });
        } else if (outcome.reason === "unsupported") {
          setSpeechState({
            status: "notice",
            conceptId,
            language: targetLanguage,
            kind: "unsupported",
          });
        }
      }
    },
    [isVoiceMuted],
  );

  const handlePlayUnifiedVideo = useCallback(
    async (restart = false) => {
      const video = videoRef.current;
      if (!video || !activeConceptId) {
        return;
      }
      stopBrowserSpeech();
      if (restart || video.ended) {
        video.currentTime = 0;
        setVideoProgress(0);
      }
      video.muted = true;
      try {
        await video.play();
        setIsVideoPlaying(true);
        const script = buildVideoNarrationScript(safeIndex, language, subSceneIndex);
        const rate = activeMicroPlan?.speechRate ?? 1.0;
        speakForVideo(language, activeConceptId, script, rate);
      } catch {
        setIsVideoPlaying(false);
      }
    },
    [
      activeConceptId,
      activeMicroPlan,
      buildVideoNarrationScript,
      language,
      safeIndex,
      speakForVideo,
      subSceneIndex,
    ],
  );

  const handlePauseUnifiedVideo = useCallback(() => {
    pauseVideoElement();
    stopAllSpeech();
  }, [pauseVideoElement, stopAllSpeech]);

  const handleToggleVoiceMute = useCallback(() => {
    if (!activeConceptId) {
      return;
    }
    const nextMuted = !isVoiceMuted;
    setIsVoiceMuted(nextMuted);
    if (nextMuted) {
      stopAllSpeech();
      return;
    }
    if (
      supportsInteractiveStage &&
      stageMode === "interactive" &&
      stageStatus === "playing" &&
      activeMicroPlan
    ) {
      const outcome = speakBeatSequence({
        beats: activeMicroPlan.beats,
        language,
        rate: activeMicroPlan.speechRate,
        startBeatIndex: beatIndexRef.current,
        onBeatStart: (idx) => {
          if (isMountedRef.current) {
            beatIndexRef.current = idx;
            setActiveBeatIndex(idx);
            setSpeechState({
              status: "playing",
              mode: "video",
              conceptId: activeConceptId,
              language,
            });
          }
        },
        onComplete: ({ actualDurationMs }) => {
          if (isMountedRef.current) {
            setMeasuredNarrationSec(Number((actualDurationMs / 1000).toFixed(2)));
            setSpeechState((prev) =>
              prev.status === "playing" && prev.mode === "video"
                ? { status: "idle" }
                : prev,
            );
          }
        },
      });
      if (!outcome.started && outcome.reason === "missing_voice") {
        setSpeechState({
          status: "notice",
          conceptId: activeConceptId,
          language,
          kind: "missing_voice",
        });
      }
      return;
    }

    const video = videoRef.current;
    if (video && !video.paused && !video.ended) {
      const script = buildVideoNarrationScript(safeIndex, language, subSceneIndex);
      if (script.trim()) {
        const outcome = speakBrowserNarration({
          text: script,
          language,
          rate: activeMicroPlan?.speechRate ?? 1.0,
          onStart: () => {
            if (isMountedRef.current) {
              setSpeechState({
                status: "playing",
                mode: "video",
                conceptId: activeConceptId,
                language,
              });
            }
          },
          onEnd: () => {
            if (isMountedRef.current) {
              setSpeechState((prev) =>
                prev.status === "playing" && prev.mode === "video"
                  ? { status: "idle" }
                  : prev,
              );
            }
          },
        });
        if (!outcome.started && outcome.reason === "missing_voice") {
          setSpeechState({
            status: "notice",
            conceptId: activeConceptId,
            language,
            kind: "missing_voice",
          });
        }
      }
    }
  }, [
    activeConceptId,
    activeMicroPlan,
    buildVideoNarrationScript,
    isVoiceMuted,
    language,
    safeIndex,
    stageMode,
    stageStatus,
    stopAllSpeech,
    subSceneIndex,
    supportsInteractiveStage,
  ]);

  const handleBeforeLanguageSwitch = useCallback(
    (nextLanguage: AppLanguage) => {
      if (nextLanguage === language) {
        return;
      }
      // Preserve concept index, visited progress, tap count, and timeline position while switching narration language.
      stopBrowserSpeech();
      if (
        supportsInteractiveStage &&
        stageMode === "interactive" &&
        activeConcept &&
        activeConceptId &&
        stageStatus === "playing" &&
        !isVoiceMuted
      ) {
        const nextPlan = buildMicroNarrationPlan(activeConcept, nextLanguage, subSceneIndex);
        speakInteractivePlan(
          nextPlan,
          nextLanguage,
          activeConceptId,
          beatIndexRef.current,
        );
        return;
      }

      const video = videoRef.current;
      if (
        activeConceptId &&
        video &&
        !video.paused &&
        !video.ended &&
        !isVoiceMuted
      ) {
        const script = buildVideoNarrationScript(safeIndex, nextLanguage, subSceneIndex);
        const nextRate = activeConcept
          ? buildMicroNarrationPlan(activeConcept, nextLanguage, subSceneIndex).speechRate
          : 1.0;
        speakForVideo(nextLanguage, activeConceptId, script, nextRate);
      } else {
        setSpeechState({ status: "idle" });
      }
    },
    [
      activeConcept,
      activeConceptId,
      buildVideoNarrationScript,
      isVoiceMuted,
      language,
      safeIndex,
      speakForVideo,
      speakInteractivePlan,
      stageMode,
      stageStatus,
      subSceneIndex,
      supportsInteractiveStage,
    ],
  );

  const handleSpeakSection = useCallback(
    (section: NarrationSection) => {
      if (!activeConcept || !activeConceptId) {
        return;
      }
      if (
        effectiveSpeechState.status === "playing" &&
        effectiveSpeechState.mode === "section" &&
        effectiveSpeechState.section === section
      ) {
        stopAllSpeech();
        return;
      }

      // Prevent overlapping audio: pause unified video before speaking a section.
      pauseVideoElement();
      stopBrowserSpeech();

      const localized = getLocalizedConceptFields(activeConcept, language);
      let text = "";
      if (section === "title") {
        text = localized.title;
      } else if (section === "explanation") {
        text = localized.explanation;
      } else if (section === "example") {
        text = localized.real_life_example;
      } else if (section === "story") {
        text = localized.story_narration;
      } else {
        text = [
          localized.title,
          localized.explanation,
          localized.real_life_example,
          localized.story_narration,
        ]
          .filter((p) => p.trim().length > 0)
          .join(". ");
      }

      const outcome = speakBrowserNarration({
        text,
        language,
        onStart: () => {
          if (isMountedRef.current) {
            setSpeechState({
              status: "playing",
              mode: "section",
              section,
              conceptId: activeConceptId,
              language,
            });
          }
        },
        onEnd: () => {
          if (isMountedRef.current) {
            setSpeechState((prev) =>
              prev.status === "playing" &&
              prev.mode === "section" &&
              prev.section === section
                ? { status: "idle" }
                : prev,
            );
          }
        },
        onError: () => {
          if (isMountedRef.current) {
            setSpeechState({ status: "idle" });
          }
        },
      });

      if (!outcome.started) {
        setSpeechState({
          status: "notice",
          conceptId: activeConceptId,
          language,
          kind:
            outcome.reason === "missing_voice"
              ? "missing_voice"
              : "unsupported",
        });
      }
    },
    [
      activeConcept,
      activeConceptId,
      effectiveSpeechState,
      language,
      pauseVideoElement,
      stopAllSpeech,
    ],
  );

  if (!activeConcept) {
    return null;
  }

  const lessonText = getLocalizedLessonFields(analysis, language);
  const conceptText = getLocalizedConceptFields(activeConcept, language);
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === totalConcepts - 1;

  const isGeneratedReady =
    activeConcept.video_source === "generated" &&
    activeConcept.video_status === "ready" &&
    Boolean(activeConcept.video_url);
  const resolvedVideoUrl =
    isGeneratedReady && activeConcept.video_url
      ? resolveVideoStreamUrl(activeConcept.video_url)
      : null;

  const isVideoLoading =
    !isGeneratedReady &&
    videoRequestState.status === "generating" &&
    videoRequestState.conceptId === activeConceptId;

  const videoErrorText =
    !isGeneratedReady &&
    videoRequestState.status === "error" &&
    videoRequestState.conceptId === activeConceptId
      ? videoRequestState.serverMessage ??
        copy.messages[videoRequestState.errorCode]
      : null;

  const currentLangOption =
    LANGUAGE_OPTIONS.find((opt) => opt.code === language) ??
    LANGUAGE_OPTIONS[0];

  const isVoiceUnavailableNotice =
    (effectiveSpeechState.status === "notice" &&
      effectiveSpeechState.kind === "missing_voice") ||
    (speechCaps.supported &&
      speechCaps.voicesLoaded &&
      !speechCaps.availableByLang[language]);

  const getSectionButtonStatus = (
    section: NarrationSection,
  ): SpeakerControlStatus => {
    if (
      effectiveSpeechState.status === "playing" &&
      effectiveSpeechState.mode === "section" &&
      effectiveSpeechState.section === section
    ) {
      return "playing";
    }
    return "idle";
  };

  const getSectionAriaLabel = (section: NarrationSection): string => {
    return getSectionButtonStatus(section) === "playing"
      ? copy.narrationStopAria(section)
      : copy.narrationPlayAria(section);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="lesson-viewer-title"
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#2d2654]/45 p-3 backdrop-blur-md sm:p-6"
    >
      <div className="relative my-auto flex w-full max-w-2xl flex-col overflow-hidden rounded-[32px] border-4 border-white bg-gradient-to-b from-[#eef8ff] via-[#f8f3ff] to-[#fff6df] p-4 shadow-[0_24px_60px_rgba(45,38,84,0.28)] sm:p-6">
        {/* Header: Uploaded Thumbnail, Subject, Chapter, Close */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3 text-left">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewUrl}
              alt={copy.lessonThumbnailAlt}
              className="h-14 w-14 shrink-0 rounded-2xl border-2 border-white object-cover shadow-sm sm:h-16 sm:w-16"
            />
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#bce3ff] bg-[#e3f4ff] px-3 py-0.5 text-xs font-black tracking-wide text-[#245c85]">
                <span aria-hidden="true">📚</span>
                <span>{lessonText.subject_name}</span>
              </span>
              <h2
                id="lesson-viewer-title"
                className="mt-1 text-lg font-black leading-snug text-[#2d2654] sm:text-2xl"
              >
                {lessonText.chapter_or_topic}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label={copy.lessonCloseAria}
            className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border-2 border-[#e4daff] bg-white/90 text-lg font-black text-[#584c8a] shadow-sm transition-transform duration-150 hover:scale-105 hover:bg-[#f4eeff] active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#a8dcff]"
          >
            ✕
          </button>
        </div>

        {/* Instant Language Switcher Bar */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <LanguageSelector
            variant="compact"
            onSelectLanguage={handleBeforeLanguageSwitch}
          />

          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/90 px-3.5 py-1.5 text-xs font-black tracking-wide text-[#5a4e8c] shadow-sm sm:text-sm">
            <span aria-hidden="true">⭐</span>
            <span>{copy.lessonConceptProgress(safeIndex + 1, totalConcepts)}</span>
          </span>
        </div>

        {/* Brief Chapter Overview */}
        <div className="mt-3 rounded-2xl border-2 border-white bg-[#fff9dc]/90 px-4 py-2.5 text-left shadow-sm">
          <p className="text-sm font-bold leading-relaxed text-[#5c4824] sm:text-base">
            <span className="mr-1.5" aria-hidden="true">
              🦉
            </span>
            {lessonText.chapter_overview}
          </p>
        </div>

        {/* Large Touch-Friendly Concept Progress Pills */}
        <div
          className="mt-3.5 flex flex-wrap items-center gap-2"
          role="tablist"
          aria-label={copy.lessonChooseConceptAria}
        >
          {analysis.concepts.map((concept, idx) => {
            const active = idx === safeIndex;
            const visited = visitedIndices.includes(idx);
            const localizedTab = getLocalizedConceptFields(concept, language);
            return (
              <button
                key={concept.concept_id ?? idx}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={copy.lessonConceptTabAria(idx + 1, localizedTab.title)}
                onClick={() => handleSelectConcept(idx)}
                className={`inline-flex h-10 min-w-10 cursor-pointer items-center justify-center gap-1 rounded-full px-3 text-sm font-black transition-all duration-150 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#a8dcff] ${
                  active
                    ? "scale-105 bg-gradient-to-r from-[#ffbfa3] to-[#ffe184] text-[#3b2957] shadow-sm"
                    : visited
                      ? "border border-[#b9e6ce] bg-[#eefbf4] text-[#286349] hover:bg-[#dff6ea]"
                      : "border border-[#ddd0ff] bg-white/85 text-[#665b94] hover:bg-[#f1eaff]"
                }`}
              >
                <span>{idx + 1}</span>
                {visited && !active && (
                  <span aria-hidden="true" className="text-xs">
                    ✓
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Active Concept Card */}
        <article className="mt-3 flex flex-col gap-3 rounded-[24px] border-2 border-white bg-white/90 p-4 text-left shadow-sm sm:p-5">
          {/* Concept Title + Title Speaker Button */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <h3 className="min-w-0 flex-1 text-xl font-black text-[#2d2654] sm:text-2xl">
              {conceptText.title}
            </h3>

            <SpeakerButton
              status={getSectionButtonStatus("title")}
              idleLabel={copy.narrationListenShort}
              loadingLabel={copy.narrationLoading}
              stopLabel={copy.narrationStop}
              ariaLabel={getSectionAriaLabel("title")}
              onClick={() => handleSpeakSection("title")}
            />
          </div>

          {/* Unified Interactive & Animated Stage + Browser Speech Narration */}
          <div className="rounded-2xl border-2 border-[#e4daff] bg-[#f8f5ff] p-3 shadow-sm">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-black tracking-wide text-[#5d429c] uppercase">
                <span aria-hidden="true">🎬</span>
                <span>{copy.lessonWatchAndLearn}</span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {activeMicroPlan && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-black text-[#5d429c] shadow-2xs">
                    <span aria-hidden="true">⏱️</span>
                    <span>
                      {copy.interactiveDurationBadge(
                        measuredNarrationSec ??
                          activeMicroPlan.estimatedNarrationSec,
                        activeMicroPlan.animationDurationSec,
                      )}
                    </span>
                  </span>
                )}

                {effectiveSpeechState.status === "playing" &&
                  effectiveSpeechState.mode === "video" && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#e6f7ff] px-2.5 py-0.5 text-[11px] font-black text-[#245c85]">
                      <span aria-hidden="true">🗣️</span>
                      <span>{currentLangOption.nativeLabel}</span>
                    </span>
                  )}

                {supportsInteractiveStage && resolvedVideoUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      stopStageRaf();
                      stopAllSpeech();
                      if (stageMode === "interactive") {
                        setStageStatus("paused");
                        setStageMode("video");
                      } else {
                        const v = videoRef.current;
                        if (v && !v.paused) {
                          v.pause();
                        }
                        setIsVideoPlaying(false);
                        setStageMode("interactive");
                      }
                    }}
                    className="cursor-pointer rounded-full border border-[#d6c8fb] bg-white px-2.5 py-0.5 text-[11px] font-extrabold text-[#4c3f7e] hover:bg-[#f1ebff]"
                  >
                    {stageMode === "interactive"
                      ? `🎞️ ${copy.interactiveWatchMp4}`
                      : `✨ ${copy.interactivePlayMode}`}
                  </button>
                )}
              </div>
            </div>

            {supportsInteractiveStage &&
            stageMode === "interactive" &&
            activeMicroPlan ? (
              <div className="flex flex-col gap-2.5">
                <StorybookCanvasStage
                  plan={activeMicroPlan}
                  elapsedSec={stageElapsedSec}
                  activeBeatIndex={activeBeatIndex}
                  isPlaying={stageStatus === "playing"}
                  isVoiceMuted={isVoiceMuted}
                  replayNonce={replayNonce}
                  onSelectSubScene={(nextSubIdx) => {
                    stopStageRaf();
                    stopBrowserSpeech();
                    elapsedSecRef.current = 0;
                    beatIndexRef.current = 0;
                    setStageElapsedSec(0);
                    setActiveBeatIndex(0);
                    setMeasuredNarrationSec(null);
                    setSubSceneIndex(nextSubIdx);
                    setReplayNonce((n) => n + 1);
                    setStageStatus("playing");
                    if (activeConcept && activeConceptId) {
                      const nextPlan = buildMicroNarrationPlan(
                        activeConcept,
                        language,
                        nextSubIdx,
                      );
                      startStageTimer(0, nextPlan.beats);
                      speakInteractivePlan(nextPlan, language, activeConceptId, 0);
                    }
                  }}
                  onUserCombine={() => {
                    if (elapsedSecRef.current < 4.2) {
                      elapsedSecRef.current = 4.2;
                      beatIndexRef.current = 2;
                      setStageElapsedSec(4.2);
                      setActiveBeatIndex(2);
                    }
                  }}
                  onTapCountAudio={(countNum) => {
                    if (
                      isVoiceMuted ||
                      effectiveSpeechState.status === "playing"
                    ) {
                      return;
                    }
                    speakBrowserNarration({
                      text: toLocalizedDigits(countNum, language),
                      language,
                      rate: 1.05,
                    });
                  }}
                />

                {/* 10-second synchronized timeline bar */}
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#e2d8fc]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#ffbfa3] via-[#ffe082] to-[#9cdbff] transition-[width] duration-75"
                    style={{
                      width: `${Math.min(100, Math.round((stageElapsedSec / MAX_ANIMATION_DURATION_SEC) * 100))}%`,
                    }}
                  />
                </div>

                {/* Synchronized Play / Pause / Resume / Replay / Mute Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (stageStatus === "playing") {
                          handlePauseInteractiveStage();
                        } else {
                          handlePlayInteractiveStage(false);
                        }
                      }}
                      className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border-2 border-white border-b-4 border-b-[#eb9f6e] bg-gradient-to-r from-[#ffc5a8] via-[#ffe08c] to-[#fff0a6] px-5 py-2 text-sm font-black text-[#3b2957] shadow-sm transition-transform active:scale-95"
                    >
                      <span aria-hidden="true" className="text-lg leading-none">
                        {stageStatus === "playing" ? "⏸️" : "▶️"}
                      </span>
                      <span>
                        {stageStatus === "playing"
                          ? copy.videoPauseStory
                          : stageStatus === "paused"
                            ? copy.videoResumeStory
                            : copy.videoPlayStory}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        handlePlayInteractiveStage(true);
                      }}
                      className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border-2 border-[#d8c8ff] border-b-4 border-b-[#bfa8f7] bg-white px-4 py-2 text-sm font-extrabold text-[#4c3f7e] shadow-xs transition-colors hover:bg-[#f2ebff] active:scale-95"
                    >
                      <span aria-hidden="true" className="text-base leading-none">
                        🔁
                      </span>
                      <span>{copy.videoReplay}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleToggleVoiceMute}
                    aria-label={
                      isVoiceMuted
                        ? copy.videoVoiceOffAria
                        : copy.videoVoiceOnAria
                    }
                    aria-pressed={!isVoiceMuted}
                    className={`inline-flex h-11 min-w-11 cursor-pointer items-center justify-center rounded-full border-2 px-3.5 text-lg shadow-xs transition-colors ${
                      isVoiceMuted
                        ? "border-[#e2d8fc] bg-white/80 text-[#7a6fa6]"
                        : "border-[#9ad4f7] bg-[#e3f4ff] text-[#225c86]"
                    }`}
                  >
                    <span aria-hidden="true">{isVoiceMuted ? "🔇" : "🔊"}</span>
                  </button>
                </div>
              </div>
            ) : resolvedVideoUrl ? (
              <div className="flex flex-col gap-2.5">
                <div className="overflow-hidden rounded-xl bg-[#e9f4ff]">
                  <video
                    ref={videoRef}
                    key={resolvedVideoUrl}
                    src={resolvedVideoUrl}
                    muted
                    playsInline
                    preload="auto"
                    aria-label={copy.lessonVideoAria(conceptText.title)}
                    onCanPlay={() => {
                      if (
                        !supportsInteractiveStage &&
                        !autoPlayedVideosRef.current.has(resolvedVideoUrl)
                      ) {
                        autoPlayedVideosRef.current.add(resolvedVideoUrl);
                        void handlePlayUnifiedVideo(true);
                      }
                    }}
                    onTimeUpdate={(e) => {
                      const el = e.currentTarget;
                      if (el.duration > 0) {
                        setVideoProgress(el.currentTime / el.duration);
                      }
                    }}
                    onEnded={() => {
                      // Never abruptly stop narration if speech is still completing.
                      setIsVideoPlaying(false);
                      setVideoProgress(1);
                    }}
                    onPause={() => {
                      setIsVideoPlaying(false);
                    }}
                    className="aspect-video max-h-[320px] w-full object-contain"
                  />
                </div>

                {/* Progress bar */}
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#e2d8fc]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#ffbfa3] via-[#ffe082] to-[#9cdbff] transition-[width] duration-150"
                    style={{
                      width: `${Math.round(videoProgress * 100)}%`,
                    }}
                  />
                </div>

                {/* Big Child-Friendly Unified Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (isVideoPlaying) {
                          handlePauseUnifiedVideo();
                        } else {
                          void handlePlayUnifiedVideo(false);
                        }
                      }}
                      className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border-2 border-white border-b-4 border-b-[#eb9f6e] bg-gradient-to-r from-[#ffc5a8] via-[#ffe08c] to-[#fff0a6] px-5 py-2 text-sm font-black text-[#3b2957] shadow-sm transition-transform active:scale-95"
                    >
                      <span aria-hidden="true" className="text-lg leading-none">
                        {isVideoPlaying ? "⏸️" : "▶️"}
                      </span>
                      <span>
                        {isVideoPlaying
                          ? copy.videoPauseStory
                          : copy.videoPlayStory}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        void handlePlayUnifiedVideo(true);
                      }}
                      className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border-2 border-[#d8c8ff] border-b-4 border-b-[#bfa8f7] bg-white px-4 py-2 text-sm font-extrabold text-[#4c3f7e] shadow-xs transition-colors hover:bg-[#f2ebff] active:scale-95"
                    >
                      <span aria-hidden="true" className="text-base leading-none">
                        🔁
                      </span>
                      <span>{copy.videoReplay}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleToggleVoiceMute}
                    aria-label={
                      isVoiceMuted
                        ? copy.videoVoiceOffAria
                        : copy.videoVoiceOnAria
                    }
                    aria-pressed={!isVoiceMuted}
                    className={`inline-flex h-11 min-w-11 cursor-pointer items-center justify-center rounded-full border-2 px-3.5 text-lg shadow-xs transition-colors ${
                      isVoiceMuted
                        ? "border-[#e2d8fc] bg-white/80 text-[#7a6fa6]"
                        : "border-[#9ad4f7] bg-[#e3f4ff] text-[#225c86]"
                    }`}
                  >
                    <span aria-hidden="true">{isVoiceMuted ? "🔇" : "🔊"}</span>
                  </button>
                </div>
              </div>
            ) : videoErrorText ? (
              <div
                role="alert"
                className="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-[#ffd4c2] bg-[#fff5f0] p-6 text-center"
              >
                <span aria-hidden="true" className="text-4xl">
                  🦉🎨
                </span>
                <p className="text-sm font-extrabold text-[#7a3b2e]">
                  {videoErrorText}
                </p>
                {activeConceptId && (
                  <button
                    type="button"
                    onClick={() => {
                      void triggerVideoGeneration(activeConceptId, true);
                    }}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border-2 border-[#f5b49b] bg-white px-5 py-2 text-sm font-black text-[#6c3124] shadow-xs hover:bg-[#ffe8de]"
                  >
                    <span aria-hidden="true">🔄</span>
                    <span>{copy.videoRetry}</span>
                  </button>
                )}
              </div>
            ) : (
              <div
                role="status"
                aria-live="polite"
                className="flex aspect-video max-h-[260px] w-full flex-col items-center justify-center gap-3 rounded-xl bg-gradient-to-br from-[#dff3ff] via-[#efe6ff] to-[#fff4cc] p-6 text-center"
              >
                <div className="flex items-center gap-2 text-4xl">
                  <span className="animate-bounce" aria-hidden="true">
                    🎨
                  </span>
                  <span className="animate-pulse" aria-hidden="true">
                    🦉
                  </span>
                  <span
                    className="animate-bounce"
                    style={{ animationDelay: "0.2s" }}
                    aria-hidden="true"
                  >
                    ✨
                  </span>
                </div>
                <span
                  aria-hidden="true"
                  className="h-7 w-7 animate-spin rounded-full border-4 border-[#d8c8ff] border-t-[#ff9f7f]"
                />
                <p className="text-sm font-black text-[#433673] sm:text-base">
                  {isVideoLoading ? copy.videoGenerating : copy.videoGenerating}
                </p>
              </div>
            )}
          </div>

          {/* Missing Device Speech Voice / Unsupported Notice (Never substitutes unrelated voice) */}
          {(isVoiceUnavailableNotice ||
            (effectiveSpeechState.status === "notice" &&
              effectiveSpeechState.kind === "unsupported")) && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-2xl border-2 border-[#ffe2b2] bg-[#fffaf0] px-4 py-2 text-xs font-extrabold text-[#6b4822] sm:text-sm"
            >
              <span aria-hidden="true" className="text-base">
                🗣️
              </span>
              <span>
                {effectiveSpeechState.status === "notice" &&
                effectiveSpeechState.kind === "unsupported"
                  ? copy.messages.speechUnsupported
                  : copy.videoVoiceUnavailable(currentLangOption.nativeLabel)}
              </span>
            </div>
          )}

          {/* Giant Child-Friendly Full-Concept Listen Button */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SpeakerButton
              prominent
              status={getSectionButtonStatus("full")}
              idleLabel={copy.narrationListenFull}
              loadingLabel={copy.narrationLoading}
              stopLabel={copy.narrationStop}
              ariaLabel={getSectionAriaLabel("full")}
              onClick={() => handleSpeakSection("full")}
            />
          </div>

          {/* Simple Explanation */}
          <div className="rounded-2xl bg-[#eaf6ff] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-black tracking-wide text-[#2a628f] uppercase">
                <span aria-hidden="true">💡</span>
                <span>{copy.lessonWhatItMeans}</span>
              </div>
              <SpeakerButton
                status={getSectionButtonStatus("explanation")}
                idleLabel={copy.narrationListenShort}
                loadingLabel={copy.narrationLoading}
                stopLabel={copy.narrationStop}
                ariaLabel={getSectionAriaLabel("explanation")}
                onClick={() => handleSpeakSection("explanation")}
              />
            </div>
            <p className="mt-1.5 text-base font-bold leading-relaxed text-[#253b59] sm:text-lg">
              {conceptText.explanation}
            </p>
          </div>

          {/* Real-Life Example */}
          <div className="rounded-2xl bg-[#fff0e6] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-black tracking-wide text-[#994f2b] uppercase">
                <span aria-hidden="true">🌟</span>
                <span>{copy.lessonRealLifeExample}</span>
              </div>
              <SpeakerButton
                status={getSectionButtonStatus("example")}
                idleLabel={copy.narrationListenShort}
                loadingLabel={copy.narrationLoading}
                stopLabel={copy.narrationStop}
                ariaLabel={getSectionAriaLabel("example")}
                onClick={() => handleSpeakSection("example")}
              />
            </div>
            <p className="mt-1.5 text-sm font-bold leading-relaxed text-[#5c3522] sm:text-base">
              {conceptText.real_life_example}
            </p>
          </div>

          {/* Story Narration */}
          <div className="rounded-2xl bg-[#f2ebff] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-black tracking-wide text-[#5d429c] uppercase">
                <span aria-hidden="true">📖</span>
                <span>{copy.lessonGurusStory}</span>
              </div>
              <SpeakerButton
                status={getSectionButtonStatus("story")}
                idleLabel={copy.narrationListenShort}
                loadingLabel={copy.narrationLoading}
                stopLabel={copy.narrationStop}
                ariaLabel={getSectionAriaLabel("story")}
                onClick={() => handleSpeakSection("story")}
              />
            </div>
            <p className="mt-1.5 text-sm font-bold leading-relaxed text-[#42326b] sm:text-base">
              &ldquo;{conceptText.story_narration}&rdquo;
            </p>
          </div>

          {/* Interactive Activity & Quick Brain Check Q&A */}
          {activeConcept?.interactive_activity && (
            <div className="rounded-2xl border border-[#cdeed9] bg-[#eefbf3] p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-black tracking-wide text-[#1f6a44] uppercase">
                <span aria-hidden="true">🧩</span>
                <span>
                  {activeConcept.interactive_activity.translations[language]?.prompt ??
                    activeConcept.interactive_activity.translations.en.prompt}
                </span>
              </div>
              <p className="mt-1 text-xs font-bold text-[#2b7a52] sm:text-sm">
                🎉{" "}
                {activeConcept.interactive_activity.translations[language]?.success_feedback ??
                  activeConcept.interactive_activity.translations.en.success_feedback}
              </p>
            </div>
          )}

          {activeConcept?.qa_items && activeConcept.qa_items.length > 0 && (
            <div className="rounded-2xl border border-[#fde1a6] bg-[#fff9eb] p-3.5">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-black tracking-wide text-[#9a5c14] uppercase">
                <span aria-hidden="true">🤔</span>
                <span>{copy.practiceQaTitle}</span>
              </div>
              <div className="flex flex-col gap-3">
                {activeConcept.qa_items.map((qa, qIdx) => {
                  const locQa = qa.translations[language] ?? qa.translations.en;
                  const qaKey = `${activeConceptId ?? safeIndex}:q${qIdx}`;
                  const chosen = selectedQaChoices[qaKey];
                  const isCorrect = chosen === locQa.answer;
                  return (
                    <div
                      key={qaKey}
                      className="rounded-xl border border-[#fae5ba] bg-white/95 p-3"
                    >
                      <p className="text-sm font-black text-[#3b2957] sm:text-base">
                        {locQa.question}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {locQa.options.map((opt) => {
                          const selected = chosen === opt;
                          const rightOpt = selected && opt === locQa.answer;
                          const wrongOpt = selected && opt !== locQa.answer;
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => {
                                setSelectedQaChoices((prev) => ({
                                  ...prev,
                                  [qaKey]: opt,
                                }));
                                if (opt === locQa.answer) {
                                  speakBrowserNarration({
                                    text: locQa.explanation,
                                    language,
                                    rate: 1.0,
                                  });
                                }
                              }}
                              className={`cursor-pointer rounded-full border-2 px-3.5 py-1.5 text-xs font-black transition-all sm:text-sm ${
                                rightOpt
                                  ? "border-[#46b97d] bg-[#e3faec] text-[#175e39] shadow-2xs"
                                  : wrongOpt
                                    ? "border-[#f39189] bg-[#ffecea] text-[#8d2d25]"
                                    : "border-[#dfd2ff] bg-[#f8f4ff] text-[#453573] hover:bg-[#efe7ff]"
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                      {chosen && (
                        <p
                          className={`mt-2 text-xs font-extrabold sm:text-sm ${
                            isCorrect ? "text-[#1d6b43]" : "text-[#9c462b]"
                          }`}
                        >
                          {isCorrect
                            ? `🎉 ${copy.qaCorrectFeedback} ${locQa.explanation}`
                            : `💡 ${copy.qaTryAgainFeedback}`}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </article>

        {/* Large Child-Friendly Previous / Next Navigation */}
        <div className="mt-4 flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={isFirst}
            onClick={() => handleSelectConcept(Math.max(safeIndex - 1, 0))}
            className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-full border-2 border-[#d8c8ff] border-b-4 border-b-[#bfa8f7] bg-white/90 px-6 py-3 text-base font-extrabold text-[#4c3f7e] shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#f4eeff] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:translate-y-0 sm:px-7 sm:text-lg"
          >
            <span aria-hidden="true" className="text-xl leading-none">
              ←
            </span>
            <span>{copy.lessonPrevious}</span>
          </button>

          {isLast ? (
            <button
              type="button"
              onClick={handleClose}
              className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-full border-2 border-white border-b-4 border-b-[#eb9f6e] bg-gradient-to-r from-[#ffc5a8] via-[#ffe08c] to-[#fff0a6] px-7 py-3 text-base font-black text-[#3b2957] shadow-[0_8px_20px_rgba(241,168,118,0.35)] transition-all duration-150 hover:-translate-y-0.5 sm:px-8 sm:text-lg"
            >
              <span>{copy.lessonAllDone}</span>
              <span aria-hidden="true" className="text-xl leading-none">
                🎉
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                handleSelectConcept(Math.min(safeIndex + 1, totalConcepts - 1))
              }
              className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-full border-2 border-white border-b-4 border-b-[#eb9f6e] bg-gradient-to-r from-[#ffc5a8] via-[#ffe08c] to-[#fff0a6] px-7 py-3 text-base font-black text-[#3b2957] shadow-[0_8px_20px_rgba(241,168,118,0.35)] transition-all duration-150 hover:-translate-y-0.5 sm:px-8 sm:text-lg"
            >
              <span>{copy.lessonNext}</span>
              <span aria-hidden="true" className="text-xl leading-none">
                →
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
