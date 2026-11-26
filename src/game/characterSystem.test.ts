import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import {
  CharacterAnimationController,
  inspectSkeletonAndTracks,
  selectAnimationClip,
} from './characterSystem';

function ensureDomStubs(): void {
  if (typeof (globalThis as Record<string, unknown>).document === 'undefined') {
    (globalThis as Record<string, unknown>).document = {
      createElementNS: () => ({}),
      createElement: () => ({}),
    };
  }
  if (typeof (globalThis as Record<string, unknown>).window === 'undefined') {
    (globalThis as Record<string, unknown>).window = {};
  }
}

function loadFbxFromDisk(filePath: string): THREE.Group {
  ensureDomStubs();
  const buf = fs.readFileSync(filePath);
  const arrayBuffer = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const loader = new FBXLoader();
  return loader.parse(arrayBuffer, '');
}

function createRealFbxController(): CharacterAnimationController {
  const modelRoot = loadFbxFromDisk('public/assets/kenney/Model/characterMedium.fbx');
  const idleFbx = loadFbxFromDisk('public/assets/kenney/Animations/idle.fbx');
  const runFbx = loadFbxFromDisk('public/assets/kenney/Animations/run.fbx');
  const jumpFbx = loadFbxFromDisk('public/assets/kenney/Animations/jump.fbx');

  const box = new THREE.Box3().setFromObject(modelRoot);
  const size = new THREE.Vector3();
  box.getSize(size);
  if (size.y > 4) {
    modelRoot.scale.multiplyScalar(1.75 / size.y);
  }
  modelRoot.rotation.y = Math.PI;

  const fallback = new THREE.AnimationClip('fallback', 1, []);
  const clips = {
    idle: selectAnimationClip(idleFbx, 'idle', fallback),
    run: selectAnimationClip(runFbx, 'run', fallback),
    jump: selectAnimationClip(jumpFbx, 'jump', fallback),
  };

  const inspection = inspectSkeletonAndTracks(modelRoot, clips);
  const dummyTex = new THREE.Texture();
  const mat = new THREE.MeshStandardMaterial({ map: dummyTex, color: 0xffffff });
  modelRoot.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      (obj as THREE.Mesh).material = mat;
    }
  });

  return new CharacterAnimationController({
    modelRoot,
    clips,
    assetMode: 'fbx',
    assetNote: 'test-fbx',
    inspection,
    skinMaterials: [mat],
    initialSkinId: 'survivorMaleB',
    initialTexture: dummyTex,
  });
}

test('real Kenney FBX character and animations load with 100% track-to-bone compatibility', () => {
  const modelRoot = loadFbxFromDisk('public/assets/kenney/Model/characterMedium.fbx');
  const idleFbx = loadFbxFromDisk('public/assets/kenney/Animations/idle.fbx');
  const runFbx = loadFbxFromDisk('public/assets/kenney/Animations/run.fbx');
  const jumpFbx = loadFbxFromDisk('public/assets/kenney/Animations/jump.fbx');

  const fallback = new THREE.AnimationClip('fallback', 1, []);
  const clips = {
    idle: selectAnimationClip(idleFbx, 'idle', fallback),
    run: selectAnimationClip(runFbx, 'run', fallback),
    jump: selectAnimationClip(jumpFbx, 'jump', fallback),
  };

  // Must select real clips rather than the 0.04s static 0.Targeting Pose
  assert.match(clips.idle.name, /idle/i);
  assert.match(clips.run.name, /run/i);
  assert.match(clips.jump.name, /jump/i);
  assert.ok(clips.idle.duration > 0.5, `idle duration ${clips.idle.duration}`);
  assert.ok(clips.run.duration > 0.4, `run duration ${clips.run.duration}`);
  assert.ok(clips.jump.duration > 0.3, `jump duration ${clips.jump.duration}`);

  const report = inspectSkeletonAndTracks(modelRoot, clips);
  assert.equal(report.hasSkinnedMesh, true);
  assert.ok(report.boneNames.length >= 40);
  for (const key of ['idle', 'run', 'jump'] as const) {
    assert.equal(
      report.matchedClipTracks[key].matched,
      report.matchedClipTracks[key].total,
      `${key} clip must match all bone tracks`
    );
  }
});

