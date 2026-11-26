import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { soundEngine } from '../audio/soundEngine';
import {
  CharacterSkinId,
  GameScreen,
  MovementAction,
  MovementFrameState,
  RunnerAnimState,
  RunnerHudSnapshot,
} from '../types/aetheria';
import { poseTracker } from '../vision/poseTracker';
import { CharacterAnimationController, loadRunnerCharacter } from './characterSystem';
import {
  CrystalPickupSpec,
  GRAVITY,
  JUMP_VELOCITY,
  LANE_WIDTH,
  LaneIndex,
  ObstacleSpec,
  SEGMENT_LENGTH,
  SEGMENT_POOL_SIZE,
  checkObstacleHit,
  clampLane,
  computeRunSpeed,
  generateSegmentPattern,
  laneToX,
} from './runnerRules';

export interface GameOverSummary {
  score: number;
  distanceMeters: number;
  crystalsCollected: number;
  elapsedSec: number;
}

export interface RunnerWorldCallbacks {
  onHudUpdate: (snapshot: RunnerHudSnapshot) => void;
  onGameOver: (summary: GameOverSummary) => void;
}

interface PooledCrystalVisual {
  spec: CrystalPickupSpec;
  mesh: THREE.Group;
  shadow: THREE.Mesh;
}

interface PooledObstacleVisual {
  spec: ObstacleSpec;
  mesh: THREE.Group;
}

interface SegmentSlot {
  segmentIndex: number;
  group: THREE.Group;
  obstacles: PooledObstacleVisual[];
  crystals: PooledCrystalVisual[];
}

interface ParticleState {
  active: boolean;
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
  colorHex: number;
}

// Pre-allocated scratch math objects (zero GC in loop)
const _vec3 = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scaleVec = new THREE.Vector3();
const _color = new THREE.Color();
const _scratchEuler = new THREE.Euler();

function detectSoftwareWebGL(): boolean {
  const probeCanvas = document.createElement('canvas');
  const gl = probeCanvas.getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param) ?? '');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

function createRoadStoneTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#47525e';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle carved flagstone joints across 3 lanes
  const rows = 8;
  const cols = 6;
  const cellW = 512 / cols;
  const cellH = 512 / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const shade = 64 + ((r * 13 + c * 29) % 18);
      ctx.fillStyle = `rgb(${shade}, ${shade + 8}, ${shade + 16})`;
      const offset = r % 2 === 0 ? 0 : cellW * 0.5;
      ctx.fillRect((c * cellW + offset) % 512 + 2, r * cellH + 2, cellW - 4, cellH - 4);
    }
  }

  // Soft mossy stone grain
  ctx.fillStyle = 'rgba(20, 32, 42, 0.16)';
  for (let i = 0; i < 650; i++) {
    const x = (i * 197) % 512;
    const y = (i * 313) % 512;
    ctx.fillRect(x, y, 3, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function createGrassTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#2e5d4b';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 400; i++) {
    const x = (i * 73) % 256;
    const y = (i * 151) % 256;
    ctx.fillStyle = i % 2 === 0 ? '#3a725a' : '#264d3e';
    ctx.fillRect(x, y, 4, 8);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 4);
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(6, 12, 20, 0.72)');
  grad.addColorStop(0.55, 'rgba(6, 12, 20, 0.32)');
  grad.addColorStop(1, 'rgba(6, 12, 20, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class RunnerWorldController {
  private readonly canvas: HTMLCanvasElement;
  private readonly callbacks: RunnerWorldCallbacks;
  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly keyLight: THREE.DirectionalLight;

  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly segmentPool: SegmentSlot[] = [];
  private readonly particlePool: ParticleState[] = [];
  private readonly particleInstancedMesh: THREE.InstancedMesh;
  private readonly envTrunkInstanced: THREE.InstancedMesh;
  private readonly envTreeInstanced: THREE.InstancedMesh;
  private readonly envTreeTopInstanced: THREE.InstancedMesh;
  private readonly envRockInstanced: THREE.InstancedMesh;

  private characterController: CharacterAnimationController | null = null;
  private readonly playerAnchor = new THREE.Group();
  private readonly playerShadow: THREE.Mesh;

  // Shared geometries & materials
  private readonly roadMat: THREE.MeshStandardMaterial;
  private readonly curbMat: THREE.MeshStandardMaterial;
  private readonly laneLineMat: THREE.MeshStandardMaterial;
  private readonly grassMat: THREE.MeshStandardMaterial;
  private readonly cliffMat: THREE.MeshStandardMaterial;
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly obstacleStoneMat: THREE.MeshStandardMaterial;
  private readonly warningTrimMat: THREE.MeshStandardMaterial;
  private readonly crystalMat: THREE.MeshStandardMaterial;
  private readonly ringGoldMat: THREE.MeshStandardMaterial;
  private readonly shadowPlaneMat: THREE.MeshBasicMaterial;

  private readonly crystalGeo: THREE.OctahedronGeometry;
  private readonly crystalRingGeo: THREE.TorusGeometry;
  private readonly shadowCircleGeo: THREE.CircleGeometry;
  private readonly unitBoxGeo: THREE.BoxGeometry;
  private readonly unitConeGeo: THREE.ConeGeometry;

  // Simulation state
  private screenMode: GameScreen = 'title';
  private activeSkinId: CharacterSkinId;
  private bestScore = 0;

  private playerX = 0;
  private playerY = 0;
  private playerZ = 0;
  private verticalVel = 0;
  private targetLane: LaneIndex = 0;
  private isGrounded = true;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private duckTimer = 0;
  private dodgeAnimTimer = 0;
  private dodgeAnimDir: -1 | 0 | 1 = 0;
  private landingAnimTimer = 0;
  private footstepAccum = 0;

  private runSpeed = 9.8;
  private distanceMeters = 0;
  private score = 0;
  private crystalsCollected = 0;
  private multiplier = 1;
  private multiplierDecay = 0;
  private elapsedSec = 0;
  private hudEmitAccum = 0;
  private bannerText: string | null = null;
  private bannerTimer = 0;
  private activeMovement: MovementAction = 'neutral';

  private cameraTrauma = 0;
  private crashBeatTimer = -1; // >=0 while playing defeat beat before modal

  // Input state
  private readonly keysPressed = new Set<string>();
  private jumpPressedThisStep = false;
  private duckHeldInput = false;
  private prevWebcamAction: MovementAction = 'neutral';

  private frameId = 0;
  private isDisposed = false;
  private lastTickTime = performance.now();
  private nextSegmentIndexToSpawn = 0;

  // Camera smooth state
  private camPos = new THREE.Vector3(2.8, 2.35, 4.6);
  private camLook = new THREE.Vector3(0, 1.15, -3.5);

  constructor(
    canvas: HTMLCanvasElement,
    callbacks: RunnerWorldCallbacks,
    initialSkinId: CharacterSkinId,
    initialBestScore = 0
  ) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.activeSkinId = initialSkinId;
    this.bestScore = initialBestScore;
    this.isSoftwareGl = detectSoftwareWebGL();

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.resize();

    this.scene = new THREE.Scene();
    const horizonColor = new THREE.Color(0x88b3c4);
    this.scene.background = horizonColor;
    this.scene.fog = new THREE.FogExp2(0x88b3c4, 0.0115);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.disposables.push(envTex);
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(
      54,
      Math.max(1, canvas.clientWidth) / Math.max(1, canvas.clientHeight),
      0.15,
      260
    );
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    // Warm/Cool atmospheric lighting rig
    const hemiLight = new THREE.HemisphereLight(0xb2e1f7, 0x3b4e41, 1.05);
    this.scene.add(hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffe7c2, 2.5);
    this.keyLight.position.set(16, 28, 12);
    if (!this.isSoftwareGl) {
      this.keyLight.castShadow = true;
      this.keyLight.shadow.mapSize.set(1024, 1024);
      this.keyLight.shadow.camera.near = 2;
      this.keyLight.shadow.camera.far = 90;
      const d = 22;
      this.keyLight.shadow.camera.left = -d;
      this.keyLight.shadow.camera.right = d;
      this.keyLight.shadow.camera.top = d;
      this.keyLight.shadow.camera.bottom = -d;
      this.keyLight.shadow.bias = -0.0005;
      this.keyLight.shadow.normalBias = 0.02;
    }
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    const rimLight = new THREE.DirectionalLight(0x5eead4, 0.75);
    rimLight.position.set(-14, 10, -24);
    this.scene.add(rimLight);

    // Sky dome + distant fantasy archipelago peaks
    this.buildSkyAndDistantHorizon();

    // Shared PBR textures & materials
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const roadTex = createRoadStoneTexture(maxAniso);
    const grassTex = createGrassTexture(maxAniso);
    const shadowTex = createContactShadowTexture();
    this.disposables.push(roadTex, grassTex, shadowTex);

    this.roadMat = new THREE.MeshStandardMaterial({
      map: roadTex,
      color: 0xffffff,
      roughness: 0.84,
      metalness: 0.06,
    });
    this.curbMat = new THREE.MeshStandardMaterial({
      color: 0x8e9aa6,
      roughness: 0.72,
      metalness: 0.14,
    });
    this.laneLineMat = new THREE.MeshStandardMaterial({
      color: 0xf4d38a,
      emissive: 0x423010,
      emissiveIntensity: 0.35,
      roughness: 0.45,
      metalness: 0.25,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.grassMat = new THREE.MeshStandardMaterial({
      map: grassTex,
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.02,
    });
    this.cliffMat = new THREE.MeshStandardMaterial({
      color: 0x4a5763,
      roughness: 0.9,
      metalness: 0.05,
    });
    this.woodMat = new THREE.MeshStandardMaterial({
      color: 0x7c5333,
      roughness: 0.78,
      metalness: 0.06,
    });
    this.obstacleStoneMat = new THREE.MeshStandardMaterial({
      color: 0x62707d,
      roughness: 0.76,
      metalness: 0.14,
    });
    this.warningTrimMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xb45309,
      emissiveIntensity: 0.45,
      roughness: 0.35,
      metalness: 0.4,
    });
    this.crystalMat = new THREE.MeshPhysicalMaterial({
      color: 0x2dd4bf,
      emissive: 0x0d9488,
      emissiveIntensity: 0.55,
      roughness: 0.12,
      metalness: 0.15,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.92,
    });
    this.ringGoldMat = new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xd97706,
      emissiveIntensity: 0.35,
      roughness: 0.25,
      metalness: 0.85,
    });
    this.shadowPlaneMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    });

    this.crystalGeo = new THREE.OctahedronGeometry(0.38, 0);
    this.crystalRingGeo = new THREE.TorusGeometry(0.52, 0.032, 8, 24);
    this.shadowCircleGeo = new THREE.CircleGeometry(0.52, 20);
    this.unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    this.unitConeGeo = new THREE.ConeGeometry(1, 1, 4);

    this.disposables.push(
      this.roadMat,
      this.curbMat,
      this.laneLineMat,
      this.grassMat,
      this.cliffMat,
      this.woodMat,
      this.obstacleStoneMat,
      this.warningTrimMat,
      this.crystalMat,
      this.ringGoldMat,
      this.shadowPlaneMat,
      this.crystalGeo,
      this.crystalRingGeo,
      this.shadowCircleGeo,
      this.unitBoxGeo,
      this.unitConeGeo
    );

    // Composite 3-part instanced roadside pine trees (bark trunk + lower canopy + upper crown)
    const treeCount = SEGMENT_POOL_SIZE * 8;
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.32, 1.35, 7);
    trunkGeo.translate(0, 0.675, 0);
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x6b4730,
      roughness: 0.92,
      metalness: 0.02,
    });
    this.envTrunkInstanced = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    this.envTrunkInstanced.castShadow = !this.isSoftwareGl;
    this.envTrunkInstanced.receiveShadow = !this.isSoftwareGl;
    this.envTrunkInstanced.frustumCulled = false;
    this.scene.add(this.envTrunkInstanced);

    const treeLowerGeo = new THREE.ConeGeometry(1.32, 2.4, 7);
    treeLowerGeo.translate(0, 2.1, 0);
    const treeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.04,
    });
    this.envTreeInstanced = new THREE.InstancedMesh(treeLowerGeo, treeMat, treeCount);
    this.envTreeInstanced.castShadow = !this.isSoftwareGl;
    this.envTreeInstanced.receiveShadow = !this.isSoftwareGl;
    this.envTreeInstanced.frustumCulled = false;
    this.scene.add(this.envTreeInstanced);

    const treeTopGeo = new THREE.ConeGeometry(0.92, 2.1, 7);
    treeTopGeo.translate(0, 3.45, 0);
    this.envTreeTopInstanced = new THREE.InstancedMesh(treeTopGeo, treeMat, treeCount);
    this.envTreeTopInstanced.castShadow = !this.isSoftwareGl;
    this.envTreeTopInstanced.receiveShadow = !this.isSoftwareGl;
    this.envTreeTopInstanced.frustumCulled = false;
    this.scene.add(this.envTreeTopInstanced);

    const rockGeo = new THREE.DodecahedronGeometry(0.85, 0);
    rockGeo.translate(0, 0.55, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.08,
    });
    this.envRockInstanced = new THREE.InstancedMesh(rockGeo, rockMat, SEGMENT_POOL_SIZE * 6);
    this.envRockInstanced.castShadow = !this.isSoftwareGl;
    this.envRockInstanced.receiveShadow = !this.isSoftwareGl;
    this.envRockInstanced.frustumCulled = false;
    this.scene.add(this.envRockInstanced);

    this.disposables.push(
      trunkGeo,
      trunkMat,
      treeLowerGeo,
      treeTopGeo,
      treeMat,
      rockGeo,
      rockMat
    );

    // Pooled zero-GC particle ring buffer
    const particleGeo = new THREE.OctahedronGeometry(0.11, 0);
    const particleMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleInstancedMesh = new THREE.InstancedMesh(particleGeo, particleMat, 96);
    this.particleInstancedMesh.frustumCulled = false;
    for (let i = 0; i < 96; i++) {
      this.particlePool.push({
        active: false,
        age: 0,
        life: 0.5,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        scale: 0,
        colorHex: 0x2dd4bf,
      });
      _mat4.makeScale(0, 0, 0);
      this.particleInstancedMesh.setMatrixAt(i, _mat4);
      this.particleInstancedMesh.setColorAt(i, _color.setHex(0x2dd4bf));
    }
    this.scene.add(this.particleInstancedMesh);
    this.disposables.push(particleGeo, particleMat);

    // Player root & contact shadow disc
    this.playerShadow = new THREE.Mesh(this.shadowCircleGeo, this.shadowPlaneMat);
    this.playerShadow.rotation.x = -Math.PI / 2;
    this.playerShadow.position.y = 0.02;
    this.scene.add(this.playerShadow);
    this.scene.add(this.playerAnchor);

    // Initialize reusable segment pool
    for (let i = 0; i < SEGMENT_POOL_SIZE; i++) {
      const slot: SegmentSlot = {
        segmentIndex: -1,
        group: new THREE.Group(),
        obstacles: [],
        crystals: [],
      };
      this.scene.add(slot.group);
      this.segmentPool.push(slot);
    }

    this.resetRun();

    // Load character rig + FBXLoader/AnimationMixer
    void loadRunnerCharacter(this.activeSkinId).then((ctrl) => {
      if (this.isDisposed) {
        ctrl.dispose();
        return;
      }
      this.characterController = ctrl;
      this.playerAnchor.add(ctrl.root);
      this.emitHud();
    });

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindInputEvents();
    this.startLoop();
  }

  private buildSkyAndDistantHorizon(): void {
    // Gradient sky dome
    const skyGeo = new THREE.SphereGeometry(210, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x1b3759) },
        midColor: { value: new THREE.Color(0x5f94ad) },
        bottomColor: { value: new THREE.Color(0xdcc9a7) },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 bottomColor;
        varying vec3 vWorldPos;
        void main() {
          float h = normalize(vWorldPos).y;
          vec3 col = mix(bottomColor, midColor, smoothstep(-0.08, 0.22, h));
          col = mix(col, topColor, smoothstep(0.22, 0.78, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    skyDome.name = 'SkyDome';
    this.scene.add(skyDome);
    this.disposables.push(skyGeo, skyMat);

    // Distant floating sky islands & alpine silhouettes flanking horizon
    const mountainGeo = new THREE.ConeGeometry(16, 28, 6);
    const mountainMat = new THREE.MeshStandardMaterial({
      color: 0x3b5369,
      roughness: 0.95,
      metalness: 0.02,
    });
    const islandCapGeo = new THREE.CylinderGeometry(8, 2.5, 9, 7);
    const islandMat = new THREE.MeshStandardMaterial({
      color: 0x456b5d,
      roughness: 0.88,
      metalness: 0.05,
    });
    this.disposables.push(mountainGeo, mountainMat, islandCapGeo, islandMat);

    for (let i = 0; i < 14; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const m = new THREE.Mesh(mountainGeo, mountainMat);
      m.position.set(
        side * (42 + (i * 11) % 38),
        -12 + (i % 3) * 3,
        -15 - i * 14
      );
      m.scale.set(1 + (i % 3) * 0.35, 0.85 + (i % 4) * 0.3, 1 + (i % 2) * 0.4);
      m.rotation.y = i * 0.7;
      this.scene.add(m);

      if (i % 2 === 0) {
        const isl = new THREE.Mesh(islandCapGeo, islandMat);
        isl.position.set(-side * (28 + (i * 7) % 24), 7 + (i % 3) * 5, -24 - i * 15);
        this.scene.add(isl);
      }
    }
  }

  private clearSlot(slot: SegmentSlot): void {
    while (slot.group.children.length > 0) {
      slot.group.remove(slot.group.children[0]);
    }
    slot.obstacles.length = 0;
    slot.crystals.length = 0;
  }

  private makeScaledBox(
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    castShadow = false,
    receiveShadow = false
  ): THREE.Mesh {
    const m = new THREE.Mesh(this.unitBoxGeo, mat);
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    m.castShadow = castShadow && !this.isSoftwareGl;
    m.receiveShadow = receiveShadow && !this.isSoftwareGl;
    return m;
  }

  private createObstacleMesh(obs: ObstacleSpec): THREE.Group {
    const group = new THREE.Group();
    const x = laneToX(obs.lane);
    group.position.set(x, 0, obs.z);

    if (obs.kind === 'low_barrier') {
      group.add(
        this.makeScaledBox(0.24, 1.05, 0.32, this.obstacleStoneMat, -0.92, 0.525, 0, true, true),
        this.makeScaledBox(0.24, 1.05, 0.32, this.obstacleStoneMat, 0.92, 0.525, 0, true, true),
        this.makeScaledBox(2.1, 0.34, 0.24, this.woodMat, 0, 0.78, 0, true, true),
        this.makeScaledBox(1.9, 0.12, 0.28, this.warningTrimMat, 0, 0.86, 0, true, true)
      );
    } else if (obs.kind === 'overhead_arch') {
      group.add(
        this.makeScaledBox(0.26, 3.05, 0.44, this.obstacleStoneMat, -1.08, 1.525, 0, true, true),
        this.makeScaledBox(0.26, 3.05, 0.44, this.obstacleStoneMat, 1.08, 1.525, 0, true, true),
        this.makeScaledBox(2.46, 1.55, 0.68, this.obstacleStoneMat, 0, 2.02, 0, true, true),
        this.makeScaledBox(2.3, 0.16, 0.72, this.warningTrimMat, 0, 1.24, 0, true, true),
        this.makeScaledBox(1.2, 0.35, 0.42, this.woodMat, 0, 2.9, 0, true, true)
      );
    } else if (obs.kind === 'tall_pillar') {
      const cap = new THREE.Mesh(this.unitConeGeo, this.curbMat);
      cap.scale.set(0.95, 0.65, 0.95);
      cap.position.set(0, 3.52, 0);
      cap.rotation.y = Math.PI * 0.25;
      cap.castShadow = !this.isSoftwareGl;
      cap.receiveShadow = !this.isSoftwareGl;
      group.add(
        this.makeScaledBox(1.65, 0.45, 1.1, this.curbMat, 0, 0.225, 0, true, true),
        this.makeScaledBox(1.25, 2.75, 0.86, this.obstacleStoneMat, 0, 1.82, 0, true, true),
        this.makeScaledBox(1.32, 0.24, 0.92, this.warningTrimMat, 0, 1.45, 0, true, true),
        cap
      );
    } else if (obs.kind === 'bridge_gap') {
      group.add(
        this.makeScaledBox(2.2, 0.14, 0.26, this.warningTrimMat, 0, 0.04, obs.depth * 0.5),
        this.makeScaledBox(2.2, 0.14, 0.26, this.warningTrimMat, 0, 0.04, -obs.depth * 0.5)
      );
    }

    return group;
  }

  private createCrystalVisual(spec: CrystalPickupSpec): PooledCrystalVisual {
    const group = new THREE.Group();
    const x = laneToX(spec.lane);
    group.position.set(x, spec.y, spec.z);

    const shard = new THREE.Mesh(this.crystalGeo, this.crystalMat);
    shard.scale.set(0.75, 1.25, 0.75);
    const ring = new THREE.Mesh(this.crystalRingGeo, this.ringGoldMat);
    ring.rotation.x = Math.PI * 0.35;
    group.add(shard, ring);

    const shadow = new THREE.Mesh(this.shadowCircleGeo, this.shadowPlaneMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(x, 0.022, spec.z);
    shadow.scale.setScalar(0.55);

    return { spec, mesh: group, shadow };
  }

  private populateSegment(slot: SegmentSlot, segmentIndex: number): void {
    this.clearSlot(slot);
    slot.segmentIndex = segmentIndex;

    const pattern = generateSegmentPattern(segmentIndex);
    const segCenterZ = (pattern.startZ + pattern.endZ) * 0.5;
    const roadWidth = LANE_WIDTH * 3 + 0.6;

    // Check if this segment has a bridge_gap so we leave an actual cutout in that lane
    const gapObs = pattern.obstacles.find((o) => o.kind === 'bridge_gap');

    if (!gapObs) {
      slot.group.add(
        this.makeScaledBox(
          roadWidth,
          0.6,
          SEGMENT_LENGTH,
          pattern.hasBridge ? this.woodMat : this.roadMat,
          0,
          -0.3,
          segCenterZ,
          false,
          true
        )
      );
    } else {
      const lanes: LaneIndex[] = [-1, 0, 1];
      for (const l of lanes) {
        const lx = laneToX(l);
        if (l !== gapObs.lane) {
          slot.group.add(
            this.makeScaledBox(LANE_WIDTH, 0.6, SEGMENT_LENGTH, this.woodMat, lx, -0.3, segCenterZ, false, true)
          );
        } else {
          const gapStart = gapObs.z + gapObs.depth * 0.5;
          const gapEnd = gapObs.z - gapObs.depth * 0.5;
          const nearLen = Math.max(0.5, pattern.startZ - gapStart);
          const farLen = Math.max(0.5, gapEnd - pattern.endZ);

          slot.group.add(
            this.makeScaledBox(LANE_WIDTH, 0.6, nearLen, this.woodMat, lx, -0.3, pattern.startZ - nearLen * 0.5, false, true),
            this.makeScaledBox(LANE_WIDTH, 0.6, farLen, this.woodMat, lx, -0.3, pattern.endZ + farLen * 0.5, false, true)
          );
        }
      }
    }

    // Two gold/stone lane divider strips (offset Y = 0.02 to prevent Z-fighting)
    for (const dividerX of [-LANE_WIDTH * 0.5, LANE_WIDTH * 0.5]) {
      slot.group.add(
        this.makeScaledBox(0.11, 0.03, SEGMENT_LENGTH, this.laneLineMat, dividerX, 0.02, segCenterZ)
      );
    }

    // Raised stone curbs
    for (const side of [-1, 1]) {
      slot.group.add(
        this.makeScaledBox(0.55, 0.36, SEGMENT_LENGTH, this.curbMat, side * (roadWidth * 0.5 + 0.25), 0.12, segCenterZ, true, true)
      );
    }

    // Non-bridge segments get lush grassy sky-island cliff banks flanking both sides
    if (!pattern.hasBridge) {
      for (const side of [-1, 1]) {
        slot.group.add(
          this.makeScaledBox(10.5, 1.2, SEGMENT_LENGTH, this.grassMat, side * (roadWidth * 0.5 + 5.75), -0.45, segCenterZ, false, true),
          this.makeScaledBox(9.2, 5.5, SEGMENT_LENGTH * 0.96, this.cliffMat, side * (roadWidth * 0.5 + 5.75), -3.7, segCenterZ)
        );
      }
    } else {
      // Bridge side rails & lantern posts
      for (const side of [-1, 1]) {
        slot.group.add(
          this.makeScaledBox(0.14, 0.16, SEGMENT_LENGTH, this.woodMat, side * (roadWidth * 0.5 + 0.25), 1.05, segCenterZ)
        );
        for (let p = 0; p < 4; p++) {
          slot.group.add(
            this.makeScaledBox(0.24, 1.2, 0.24, this.curbMat, side * (roadWidth * 0.5 + 0.25), 0.55, pattern.startZ - 3 - p * 6.5)
          );
        }
      }
    }

    // Decorative gateway arch at every 3rd segment for crisp forward speed cues
    if (segmentIndex > 0 && segmentIndex % 3 === 0) {
      slot.group.add(
        this.makeScaledBox(0.7, 5.6, 0.9, this.curbMat, -(roadWidth * 0.5 + 0.55), 2.8, pattern.startZ - 2.5),
        this.makeScaledBox(0.7, 5.6, 0.9, this.curbMat, roadWidth * 0.5 + 0.55, 2.8, pattern.startZ - 2.5),
        this.makeScaledBox(roadWidth + 2.5, 0.75, 1.05, this.obstacleStoneMat, 0, 5.85, pattern.startZ - 2.5)
      );
    }

    // Spawn obstacles
    for (const obs of pattern.obstacles) {
      const mesh = this.createObstacleMesh(obs);
      slot.group.add(mesh);
      slot.obstacles.push({ spec: obs, mesh });
    }

    // Spawn collectibles
    for (const cry of pattern.crystals) {
      const visual = this.createCrystalVisual(cry);
      slot.group.add(visual.mesh, visual.shadow);
      slot.crystals.push(visual);
    }

    this.refreshInstancedRoadsideProps();
  }

  private refreshInstancedRoadsideProps(): void {
    let treeIdx = 0;
    let rockIdx = 0;
    const roadHalf = LANE_WIDTH * 1.5 + 0.6;

    for (const slot of this.segmentPool) {
      if (slot.segmentIndex < 0) continue;
      const pattern = generateSegmentPattern(slot.segmentIndex);

      // Place 8 composite 3-part pine trees & 6 rocks along grass flanks on non-bridge segments
      for (let t = 0; t < 8; t++) {
        if (treeIdx >= this.envTreeInstanced.count) break;
        if (pattern.hasBridge) {
          _mat4.makeScale(0, 0, 0);
          this.envTrunkInstanced.setMatrixAt(treeIdx, _mat4);
          this.envTreeInstanced.setMatrixAt(treeIdx, _mat4);
          this.envTreeTopInstanced.setMatrixAt(treeIdx, _mat4);
          treeIdx++;
          continue;
        }
        const side = t % 2 === 0 ? -1 : 1;
        const z = pattern.startZ - 2.4 - t * 3.1;
        const x = side * (roadHalf + 2.4 + ((slot.segmentIndex * 7 + t * 5) % 5) * 1.15);
        const s = 0.85 + ((t + slot.segmentIndex) % 4) * 0.14;
        _quat.setFromEuler(_eulerSet(0, t * 0.9, 0));
        _scaleVec.set(s, s * (0.95 + (t % 3) * 0.12), s);
        _vec3.set(x, 0.1, z);
        _mat4.compose(_vec3, _quat, _scaleVec);
        this.envTrunkInstanced.setMatrixAt(treeIdx, _mat4);
        this.envTreeInstanced.setMatrixAt(treeIdx, _mat4);
        this.envTreeTopInstanced.setMatrixAt(treeIdx, _mat4);
        this.envTreeInstanced.setColorAt(
          treeIdx,
          _color.setHex(t % 2 === 0 ? 0x2a6651 : 0x35785d)
        );
        this.envTreeTopInstanced.setColorAt(
          treeIdx,
          _color.setHex(t % 2 === 0 ? 0x398065 : 0x459272)
        );
        treeIdx++;
      }

      for (let r = 0; r < 6; r++) {
        if (rockIdx >= this.envRockInstanced.count) break;
        if (pattern.hasBridge) {
          _mat4.makeScale(0, 0, 0);
          this.envRockInstanced.setMatrixAt(rockIdx++, _mat4);
          continue;
        }
        const side = r % 2 === 0 ? 1 : -1;
        const z = pattern.startZ - 3.5 - r * 4.1;
        const x = side * (roadHalf + 1.55 + ((r * 3 + slot.segmentIndex) % 3) * 1.3);
        const s = 0.6 + ((r + slot.segmentIndex) % 3) * 0.25;
        _quat.setFromEuler(_eulerSet(r * 0.4, r * 1.1, 0));
        _scaleVec.set(s * 1.15, s * 0.85, s);
        _vec3.set(x, -0.05, z);
        _mat4.compose(_vec3, _quat, _scaleVec);
        this.envRockInstanced.setMatrixAt(rockIdx, _mat4);
        this.envRockInstanced.setColorAt(
          rockIdx,
          _color.setHex(r % 2 === 0 ? 0x6c7a86 : 0x586571)
        );
        rockIdx++;
      }
    }

    this.envTrunkInstanced.instanceMatrix.needsUpdate = true;
    this.envTreeInstanced.instanceMatrix.needsUpdate = true;
    if (this.envTreeInstanced.instanceColor) {
      this.envTreeInstanced.instanceColor.needsUpdate = true;
    }
    this.envTreeTopInstanced.instanceMatrix.needsUpdate = true;
    if (this.envTreeTopInstanced.instanceColor) {
      this.envTreeTopInstanced.instanceColor.needsUpdate = true;
    }
    this.envRockInstanced.instanceMatrix.needsUpdate = true;
    if (this.envRockInstanced.instanceColor) {
      this.envRockInstanced.instanceColor.needsUpdate = true;
    }
  }

  private spawnParticles(x: number, y: number, z: number, count: number, colorHex: number): void {
    let spawned = 0;
    for (let i = 0; i < this.particlePool.length && spawned < count; i++) {
      const p = this.particlePool[i];
      if (!p.active) {
        p.active = true;
        p.age = 0;
        p.life = 0.35 + Math.random() * 0.3;
        p.x = x + (Math.random() - 0.5) * 0.4;
        p.y = y + Math.random() * 0.35;
        p.z = z + (Math.random() - 0.5) * 0.4;
        p.vx = (Math.random() - 0.5) * 4.5;
        p.vy = 1.6 + Math.random() * 3.8;
        p.vz = (Math.random() - 0.5) * 3.5;
        p.scale = 0.7 + Math.random() * 0.9;
        p.colorHex = colorHex;
        spawned++;
      }
    }
  }

  private updateParticles(dt: number): void {
    let dirty = false;
    for (let i = 0; i < this.particlePool.length; i++) {
      const p = this.particlePool[i];
      if (!p.active) continue;
      dirty = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        _mat4.makeScale(0, 0, 0);
        this.particleInstancedMesh.setMatrixAt(i, _mat4);
        continue;
      }
      p.vy -= 9.8 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const s = p.scale * (1 - p.age / p.life);
      _quat.setFromEuler(_eulerSet(p.age * 5, p.age * 3, 0));
      _vec3.set(p.x, p.y, p.z);
      _scaleVec.set(s, s, s);
      _mat4.compose(_vec3, _quat, _scaleVec);
      this.particleInstancedMesh.setMatrixAt(i, _mat4);
      this.particleInstancedMesh.setColorAt(i, _color.setHex(p.colorHex));
    }
    if (dirty) {
      this.particleInstancedMesh.instanceMatrix.needsUpdate = true;
      if (this.particleInstancedMesh.instanceColor) {
        this.particleInstancedMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  public setScreenMode(screen: GameScreen): void {
    this.screenMode = screen;
    if (screen !== 'playing') {
      this.keysPressed.clear();
      this.duckHeldInput = false;
    }
  }

  public setSkin(skinId: CharacterSkinId): void {
    this.activeSkinId = skinId;
    this.characterController?.setSkin(skinId);
  }

  public setBestScore(bestScore: number): void {
    this.bestScore = Math.max(this.bestScore, bestScore);
  }

  public resetRun(): void {
    this.playerX = 0;
    this.playerY = 0;
    this.playerZ = -2;
    this.verticalVel = 0;
    this.targetLane = 0;
    this.isGrounded = true;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.duckTimer = 0;
    this.dodgeAnimTimer = 0;
    this.dodgeAnimDir = 0;
    this.landingAnimTimer = 0;
    this.footstepAccum = 0;

    this.runSpeed = computeRunSpeed(0);
    this.distanceMeters = 0;
    this.score = 0;
    this.crystalsCollected = 0;
    this.multiplier = 1;
    this.multiplierDecay = 0;
    this.elapsedSec = 0;
    this.crashBeatTimer = -1;
    this.cameraTrauma = 0;
    this.bannerText = null;
    this.bannerTimer = 0;
    this.keysPressed.clear();
    this.jumpPressedThisStep = false;
    this.duckHeldInput = false;

    this.playerAnchor.position.set(this.playerX, this.playerY, this.playerZ);
    this.playerShadow.position.set(this.playerX, 0.02, this.playerZ);

    // Populate initial segments 0..SEGMENT_POOL_SIZE-1
    this.nextSegmentIndexToSpawn = SEGMENT_POOL_SIZE;
    for (let i = 0; i < this.segmentPool.length; i++) {
      this.populateSegment(this.segmentPool[i], i);
    }

    this.emitHud();
  }

  private triggerJump(): void {
    this.jumpBufferTimer = 0.13;
  }

  private triggerLaneShift(delta: -1 | 1): void {
    const next = clampLane(this.targetLane + delta);
    if (next === this.targetLane) return;
    this.targetLane = next;
    this.dodgeAnimDir = delta;
    this.dodgeAnimTimer = 0.28;
    soundEngine.playDodge();
  }

  private triggerDuckSlide(): void {
    if (this.duckTimer <= 0.05) {
      soundEngine.playSlide();
    }
    this.duckTimer = Math.max(this.duckTimer, 0.55);
    // Fast-fall if jumping while ducking
    if (!this.isGrounded && this.verticalVel > -6) {
      this.verticalVel = -10.5;
    }
  }

  private bindInputEvents(): void {
    const onKeyDown = (e: KeyboardEvent) => {
      if (this.screenMode !== 'playing' || this.crashBeatTimer >= 0) return;

      const wasDown = this.keysPressed.has(e.code);
      this.keysPressed.add(e.code);

      if (e.code === 'Space' || e.code === 'KeyW' || e.code === 'ArrowUp') {
        e.preventDefault();
        if (!wasDown) {
          this.jumpPressedThisStep = true;
          this.triggerJump();
        }
      } else if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
        e.preventDefault();
        if (!wasDown) {
          this.triggerLaneShift(-1);
        }
      } else if (e.code === 'KeyD' || e.code === 'ArrowRight') {
        e.preventDefault();
        if (!wasDown) {
          this.triggerLaneShift(1);
        }
      } else if (e.code === 'KeyC' || e.code === 'KeyS' || e.code === 'ArrowDown') {
        e.preventDefault();
        this.duckHeldInput = true;
        if (!wasDown) {
          this.triggerDuckSlide();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      this.keysPressed.delete(e.code);
      if (e.code === 'KeyC' || e.code === 'KeyS' || e.code === 'ArrowDown') {
        const stillHoldingDuck =
          this.keysPressed.has('KeyC') ||
          this.keysPressed.has('KeyS') ||
          this.keysPressed.has('ArrowDown');
        this.duckHeldInput = stillHoldingDuck;
      }
      // Variable jump cut when releasing jump early while ascending
      if (
        (e.code === 'Space' || e.code === 'KeyW' || e.code === 'ArrowUp') &&
        this.verticalVel > 2.5
      ) {
        this.verticalVel *= 0.55;
      }
    };

    const onBlur = () => {
      this.keysPressed.clear();
      this.duckHeldInput = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onBlur);

    this.disposables.push({
      dispose: () => {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
        document.removeEventListener('visibilitychange', onBlur);
      },
    });
  }

  private pollWebcamInput(): void {
    if (!poseTracker.isCameraActive()) {
      this.activeMovement = this.jumpPressedThisStep
        ? 'raise_both_arms'
        : this.duckHeldInput || this.duckTimer > 0.05
          ? 'squat'
          : this.dodgeAnimTimer > 0.05
            ? this.dodgeAnimDir < 0
              ? 'move_left'
              : 'move_right'
            : 'march';
      return;
    }

    const mv: MovementFrameState = poseTracker.getLatestMovement();
    this.activeMovement = mv.primaryAction;

    if (mv.justRaisedBothArms && this.prevWebcamAction !== 'raise_both_arms') {
      this.triggerJump();
    }
    if (mv.justDodgedLeft) {
      this.triggerLaneShift(-1);
    }
    if (mv.justDodgedRight) {
      this.triggerLaneShift(1);
    }
    if (mv.squatting) {
      this.triggerDuckSlide();
    }
    this.prevWebcamAction = mv.primaryAction;
  }

  private stepSimulation(dt: number): void {
    const timeScale = this.screenMode === 'playing' ? 1 : 0;

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) {
        this.bannerText = null;
      }
    }

    // Handle defeat beat before showing Game Over modal
    if (this.crashBeatTimer >= 0) {
      this.crashBeatTimer -= dt;
      this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 1.4);
      this.updateParticles(dt);
      this.characterController?.update(dt, 'landing', 0, 0);
      if (this.crashBeatTimer < 0) {
        const finalScore = Math.round(this.score);
        this.callbacks.onGameOver({
          score: finalScore,
          distanceMeters: Math.round(this.distanceMeters),
          crystalsCollected: this.crystalsCollected,
          elapsedSec: this.elapsedSec,
        });
      }
      return;
    }

    if (this.screenMode === 'title') {
      // Gentle showcase idle animation on Segment 0
      const t = performance.now() * 0.001;
      this.characterController?.update(dt, 'idle', 0, 0);
      this.animateCrystals(t);
      this.updateCameraTitle(dt, t);
      return;
    }

    if (timeScale === 0) {
      return;
    }

    this.pollWebcamInput();
    this.jumpPressedThisStep = false;

    // Advance elapsed run & progressive speed ramp
    this.elapsedSec += dt;
    this.runSpeed = computeRunSpeed(this.distanceMeters);
    const forwardDelta = this.runSpeed * dt;
    this.playerZ -= forwardDelta;
    this.distanceMeters += forwardDelta;

    // Combo multiplier decay
    if (this.multiplier > 1) {
      this.multiplierDecay -= dt;
      if (this.multiplierDecay <= 0) {
        this.multiplier = 1;
      }
    }
    this.score += forwardDelta * 10 * this.multiplier;

    // Smooth lateral lane tracking
    const targetX = laneToX(this.targetLane);
    const prevX = this.playerX;
    this.playerX = THREE.MathUtils.damp(this.playerX, targetX, 16, dt);
    const lateralVel = (this.playerX - prevX) / Math.max(0.001, dt);

    // Timers
    if (this.coyoteTimer > 0) this.coyoteTimer -= dt;
    if (this.jumpBufferTimer > 0) this.jumpBufferTimer -= dt;
    if (this.dodgeAnimTimer > 0) this.dodgeAnimTimer -= dt;
    if (this.landingAnimTimer > 0) this.landingAnimTimer -= dt;
    if (this.duckHeldInput) {
      this.duckTimer = Math.max(this.duckTimer, 0.14);
    } else if (this.duckTimer > 0) {
      this.duckTimer -= dt;
    }

    // Consume buffered jump if grounded or within coyote window
    if (this.jumpBufferTimer > 0 && (this.isGrounded || this.coyoteTimer > 0)) {
      this.verticalVel = JUMP_VELOCITY;
      this.isGrounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.duckTimer = 0;
      soundEngine.playJump();
      this.spawnParticles(this.playerX, 0.25, this.playerZ, 6, 0x99f6e4);
    }

    // Vertical gravity integration
    if (!this.isGrounded) {
      this.verticalVel -= GRAVITY * dt;
      this.playerY += this.verticalVel * dt;
      if (this.playerY <= 0) {
        this.playerY = 0;
        this.verticalVel = 0;
        this.isGrounded = true;
        this.landingAnimTimer = 0.18;
        soundEngine.playLand();
        this.spawnParticles(this.playerX, 0.15, this.playerZ, 5, 0xfde68a);
      }
    } else {
      this.coyoteTimer = 0.08;
      this.footstepAccum += forwardDelta;
      if (this.footstepAccum >= 2.2) {
        this.footstepAccum = 0;
        soundEngine.playFootstep();
      }
    }

    // Determine character animation state
    const isDucking = this.duckTimer > 0.01 && this.isGrounded;
    let animState: RunnerAnimState = 'run';
    if (!this.isGrounded) {
      animState = 'jump';
    } else if (isDucking) {
      animState = this.runSpeed > 12.5 ? 'slide' : 'duck';
    } else if (this.dodgeAnimTimer > 0.02) {
      animState = this.dodgeAnimDir < 0 ? 'dodge_left' : 'dodge_right';
    } else if (this.landingAnimTimer > 0.01) {
      animState = 'landing';
    }

    // Update character transform & AnimationMixer + procedural bone poses
    this.playerAnchor.position.set(this.playerX, this.playerY, this.playerZ);
    this.characterController?.update(dt, animState, this.runSpeed, lateralVel / 12);

    // Update grounded contact shadow scale & opacity under runner
    this.playerShadow.position.set(this.playerX, 0.022, this.playerZ);
    const shadowScale = Math.max(0.35, 1.0 - this.playerY * 0.25);
    this.playerShadow.scale.setScalar(shadowScale);
    this.shadowPlaneMat.opacity = Math.max(0.18, 0.56 - this.playerY * 0.16);

    // Recycle passed segments behind camera
    for (const slot of this.segmentPool) {
      const segEndZ = -(slot.segmentIndex + 1) * SEGMENT_LENGTH;
      if (segEndZ > this.playerZ + 22) {
        this.populateSegment(slot, this.nextSegmentIndexToSpawn++);
      }
    }

    // Check crystal pickups & obstacle collisions in nearby segments
    for (const slot of this.segmentPool) {
      for (const cry of slot.crystals) {
        if (cry.spec.collected) continue;
        const dx = this.playerX - laneToX(cry.spec.lane);
        const dy = this.playerY + (isDucking ? 0.45 : 0.95) - cry.spec.y;
        const dz = this.playerZ - cry.spec.z;
        if (dx * dx + dy * dy + dz * dz < 1.28) {
          cry.spec.collected = true;
          cry.mesh.visible = false;
          cry.shadow.visible = false;
          this.crystalsCollected += 1;
          this.multiplier = Math.min(5, this.multiplier + 1);
          this.multiplierDecay = 4.2;
          this.score += 75 * this.multiplier;
          this.bannerText = `Crystal +${75 * this.multiplier} (${this.multiplier}x)`;
          this.bannerTimer = 1.4;
          soundEngine.playCrystalCollect();
          this.spawnParticles(laneToX(cry.spec.lane), cry.spec.y, cry.spec.z, 10, 0x2dd4bf);
        }
      }

      for (const obs of slot.obstacles) {
        if (Math.abs(obs.spec.z - this.playerZ) > 3.2) continue;
        if (checkObstacleHit(this.playerX, this.playerY, this.playerZ, isDucking, obs.spec)) {
          this.crashBeatTimer = 0.45;
          this.cameraTrauma = 1.0;
          this.bannerText = 'Obstacle Impact!';
          this.bannerTimer = 0.8;
          soundEngine.playCrash();
          this.spawnParticles(this.playerX, this.playerY + 0.9, this.playerZ, 22, 0xf59e0b);
          this.emitHud(animState);
          return;
        }
      }
    }

    this.animateCrystals(performance.now() * 0.001);
    this.updateParticles(dt);
    this.updateCameraGameplay(dt);

    // Sync keyLight shadow frustum along runner
    this.keyLight.position.set(this.playerX + 16, 28, this.playerZ + 12);
    this.keyLight.target.position.set(this.playerX, 0, this.playerZ - 12);

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.1) {
      this.hudEmitAccum = 0;
      this.emitHud(animState);
    }
  }

  private animateCrystals(t: number): void {
    for (const slot of this.segmentPool) {
      for (let i = 0; i < slot.crystals.length; i++) {
        const c = slot.crystals[i];
        if (c.spec.collected) continue;
        c.mesh.rotation.y = t * 2.4 + i;
        c.mesh.position.y = c.spec.y + Math.sin(t * 3.4 + i) * 0.12;
      }
    }
  }

  private updateCameraTitle(dt: number, t: number): void {
    const desiredX = 2.6 + Math.sin(t * 0.35) * 0.55;
    const desiredY = 2.25 + Math.cos(t * 0.45) * 0.14;
    const desiredZ = 2.2 + Math.cos(t * 0.28) * 0.35;

    this.camPos.x = THREE.MathUtils.damp(this.camPos.x, desiredX, 3, dt);
    this.camPos.y = THREE.MathUtils.damp(this.camPos.y, desiredY, 3, dt);
    this.camPos.z = THREE.MathUtils.damp(this.camPos.z, desiredZ, 3, dt);

    this.camLook.x = THREE.MathUtils.damp(this.camLook.x, -0.55, 3, dt);
    this.camLook.y = THREE.MathUtils.damp(this.camLook.y, 1.15, 3, dt);
    this.camLook.z = THREE.MathUtils.damp(this.camLook.z, -4.5, 3, dt);

    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  private updateCameraGameplay(dt: number): void {
    const targetFov = THREE.MathUtils.lerp(54, 62, (this.runSpeed - 9.8) / 10.7);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 4, dt);
      this.camera.updateProjectionMatrix();
    }

    const desiredPosX = this.playerX * 0.62;
    const desiredPosY = 3.45 + this.playerY * 0.42;
    const desiredPosZ = this.playerZ + 6.9;

    this.camPos.x = THREE.MathUtils.damp(this.camPos.x, desiredPosX, 9, dt);
    this.camPos.y = THREE.MathUtils.damp(this.camPos.y, desiredPosY, 8, dt);
    this.camPos.z = desiredPosZ; // lock forward chase distance cleanly

    const desiredLookX = this.playerX * 0.38;
    const desiredLookY = 1.35 + this.playerY * 0.25;
    const desiredLookZ = this.playerZ - 9.0;

    this.camLook.x = THREE.MathUtils.damp(this.camLook.x, desiredLookX, 11, dt);
    this.camLook.y = THREE.MathUtils.damp(this.camLook.y, desiredLookY, 10, dt);
    this.camLook.z = desiredLookZ;

    this.camera.position.copy(this.camPos);

    if (this.cameraTrauma > 0.001) {
      this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 1.8);
      const shake = this.cameraTrauma * this.cameraTrauma;
      this.camera.position.x += (Math.random() - 0.5) * shake * 0.48;
      this.camera.position.y += (Math.random() - 0.5) * shake * 0.36;
    }

    this.camera.lookAt(this.camLook);
  }

  private emitHud(animState: RunnerAnimState = 'run'): void {
    const roundedScore = Math.round(this.score);
    this.callbacks.onHudUpdate({
      score: roundedScore,
      bestScore: Math.max(this.bestScore, roundedScore),
      distanceMeters: Math.round(this.distanceMeters),
      crystalsCollected: this.crystalsCollected,
      speedMps: Number(this.runSpeed.toFixed(1)),
      multiplier: this.multiplier,
      laneIndex: this.targetLane,
      animState,
      activeMovement: this.activeMovement,
      elapsedSec: this.elapsedSec,
      lastEventBanner: this.bannerText,
      characterAssetMode: this.characterController?.assetMode ?? 'fallback-rig',
      characterAssetNote:
        this.characterController?.assetNote ?? 'Loading Kenney character rig...',
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.isDisposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    const tick = () => {
      if (this.isDisposed) return;
      const now = performance.now();
      const rawDt = (now - this.lastTickTime) * 0.001;
      this.lastTickTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      this.stepSimulation(dt);
      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public resize(): void {
    const width = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const height = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    this.renderer.setSize(width, height, false);
    if (this.camera) {
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
    }
  }

  public dispose(): void {
    this.isDisposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.characterController?.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.renderer.dispose();
  }
}

function _eulerSet(x: number, y: number, z: number): THREE.Euler {
  _scratchEuler.set(x, y, z);
  return _scratchEuler;
}
