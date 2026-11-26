import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from './audio/soundEngine';
import { CalibrationScreen } from './components/CalibrationScreen';
import { CameraSetupScreen } from './components/CameraSetupScreen';
import { ControlsModal } from './components/ControlsModal';
import { GameHud } from './components/GameHud';
import { GameOverModal } from './components/GameOverModal';
import { MainMenu } from './components/MainMenu';
import { PauseModal } from './components/PauseModal';
import { SettingsModal } from './components/SettingsModal';
import { GameOverSummary, RunnerWorldController } from './game/runnerWorld';
import { BASE_RUN_SPEED } from './game/runnerRules';
import {
  loadCalibration,
  loadProgress,
  loadSettings,
  resetAllData,
  saveCalibration,
  saveProgress,
  saveSettings,
} from './storage/indexedDbStore';
import {
  BodyDatasetState,
  CalibrationProfile,
  CharacterSkinId,
  DEFAULT_GAME_PROGRESS,
  DEFAULT_PLAYER_SETTINGS,
  GameProgress,
  GameScreen,
  PlayerSettings,
  PoseTrackingStatus,
  RunnerHudSnapshot,
} from './types/aetheria';
import { poseTracker } from './vision/poseTracker';

const INITIAL_HUD: RunnerHudSnapshot = {
  score: 0,
  bestScore: 0,
  distanceMeters: 0,
  crystalsCollected: 0,
  speedMps: BASE_RUN_SPEED,
  multiplier: 1,
  laneIndex: 0,
  animState: 'idle',
  activeMovement: 'neutral',
  elapsedSec: 0,
  lastEventBanner: null,
  characterAssetMode: 'fallback-rig',
  characterAssetNote: 'Initializing runner rig...',
};

