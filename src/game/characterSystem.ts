import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import {
  CHARACTER_SKINS,
  CharacterSkinId,
  RunnerAnimState,
} from '../types/aetheria';

export interface SkeletonInspectionReport {
  boneNames: string[];
  hasSkinnedMesh: boolean;
  matchedClipTracks: Record<string, { matched: number; total: number }>;
}

const FBX_MODEL_URL = '/assets/kenney/Model/characterMedium.fbx';
const FBX_ANIM_URLS = {
  idle: '/assets/kenney/Animations/idle.fbx',
  run: '/assets/kenney/Animations/run.fbx',
  jump: '/assets/kenney/Animations/jump.fbx',
} as const;

// Pre-allocated math scratch objects for zero-GC updates
const _euler = new THREE.Euler();
const _quatDelta = new THREE.Quaternion();
const _qRootW = new THREE.Quaternion();
const _qParentW = new THREE.Quaternion();
const _qRel = new THREE.Quaternion();
const _qRelInv = new THREE.Quaternion();
const _qMapped = new THREE.Quaternion();
const _matInv = new THREE.Matrix4();
const _vDelta = new THREE.Vector3();

async function assetExistsAsBinary(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    if (!res.ok) return false;
    const contentType = res.headers.get('content-type') ?? '';
    return !contentType.toLowerCase().includes('text/html');
  } catch {
    return false;
  }
}

function getSkinSpec(skinId: CharacterSkinId) {
  return CHARACTER_SKINS.find((s) => s.id === skinId) ?? CHARACTER_SKINS[0];
}

/**
 * Selects the real animation clip from a loaded FBX group, skipping static
 * calibration/targeting pose clips (e.g. "Root|0.Targeting Pose").
 */
export function selectAnimationClip(
  fbx: THREE.Group,
  preferredKeyword: string,
  fallback: THREE.AnimationClip
): THREE.AnimationClip {
  const clips = fbx.animations ?? [];
  if (clips.length === 0) return fallback;

  const isTargetingPose = (clip: THREE.AnimationClip) =>
    /targeting\s*pose/i.test(clip.name);

  const keywordRegex = new RegExp(preferredKeyword, 'i');
  const namedMatch = clips.find(
    (c) => !isTargetingPose(c) && keywordRegex.test(c.name)
  );
  if (namedMatch) return namedMatch;

  const nonTargeting = clips
    .filter((c) => !isTargetingPose(c))
    .sort((a, b) => b.duration - a.duration);
  if (nonTargeting.length > 0) return nonTargeting[0];

  const longest = [...clips].sort((a, b) => b.duration - a.duration)[0];
  return longest ?? fallback;
}

/**
 * Inspects an Object3D's bone hierarchy and verifies how many tracks in each AnimationClip
 * match an existing bone/object node name.
 */
export function inspectSkeletonAndTracks(
  root: THREE.Object3D,
  clips: Record<string, THREE.AnimationClip>
): SkeletonInspectionReport {
  const nodeNames = new Set<string>();
  const boneNames: string[] = [];
  let hasSkinnedMesh = false;

  root.traverse((obj) => {
    if (obj.name) {
      nodeNames.add(obj.name);
    }
    if ((obj as THREE.Bone).isBone) {
      boneNames.push(obj.name);
    }
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      hasSkinnedMesh = true;
      const skel = (obj as THREE.SkinnedMesh).skeleton;
      skel?.bones.forEach((b) => {
        if (b.name) {
          nodeNames.add(b.name);
          if (!boneNames.includes(b.name)) boneNames.push(b.name);
        }
      });
    }
  });

  const matchedClipTracks: Record<string, { matched: number; total: number }> = {};
  for (const [key, clip] of Object.entries(clips)) {
    let matched = 0;
    for (const track of clip.tracks) {
      const targetNode = track.name.split('.')[0];
      if (nodeNames.has(targetNode)) {
        matched++;
      } else {
        // Attempt Mixamo / Kenney bone prefix normalization if needed
        const stripped = targetNode.replace(/^mixamorig:?/i, '');
        if (stripped !== targetNode && nodeNames.has(stripped)) {
          track.name = `${stripped}.${track.name.split('.').slice(1).join('.')}`;
          matched++;
        }
      }
    }
    matchedClipTracks[key] = { matched, total: clip.tracks.length };
  }

  return {
    boneNames,
    hasSkinnedMesh,
    matchedClipTracks,
  };
}

/**
 * Maps a BoxGeometry's 6 faces to specific regions of the Kenney character skin PNG atlas
 * so the character's face, hair, shirt emblem, gloves, pants, and shoes render cleanly.
 * UV coords follow Three.js standard (v=1 is top of image, v=0 is bottom).
 */
