import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  PowerOff,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { PlayerSettings, PoseTrackingStatus } from '../types/aetheria';
import { poseTracker } from '../vision/poseTracker';
import { renderSkeletonCanvas } from '../vision/skeletonOverlay';

interface CameraSetupScreenProps {
  settings: PlayerSettings;
  onBack: () => void;
  onProceedToCalibration: () => void;
  onContinueWithoutCamera: () => void;
}

export const CameraSetupScreen: React.FC<CameraSetupScreenProps> = ({
  settings,
  onBack,
  onProceedToCalibration,
  onContinueWithoutCamera,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [status, setStatus] = useState<PoseTrackingStatus>(poseTracker.getStatus());
  const [statusNote, setStatusNote] = useState<string>(
    poseTracker.getErrorMessage() ?? 'Initializing local camera tracking...'
  );
  const [confidence, setConfidence] = useState<number>(0);
  const [isBusy, setIsBusy] = useState<boolean>(false);

  const startCameraFlow = async () => {
    setIsBusy(true);
    try {
      await poseTracker.startTracking();
    } catch {
      // Status listener updates UI with exact error message
    } finally {
      setIsBusy(false);
    }
  };

  useEffect(() => {
    const unsubStatus = poseTracker.onStatusChange((nextStatus, msg) => {
      setStatus(nextStatus);
      if (msg) setStatusNote(msg);
    });

    const unsubFrame = poseTracker.onFrame((payload) => {
      setConfidence(payload.movement.confidence);
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      renderSkeletonCanvas(
        ctx,
        canvas.width,
        canvas.height,
        poseTracker.getVideoElement(),
        payload.landmarks,
        {
          mirror: settings.mirrorCamera,
          drawVideo: true,
          movement: payload.movement,
        }
      );
    });

    // Automatically request webcam permission on entering Camera Setup
    if (!poseTracker.isCameraActive()) {
      void startCameraFlow();
    } else {
      // Draw immediate initial frame if already running
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        renderSkeletonCanvas(
          ctx,
          canvas.width,
          canvas.height,
          poseTracker.getVideoElement(),
          poseTracker.getLatestLandmarks(),
          {
            mirror: settings.mirrorCamera,
            drawVideo: true,
            movement: poseTracker.getLatestMovement(),
          }
        );
      }
    }

    return () => {
      unsubStatus();
      unsubFrame();
    };
  }, [settings.mirrorCamera]);

  const handleTurnOffCamera = () => {
    poseTracker.stopCamera();
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.fillStyle = '#0c1521';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  };

  const hasError =
    status === 'permission-denied' ||
    status === 'no-camera' ||
    status === 'model-error';
  const isTracking = status === 'tracking';
  const isCameraRunning = poseTracker.isCameraActive();

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#09111c]/88 p-4 sm:p-8"
      data-testid="camera-setup-screen"
    >
      <div className="w-full max-w-4xl rounded-xl border border-amber-200/20 bg-[#0e1726] p-6 sm:p-8 shadow-2xl">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#152235] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#1c2d45] transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to Menu</span>
            </button>
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#f7f2e7]">
                Camera Setup
              </h2>
              <p className="text-xs text-slate-400">
                100% local MediaPipe Pose Landmarker (33 body landmarks · nothing uploaded)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isCameraRunning && (
              <button
                type="button"
                onClick={handleTurnOffCamera}
                className="inline-flex items-center gap-2 rounded-lg border border-rose-400/35 bg-rose-950/60 px-3.5 py-2 text-xs font-medium text-rose-200 hover:bg-rose-900/70 transition-colors cursor-pointer whitespace-nowrap"
              >
                <PowerOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Turn Off Camera</span>
              </button>
            )}
          </div>
        </div>

        {/* Main 2-column preview + status */}
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Live Mirrored Preview & Skeleton Overlay */}
          <div className="lg:col-span-7 w-full">
            <div className="relative w-full overflow-hidden rounded-lg border border-white/12 bg-[#0a121d] aspect-[4/3] flex items-center justify-center">
            <canvas
              ref={canvasRef}
              width={640}
              height={480}
              className="w-full h-full object-cover"
              data-testid="skeleton-preview-canvas"
            />

            {!isCameraRunning && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#0a121d]/95">
                {hasError ? (
                  <>
                    <AlertTriangle
                      className="w-10 h-10 text-amber-400 mb-3"
                      aria-hidden="true"
                    />
                    <h3 className="text-base font-semibold text-[#f7f2e7]">
                      {status === 'permission-denied'
                        ? 'Webcam Permission Denied'
                        : status === 'no-camera'
                          ? 'No Webcam Detected'
                          : 'Tracking Initialization Issue'}
                    </h3>
                    <p className="mt-2 text-sm text-slate-300 max-w-md leading-relaxed">
                      {statusNote}
                    </p>
                  </>
                ) : (
                  <>
                    <Camera
                      className="w-10 h-10 text-teal-300 mb-3"
                      aria-hidden="true"
                    />
                    <h3 className="text-base font-semibold text-[#f7f2e7]">
                      {status === 'initializing'
                        ? 'Starting Webcam & Pose Model...'
                        : 'Camera Is Turned Off'}
                    </h3>
                    <p className="mt-2 text-sm text-slate-400 max-w-sm">
                      {status === 'initializing'
                        ? 'Loading local WASM runtime and MediaPipe Pose Landmarker.'
                        : 'Enable your webcam to preview real-time 33-point skeletal tracking.'}
                    </p>
                  </>
                )}

                <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void startCameraFlow()}
                    className="inline-flex items-center gap-2 rounded-lg border border-teal-300/40 bg-[#174f4c] px-4 py-2 text-sm font-medium text-white hover:bg-[#1d635f] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className="w-4 h-4" aria-hidden="true" />
                    <span>{hasError ? 'Retry Camera' : 'Enable Camera'}</span>
                  </button>
                </div>
              </div>
            )}
            </div>
          </div>

          {/* Right status & guidance panel */}
          <div className="lg:col-span-5 flex flex-col justify-between gap-4">
            <div className="space-y-4">
              <div className="rounded-lg border border-white/10 bg-[#131f31] p-4">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Tracking Status</span>
                  <span className="font-mono-num text-slate-200">
                    {isCameraRunning ? `${Math.round(confidence * 100)}% confidence` : 'Inactive'}
                  </span>
                </div>

                <div className="mt-2 flex items-center gap-2.5">
                  {isTracking ? (
                    <CheckCircle2 className="w-5 h-5 text-teal-400 shrink-0" aria-hidden="true" />
                  ) : (
                    <AlertTriangle
                      className={`w-5 h-5 shrink-0 ${
                        hasError ? 'text-rose-400' : 'text-amber-300'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  <span className="text-sm font-medium text-slate-100">{statusNote}</span>
                </div>

                {/* Confidence meter bar */}
                <div className="mt-3 h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-150 ${
                      confidence >= 0.7
                        ? 'bg-teal-400'
                        : confidence >= 0.4
                          ? 'bg-amber-400'
                          : 'bg-rose-400'
                    }`}
                    style={{ width: `${Math.round(confidence * 100)}%` }}
                  />
                </div>
              </div>

              <div className="rounded-lg border border-white/10 bg-[#131f31] p-4 space-y-2.5 text-sm text-slate-300">
                <h3 className="font-semibold text-[#f7f2e7]">Framing Tips</h3>
                <ul className="space-y-1.5 text-xs leading-relaxed text-slate-300">
                  <li>· Stand 1.5–2.5 meters back so your shoulders, hips, and knees fit inside the frame.</li>
                  <li>· Face gentle front lighting so joints stay sharp and stable.</li>
                  <li>· Preview is mirrored by default so left/right movements feel natural.</li>
                </ul>
              </div>

              <div className="flex items-start gap-2.5 text-xs text-slate-400 px-1">
                <ShieldCheck className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  All video frames stay strictly inside your browser memory and are never saved or uploaded.
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-2.5 pt-2">
              <button
                type="button"
                disabled={!isCameraRunning}
                onClick={onProceedToCalibration}
                className="w-full rounded-lg border border-amber-200/45 bg-[#174f4c] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1e635f] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
              >
                Proceed to Stance Calibration
              </button>

              <button
                type="button"
                onClick={onContinueWithoutCamera}
                className="w-full rounded-lg border border-white/15 bg-[#152235] px-5 py-2.5 text-xs font-medium text-slate-200 hover:bg-[#1b2c44] transition-colors cursor-pointer whitespace-nowrap"
              >
                Play with Keyboard Fallback Controls
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
