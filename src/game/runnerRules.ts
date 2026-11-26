export type LaneIndex = -1 | 0 | 1;

export type ObstacleKind =
  | 'low_barrier'
  | 'overhead_arch'
  | 'tall_pillar'
  | 'bridge_gap';

export interface ObstacleSpec {
  id: string;
  kind: ObstacleKind;
  lane: LaneIndex;
  /** World Z center (negative forward) */
  z: number;
  width: number;
  minY: number;
  maxY: number;
  depth: number;
}

export interface CrystalPickupSpec {
  id: string;
  lane: LaneIndex;
  z: number;
  y: number;
  collected: boolean;
}

export interface RunnerBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export const LANE_WIDTH = 2.65;
export const SEGMENT_LENGTH = 26;
export const SEGMENT_POOL_SIZE = 7;

export const BASE_RUN_SPEED = 9.8; // m/s
export const MAX_RUN_SPEED = 20.5; // m/s

export const JUMP_VELOCITY = 11.4; // m/s
export const GRAVITY = 28.0; // m/s^2 -> apex ~2.32m, airtime ~0.81s

export function laneToX(lane: LaneIndex): number {
  return lane * LANE_WIDTH;
}

export function clampLane(value: number): LaneIndex {
  if (value <= -1) return -1;
  if (value >= 1) return 1;
  return 0;
}

export function computeRunSpeed(distanceMeters: number): number {
  const ramp = Math.min(MAX_RUN_SPEED - BASE_RUN_SPEED, distanceMeters * 0.011);
  return BASE_RUN_SPEED + ramp;
}

export function computePlayerHitbox(
  x: number,
  y: number,
  z: number,
  isDucking: boolean
): RunnerBox {
  const halfW = 0.34;
  const halfD = 0.32;
  const height = isDucking ? 0.88 : 1.72;
  return {
    minX: x - halfW,
    maxX: x + halfW,
    minY: y + 0.05,
    maxY: y + height,
    minZ: z - halfD,
    maxZ: z + halfD,
  };
}

export function checkRunnerBoxOverlap(a: RunnerBox, b: RunnerBox): boolean {
  return (
    a.minX <= b.maxX &&
    a.maxX >= b.minX &&
    a.minY <= b.maxY &&
    a.maxY >= b.minY &&
    a.minZ <= b.maxZ &&
    a.maxZ >= b.minZ
  );
}

export function checkObstacleHit(
  playerX: number,
  playerY: number,
  playerZ: number,
  isDucking: boolean,
  obs: ObstacleSpec
): boolean {
  if (obs.kind === 'bridge_gap') {
    const inLane = Math.abs(playerX - laneToX(obs.lane)) < obs.width * 0.45;
    const inZ = Math.abs(playerZ - obs.z) < obs.depth * 0.42;
    // If airborne above deck height, player safely clears the bridge gap
    const groundedInGap = playerY < 0.22;
    return inLane && inZ && groundedInGap;
  }

  const pBox = computePlayerHitbox(playerX, playerY, playerZ, isDucking);
  const oBox: RunnerBox = {
    minX: laneToX(obs.lane) - obs.width * 0.5,
    maxX: laneToX(obs.lane) + obs.width * 0.5,
    minY: obs.minY,
    maxY: obs.maxY,
    minZ: obs.z - obs.depth * 0.5,
    maxZ: obs.z + obs.depth * 0.5,
  };
  return checkRunnerBoxOverlap(pBox, oBox);
}

export interface GeneratedSegmentContent {
  segmentIndex: number;
  startZ: number;
  endZ: number;
  hasBridge: boolean;
  obstacles: ObstacleSpec[];
  crystals: CrystalPickupSpec[];
}

/**
 * Deterministic, fair segment pattern generator.
 * Guarantees Segment 0 and early start are welcoming and clear, and every obstacle row
 * always provides a clear safe path or jump/duck clearance.
 */