function applyBoxUvAtlas(
  geometry: THREE.BoxGeometry,
  faceRegions: {
    right: [number, number, number, number];
    left: [number, number, number, number];
    top: [number, number, number, number];
    bottom: [number, number, number, number];
    front: [number, number, number, number];
    back: [number, number, number, number];
  }
): void {
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  // Three.js BoxGeometry face order: +X(right), -X(left), +Y(top), -Y(bottom), +Z(front), -Z(back)
  const order = [
    faceRegions.right,
    faceRegions.left,
    faceRegions.top,
    faceRegions.bottom,
    faceRegions.front,
    faceRegions.back,
  ];
  for (let f = 0; f < 6; f++) {
    const [u0, v0, u1, v1] = order[f];
    const base = f * 4;
    // Standard BoxGeometry quad vertex UVs per face: (0,1), (1,1), (0,0), (1,0)
    uv.setXY(base + 0, u0, v1);
    uv.setXY(base + 1, u1, v1);
    uv.setXY(base + 2, u0, v0);
    uv.setXY(base + 3, u1, v0);
  }
  uv.needsUpdate = true;
}

function uniformBoxUv(
  geometry: THREE.BoxGeometry,
  u0: number,
  v0: number,
  u1: number,
  v1: number
): void {
  const region: [number, number, number, number] = [u0, v0, u1, v1];
  applyBoxUvAtlas(geometry, {
    right: region,
    left: region,
    top: region,
    bottom: region,
    front: region,
    back: region,
  });
}

