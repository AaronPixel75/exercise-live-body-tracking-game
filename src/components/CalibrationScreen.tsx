import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Play, PowerOff, Sparkles } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { CalibrationProfile, PlayerSettings, PoseLandmark } from '../types/aetheria';
import { computeCalibrationFromSamples, evaluatePoseVisibility } from '../vision/poseMath';
import { poseTracker } from '../vision/poseTracker';
import { renderSkeletonCanvas } from '../vision/skeletonOverlay';

interface CalibrationScreenProps {
  settings: PlayerSettings;
  existingCalibration: CalibrationProfile | null;
  onSaveCalibration: (profile: CalibrationProfile) => Promise<void>;
  onBackToCamera: () => void;
  onEnterWorld: () => void;
}

const TARGET_SAMPLES = 24;

export const CalibrationScreen: React.FC<CalibrationScreenProps> = ({
  settings,
  existingCalibration,
  onSaveCalibration,
  onBackToCamera,
  onEnterWorld,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const capturingRef = useRef<boolean>(false);
  const samplesRef = useRef<PoseLandmark[][]>([]);

  const [step, setStep] = useState<'ready' | 'capturing' | 'done'>(
    existingCalibration ? 'done' : 'ready'
  );
  const [progress, setProgress] = useState<number>(existingCalibration ? 100 : 0);
  const [inFrame, setInFrame] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>(
    'Stand comfortably facing the camera in a neutral stance.'
  );
  const [savedProfile, setSavedProfile] = useState<CalibrationProfile | null>(
    existingCalibration
  );

  useEffect(() => {
    const unsub = poseTracker.onFrame((payload) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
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
      }

      const vis = evaluatePoseVisibility(payload.landmarks);
      setInFrame(vis.inFrame);

      if (capturingRef.current) {
        if (vis.inFrame && payload.landmarks) {
          samplesRef.current.push(payload.landmarks.map((lm) => ({ ...lm })));
          const pct = Math.min(
            100,
            Math.round((samplesRef.current.length / TARGET_SAMPLES) * 100)
          );
          setProgress(pct);
          setStatusMessage(
            `Hold still in your natural standing posture (${samplesRef.current.length}/${TARGET_SAMPLES})...`
          );

          if (samplesRef.current.length >= TARGET_SAMPLES) {
            capturingRef.current = false;
            const profile = computeCalibrationFromSamples(samplesRef.current);
            setSavedProfile(profile);
            poseTracker.updateCalibration(profile);
            soundEngine.playCalibrationConfirm();
            setStep('done');
            setStatusMessage('Calibration complete! Your personalized proportions are saved locally.');
            void onSaveCalibration(profile);
          }
        } else {
          setStatusMessage('Stay inside the camera frame to finish calibration.');
        }
      } else if (step !== 'done') {
        setStatusMessage(
          vis.inFrame
            ? 'Skeleton locked! Stand comfortably and start calibration.'
            : vis.reason
        );
      }
    });

    return () => {
      unsub();
      capturingRef.current = false;
    };
  }, [onSaveCalibration, settings.mirrorCamera, step]);

  const handleStartCalibration = () => {
    samplesRef.current = [];
    setProgress(0);
    setStep('capturing');
    capturingRef.current = true;
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#09111c]/88 p-4 sm:p-8"
      data-testid="calibration-screen"
    >
      <div className="w-full max-w-4xl rounded-xl border border-amber-200/20 bg-[#0e1726] p-6 sm:p-8 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackToCamera}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#152235] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#1c2d45] transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Camera Setup</span>
            </button>
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#f7f2e7]">
                Stance Calibration
              </h2>
              <p className="text-xs text-slate-400">
                Tailors movement thresholds to your shoulder width, torso height, and neutral center
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              poseTracker.stopCamera();
              onBackToCamera();
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-rose-400/30 bg-rose-950/60 px-3.5 py-2 text-xs font-medium text-rose-200 hover:bg-rose-900/70 transition-colors cursor-pointer whitespace-nowrap"
          >
            <PowerOff className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Turn Off Camera</span>
          </button>
        </div>

        <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 w-full">
            <div className="relative w-full overflow-hidden rounded-lg border border-white/12 bg-[#0a121d] aspect-[4/3]">
              <canvas ref={canvasRef} width={640} height={480} className="w-full h-full object-cover" />
              {/* Center framing guide */}
              <div
                className="pointer-events-none absolute inset-6 rounded-lg border border-dashed border-amber-200/25"
                aria-hidden="true"
              />
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col justify-between gap-4">
            <div className="space-y-4">
              <div className="rounded-lg border border-white/10 bg-[#131f31] p-4">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Calibration Progress</span>
                  <span className="font-mono-num text-slate-200">{progress}%</span>
                </div>
                <div className="mt-2 h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-teal-400 transition-all duration-150"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <div className="mt-3 flex items-start gap-2.5">
                  {step === 'done' ? (
                    <CheckCircle2 className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <p className="text-sm text-slate-100 leading-relaxed">{statusMessage}</p>
                </div>
              </div>

              {savedProfile && (
                <div className="rounded-lg border border-teal-400/20 bg-[#10242b] p-4 space-y-2 text-xs">
                  <div className="font-semibold text-teal-200">Saved Body Proportions</div>
                  <div className="grid grid-cols-2 gap-y-1.5 text-slate-300 tabular-nums">
                    <span>Shoulder Span</span>
                    <span className="text-right font-mono-num">
                      {(savedProfile.shoulderWidth * 100).toFixed(1)}%
                    </span>
                    <span>Torso Length</span>
                    <span className="text-right font-mono-num">
                      {(savedProfile.torsoHeight * 100).toFixed(1)}%
                    </span>
                    <span>Neutral Center X</span>
                    <span className="text-right font-mono-num">
                      {(savedProfile.hipCenterX * 100).toFixed(1)}%
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2.5">
              {step !== 'done' ? (
                <button
                  type="button"
                  disabled={!inFrame || step === 'capturing'}
                  onClick={handleStartCalibration}
                  className="w-full rounded-lg border border-amber-200/45 bg-[#174f4c] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1e635f] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
                >
                  {step === 'capturing'
                    ? 'Calibrating Neutral Stance...'
                    : 'Capture Neutral Stance'}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onEnterWorld}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-amber-200/50 bg-[#174f4c] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1e635f] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-4 h-4 text-amber-300 fill-amber-300/30" aria-hidden="true" />
                    <span>Start Run</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleStartCalibration}
                    className="w-full rounded-lg border border-white/15 bg-[#152235] px-5 py-2.5 text-xs font-medium text-slate-200 hover:bg-[#1b2c44] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Recalibrate Stance
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