function mapScreenToBodyState(screen: GameScreen): BodyDatasetState {
  if (screen === 'playing') return 'playing';
  if (screen === 'paused') return 'paused';
  if (screen === 'gameover') return 'gameover';
  return 'title';
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const worldControllerRef = useRef<RunnerWorldController | null>(null);
  const previousScreenRef = useRef<GameScreen>('title');

  const initialAutoStart =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const [screen, setScreen] = useState<GameScreen>(initialAutoStart ? 'playing' : 'title');
  const [hud, setHud] = useState<RunnerHudSnapshot>(INITIAL_HUD);
  const [settings, setSettings] = useState<PlayerSettings>(DEFAULT_PLAYER_SETTINGS);
  const [calibration, setCalibration] = useState<CalibrationProfile | null>(null);
  const [progress, setProgress] = useState<GameProgress>(DEFAULT_GAME_PROGRESS);

  const [trackingStatus, setTrackingStatus] = useState<PoseTrackingStatus>(
    poseTracker.getStatus()
  );
  const [cameraActive, setCameraActive] = useState<boolean>(poseTracker.isCameraActive());
  const [gameOverSummary, setGameOverSummary] = useState<GameOverSummary | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Sync document.body.dataset.state & notify Three.js scene controller
  useEffect(() => {
    document.body.dataset.state = mapScreenToBodyState(screen);
    worldControllerRef.current?.setScreenMode(screen);
  }, [screen]);

  // Sync character skin & best score whenever settings/progress update
  useEffect(() => {
    worldControllerRef.current?.setSkin(settings.skinId);
  }, [settings.skinId]);

  useEffect(() => {
    worldControllerRef.current?.setBestScore(progress.bestScore);
  }, [progress.bestScore]);

  // Load persisted IndexedDB calibration, settings, and progress on boot
  useEffect(() => {
    let mounted = true;
    void (async () => {
      const [loadedCal, loadedSettings, loadedProgress] = await Promise.all([
        loadCalibration(),
        loadSettings(),
        loadProgress(),
      ]);
      if (!mounted) return;
      setCalibration(loadedCal);
      setSettings(loadedSettings);
      setProgress(loadedProgress);

      poseTracker.updateCalibration(loadedCal);
      poseTracker.updateSettings(loadedSettings);
      soundEngine.configure(loadedSettings.soundEnabled, loadedSettings.soundVolume);
      worldControllerRef.current?.setSkin(loadedSettings.skinId);
      worldControllerRef.current?.setBestScore(loadedProgress.bestScore);
    })();

    return () => {
      mounted = false;
    };
  }, []);

  // Subscribe to PoseTracker status changes
  useEffect(() => {
    const unsub = poseTracker.onStatusChange((nextStatus) => {
      setTrackingStatus(nextStatus);
      setCameraActive(poseTracker.isCameraActive());
    });
    return () => unsub();
  }, []);

  // Mount Three.js endless runner once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('3D graphics context was interrupted. Reloading or restoring viewport...');
    };
    const onContextRestored = () => {
      setWebglError(null);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    let controller: RunnerWorldController | null = null;
    try {
      controller = new RunnerWorldController(
        canvas,
        {
          onHudUpdate: (snapshot) => {
            setHud(snapshot);
          },
          onGameOver: (summary) => {
            setGameOverSummary(summary);
            document.body.dataset.state = 'gameover';
            setScreen('gameover');
            setProgress((prev) => {
              const nextProgress: GameProgress = {
                bestScore: Math.max(prev.bestScore, summary.score),
                bestDistanceMeters: Math.max(prev.bestDistanceMeters, summary.distanceMeters),
                totalCrystalsCollected:
                  prev.totalCrystalsCollected + summary.crystalsCollected,
                runsCompleted: prev.runsCompleted + 1,
              };
              void saveProgress(nextProgress);
              return nextProgress;
            });
          },
        },
        DEFAULT_PLAYER_SETTINGS.skinId,
        0
      );
      controller.setScreenMode(initialAutoStart ? 'playing' : 'title');
      worldControllerRef.current = controller;
    } catch (err) {
      setWebglError(
        err instanceof Error
          ? err.message
          : 'Unable to initialize Three.js WebGL renderer for AETHERIA RUN.'
      );
    }

    const resizeObserver = new ResizeObserver(() => {
      controller?.resize();
    });
    resizeObserver.observe(canvas);

    return () => {
      resizeObserver.disconnect();
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      controller?.dispose();
      worldControllerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStartRun = useCallback(() => {
    soundEngine.unlock();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    worldControllerRef.current?.resetRun();
    setGameOverSummary(null);
    document.body.dataset.state = 'playing';
    setScreen('playing');
    canvasRef.current?.focus();
  }, []);

  const handleRestartRun = useCallback(() => {
    soundEngine.unlock();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    worldControllerRef.current?.resetRun();
    setGameOverSummary(null);
    document.body.dataset.state = 'playing';
    setScreen('playing');
    canvasRef.current?.focus();
  }, []);

  const handlePause = useCallback(() => {
    setScreen((curr) => (curr === 'playing' ? 'paused' : curr));
  }, []);

  const handleResume = useCallback(() => {
    soundEngine.unlock();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    document.body.dataset.state = 'playing';
    setScreen('playing');
    canvasRef.current?.focus();
  }, []);

  const handleReturnToTitle = useCallback(() => {
    worldControllerRef.current?.resetRun();
    setGameOverSummary(null);
    document.body.dataset.state = 'title';
    setScreen('title');
  }, []);

  const handleStopCamera = useCallback(() => {
    poseTracker.stopCamera();
    setCameraActive(false);
    setTrackingStatus('stopped');
  }, []);

  const handleUpdateSettings = useCallback(async (next: PlayerSettings) => {
    setSettings(next);
    poseTracker.updateSettings(next);
    soundEngine.configure(next.soundEnabled, next.soundVolume);
    worldControllerRef.current?.setSkin(next.skinId);
    await saveSettings(next);
  }, []);

  const handleSelectSkin = useCallback(
    (skinId: CharacterSkinId) => {
      const next: PlayerSettings = { ...settings, skinId };
      void handleUpdateSettings(next);
    },
    [settings, handleUpdateSettings]
  );

  const handleSaveCalibration = useCallback(async (profile: CalibrationProfile) => {
    setCalibration(profile);
    poseTracker.updateCalibration(profile);
    await saveCalibration(profile);
  }, []);

  const handleResetAllData = useCallback(async () => {
    await resetAllData();
    setCalibration(null);
    setSettings({ ...DEFAULT_PLAYER_SETTINGS });
    setProgress({ ...DEFAULT_GAME_PROGRESS });
    poseTracker.updateCalibration(null);
    poseTracker.updateSettings({ ...DEFAULT_PLAYER_SETTINGS });
    soundEngine.configure(
      DEFAULT_PLAYER_SETTINGS.soundEnabled,
      DEFAULT_PLAYER_SETTINGS.soundVolume
    );
    worldControllerRef.current?.setSkin(DEFAULT_PLAYER_SETTINGS.skinId);
    worldControllerRef.current?.setBestScore(0);
  }, []);

  const openModalFrom = useCallback((from: GameScreen, target: GameScreen) => {
    previousScreenRef.current = from;
    setScreen(target);
  }, []);

  const closeModalBack = useCallback(() => {
    const returnTo = previousScreenRef.current;
    setScreen(returnTo === 'controls' || returnTo === 'settings' ? 'title' : returnTo);
  }, []);

  // Global keyboard shortcuts for Title start and Pause/Resume
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (screen === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        handleStartRun();
        return;
      }
      if (screen === 'playing' && (e.code === 'Escape' || e.code === 'KeyP')) {
        e.preventDefault();
        handlePause();
        return;
      }
      if (screen === 'paused' && (e.code === 'Escape' || e.code === 'KeyP')) {
        e.preventDefault();
        handleResume();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, handleStartRun, handlePause, handleResume]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0b131e]">
      {/* Isolated full-viewport Three.js 3D canvas */}
      <canvas
        ref={canvasRef}
        tabIndex={0}
        data-testid="aetheria-3d-canvas"
        className="block w-full h-full outline-none"
      />

      {webglError && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#09111c]/95 p-6 text-center">
          <div className="max-w-md rounded-xl border border-amber-200/25 bg-[#101a28] p-6">
            <h2 className="font-display text-xl font-semibold text-[#f7f2e7]">
              3D Renderer Unavailable
            </h2>
            <p className="mt-2 text-sm text-slate-300">{webglError}</p>
          </div>
        </div>
      )}

      {screen === 'title' && (
        <MainMenu
          cameraActive={cameraActive}
          trackingStatus={trackingStatus}
          calibration={calibration}
          progress={progress}
          selectedSkinId={settings.skinId}
          onSelectSkin={handleSelectSkin}
          onStartRun={handleStartRun}
          onOpenCameraSetup={() => openModalFrom('title', 'camera-setup')}
          onOpenControls={() => openModalFrom('title', 'controls')}
          onOpenSettings={() => openModalFrom('title', 'settings')}
          onStopCamera={handleStopCamera}
        />
      )}

      {screen === 'camera-setup' && (
        <CameraSetupScreen
          settings={settings}
          onBack={() =>
            setScreen(previousScreenRef.current === 'paused' ? 'paused' : 'title')
          }
          onProceedToCalibration={() => setScreen('calibration')}
          onContinueWithoutCamera={handleStartRun}
        />
      )}

      {screen === 'calibration' && (
        <CalibrationScreen
          settings={settings}
          existingCalibration={calibration}
          onSaveCalibration={handleSaveCalibration}
          onBackToCamera={() => setScreen('camera-setup')}
          onEnterWorld={handleStartRun}
        />
      )}

      {screen === 'controls' && (
        <ControlsModal
          lowImpactMode={settings.lowImpactMode}
          onClose={closeModalBack}
        />
      )}

      {screen === 'settings' && (
        <SettingsModal
          settings={settings}
          hasCalibration={Boolean(calibration)}
          onUpdateSettings={handleUpdateSettings}
          onOpenCalibration={() =>
            openModalFrom(
              previousScreenRef.current,
              poseTracker.isCameraActive() ? 'calibration' : 'camera-setup'
            )
          }
          onResetAllData={handleResetAllData}
          onClose={closeModalBack}
        />
      )}

      {screen === 'playing' && (
        <GameHud
          hud={hud}
          settings={settings}
          trackingStatus={trackingStatus}
          cameraActive={cameraActive}
          onPause={handlePause}
          onOpenControls={() => openModalFrom('playing', 'controls')}
          onOpenSettings={() => openModalFrom('playing', 'settings')}
          onOpenCalibration={() =>
            openModalFrom('playing', cameraActive ? 'calibration' : 'camera-setup')
          }
          onStopCamera={handleStopCamera}
        />
      )}

      {screen === 'paused' && (
        <PauseModal
          cameraActive={cameraActive}
          score={hud.score}
          distanceMeters={hud.distanceMeters}
          crystalsCollected={hud.crystalsCollected}
          onResume={handleResume}
          onRestart={handleRestartRun}
          onOpenCameraSetup={() =>
            openModalFrom('paused', cameraActive ? 'calibration' : 'camera-setup')
          }
          onOpenSettings={() => openModalFrom('paused', 'settings')}
          onStopCamera={handleStopCamera}
          onReturnToTitle={handleReturnToTitle}
        />
      )}

      {screen === 'gameover' && gameOverSummary && (
        <GameOverModal
          score={gameOverSummary.score}
          bestScore={Math.max(progress.bestScore, gameOverSummary.score)}
          distanceMeters={gameOverSummary.distanceMeters}
          crystalsCollected={gameOverSummary.crystalsCollected}
          onPlayAgain={handleRestartRun}
          onReturnToTitle={handleReturnToTitle}
        />
      )}
    </div>
  );
}