function makeQuatTrack(
  boneName: string,
  times: number[],
  eulers: Array<[number, number, number]>
): THREE.QuaternionKeyframeTrack {
  const values: number[] = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (const [rx, ry, rz] of eulers) {
    e.set(rx, ry, rz, 'XYZ');
    q.setFromEuler(e);
    values.push(q.x, q.y, q.z, q.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, values);
}

function makeVecTrack(
  boneName: string,
  property: 'position',
  times: number[],
  vectors: Array<[number, number, number]>
): THREE.VectorKeyframeTrack {
  const values: number[] = [];
  for (const [x, y, z] of vectors) {
    values.push(x, y, z);
  }
  return new THREE.VectorKeyframeTrack(`${boneName}.${property}`, times, values);
}

/**
 * Generates AnimationClips matching the Kenney / Mixamo bone hierarchy
 * when external animation FBX binaries are not present on disk.
 */
function buildProceduralKenneyClips(): {
  idle: THREE.AnimationClip;
  run: THREE.AnimationClip;
  jump: THREE.AnimationClip;
} {
  // Idle clip (2.0s breathing & subtle weight shift)
  const idleTimes = [0, 1.0, 2.0];
  const idleTracks: THREE.KeyframeTrack[] = [
    makeVecTrack('Hips', 'position', idleTimes, [
      [0, 0.78, 0],
      [0, 0.805, 0],
      [0, 0.78, 0],
    ]),
    makeQuatTrack('Spine', idleTimes, [
      [0.03, 0, 0],
      [-0.01, 0, 0],
      [0.03, 0, 0],
    ]),
    makeQuatTrack('Head', idleTimes, [
      [0, -0.04, 0],
      [0.03, 0.04, 0],
      [0, -0.04, 0],
    ]),
    makeQuatTrack('LeftArm', idleTimes, [
      [0.06, 0, 0.14],
      [-0.04, 0, 0.18],
      [0.06, 0, 0.14],
    ]),
    makeQuatTrack('RightArm', idleTimes, [
      [-0.04, 0, -0.14],
      [0.06, 0, -0.18],
      [-0.04, 0, -0.14],
    ]),
  ];

  // Run clip (0.64s full athletic stride cycle)
  const rt = [0, 0.16, 0.32, 0.48, 0.64];
  const runTracks: THREE.KeyframeTrack[] = [
    makeVecTrack('Hips', 'position', rt, [
      [0, 0.76, 0],
      [0, 0.84, 0],
      [0, 0.76, 0],
      [0, 0.84, 0],
      [0, 0.76, 0],
    ]),
    makeQuatTrack('Hips', rt, [
      [0.06, 0.08, 0],
      [0.06, 0, -0.03],
      [0.06, -0.08, 0],
      [0.06, 0, 0.03],
      [0.06, 0.08, 0],
    ]),
    makeQuatTrack('Spine', rt, [
      [0.16, -0.07, 0],
      [0.18, 0, 0.02],
      [0.16, 0.07, 0],
      [0.18, 0, -0.02],
      [0.16, -0.07, 0],
    ]),
    makeQuatTrack('Head', rt, [
      [-0.12, 0, 0],
      [-0.1, 0, 0],
      [-0.12, 0, 0],
      [-0.1, 0, 0],
      [-0.12, 0, 0],
    ]),
    makeQuatTrack('LeftUpLeg', rt, [
      [-0.78, 0, 0],
      [-0.08, 0, 0],
      [0.72, 0, 0],
      [0.12, 0, 0],
      [-0.78, 0, 0],
    ]),
    makeQuatTrack('LeftLeg', rt, [
      [0.24, 0, 0],
      [0.95, 0, 0],
      [0.35, 0, 0],
      [0.12, 0, 0],
      [0.24, 0, 0],
    ]),
    makeQuatTrack('RightUpLeg', rt, [
      [0.72, 0, 0],
      [0.12, 0, 0],
      [-0.78, 0, 0],
      [-0.08, 0, 0],
      [0.72, 0, 0],
    ]),
    makeQuatTrack('RightLeg', rt, [
      [0.35, 0, 0],
      [0.12, 0, 0],
      [0.24, 0, 0],
      [0.95, 0, 0],
      [0.35, 0, 0],
    ]),
    makeQuatTrack('LeftArm', rt, [
      [0.72, 0, 0.12],
      [0.05, 0, 0.14],
      [-0.68, 0, 0.12],
      [-0.05, 0, 0.14],
      [0.72, 0, 0.12],
    ]),
    makeQuatTrack('LeftForeArm', rt, [
      [-0.85, 0, 0],
      [-0.72, 0, 0],
      [-0.62, 0, 0],
      [-0.78, 0, 0],
      [-0.85, 0, 0],
    ]),
    makeQuatTrack('RightArm', rt, [
      [-0.68, 0, -0.12],
      [-0.05, 0, -0.14],
      [0.72, 0, -0.12],
      [0.05, 0, -0.14],
      [-0.68, 0, -0.12],
    ]),
    makeQuatTrack('RightForeArm', rt, [
      [-0.62, 0, 0],
      [-0.78, 0, 0],
      [-0.85, 0, 0],
      [-0.72, 0, 0],
      [-0.62, 0, 0],
    ]),
  ];

  // Jump clip (0.85s athletic leap with arms lifted and knees tucked)
  const jt = [0, 0.28, 0.65, 0.85];
  const jumpTracks: THREE.KeyframeTrack[] = [
    makeVecTrack('Hips', 'position', jt, [
      [0, 0.78, 0],
      [0, 0.84, 0],
      [0, 0.81, 0],
      [0, 0.78, 0],
    ]),
    makeQuatTrack('Spine', jt, [
      [-0.05, 0, 0],
      [0.08, 0, 0],
      [0.14, 0, 0],
      [0.06, 0, 0],
    ]),
    makeQuatTrack('LeftArm', jt, [
      [-1.75, 0, 0.32],
      [-2.1, 0, 0.4],
      [-1.6, 0, 0.35],
      [-1.1, 0, 0.25],
    ]),
    makeQuatTrack('RightArm', jt, [
      [-1.75, 0, -0.32],
      [-2.1, 0, -0.4],
      [-1.6, 0, -0.35],
      [-1.1, 0, -0.25],
    ]),
    makeQuatTrack('LeftUpLeg', jt, [
      [-0.95, 0, 0],
      [-1.1, 0, 0],
      [-0.65, 0, 0],
      [-0.35, 0, 0],
    ]),
    makeQuatTrack('LeftLeg', jt, [
      [1.25, 0, 0],
      [1.35, 0, 0],
      [0.85, 0, 0],
      [0.45, 0, 0],
    ]),
    makeQuatTrack('RightUpLeg', jt, [
      [-0.3, 0, 0],
      [-0.55, 0, 0],
      [-0.45, 0, 0],
      [-0.25, 0, 0],
    ]),
    makeQuatTrack('RightLeg', jt, [
      [0.55, 0, 0],
      [0.9, 0, 0],
      [0.65, 0, 0],
      [0.35, 0, 0],
    ]),
  ];

  return {
    idle: new THREE.AnimationClip('idle', 2.0, idleTracks),
    run: new THREE.AnimationClip('run', 0.64, runTracks),
    jump: new THREE.AnimationClip('jump', 0.85, jumpTracks),
  };
}

/**
 * Builds an articulated Kenney-proportioned character rig using the exact bone hierarchy
 * and UV-mapped surfaces bound to the real Kenney skin textures.
 */
function buildArticulatedKenneyFallbackRig(
  skinMaterial: THREE.MeshStandardMaterial,
  shoeMaterial: THREE.MeshStandardMaterial
): THREE.Group {
  const root = new THREE.Group();
  root.name = 'KenneyRunnerRig';
  // Rotate outer root 180 deg around Y so local +Z (face/chest front) faces runner forward (-Z world)
  // without being overwritten by AnimationMixer tracks on Hips.quaternion
  root.rotation.y = Math.PI;

  const hips = new THREE.Bone();
  hips.name = 'Hips';
  hips.position.set(0, 0.78, 0);
  root.add(hips);

  // Pelvis / Pants waist mesh (overlaps cleanly with lower torso)
  const pelvisGeo = new THREE.BoxGeometry(0.43, 0.22, 0.26);
  uniformBoxUv(pelvisGeo, 0.64, 0.06, 0.94, 0.22);
  const pelvisMesh = new THREE.Mesh(pelvisGeo, skinMaterial);
  pelvisMesh.position.set(0, 0.07, 0);
  pelvisMesh.castShadow = true;
  hips.add(pelvisMesh);

  // Spine & Chest
  const spine = new THREE.Bone();
  spine.name = 'Spine';
  spine.position.set(0, 0.12, 0);
  hips.add(spine);

  const chest = new THREE.Bone();
  chest.name = 'Chest';
  chest.position.set(0, 0.16, 0);
  spine.add(chest);

  const torsoGeo = new THREE.BoxGeometry(0.45, 0.48, 0.27);
  applyBoxUvAtlas(torsoGeo, {
    right: [0.47, 0.14, 0.59, 0.36],
    left: [0.03, 0.14, 0.15, 0.36],
    top: [0.22, 0.45, 0.4, 0.51],
    bottom: [0.22, 0.02, 0.4, 0.08],
    front: [0.16, 0.06, 0.46, 0.50],
    back: [0.20, 0.05, 0.42, 0.22],
  });
  const torsoMesh = new THREE.Mesh(torsoGeo, skinMaterial);
  torsoMesh.position.set(0, 0.11, 0);
  torsoMesh.castShadow = true;
  chest.add(torsoMesh);

  // Neck & Head
  const neck = new THREE.Bone();
  neck.name = 'Neck';
  neck.position.set(0, 0.34, 0);
  chest.add(neck);

  const head = new THREE.Bone();
  head.name = 'Head';
  head.position.set(0, 0.04, 0);
  neck.add(head);

  const headGeo = new THREE.BoxGeometry(0.40, 0.40, 0.40);
  applyBoxUvAtlas(headGeo, {
    right: [0.44, 0.85, 0.58, 0.97],
    left: [0.04, 0.85, 0.18, 0.97],
    top: [0.18, 0.87, 0.44, 0.98],
    bottom: [0.22, 0.54, 0.4, 0.64],
    front: [0.21, 0.64, 0.41, 0.93],
    back: [0.16, 0.86, 0.46, 0.98],
  });
  const headMesh = new THREE.Mesh(headGeo, skinMaterial);
  headMesh.position.set(0, 0.19, 0);
  headMesh.castShadow = true;
  head.add(headMesh);

  // Helper to build symmetrical arms
  const buildArm = (side: 'Left' | 'Right', sign: number) => {
    const shoulder = new THREE.Bone();
    shoulder.name = `${side}Shoulder`;
    shoulder.position.set(sign * 0.26, 0.25, 0);
    chest.add(shoulder);

    const arm = new THREE.Bone();
    arm.name = `${side}Arm`;
    arm.position.set(sign * 0.04, -0.02, 0);
    shoulder.add(arm);

    const upperArmGeo = new THREE.BoxGeometry(0.14, 0.24, 0.14);
    uniformBoxUv(upperArmGeo, 0.82, 0.62, 0.96, 0.82);
    const upperArmMesh = new THREE.Mesh(upperArmGeo, skinMaterial);
    upperArmMesh.position.set(0, -0.11, 0);
    upperArmMesh.castShadow = true;
    arm.add(upperArmMesh);

    const foreArm = new THREE.Bone();
    foreArm.name = `${side}ForeArm`;
    foreArm.position.set(0, -0.23, 0);
    arm.add(foreArm);

    const foreArmGeo = new THREE.BoxGeometry(0.12, 0.22, 0.12);
    uniformBoxUv(foreArmGeo, 0.83, 0.54, 0.97, 0.74);
    const foreArmMesh = new THREE.Mesh(foreArmGeo, skinMaterial);
    foreArmMesh.position.set(0, -0.11, 0);
    foreArmMesh.castShadow = true;
    foreArm.add(foreArmMesh);

    const handGeo = new THREE.BoxGeometry(0.11, 0.09, 0.11);
    uniformBoxUv(handGeo, 0.64, 0.36, 0.78, 0.47);
    const handMesh = new THREE.Mesh(handGeo, skinMaterial);
    handMesh.position.set(0, -0.24, 0);
    foreArm.add(handMesh);
  };

  buildArm('Left', 1);
  buildArm('Right', -1);

  // Helper to build symmetrical legs
  const buildLeg = (side: 'Left' | 'Right', sign: number) => {
    const upLeg = new THREE.Bone();
    upLeg.name = `${side}UpLeg`;
    upLeg.position.set(sign * 0.11, -0.03, 0);
    hips.add(upLeg);

    const thighGeo = new THREE.BoxGeometry(0.165, 0.36, 0.175);
    uniformBoxUv(thighGeo, 0.64, 0.06, 0.94, 0.22);
    const thighMesh = new THREE.Mesh(thighGeo, skinMaterial);
    thighMesh.position.set(0, -0.17, 0);
    thighMesh.castShadow = true;
    upLeg.add(thighMesh);

    const leg = new THREE.Bone();
    leg.name = `${side}Leg`;
    leg.position.set(0, -0.34, 0);
    upLeg.add(leg);

    const shinGeo = new THREE.BoxGeometry(0.145, 0.33, 0.155);
    uniformBoxUv(shinGeo, 0.64, 0.04, 0.94, 0.20);
    const shinMesh = new THREE.Mesh(shinGeo, skinMaterial);
    shinMesh.position.set(0, -0.16, 0);
    shinMesh.castShadow = true;
    leg.add(shinMesh);

    const foot = new THREE.Bone();
    foot.name = `${side}Foot`;
    foot.position.set(0, -0.33, 0.04);
    leg.add(foot);

    const footGeo = new THREE.BoxGeometry(0.155, 0.095, 0.24);
    uniformBoxUv(footGeo, 0.64, 0.56, 0.79, 0.84);
    const footMesh = new THREE.Mesh(footGeo, shoeMaterial);
    footMesh.position.set(0, -0.035, 0.03);
    footMesh.castShadow = true;
    foot.add(footMesh);
  };

  buildLeg('Left', 1);
  buildLeg('Right', -1);

  return root;
}

export class CharacterAnimationController {
  public readonly root: THREE.Group;
  public readonly assetMode: 'fbx' | 'fallback-rig';
  public readonly assetNote: string;
  public readonly inspection: SkeletonInspectionReport;

  private readonly mixer: THREE.AnimationMixer;
  private readonly actions: Record<'idle' | 'run' | 'jump', THREE.AnimationAction>;
  private activeClipKey: 'idle' | 'run' | 'jump' = 'idle';

  private readonly bones = new Map<string, THREE.Object3D>();
  private readonly restRotations = new Map<string, THREE.Quaternion>();
  private readonly restPositions = new Map<string, THREE.Vector3>();
  private readonly skinMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly textureLoader = new THREE.TextureLoader();
  private readonly loadedTextures = new Map<CharacterSkinId, THREE.Texture>();

  private currentState: RunnerAnimState = 'idle';
  private duckBlend = 0;
  private slideBlend = 0;
  private dodgeTilt = 0;
  private landSquash = 0;
  private prevState: RunnerAnimState = 'idle';

  constructor(params: {
    modelRoot: THREE.Group;
    clips: Record<'idle' | 'run' | 'jump', THREE.AnimationClip>;
    assetMode: 'fbx' | 'fallback-rig';
    assetNote: string;
    inspection: SkeletonInspectionReport;
    skinMaterials: THREE.MeshStandardMaterial[];
    initialSkinId: CharacterSkinId;
    initialTexture: THREE.Texture;
  }) {
    this.root = params.modelRoot;
    this.assetMode = params.assetMode;
    this.assetNote = params.assetNote;
    this.inspection = params.inspection;
    this.skinMaterials = params.skinMaterials;
    this.loadedTextures.set(params.initialSkinId, params.initialTexture);

    // Index bone hierarchy and capture rest poses for clean procedural overlays
    this.root.traverse((obj) => {
      if (obj.name) {
        this.bones.set(obj.name, obj);
        this.restRotations.set(obj.name, obj.quaternion.clone());
        this.restPositions.set(obj.name, obj.position.clone());
      }
    });

    this.mixer = new THREE.AnimationMixer(this.root);
    this.actions = {
      idle: this.mixer.clipAction(params.clips.idle),
      run: this.mixer.clipAction(params.clips.run),
      jump: this.mixer.clipAction(params.clips.jump),
    };

    this.actions.idle.loop = THREE.LoopRepeat;
    this.actions.run.loop = THREE.LoopRepeat;
    this.actions.jump.loop = THREE.LoopOnce;
    this.actions.jump.clampWhenFinished = true;

    this.actions.idle.play();
  }

  public setSkin(skinId: CharacterSkinId): void {
    const cached = this.loadedTextures.get(skinId);
    if (cached) {
      this.applyTexture(cached);
      return;
    }

    const spec = getSkinSpec(skinId);
    this.textureLoader.load(
      spec.texturePath,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.magFilter = THREE.NearestFilter;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.needsUpdate = true;
        this.loadedTextures.set(skinId, tex);
        this.applyTexture(tex);
      },
      undefined,
      () => {
        // Ignore transient texture error; keep current skin
      }
    );
  }

  private applyTexture(tex: THREE.Texture): void {
    for (const mat of this.skinMaterials) {
      mat.map = tex;
      mat.color.setHex(0xffffff);
      mat.needsUpdate = true;
    }
  }

  private crossFadeTo(nextClip: 'idle' | 'run' | 'jump', duration = 0.16): void {
    if (this.activeClipKey === nextClip) return;
    const prevAction = this.actions[this.activeClipKey];
    const nextAction = this.actions[nextClip];
    nextAction.reset();
    nextAction.setEffectiveWeight(1);
    nextAction.play();
    prevAction.crossFadeTo(nextAction, duration, true);
    this.activeClipKey = nextClip;
  }

  private addCharacterSpaceRotation(
    boneName: string,
    pitchForward: number,
    yawLeft: number,
    rollRight: number,
    weight = 1
  ): void {
    if (weight <= 0.001) return;
    const bone = this.bones.get(boneName);
    if (!bone || !bone.parent) return;

    this.root.getWorldQuaternion(_qRootW);
    bone.parent.getWorldQuaternion(_qParentW);
    _qRel.copy(_qParentW).invert().multiply(_qRootW);
    _qRelInv.copy(_qRel).invert();

    _euler.set(pitchForward * weight, yawLeft * weight, rollRight * weight, 'XYZ');
    _quatDelta.setFromEuler(_euler);
    _qMapped.copy(_qRel).multiply(_quatDelta).multiply(_qRelInv);

    bone.quaternion.premultiply(_qMapped);
    bone.updateMatrixWorld(true);
  }

  private offsetCharacterSpacePos(
    boneName: string,
    dxLeft: number,
    dyUp: number,
    dzForward: number,
    weight = 1
  ): void {
    if (weight <= 0.001) return;
    const bone = this.bones.get(boneName);
    if (!bone || !bone.parent) return;

    this.root.getWorldQuaternion(_qRootW);
    _vDelta.set(dxLeft * weight, dyUp * weight, dzForward * weight).applyQuaternion(_qRootW);

    _matInv.copy(bone.parent.matrixWorld).invert();
    _matInv.elements[12] = 0;
    _matInv.elements[13] = 0;
    _matInv.elements[14] = 0;
    _vDelta.applyMatrix4(_matInv);

    bone.position.add(_vDelta);
    bone.updateMatrixWorld(true);
  }

  public update(
    dt: number,
    animState: RunnerAnimState,
    speedMps: number,
    lateralTiltInput: number
  ): void {
    this.prevState = this.currentState;
    this.currentState = animState;

    // Trigger landing compression impulse when touching down from jump
    if (this.prevState === 'jump' && (animState === 'landing' || animState === 'run')) {
      this.landSquash = 1;
    }

    // Select base AnimationMixer clip & smooth crossfades
    if (animState === 'idle') {
      this.crossFadeTo('idle', 0.25);
      this.actions.idle.timeScale = 1;
    } else if (animState === 'jump') {
      this.crossFadeTo('jump', 0.1);
      this.actions.jump.timeScale = 1.05;
    } else {
      this.crossFadeTo('run', 0.14);
      // Scale run animation tempo smoothly with forward speed
      this.actions.run.timeScale = THREE.MathUtils.clamp(speedMps / 10.5, 0.85, 1.75);
    }

    // Advance AnimationMixer first
    this.mixer.update(dt);
    this.root.updateMatrixWorld(true);

    // Smooth procedural blend weights using exponential damping
    const duckTarget = animState === 'duck' ? 1 : 0;
    const slideTarget = animState === 'slide' ? 1 : 0;
    const dodgeTarget =
      animState === 'dodge_left'
        ? -1
        : animState === 'dodge_right'
          ? 1
          : THREE.MathUtils.clamp(lateralTiltInput, -0.7, 0.7);

    this.duckBlend = THREE.MathUtils.damp(this.duckBlend, duckTarget, 15, dt);
    this.slideBlend = THREE.MathUtils.damp(this.slideBlend, slideTarget, 14, dt);
    this.dodgeTilt = THREE.MathUtils.damp(this.dodgeTilt, dodgeTarget, 14, dt);
    this.landSquash = THREE.MathUtils.damp(this.landSquash, 0, 12, dt);

    const isFbx = this.assetMode === 'fbx';

    // Apply procedural bone animations in character-root space on top of mixer pose
    // 1. Duck pose (tucked crouch while running beneath overhead arches)
    if (this.duckBlend > 0.01) {
      const w = this.duckBlend;
      this.offsetCharacterSpacePos('Hips', 0, isFbx ? -0.25 : -0.34, 0, w);
      this.addCharacterSpaceRotation('Spine', isFbx ? 0.56 : 0.45, 0, 0, w);
      this.addCharacterSpaceRotation('Chest', isFbx ? 0.44 : 0.38, 0, 0, w);
      this.addCharacterSpaceRotation('Head', -0.58, 0, 0, w);
      this.addCharacterSpaceRotation('LeftUpLeg', isFbx ? -0.82 : -0.95, 0, 0, w);
      this.addCharacterSpaceRotation('RightUpLeg', isFbx ? -0.82 : -0.95, 0, 0, w);
      this.addCharacterSpaceRotation('LeftLeg', isFbx ? 1.25 : 1.45, 0, 0, w);
      this.addCharacterSpaceRotation('RightLeg', isFbx ? 1.25 : 1.45, 0, 0, w);
      this.addCharacterSpaceRotation('LeftArm', 0.22, 0, 0.2, w);
      this.addCharacterSpaceRotation('RightArm', 0.22, 0, -0.2, w);
    }

    // 2. Slide pose (low parkour slide beneath overhead arches)
    if (this.slideBlend > 0.01) {
      const w = this.slideBlend;
      this.offsetCharacterSpacePos('Hips', 0, isFbx ? -0.42 : -0.44, 0, w);
      this.addCharacterSpaceRotation('Hips', isFbx ? -0.62 : -0.48, 0.24, 0, w);
      this.addCharacterSpaceRotation('Spine', isFbx ? -0.44 : -0.34, -0.15, 0, w);
      this.addCharacterSpaceRotation('Chest', isFbx ? -0.18 : 0, 0, 0, w);
      this.addCharacterSpaceRotation('Head', 0.58, 0, 0, w);
      this.addCharacterSpaceRotation('LeftUpLeg', isFbx ? -1.05 : -1.25, 0, 0, w);
      this.addCharacterSpaceRotation('LeftLeg', 0.15, 0, 0, w);
      this.addCharacterSpaceRotation('RightUpLeg', 0.42, 0, 0, w);
      this.addCharacterSpaceRotation('RightLeg', isFbx ? 1.15 : 1.35, 0, 0, w);
      this.addCharacterSpaceRotation('LeftArm', -0.55, 0, 0.48, w);
      this.addCharacterSpaceRotation('RightArm', 0.45, 0, -0.45, w);
    }

    // 3. Dodge Left / Dodge Right banking & torso twist
    if (Math.abs(this.dodgeTilt) > 0.01) {
      const t = this.dodgeTilt; // negative = dodging left (-X world), positive = dodging right (+X world)
      this.addCharacterSpaceRotation('Hips', 0, -t * 0.2, t * 0.24, 1);
      this.addCharacterSpaceRotation('Spine', 0.08 * Math.abs(t), -t * 0.14, t * 0.18, 1);
      this.addCharacterSpaceRotation('Head', 0, t * 0.22, -t * 0.2, 1);
      this.addCharacterSpaceRotation('LeftArm', 0, 0, Math.max(0, -t) * 0.35 + 0.08, 1);
      this.addCharacterSpaceRotation('RightArm', 0, 0, -Math.max(0, t) * 0.35 - 0.08, 1);
    }

    // 4. Landing impact knee absorption
    if (this.landSquash > 0.01) {
      const w = this.landSquash;
      this.offsetCharacterSpacePos('Hips', 0, isFbx ? -0.12 : -0.18, 0, w);
      this.addCharacterSpaceRotation('Spine', 0.24, 0, 0, w);
      this.addCharacterSpaceRotation('LeftUpLeg', -0.45, 0, 0, w);
      this.addCharacterSpaceRotation('RightUpLeg', -0.45, 0, 0, w);
      this.addCharacterSpaceRotation('LeftLeg', 0.8, 0, 0, w);
      this.addCharacterSpaceRotation('RightLeg', 0.8, 0, 0, w);
    }
  }

  public dispose(): void {
    this.mixer.stopAllAction();
    this.loadedTextures.forEach((t) => t.dispose());
    this.loadedTextures.clear();
  }
}

