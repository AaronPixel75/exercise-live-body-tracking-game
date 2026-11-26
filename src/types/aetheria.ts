export type GameScreen =
  | 'title'
  | 'camera-setup'
  | 'calibration'
  | 'controls'
  | 'settings'
  | 'playing'
  | 'paused'
  | 'gameover';

export type BodyDatasetState = 'title' | 'playing' | 'paused' | 'gameover';

export type CharacterSkinId =
  | 'survivorMaleB'
  | 'survivorFemaleA'
  | 'zombieA'
  | 'zombieC';

export interface PoseLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export type PoseTrackingStatus =
  | 'idle'
  | 'initializing'
  | 'ready'
  | 'tracking'
  | 'out-of-frame'
  | 'permission-denied'
  | 'no-camera'
  | 'model-error'
  | 'stopped';

export type MovementAction =
  | 'neutral'
  | 'move_left'
  | 'move_right'
  | 'march'
  | 'raise_both_arms'
  | 'reach_left'
  | 'reach_right'
  | 'squat';

export interface CalibrationProfile {
  hipCenterX: number;
  hipCenterY: number;
  shoulderCenterX: number;
  shoulderCenterY: number;
  shoulderWidth: number;
  torsoHeight: number;
  leftArmSpan: number;
  rightArmSpan: number;
  kneeY: number;
  ankleY: number;
  noseY: number;
  calibratedAt: number;
  sampleCount: number;
}

export interface PlayerSettings {
  sensitivity: number; // 0.5 to 1.8
  lowImpactMode: boolean;
  mirrorCamera: boolean;
  soundEnabled: boolean;
  soundVolume: number; // 0.0 to 1.0
  showMiniPreview: boolean;
  skinId: CharacterSkinId;
}

export interface GameProgress {
  bestScore: number;
  bestDistanceMeters: number;
  totalCrystalsCollected: number;
  runsCompleted: number;
}

export interface MovementFrameState {
  primaryAction: MovementAction;
  moveLeft: boolean;
  moveRight: boolean;
  marching: boolean;
  squatting: boolean;
  armsRaised: boolean;
  reachingLeft: boolean;
  reachingRight: boolean;
  /** Edge-triggered one-shot events (true for one evaluation tick, respecting cooldowns) */
  justRaisedBothArms: boolean;
  justReachedLeft: boolean;
  justReachedRight: boolean;
  justSquatted: boolean;
  justDodgedLeft: boolean;
  justDodgedRight: boolean;
  lateralIntensity: number; // -1 (left) to +1 (right)
  marchCadence: number; // 0 to 1
  confidence: number; // 0 to 1
  inFrame: boolean;
  statusNote: string;
}

export type RunnerAnimState =
  | 'idle'
  | 'run'
  | 'jump'
  | 'duck'
  | 'slide'
  | 'dodge_left'
  | 'dodge_right'
  | 'landing';

export interface RunnerHudSnapshot {
  score: number;
  bestScore: number;
  distanceMeters: number;
  crystalsCollected: number;
  speedMps: number;
  multiplier: number;
  laneIndex: -1 | 0 | 1;
  animState: RunnerAnimState;
  activeMovement: MovementAction;
  elapsedSec: number;
  lastEventBanner: string | null;
  characterAssetMode: 'fbx' | 'fallback-rig';
  characterAssetNote: string;
}

export const CHARACTER_SKINS: ReadonlyArray<{
  id: CharacterSkinId;
  label: string;
  texturePath: string;
  previewPath: string;
}> = [
  {
    id: 'survivorMaleB',
    label: 'Survivor Jack',
    texturePath: '/assets/kenney/Skins/survivorMaleB.png',
    previewPath: '/assets/aistudio/survivorMaleB_fe64a677.png',
  },
  {
    id: 'survivorFemaleA',
    label: 'Survivor Maya',
    texturePath: '/assets/kenney/Skins/survivorFemaleA.png',
    previewPath: '/assets/aistudio/survivorFemaleA_107da40b.png',
  },
  {
    id: 'zombieA',
    label: 'Risen Scout',
    texturePath: '/assets/kenney/Skins/zombieA.png',
    previewPath: '/assets/aistudio/zombieA_7acf487a.png',
  },
  {
    id: 'zombieC',
    label: 'Cursed Raider',
    texturePath: '/assets/kenney/Skins/zombieC.png',
    previewPath: '/assets/aistudio/zombieC_afb69107.png',
  },
];

export const DEFAULT_PLAYER_SETTINGS: PlayerSettings = {
  sensitivity: 1.0,
  lowImpactMode: false,
  mirrorCamera: true,
  soundEnabled: true,
  soundVolume: 0.7,
  showMiniPreview: true,
  skinId: 'survivorMaleB',
};

export const DEFAULT_GAME_PROGRESS: GameProgress = {
  bestScore: 0,
  bestDistanceMeters: 0,
  totalCrystalsCollected: 0,
  runsCompleted: 0,
};

export const DEFAULT_CALIBRATION_PROFILE: CalibrationProfile = {
  hipCenterX: 0.5,
  hipCenterY: 0.56,
  shoulderCenterX: 0.5,
  shoulderCenterY: 0.34,
  shoulderWidth: 0.22,
  torsoHeight: 0.22,
  leftArmSpan: 0.24,
  rightArmSpan: 0.24,
  kneeY: 0.74,
  ankleY: 0.9,
  noseY: 0.22,
  calibratedAt: 0,
  sampleCount: 0,
};