export function generateSegmentPattern(segmentIndex: number): GeneratedSegmentContent {
  const startZ = -segmentIndex * SEGMENT_LENGTH;
  const endZ = startZ - SEGMENT_LENGTH;
  const obstacles: ObstacleSpec[] = [];
  const crystals: CrystalPickupSpec[] = [];
  const hasBridge = segmentIndex >= 2 && segmentIndex % 3 === 2;

  // Segment 0: Pure safe runway with welcoming center crystal line
  if (segmentIndex === 0) {
    for (let i = 0; i < 4; i++) {
      crystals.push({
        id: `seg0_c_${i}`,
        lane: 0,
        z: startZ - 10 - i * 3.5,
        y: 0.95,
        collected: false,
      });
    }
    return { segmentIndex, startZ, endZ, hasBridge: false, obstacles, crystals };
  }

  // Deterministic pseudo-random selector per segment
  const seed = Math.abs((segmentIndex * 2654435761) >>> 0);
  const rowOffsets = segmentIndex >= 5 ? [7.5, 19.0] : [13.0];

  rowOffsets.forEach((offset, rowIdx) => {
    const z = startZ - offset;
    const patternType = (seed + rowIdx * 3) % 5;

    if (patternType === 0) {
      // Jumpable low barrier in center + optional side pillar, crystal arc over barrier
      const jumpLane: LaneIndex = ((seed + rowIdx) % 3) - 1 as LaneIndex;
      obstacles.push({
        id: `s${segmentIndex}_r${rowIdx}_low`,
        kind: 'low_barrier',
        lane: jumpLane,
        z,
        width: 2.1,
        minY: 0,
        maxY: 1.0,
        depth: 0.9,
      });
      // Crystal arc rewarding the jump
      crystals.push(
        { id: `s${segmentIndex}_r${rowIdx}_c0`, lane: jumpLane, z: z + 2.2, y: 1.35, collected: false },
        { id: `s${segmentIndex}_r${rowIdx}_c1`, lane: jumpLane, z, y: 2.15, collected: false },
        { id: `s${segmentIndex}_r${rowIdx}_c2`, lane: jumpLane, z: z - 2.2, y: 1.35, collected: false }
      );
    } else if (patternType === 1) {
      // Duckable overhead arch in 2 lanes, leaving 1 lane open too
      const archLane: LaneIndex = (((seed + 1 + rowIdx) % 3) - 1) as LaneIndex;
      const secondLane: LaneIndex = archLane === 1 ? 0 : ((archLane + 1) as LaneIndex);
      obstacles.push(
        {
          id: `s${segmentIndex}_r${rowIdx}_archA`,
          kind: 'overhead_arch',
          lane: archLane,
          z,
          width: 2.3,
          minY: 1.12,
          maxY: 3.1,
          depth: 0.9,
        },
        {
          id: `s${segmentIndex}_r${rowIdx}_archB`,
          kind: 'overhead_arch',
          lane: secondLane,
          z,
          width: 2.3,
          minY: 1.12,
          maxY: 3.1,
          depth: 0.9,
        }
      );
      // Low crystal line underneath the arch rewarding a slide/duck
      crystals.push(
        { id: `s${segmentIndex}_r${rowIdx}_sc0`, lane: archLane, z: z + 1.5, y: 0.58, collected: false },
        { id: `s${segmentIndex}_r${rowIdx}_sc1`, lane: archLane, z: z - 1.5, y: 0.58, collected: false }
      );
    } else if (patternType === 2) {
      // Two tall dodge pillars leaving 1 guaranteed open lane with crystals
      const openLane: LaneIndex = ((seed + rowIdx * 2) % 3 - 1) as LaneIndex;
      const lanes: LaneIndex[] = [-1, 0, 1];
      for (const l of lanes) {
        if (l === openLane) {
          crystals.push(
            { id: `s${segmentIndex}_r${rowIdx}_oc0`, lane: l, z: z + 2.0, y: 0.95, collected: false },
            { id: `s${segmentIndex}_r${rowIdx}_oc1`, lane: l, z: z - 2.0, y: 0.95, collected: false }
          );
        } else {
          obstacles.push({
            id: `s${segmentIndex}_r${rowIdx}_pil_${l}`,
            kind: 'tall_pillar',
            lane: l,
            z,
            width: 1.9,
            minY: 0,
            maxY: 3.4,
            depth: 1.2,
          });
        }
      }
    } else if (patternType === 3) {
      // Bridge chasm gap on one lane (jumpable or dodgeable)
      const gapLane: LaneIndex = (((seed + rowIdx) % 3) - 1) as LaneIndex;
      obstacles.push({
        id: `s${segmentIndex}_r${rowIdx}_gap`,
        kind: 'bridge_gap',
        lane: gapLane,
        z,
        width: 2.3,
        minY: -2,
        maxY: 0.25,
        depth: 2.8,
      });
      crystals.push({
        id: `s${segmentIndex}_r${rowIdx}_gc`,
        lane: gapLane,
        z,
        y: 1.95,
        collected: false,
      });
    } else {
      // Mixed challenge: 1 tall pillar + 1 low hurdle, 1 clear open lane
      const openLane: LaneIndex = (((seed + 2 + rowIdx) % 3) - 1) as LaneIndex;
      const otherLanes = ([-1, 0, 1] as LaneIndex[]).filter((l) => l !== openLane);
      obstacles.push(
        {
          id: `s${segmentIndex}_r${rowIdx}_mixP`,
          kind: 'tall_pillar',
          lane: otherLanes[0],
          z,
          width: 1.85,
          minY: 0,
          maxY: 3.4,
          depth: 1.15,
        },
        {
          id: `s${segmentIndex}_r${rowIdx}_mixL`,
          kind: 'low_barrier',
          lane: otherLanes[1],
          z,
          width: 2.1,
          minY: 0,
          maxY: 1.0,
          depth: 0.9,
        }
      );
      crystals.push({
        id: `s${segmentIndex}_r${rowIdx}_mc`,
        lane: openLane,
        z,
        y: 0.95,
        collected: false,
      });
    }
  });

  return {
    segmentIndex,
    startZ,
    endZ,
    hasBridge,
    obstacles,
    crystals,
  };
}
