"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLanguage } from "@/components/LanguageProvider";
import type { AppMessageKey } from "@/lib/i18n";

type CameraPhase = "starting" | "streaming" | "preview" | "error";

interface CameraModalProps {
  onClose: () => void;
  onConfirm: (payload: { file: File; previewUrl: string }) => void;
}

function dataUrlToJpegFile(dataUrl: string, filename: string): File {
  const [, base64 = ""] = dataUrl.split(",");
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], filename, { type: "image/jpeg" });
}

function getCameraErrorKey(err: unknown): AppMessageKey {
  if (typeof window !== "undefined" && !navigator.mediaDevices?.getUserMedia) {
    return "cameraUnsupported";
  }

  if (err instanceof DOMException) {
    switch (err.name) {
      case "NotAllowedError":
      case "PermissionDeniedError":
        return "cameraPermissionDenied";
      case "NotFoundError":
      case "DevicesNotFoundError":
        return "cameraNotFound";
      case "NotReadableError":
      case "TrackStartError":
        return "cameraBusy";
      case "OverconstrainedError":
        return "cameraOverconstrained";
      default:
        return "cameraStartError";
    }
  }

  return "cameraStartError";
}

export function CameraModal({ onClose, onConfirm }: CameraModalProps) {
  const { copy } = useLanguage();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const requestIdRef = useRef(0);

  const [phase, setPhase] = useState<CameraPhase>("starting");
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState<AppMessageKey | null>(null);
  const [videoReady, setVideoReady] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const acquireCameraStream = useCallback(async () => {
    const currentRequestId = ++requestIdRef.current;
    stopStream();

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      setErrorKey(getCameraErrorKey(new Error("Unsupported")));
      setPhase("error");
      return;
    }

    let stream: MediaStream;
    try {
      // Prefer environment-facing camera on mobile, falling back to any camera.
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch (err) {
        if (
          err instanceof DOMException &&
          (err.name === "NotAllowedError" ||
            err.name === "PermissionDeniedError" ||
            err.name === "NotFoundError" ||
            err.name === "DevicesNotFoundError")
        ) {
          throw err;
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }

      if (currentRequestId !== requestIdRef.current) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        return;
      }

      streamRef.current = stream;
      setVideoReady(false);

      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        try {
          await video.play();
        } catch {
          // Autoplay promise may reject if interrupted; onLoadedMetadata handles readiness.
        }
      }

      if (currentRequestId === requestIdRef.current) {
        setPhase("streaming");
      }
    } catch (err) {
      if (currentRequestId !== requestIdRef.current) {
        return;
      }
      stopStream();
      setErrorKey(getCameraErrorKey(err));
      setPhase("error");
    }
  }, [stopStream]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void acquireCameraStream();
    }, 0);

    return () => {
      window.clearTimeout(timer);
      requestIdRef.current += 1;
      stopStream();
    };
  }, [acquireCameraStream, stopStream]);

  const handleClose = useCallback(() => {
    requestIdRef.current += 1;
    stopStream();
    onClose();
  }, [onClose, stopStream]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        handleClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleClose]);

  const handleCapture = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.92);

    stopStream();
    setCapturedUrl(dataUrl);
    setPhase("preview");
  };

  const handleRetake = () => {
    setCapturedUrl(null);
    setVideoReady(false);
    setPhase("starting");
    void acquireCameraStream();
  };

  const handleConfirm = () => {
    if (!capturedUrl) {
      return;
    }
    requestIdRef.current += 1;
    stopStream();
    const file = dataUrlToJpegFile(capturedUrl, "camera-capture.jpg");
    onConfirm({ file, previewUrl: capturedUrl });
  };

  const handleTryAgain = () => {
    setErrorKey(null);
    setVideoReady(false);
    setPhase("starting");
    void acquireCameraStream();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="camera-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2d2654]/45 p-4 backdrop-blur-md"
    >
      <div className="relative flex w-full max-w-xl flex-col overflow-hidden rounded-[32px] border-4 border-white bg-gradient-to-b from-[#eef8ff] via-[#f7f2ff] to-[#fff5df] p-4 shadow-[0_24px_60px_rgba(45,38,84,0.28)] sm:p-6">
        {/* Top Modal Header */}
        <div className="mb-3 flex items-center justify-between gap-3 sm:mb-4">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#ffe79e] text-xl shadow-sm"
            >
              📸
            </span>
            <div className="text-left">
              <h2
                id="camera-modal-title"
                className="text-lg font-black text-[#2d2654] sm:text-xl"
              >
                {phase === "preview"
                  ? copy.cameraPreviewTitle
                  : phase === "error"
                    ? copy.cameraErrorTitle
                    : copy.cameraDefaultTitle}
              </h2>
              <p className="text-xs font-bold text-[#685d94] sm:text-sm">
                {phase === "preview"
                  ? copy.cameraPreviewSubtitle
                  : phase === "error"
                    ? copy.cameraErrorSubtitle
                    : copy.cameraDefaultSubtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label={copy.cameraCloseAria}
            className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border-2 border-[#e4daff] bg-white/90 text-lg font-black text-[#584c8a] shadow-sm transition-transform duration-150 hover:scale-105 hover:bg-[#f4eeff] active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#a8dcff]"
          >
            ✕
          </button>
        </div>

        {/* Viewfinder / Preview / Error Stage */}
        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[24px] border-4 border-white bg-[#e8f4ff] shadow-inner">
          {/* Keep video mounted during starting & streaming */}
          {(phase === "starting" || phase === "streaming") && (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              onLoadedMetadata={() => {
                if (videoRef.current && videoRef.current.videoWidth > 0) {
                  setVideoReady(true);
                }
              }}
              onCanPlay={() => {
                if (videoRef.current && videoRef.current.videoWidth > 0) {
                  setVideoReady(true);
                }
              }}
              className={`h-full w-full object-cover transition-opacity duration-300 ${
                phase === "streaming" ? "opacity-100" : "opacity-0"
              }`}
            />
          )}

          {/* Friendly corner guides while streaming */}
          {phase === "streaming" && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-4"
            >
              <span className="absolute top-0 left-0 h-7 w-7 rounded-tl-2xl border-t-4 border-l-4 border-[#ffe073]" />
              <span className="absolute top-0 right-0 h-7 w-7 rounded-tr-2xl border-t-4 border-r-4 border-[#9cdbff]" />
              <span className="absolute bottom-0 left-0 h-7 w-7 rounded-bl-2xl border-b-4 border-l-4 border-[#ffbfa3]" />
              <span className="absolute right-0 bottom-0 h-7 w-7 rounded-br-2xl border-r-4 border-b-4 border-[#cbb6ff]" />
            </div>
          )}

          {/* Starting overlay */}
          {phase === "starting" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-[#dff3ff] via-[#efe6ff] to-[#fff2cc] p-6 text-center">
              <div className="animate-bounce text-5xl" aria-hidden="true">
                📷
              </div>
              <p className="text-base font-extrabold text-[#4a3e7a] sm:text-lg">
                {copy.cameraWakingUp}
              </p>
              <p className="text-xs font-bold text-[#6e6499] sm:text-sm">
                {copy.cameraAllowHint}
              </p>
            </div>
          )}

          {/* Captured image preview */}
          {phase === "preview" && capturedUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={capturedUrl}
              alt={copy.cameraCapturedAlt}
              className="h-full w-full bg-[#f7f3ff] object-contain"
            />
          )}

          {/* Friendly error state */}
          {phase === "error" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-[#fff0e6] via-[#f6eeff] to-[#e4f5ff] p-6 text-center">
              <div className="text-5xl" aria-hidden="true">
                🦉💛
              </div>
              <p className="max-w-sm text-sm font-extrabold leading-relaxed text-[#463a74] sm:text-base">
                {errorKey ? copy.messages[errorKey] : copy.messages.cameraStartError}
              </p>
            </div>
          )}
        </div>

        {/* Bottom Controls */}
        <div className="mt-4 flex flex-col items-center justify-center sm:mt-5">
          {phase === "starting" && (
            <button
              type="button"
              onClick={handleClose}
              className="cursor-pointer rounded-full border-2 border-[#d8c8ff] bg-white/85 px-6 py-2.5 text-sm font-extrabold text-[#554887] transition-colors hover:bg-[#f4eeff]"
            >
              {copy.cameraCancel}
            </button>
          )}

          {phase === "streaming" && (
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={handleCapture}
                disabled={!videoReady}
                aria-label={copy.cameraCaptureAria}
                className="group relative flex h-20 w-20 cursor-pointer items-center justify-center rounded-full border-4 border-white bg-gradient-to-br from-[#ffb899] via-[#ffe082] to-[#fff1a8] p-1.5 shadow-[0_10px_25px_rgba(241,168,118,0.45)] transition-all duration-200 hover:scale-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#a8dcff] sm:h-22 sm:w-22"
              >
                <span className="flex h-full w-full items-center justify-center rounded-full border-4 border-[#ff9d76]/40 bg-white text-2xl transition-transform duration-200 group-hover:scale-95 sm:text-3xl">
                  📸
                </span>
              </button>
              <span className="text-xs font-extrabold tracking-wide text-[#5d538a]">
                {videoReady ? copy.cameraTapToSnap : copy.cameraGettingReady}
              </span>
            </div>
          )}

          {phase === "preview" && (
            <div className="flex w-full flex-col items-center justify-center gap-3 sm:flex-row sm:gap-4">
              <button
                type="button"
                onClick={handleRetake}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full border-2 border-[#d8c8ff] border-b-4 border-b-[#bfa8f7] bg-white/90 px-6 py-3 text-base font-extrabold text-[#4c3f7e] shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#f4eeff] active:translate-y-0.5 sm:w-auto"
              >
                <span aria-hidden="true">🔄</span>
                <span>{copy.retakePicture}</span>
              </button>

              <button
                type="button"
                onClick={handleConfirm}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full border-2 border-white border-b-4 border-b-[#eb9f6e] bg-gradient-to-r from-[#ffc5a8] via-[#ffe08c] to-[#fff0a6] px-7 py-3 text-base font-black text-[#3b2957] shadow-[0_10px_22px_rgba(241,168,118,0.35)] transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0.5 sm:w-auto"
              >
                <span aria-hidden="true">✨</span>
                <span>{copy.cameraUsePicture}</span>
              </button>
            </div>
          )}

          {phase === "error" && (
            <div className="flex w-full flex-col items-center justify-center gap-3 sm:flex-row sm:gap-4">
              <button
                type="button"
                onClick={handleTryAgain}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full border-2 border-white border-b-4 border-b-[#eb9f6e] bg-gradient-to-r from-[#ffc5a8] via-[#ffe08c] to-[#fff0a6] px-7 py-3 text-base font-black text-[#3b2957] shadow-sm transition-all duration-150 hover:-translate-y-0.5 sm:w-auto"
              >
                <span>{copy.tryAgain}</span>
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="inline-flex w-full cursor-pointer items-center justify-center rounded-full border-2 border-[#d8c8ff] border-b-4 border-b-[#bfa8f7] bg-white/90 px-6 py-3 text-base font-extrabold text-[#4c3f7e] transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#f4eeff] sm:w-auto"
              >
                {copy.cameraClose}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