export async function loadRunnerCharacter(
  initialSkinId: CharacterSkinId
): Promise<CharacterAnimationController> {
  const skinSpec = getSkinSpec(initialSkinId);
  const textureLoader = new THREE.TextureLoader();

  const initialTexture = await new Promise<THREE.Texture>((resolve) => {
    textureLoader.load(
      skinSpec.texturePath,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.magFilter = THREE.NearestFilter;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      () => {
        // Fallback 1x1 neutral canvas texture if PNG failed
        const canvas = document.createElement('canvas');
        canvas.width = 4;
        canvas.height = 4;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#d9b596';
          ctx.fillRect(0, 0, 4, 4);
        }
        const fallback = new THREE.CanvasTexture(canvas);
        fallback.colorSpace = THREE.SRGBColorSpace;
        resolve(fallback);
      }
    );
  });

  // Check if FBX model and animation files exist locally (avoid Vite HTML fallback)
  const [hasModel, hasIdle, hasRun, hasJump] = await Promise.all([
    assetExistsAsBinary(FBX_MODEL_URL),
    assetExistsAsBinary(FBX_ANIM_URLS.idle),
    assetExistsAsBinary(FBX_ANIM_URLS.run),
    assetExistsAsBinary(FBX_ANIM_URLS.jump),
  ]);

  if (hasModel && hasIdle && hasRun && hasJump) {
    try {
      const fbxLoader = new FBXLoader();
      fbxLoader.setResourcePath('/assets/kenney/Skins/');

      const [modelRoot, idleFbx, runFbx, jumpFbx] = await Promise.all([
        fbxLoader.loadAsync(FBX_MODEL_URL),
        fbxLoader.loadAsync(FBX_ANIM_URLS.idle),
        fbxLoader.loadAsync(FBX_ANIM_URLS.run),
        fbxLoader.loadAsync(FBX_ANIM_URLS.jump),
      ]);

      // Normalize FBX scale (Kenney FBX is typically authored in cm -> ~175 units tall)
      const box = new THREE.Box3().setFromObject(modelRoot);
      const size = new THREE.Vector3();
      box.getSize(size);
      if (size.y > 4) {
        modelRoot.scale.multiplyScalar(1.75 / size.y);
      }
      // Face -Z runner forward
      modelRoot.rotation.y = Math.PI;

      const skinMaterials: THREE.MeshStandardMaterial[] = [];
      modelRoot.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const mat = new THREE.MeshStandardMaterial({
            map: initialTexture,
            color: 0xffffff,
            roughness: 0.72,
            metalness: 0.05,
          });
          mesh.material = mat;
          skinMaterials.push(mat);
        }
      });

      const fallbackClips = buildProceduralKenneyClips();
      const clips = {
        idle: selectAnimationClip(idleFbx, 'idle', fallbackClips.idle),
        run: selectAnimationClip(runFbx, 'run', fallbackClips.run),
        jump: selectAnimationClip(jumpFbx, 'jump', fallbackClips.jump),
      };
      const inspection = inspectSkeletonAndTracks(modelRoot, clips);

      return new CharacterAnimationController({
        modelRoot,
        clips,
        assetMode: 'fbx',
        assetNote: `Loaded FBX model (${inspection.boneNames.length} bones, clips: ${clips.idle.name} / ${clips.run.name} / ${clips.jump.name}) via FBXLoader`,
        inspection,
        skinMaterials,
        initialSkinId,
        initialTexture,
      });
    } catch {
      // Fall through cleanly to articulated Kenney rig if FBX parse fails
    }
  }

  // Articulated Kenney-hierarchy rig using real Kenney PNG skin atlas
  const skinMaterial = new THREE.MeshStandardMaterial({
    map: initialTexture,
    color: 0xffffff,
    roughness: 0.76,
    metalness: 0.04,
  });
  const shoeMaterial = new THREE.MeshStandardMaterial({
    map: initialTexture,
    color: 0xffffff,
    roughness: 0.42,
    metalness: 0.12,
  });

  const modelRoot = buildArticulatedKenneyFallbackRig(skinMaterial, shoeMaterial);
  const clips = buildProceduralKenneyClips();
  const inspection = inspectSkeletonAndTracks(modelRoot, clips);

  return new CharacterAnimationController({
    modelRoot,
    clips,
    assetMode: 'fallback-rig',
    assetNote: `Articulated Kenney rig (${inspection.boneNames.length} bones) with ${skinSpec.label} skin`,
    inspection,
    skinMaterials: [skinMaterial, shoeMaterial],
    initialSkinId,
    initialTexture,
  });
}
