import {
  CHARACTER_SKINS,
  CalibrationProfile,
  CharacterSkinId,
  DEFAULT_GAME_PROGRESS,
  DEFAULT_PLAYER_SETTINGS,
  GameProgress,
  PlayerSettings,
} from '../types/aetheria';

const DB_NAME = 'aetheria-db';
const DB_VERSION = 1;
const STORE_CALIBRATION = 'calibration';
const STORE_SETTINGS = 'settings';
const STORE_PROGRESS = 'progress';

const KEY_CURRENT = 'current';

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDb()) {
      reject(new Error('IndexedDB is unavailable in this environment.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_CALIBRATION)) {
        db.createObjectStore(STORE_CALIBRATION);
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS);
      }
      if (!db.objectStoreNames.contains(STORE_PROGRESS)) {
        db.createObjectStore(STORE_PROGRESS);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB.'));
  });
}

async function readValue<T>(storeName: string, key: string): Promise<T | null> {
  if (!hasIndexedDb()) return null;
  let db: IDBDatabase | null = null;
  try {
    db = await openDatabase();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db!.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed.'));
    });
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

async function writeValue<T>(storeName: string, key: string, value: T): Promise<void> {
  if (!hasIndexedDb()) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.put(value, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('IndexedDB write failed.'));
    });
  } finally {
    db?.close();
  }
}

async function deleteValue(storeName: string, key: string): Promise<void> {
  if (!hasIndexedDb()) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('IndexedDB delete failed.'));
    });
  } finally {
    db?.close();
  }
}

export async function loadCalibration(): Promise<CalibrationProfile | null> {
  return readValue<CalibrationProfile>(STORE_CALIBRATION, KEY_CURRENT);
}

export async function saveCalibration(profile: CalibrationProfile): Promise<void> {
  await writeValue(STORE_CALIBRATION, KEY_CURRENT, profile);
}

export async function clearCalibration(): Promise<void> {
  await deleteValue(STORE_CALIBRATION, KEY_CURRENT);
}

const VALID_SKIN_IDS = new Set<string>(CHARACTER_SKINS.map((s) => s.id));

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export async function loadSettings(): Promise<PlayerSettings> {
  const stored = await readValue<Partial<PlayerSettings>>(STORE_SETTINGS, KEY_CURRENT);
  if (!stored) return { ...DEFAULT_PLAYER_SETTINGS };
  const skinId: CharacterSkinId =
    typeof stored.skinId === 'string' && VALID_SKIN_IDS.has(stored.skinId)
      ? (stored.skinId as CharacterSkinId)
      : DEFAULT_PLAYER_SETTINGS.skinId;
  return {
    ...DEFAULT_PLAYER_SETTINGS,
    ...stored,
    sensitivity: finiteOr(stored.sensitivity, DEFAULT_PLAYER_SETTINGS.sensitivity),
    soundVolume: finiteOr(stored.soundVolume, DEFAULT_PLAYER_SETTINGS.soundVolume),
    skinId,
  };
}

export async function saveSettings(settings: PlayerSettings): Promise<void> {
  await writeValue(STORE_SETTINGS, KEY_CURRENT, settings);
}

export async function loadProgress(): Promise<GameProgress> {
  const stored = await readValue<Partial<GameProgress>>(STORE_PROGRESS, KEY_CURRENT);
  if (!stored) return { ...DEFAULT_GAME_PROGRESS };
  return {
    bestScore: Math.max(0, finiteOr(stored.bestScore, DEFAULT_GAME_PROGRESS.bestScore)),
    bestDistanceMeters: Math.max(
      0,
      finiteOr(stored.bestDistanceMeters, DEFAULT_GAME_PROGRESS.bestDistanceMeters)
    ),
    totalCrystalsCollected: Math.max(
      0,
      finiteOr(stored.totalCrystalsCollected, DEFAULT_GAME_PROGRESS.totalCrystalsCollected)
    ),
    runsCompleted: Math.max(
      0,
      finiteOr(stored.runsCompleted, DEFAULT_GAME_PROGRESS.runsCompleted)
    ),
  };
}

export async function saveProgress(progress: GameProgress): Promise<void> {
  await writeValue(STORE_PROGRESS, KEY_CURRENT, progress);
}

export async function resetAllData(): Promise<void> {
  await Promise.all([
    deleteValue(STORE_CALIBRATION, KEY_CURRENT),
    deleteValue(STORE_SETTINGS, KEY_CURRENT),
    deleteValue(STORE_PROGRESS, KEY_CURRENT),
  ]);
}