test('FBX idle, run, jump, duck, slide, and dodge animations stay grounded and articulate properly', () => {
  const ctrl = createRealFbxController();
  const root = ctrl.root;
  const worldPos = (name: string) => {
    const obj = root.getObjectByName(name);
    assert.ok(obj, `Expected bone ${name}`);
    const v = new THREE.Vector3();
    obj.getWorldPosition(v);
    return v;
  };

  // Idle pose
  ctrl.update(0.1, 'idle', 0, 0);
  const idleFootY = Math.min(worldPos('LeftToes_end').y, worldPos('RightToes_end').y);
  assert.ok(idleFootY >= -0.05 && idleFootY <= 0.12, `idle toes near ground: ${idleFootY}`);

  // Run pose advances legs across time (not frozen in T-pose)
  ctrl.update(0.2, 'run', 11, 0);
  const lFootA = worldPos('LeftFoot').y;
  ctrl.update(0.22, 'run', 11, 0);
  const lFootB = worldPos('LeftFoot').y;
  assert.ok(Math.abs(lFootA - lFootB) > 0.04, `run cycle should move feet (${lFootA} vs ${lFootB})`);

  const runHeadY = worldPos('Head_end').y;
  const runHipsY = worldPos('Hips').y;

  // Duck lowers head below overhead arch (~1.12m) while keeping hips lower than run and feet grounded
  for (let i = 0; i < 20; i++) {
    ctrl.update(0.03, 'duck', 10, 0);
  }
  const duckHeadY = worldPos('Head_end').y;
  const duckHipsY = worldPos('Hips').y;
  const duckMinFootY = Math.min(worldPos('LeftFoot').y, worldPos('RightFoot').y);
  const maxHandY = Math.max(worldPos('LeftHand').y, worldPos('RightHand').y);
  assert.ok(duckHipsY < runHipsY - 0.15, `duck hips (${duckHipsY}) should drop below run (${runHipsY})`);
  assert.ok(duckHeadY < runHeadY - 0.35, `duck head (${duckHeadY}) should drop significantly`);
  assert.ok(duckHeadY < 1.12, `duck head (${duckHeadY}) must clear overhead arch (1.12m)`);
  assert.ok(duckMinFootY >= -0.06 && duckMinFootY <= 0.18, `duck feet grounded: ${duckMinFootY}`);
  assert.ok(maxHandY < 0.85, `duck hands stay tucked below shoulder height: maxHandY=${maxHandY}`);

  // Slide lowers profile cleanly below arch
  for (let i = 0; i < 20; i++) {
    ctrl.update(0.03, 'slide', 14, 0);
  }
  const slideHeadY = worldPos('Head_end').y;
  const slideHipsY = worldPos('Hips').y;
  assert.ok(slideHipsY < runHipsY - 0.2, `slide hips (${slideHipsY}) should be low`);
  assert.ok(slideHeadY < 1.12, `slide head (${slideHeadY}) must clear overhead arch`);

  // Dodge left banks toward -X world, dodge right banks toward +X world
  for (let i = 0; i < 20; i++) {
    ctrl.update(0.03, 'dodge_left', 12, -1);
  }
  const leftDodgeHeadX = worldPos('Head_end').x;
  for (let i = 0; i < 20; i++) {
    ctrl.update(0.03, 'dodge_right', 12, 1);
  }
  const rightDodgeHeadX = worldPos('Head_end').x;
  assert.ok(leftDodgeHeadX < -0.05, `dodge_left should bank -X: ${leftDodgeHeadX}`);
  assert.ok(rightDodgeHeadX > 0.05, `dodge_right should bank +X: ${rightDodgeHeadX}`);

  // Jump plays jump clip cleanly
  ctrl.update(0.15, 'jump', 12, 0);
  assert.ok(worldPos('Head_end').y > 1.2, 'jump pose upright');

  ctrl.dispose();
});
