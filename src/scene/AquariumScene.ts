import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import {
  JunoSpatialVoicelinePlayer,
  WINTON_EMITTER_ID,
  type JunoVoicelineClip,
  type VoicelineIntervalId,
} from '../audio/junoSpatialVoicelines';
import {
  CAMERA_PRESETS,
  LIGHTING_PRESETS,
  type CameraPresetId,
  type LightingPresetId,
} from '../data/voicelines';
import {
  createAquarium,
  TANK_DEPTH,
  TANK_WIDTH,
  WATER_LEVEL,
  type AquariumRig,
} from './createAquarium';
import {
  BUILTIN_JUNO_MODELS,
  createJunoFromTemplate,
  createPlaceholderJunoRig,
  DEFAULT_BUILTIN_MODEL_ID,
  loadAquariumProp,
  loadDinoNuggetTemplate,
  loadExternalJunoFromUrl,
  loadWintonDecoration,
  OVERWATCH_AQUARIUM_PROPS,
  type AquariumPropRig,
  type BuiltinJunoModelOption,
  type ExternalJunoTemplate,
  type JunoRig,
  type JunoSocialAction,
  type SnackTemplate,
  type WintonDecorationRig,
} from './externalJunoModel';

export type ActiveJunoModelId = BuiltinJunoModelOption['id'];

export const MAX_JUNOS = 8;
export const MIN_JUNOS = 1;

export interface ActiveSpeechBubble {
  junoId: number;
  seq: number;
  text: string;
  scared: boolean;
  outfitLabel?: string;
  speakerName?: string;
}

export interface BubbleScreenCoords {
  x: number;
  y: number;
  visible: boolean;
}

export interface AquariumSceneCallbacks {
  onSpeechesChange: (speeches: ActiveSpeechBubble[]) => void;
  onBubblePositions: (positions: Map<number, BubbleScreenCoords>) => void;
  onJunoCountChange: (count: number) => void;
  onModelChange: (modelName: string | null, modelId: ActiveJunoModelId) => void;
  onContextLostChange: (lost: boolean) => void;
}

interface FloatingSnack {
  mesh: THREE.Object3D;
  pos: THREE.Vector3;
  velY: number;
  phase: number;
  age: number;
  isDinoNugget: boolean;
}

interface JunoActor {
  id: number;
  modelId: ActiveJunoModelId;
  modelLabel: string;
  rig: JunoRig;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  swimTarget: THREE.Vector3;
  swimPauseTimer: number;
  ambientBubbleTimer: number;
  scaredTimer: number;
  scaredFocusPoint: THREE.Vector3;
  isTalking: boolean;
  speechClearTimer: number;
  activeSpeech: ActiveSpeechBubble | null;
  spawnScale: number;
  // Multi-Juno social interaction state
  socialAction: JunoSocialAction;
  socialPartnerId: number | null;
  socialTimer: number;
  socialDuration: number;
  socialCooldown: number;
  pendingReplyTimer: number;
}

// Detect software WebGL strictly from GPU renderer string (never user-agent)
function detectSoftwareGl(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

// Pre-allocated math helpers for zero per-frame garbage collection
const _ndc = new THREE.Vector2();
const _worldNormal = new THREE.Vector3();
const _normalMatrix = new THREE.Matrix3();
const _recoilDir = new THREE.Vector3();
const _toTarget = new THREE.Vector3();
const _sepVec = new THREE.Vector3();
const _lookWorld = new THREE.Vector3();
const _bubbleProj = new THREE.Vector3();
const _thrusterWorld = new THREE.Vector3();
const _camGoalPos = new THREE.Vector3();
const _camGoalTarget = new THREE.Vector3();

export class AquariumSceneController {
  private container: HTMLElement;
  private callbacks: AquariumSceneCallbacks;
  private isSoftwareGl: boolean;
  private maxAnisotropy: number;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private envRenderTarget: THREE.WebGLRenderTarget;
  private aquarium: AquariumRig;
  private spatialAudio: JunoSpatialVoicelinePlayer;

  private actors: JunoActor[] = [];
  private decorProps: AquariumPropRig[] = [];
  private snacks: FloatingSnack[] = [];
  private snackGeo: THREE.OctahedronGeometry;
  private snackMats: THREE.MeshStandardMaterial[];
  private dinoNuggetTemplate: SnackTemplate | null = null;
  private winton: WintonDecorationRig | null = null;
  private wintonIsTalking = false;
  private wintonSpeechClearTimer = 0;
  private wintonSpeech: ActiveSpeechBubble | null = null;
  private templateCache = new Map<ActiveJunoModelId, ExternalJunoTemplate>();
  private templateLoadPromises = new Map<ActiveJunoModelId, Promise<ExternalJunoTemplate>>();
  private activeModelId: ActiveJunoModelId = DEFAULT_BUILTIN_MODEL_ID;
  private nextActorId = 1;
  private speechSeq = 0;
  private bubbleCoordMap = new Map<number, BubbleScreenCoords>();
  private socialCheckTimer = 2.0;

  private keyLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private tankSpotLight: THREE.SpotLight;
  private rectLight: THREE.RectAreaLight | null = null;

  private raycaster = new THREE.Raycaster();
  private clock = new THREE.Clock();
  private frameId = 0;
  private isTabHidden = false;
  private disposed = false;

  // Pointer tap vs. drag tracking
  private pointerDownPos = { x: 0, y: 0, time: 0 };
  private isPointerDown = false;
  private lastHoverCheck = 0;

  // Camera transition state
  private cameraTransitionActive = false;

  constructor(container: HTMLElement, callbacks: AquariumSceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    // 1. Renderer setup (ACES Filmic + sRGB + Software-GL guard)
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.88;
    this.renderer.setPixelRatio(this.getTargetPixelRatio());
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();

    // 2. Scene, Subtle Depth Fog & Controlled Studio Environment Reflections
    this.scene = new THREE.Scene();
    const initialLight = LIGHTING_PRESETS.daylight;
    this.scene.background = new THREE.Color(initialLight.bgColor);
    this.scene.fog = new THREE.FogExp2(initialLight.fogColor, 0.014);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRenderTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.34;
    pmrem.dispose();

    // 3. Camera & OrbitControls
    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 80);
    const front = CAMERA_PRESETS[0];
    this.camera.position.set(...front.position);
    this.scene.add(this.camera); // Required so camera-attached AudioListener updates world matrix

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(...front.target);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 2.9;
    this.controls.maxDistance = 12.5;
    this.controls.maxPolarAngle = Math.PI * 0.56;
    this.controls.minPolarAngle = 0.18;
    this.controls.enablePan = false;
    this.controls.update();

    this.controls.addEventListener('start', this.onControlsStart);

    // 4. Balanced Gallery 3-Point Lighting Rig + Focused Overhead Aquarium Light
    this.hemiLight = new THREE.HemisphereLight(initialLight.hemiSky, initialLight.hemiGround, 0.42);
    this.hemiLight.position.set(0, 12, 0);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(initialLight.keyColor, initialLight.keyIntensity);
    this.keyLight.position.set(3.2, 6.8, 5.2);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 1;
    this.keyLight.shadow.camera.far = 18;
    this.keyLight.shadow.camera.left = -4.2;
    this.keyLight.shadow.camera.right = 4.2;
    this.keyLight.shadow.camera.top = 4.2;
    this.keyLight.shadow.camera.bottom = -4.2;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);

    const rimLight = new THREE.DirectionalLight(0x64d6f5, 0.65);
    rimLight.position.set(-4.5, 4.2, -5.0);
    this.scene.add(rimLight);

    this.tankSpotLight = new THREE.SpotLight(0x7ee6ff, 3.4, 10, Math.PI * 0.42, 0.65, 1.6);
    this.tankSpotLight.position.set(0, 3.55, 0.25);
    this.tankSpotLight.target.position.set(0, 0.5, 0);
    this.scene.add(this.tankSpotLight);
    this.scene.add(this.tankSpotLight.target);

    if (!this.isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      this.rectLight = new THREE.RectAreaLight(0xc8f0ff, 1.2, TANK_WIDTH - 0.8, 0.45);
      this.rectLight.position.set(0, 3.45, 0);
      this.rectLight.lookAt(0, 0, 0);
      this.scene.add(this.rectLight);
    }

    // 5. Build Aquarium Tank & 3D Spatial Voiceline Player
    this.aquarium = createAquarium(this.maxAnisotropy, this.isSoftwareGl);
    this.scene.add(this.aquarium.root);

    this.spatialAudio = new JunoSpatialVoicelinePlayer(this.camera, {
      onVoicelineStart: (junoId, clip, scared) => {
        this.handleVoicelineStart(junoId, clip, scared);
      },
      onVoicelineEnd: (junoId) => {
        this.handleVoicelineEnd(junoId);
      },
    });

    // Shared geometries/materials for interactive floating aquarium snacks
    this.snackGeo = new THREE.OctahedronGeometry(0.055, 1);
    this.snackMats = [
      new THREE.MeshStandardMaterial({
        color: 0xffb347,
        emissive: 0xe67e22,
        emissiveIntensity: 0.65,
        roughness: 0.25,
      }),
      new THREE.MeshStandardMaterial({
        color: 0x7ef2ff,
        emissive: 0x26d4f5,
        emissiveIntensity: 0.7,
        roughness: 0.2,
      }),
      new THREE.MeshStandardMaterial({
        color: 0xff8ec4,
        emissive: 0xd9488b,
        emissiveIntensity: 0.6,
        roughness: 0.25,
      }),
    ];

    // Spawn the initial Juno right in the center of the aquarium and prioritize her 3D model
    // before fetching secondary scenery decorations so she appears as fast as possible.
    this.addJuno(true);
    this.loadBuiltinJunoModel(DEFAULT_BUILTIN_MODEL_ID)
      .catch((err) => {
        console.error('Could not load default Juno 3D model:', err);
      })
      .finally(() => {
        if (!this.disposed) {
          this.loadBackgroundDecorations();
        }
      });

    this.applyLightingPreset('daylight');

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // 6. Bind DOM Events
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('webglcontextlost', this.onContextLost);
    dom.addEventListener('webglcontextrestored', this.onContextRestored);
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    this.clock.start();
    this.tick();
  }

  private getTargetPixelRatio(): number {
    if (this.isSoftwareGl) return 1;
    const cap = window.innerWidth < 768 ? 1.5 : 2;
    return Math.min(window.devicePixelRatio || 1, cap);
  }

  private loadBackgroundDecorations(): void {
    // Place the Winton plushie decoration on the right side of the aquarium floor
    loadWintonDecoration(this.maxAnisotropy)
      .then((winton) => {
        if (this.disposed) {
          winton.dispose();
          return;
        }
        winton.root.position.set(2.08, 0.04, 0.62);
        winton.root.rotation.y = Math.PI - 0.62;
        this.scene.add(winton.root);
        this.winton = winton;
        this.spatialAudio.registerEmitter(WINTON_EMITTER_ID, winton.headAnchor);
      })
      .catch((err) => {
        console.warn('Could not load Winton decoration:', err);
      });

    // Load real Overwatch 3D prop decorations
    for (const spec of OVERWATCH_AQUARIUM_PROPS) {
      loadAquariumProp(spec, this.maxAnisotropy)
        .then((prop) => {
          if (this.disposed) {
            prop.dispose();
            return;
          }
          this.scene.add(prop.root);
          this.decorProps.push(prop);
        })
        .catch((err) => {
          console.warn(`Could not load Overwatch prop ${spec.id}:`, err);
        });
    }

    // Preload 3D dinosaur chicken nugget snack model for the Feed button
    loadDinoNuggetTemplate(this.maxAnisotropy)
      .then((tpl) => {
        if (this.disposed) {
          tpl.dispose();
          return;
        }
        this.dinoNuggetTemplate = tpl;
      })
      .catch((err) => {
        console.warn('Could not load dino nugget snack model:', err);
      });
  }

  private emitSpeeches(): void {
    const active: ActiveSpeechBubble[] = [];
    for (const actor of this.actors) {
      if (actor.activeSpeech) {
        active.push(actor.activeSpeech);
      }
    }
    if (this.wintonSpeech) {
      active.push(this.wintonSpeech);
    }
    this.callbacks.onSpeechesChange(active);
  }

  private handleVoicelineStart(junoId: number, clip: JunoVoicelineClip, scared: boolean): void {
    if (junoId === WINTON_EMITTER_ID) {
      this.speechSeq++;
      this.wintonIsTalking = true;
      this.wintonSpeechClearTimer = Math.max(2.0, clip.estimatedDurationMs / 1000 + 0.65);
      this.wintonSpeech = {
        junoId: WINTON_EMITTER_ID,
        seq: this.speechSeq,
        text: clip.text,
        scared: false,
        speakerName: 'Winton',
      };
      this.winton?.triggerBounce();
      this.emitSpeeches();
      return;
    }

    const actor = this.actors.find((a) => a.id === junoId);
    if (!actor) return;

    this.speechSeq++;
    actor.isTalking = true;
    actor.speechClearTimer = Math.max(2.0, clip.estimatedDurationMs / 1000 + 0.65);
    actor.activeSpeech = {
      junoId: actor.id,
      seq: this.speechSeq,
      text: clip.text,
      scared,
      outfitLabel: actor.modelLabel,
    };
    this.emitSpeeches();
  }

  private handleVoicelineEnd(junoId: number): void {
    if (junoId === WINTON_EMITTER_ID) {
      this.wintonIsTalking = false;
      this.wintonSpeechClearTimer = Math.min(this.wintonSpeechClearTimer, 0.95);
      return;
    }
    const actor = this.actors.find((a) => a.id === junoId);
    if (!actor) return;
    actor.isTalking = false;
    actor.speechClearTimer = Math.min(actor.speechClearTimer, 0.95);
  }

  private pickRandomInteriorPosition(avoidOverlap: boolean): THREE.Vector3 {
    const maxX = TANK_WIDTH / 2 - 0.85;
    const maxZ = TANK_DEPTH / 2 - 0.68;

    let bestPos = new THREE.Vector3(0, 0.72, 0.08);
    let bestMinDist = -1;

    for (let attempt = 0; attempt < 10; attempt++) {
      const candidate = new THREE.Vector3(
        (Math.random() * 2 - 1) * maxX,
        0.38 + Math.random() * 0.66,
        (Math.random() * 2 - 1) * maxZ,
      );
      if (!avoidOverlap || this.actors.length === 0) return candidate;

      let minDist = Infinity;
      for (const a of this.actors) {
        const d = a.pos.distanceTo(candidate);
        if (d < minDist) minDist = d;
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        bestPos = candidate;
      }
    }
    return bestPos;
  }

  private getLabelForModelId(modelId: ActiveJunoModelId): string {
    return BUILTIN_JUNO_MODELS.find((m) => m.id === modelId)?.label ?? modelId;
  }

  private setCachedTemplate(modelId: ActiveJunoModelId, template: ExternalJunoTemplate): void {
    const prev = this.templateCache.get(modelId);
    this.templateCache.set(modelId, template);
    if (prev && prev !== template) {
      prev.dispose();
    }
  }

  private notifyActiveModelChange(modelId: ActiveJunoModelId, modelName?: string | null): void {
    this.activeModelId = modelId;
    const displayName = modelName !== undefined ? modelName : this.getLabelForModelId(modelId);
    this.callbacks.onModelChange(displayName, modelId);
  }

  private createRigForModel(
    modelId: ActiveJunoModelId,
    templateOverride?: ExternalJunoTemplate | null,
  ): JunoRig {
    const tpl = templateOverride ?? this.templateCache.get(modelId);
    if (tpl) {
      return createJunoFromTemplate(tpl);
    }
    return createPlaceholderJunoRig();
  }

  private applyModelToActor(
    actor: JunoActor | undefined,
    modelId: ActiveJunoModelId,
    modelLabel: string,
    templateOverride?: ExternalJunoTemplate | null,
  ): void {
    if (!actor || this.disposed) return;

    this.spatialAudio.unregisterEmitter(actor.id);
    this.scene.remove(actor.rig.root);
    actor.rig.dispose();

    const nextRig = this.createRigForModel(modelId, templateOverride);
    nextRig.root.position.copy(actor.pos);
    nextRig.root.rotation.y = actor.yaw;
    nextRig.root.scale.setScalar(actor.spawnScale);
    this.scene.add(nextRig.root);

    actor.modelId = modelId;
    actor.modelLabel = modelLabel;
    actor.rig = nextRig;
    this.spatialAudio.registerEmitter(actor.id, nextRig.headAnchor);

    this.aquarium.spawnBubbleBurst(
      new THREE.Vector3(actor.pos.x, actor.pos.y + 0.85, actor.pos.z),
      8,
    );
  }

  private async getOrLoadBuiltinTemplate(
    modelId: BuiltinJunoModelOption['id'],
  ): Promise<ExternalJunoTemplate> {
    const cached = this.templateCache.get(modelId);
    if (cached) return cached;

    let inflight = this.templateLoadPromises.get(modelId);
    if (!inflight) {
      const entry = BUILTIN_JUNO_MODELS.find((m) => m.id === modelId);
      if (!entry) {
        throw new Error(`Unknown built-in Juno model: ${modelId}`);
      }
      inflight = loadExternalJunoFromUrl(
        entry.url,
        entry.fileName,
        entry.label,
        this.maxAnisotropy,
        entry.id,
      )
        .then((tpl) => {
          this.templateLoadPromises.delete(modelId);
          if (this.disposed) {
            tpl.dispose();
            return tpl;
          }
          this.setCachedTemplate(modelId, tpl);
          return tpl;
        })
        .catch((err) => {
          this.templateLoadPromises.delete(modelId);
          throw err;
        });
      this.templateLoadPromises.set(modelId, inflight);
    }
    return inflight;
  }

  /**
   * Picks the least-represented built-in Juno outfit so adding Junos naturally
   * populates the aquarium with different outfits side by side.
   */
  private pickNextDiverseOutfit(): BuiltinJunoModelOption['id'] {
    const counts = new Map<BuiltinJunoModelOption['id'], number>();
    for (const m of BUILTIN_JUNO_MODELS) {
      counts.set(m.id, 0);
    }
    for (const actor of this.actors) {
      if (actor.modelId === 'uravity' || actor.modelId === 'classic' || actor.modelId === 'freshman') {
        counts.set(actor.modelId, (counts.get(actor.modelId) ?? 0) + 1);
      }
    }
    let bestId: BuiltinJunoModelOption['id'] = BUILTIN_JUNO_MODELS[0].id;
    let bestCount = Infinity;
    for (const m of BUILTIN_JUNO_MODELS) {
      const c = counts.get(m.id) ?? 0;
      if (c < bestCount) {
        bestCount = c;
        bestId = m.id;
      }
    }
    return bestId;
  }

  /**
   * Loads one of the local 3D Juno models bundled in Models/ and applies it to the
   * active Juno (if 1 Juno is in the tank) or the newest Juno (when multiple Junos
   * are present, so different outfits coexist!).
   */
  public async loadBuiltinJunoModel(modelId: BuiltinJunoModelOption['id']): Promise<string> {
    const tpl = await this.getOrLoadBuiltinTemplate(modelId);
    if (this.disposed) return tpl.name;

    const targetActor = this.actors[this.actors.length - 1];
    this.applyModelToActor(targetActor, modelId, tpl.name, tpl);
    this.notifyActiveModelChange(modelId, tpl.name);
    return tpl.name;
  }

  /**
   * Assigns distinct built-in outfits (Uravity, Classic OW2, Freshman) across all Junos
   * currently in the aquarium so they swim together in different outfits.
   */
  public async mixJunoOutfits(): Promise<void> {
    if (this.disposed || this.actors.length === 0) return;
    const order = BUILTIN_JUNO_MODELS.map((m) => m.id);
    const needed = new Set<BuiltinJunoModelOption['id']>();
    this.actors.forEach((_, idx) => {
      needed.add(order[idx % order.length]);
    });

    await Promise.all(Array.from(needed).map((id) => this.getOrLoadBuiltinTemplate(id)));
    if (this.disposed) return;

    this.actors.forEach((actor, idx) => {
      const nextId = order[idx % order.length];
      const tpl = this.templateCache.get(nextId);
      if (tpl && actor.modelId !== nextId) {
        this.applyModelToActor(actor, nextId, tpl.name, tpl);
      }
    });

    const newest = this.actors[this.actors.length - 1];
    if (newest) {
      this.notifyActiveModelChange(newest.modelId, newest.modelLabel);
    }
  }

  /**
   * Adds another Juno into the aquarium (up to MAX_JUNOS), automatically giving each
   * new Juno a different outfit (Uravity, Classic OW2, Freshman) so multiple distinct
   * Junos swim and interact together.
   */
  public addJuno(isInitial = false, preferredModelId?: ActiveJunoModelId): number {
    if (this.actors.length >= MAX_JUNOS || this.disposed) {
      return this.actors.length;
    }

    const id = this.nextActorId++;
    const desiredModelId: ActiveJunoModelId =
      preferredModelId ?? (isInitial ? DEFAULT_BUILTIN_MODEL_ID : this.pickNextDiverseOutfit());
    const cachedTpl = this.templateCache.get(desiredModelId) ?? null;
    const initialLabel = this.getLabelForModelId(desiredModelId);

    const rig = this.createRigForModel(desiredModelId, cachedTpl);
    const pos = isInitial ? new THREE.Vector3(0, 0.72, 0.08) : this.pickRandomInteriorPosition(true);
    const swimTarget = this.pickRandomInteriorPosition(false);

    rig.root.position.copy(pos);
    const startScale = isInitial ? 1.0 : 0.01;
    rig.root.scale.setScalar(startScale);
    this.scene.add(rig.root);

    this.spatialAudio.registerEmitter(id, rig.headAnchor);

    const actor: JunoActor = {
      id,
      modelId: desiredModelId,
      modelLabel: initialLabel,
      rig,
      pos,
      vel: new THREE.Vector3(),
      yaw: isInitial ? 0 : (Math.random() - 0.5) * 0.9,
      swimTarget,
      swimPauseTimer: 1.4 + Math.random() * 2.4,
      ambientBubbleTimer: 0.4 + Math.random() * 0.6,
      scaredTimer: 0,
      scaredFocusPoint: new THREE.Vector3(0, 1.6, TANK_DEPTH / 2),
      isTalking: false,
      speechClearTimer: 0,
      activeSpeech: null,
      spawnScale: startScale,
      socialAction: 'none',
      socialPartnerId: null,
      socialTimer: 0,
      socialDuration: 0,
      socialCooldown: isInitial ? 3.0 : 1.0,
      pendingReplyTimer: 0,
    };

    this.actors.push(actor);

    // If this Juno's built-in outfit isn't cached yet, load it asynchronously and swap in-place
    if (
      !isInitial &&
      !cachedTpl &&
      (desiredModelId === 'uravity' || desiredModelId === 'classic' || desiredModelId === 'freshman')
    ) {
      this.getOrLoadBuiltinTemplate(desiredModelId)
        .then((tpl) => {
          if (this.disposed) return;
          const stillExists = this.actors.find((a) => a.id === id);
          if (stillExists && stillExists.modelId === desiredModelId) {
            this.applyModelToActor(stillExists, desiredModelId, tpl.name, tpl);
          }
        })
        .catch(() => {});
    }

    if (!isInitial) {
      this.aquarium.spawnBubbleBurst(
        new THREE.Vector3(pos.x, pos.y + 0.85, pos.z),
        12,
      );
      this.notifyActiveModelChange(desiredModelId, initialLabel);
      // Trigger a friendly greeting wave soon after a new Juno joins!
      this.socialCheckTimer = Math.min(this.socialCheckTimer, 1.3);
    }

    this.callbacks.onJunoCountChange(this.actors.length);
    return this.actors.length;
  }

  /**
   * Removes the most recently added Juno from the aquarium (down to MIN_JUNOS).
   */
  public removeJuno(): number {
    if (this.actors.length <= MIN_JUNOS || this.disposed) {
      return this.actors.length;
    }

    const removed = this.actors.pop();
    if (removed) {
      // Clear any social partner referencing the removed Juno
      for (const a of this.actors) {
        if (a.socialPartnerId === removed.id) {
          a.socialAction = 'none';
          a.socialPartnerId = null;
          a.socialTimer = 0;
          a.pendingReplyTimer = 0;
        }
      }
      this.spatialAudio.unregisterEmitter(removed.id);
      this.scene.remove(removed.rig.root);
      removed.rig.dispose();
      this.bubbleCoordMap.delete(removed.id);
      this.emitSpeeches();
    }

    const newest = this.actors[this.actors.length - 1];
    if (newest) {
      this.notifyActiveModelChange(newest.modelId, newest.modelLabel);
    }

    this.callbacks.onJunoCountChange(this.actors.length);
    return this.actors.length;
  }

  public setVoicelineInterval(intervalId: VoicelineIntervalId): void {
    this.spatialAudio.setIntervalOption(intervalId);
  }

  public setMuted(muted: boolean): void {
    this.spatialAudio.setMuted(muted);
  }

  public triggerRandomVoiceline(): void {
    this.spatialAudio.playRandomVoiceline();
  }

  /**
   * Drops glowing Martian snacks and 3D dinosaur chicken nuggets from the water
   * surface that Junos eagerly swim over to chase and catch!
   */
  public dropSnacks(): void {
    if (this.disposed) return;
    const count = 4;
    for (let i = 0; i < count; i++) {
      if (this.snacks.length >= 12) {
        const oldest = this.snacks.shift();
        if (oldest) this.scene.remove(oldest.mesh);
      }
      const x = (Math.random() * 2 - 1) * (TANK_WIDTH * 0.34);
      const z = (Math.random() * 2 - 1) * (TANK_DEPTH * 0.28);
      const y = WATER_LEVEL - 0.14 - Math.random() * 0.12;
      const isDinoNugget = Boolean(this.dinoNuggetTemplate && i % 2 === 0);
      let mesh: THREE.Object3D;
      if (isDinoNugget && this.dinoNuggetTemplate) {
        mesh = this.dinoNuggetTemplate.scene.clone(true);
      } else {
        const mat = this.snackMats[(this.snacks.length + i) % this.snackMats.length];
        mesh = new THREE.Mesh(this.snackGeo, mat);
      }
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      this.snacks.push({
        mesh,
        pos: new THREE.Vector3(x, y, z),
        velY: isDinoNugget ? -0.2 - Math.random() * 0.08 : -0.24 - Math.random() * 0.1,
        phase: Math.random() * Math.PI * 2,
        age: 0,
        isDinoNugget,
      });
      this.aquarium.spawnBubbleBurst(new THREE.Vector3(x, y, z), 3);
    }
    this.spatialAudio.playPropSfx('snack-drop', new THREE.Vector3(0, WATER_LEVEL - 0.2, 0));
  }

  private onControlsStart = (): void => {
    this.cameraTransitionActive = false;
  };

  private onContextLost = (event: Event): void => {
    event.preventDefault();
    this.callbacks.onContextLostChange(true);
  };

  private onContextRestored = (): void => {
    this.callbacks.onContextLostChange(false);
  };

  private onResize = (): void => {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(this.getTargetPixelRatio());
  };

  private onVisibilityChange = (): void => {
    if (this.disposed) return;
    if (document.hidden) {
      this.isTabHidden = true;
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
      this.clock.stop();
    } else if (this.isTabHidden) {
      this.isTabHidden = false;
      this.clock.start();
      this.tick();
    }
  };

  private setPointerNdc(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    this.isPointerDown = true;
    this.pointerDownPos = {
      x: event.clientX,
      y: event.clientY,
      time: performance.now(),
    };
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse') return;
    const now = performance.now();
    if (now - this.lastHoverCheck < 55) return;
    this.lastHoverCheck = now;

    this.setPointerNdc(event.clientX, event.clientY);
    this.raycaster.setFromCamera(_ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.aquarium.glassHitTargets, false);
    this.renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
  };

  private onPointerUp = (event: PointerEvent): void => {
    if (!this.isPointerDown) return;
    this.isPointerDown = false;

    const dx = event.clientX - this.pointerDownPos.x;
    const dy = event.clientY - this.pointerDownPos.y;
    const distSq = dx * dx + dy * dy;
    const elapsedMs = performance.now() - this.pointerDownPos.time;

    // Distinguish crisp glass tap/touch from OrbitControls drag
    if (distSq > 64 || elapsedMs > 460) return;

    this.setPointerNdc(event.clientX, event.clientY);
    this.raycaster.setFromCamera(_ndc, this.camera);

    // 1. Clicking directly on a Juno makes her smile, wave at you, and say a voiceline!
    const junoHitMeshes = this.actors.map((a) => a.rig.hitMesh);
    const junoHits = this.raycaster.intersectObjects(junoHitMeshes, false);
    if (junoHits.length > 0) {
      const hitObj = junoHits[0].object;
      const clickedActor = this.actors.find((a) => a.rig.hitMesh === hitObj);
      if (clickedActor && clickedActor.scaredTimer <= 0) {
        clickedActor.socialAction = 'wave';
        clickedActor.socialPartnerId = null;
        clickedActor.socialDuration = 2.8;
        clickedActor.socialTimer = 2.8;
        clickedActor.pendingReplyTimer = 0;
        clickedActor.swimTarget.copy(clickedActor.pos);
        this.aquarium.spawnBubbleBurst(
          new THREE.Vector3(clickedActor.pos.x, clickedActor.pos.y + 1.1, clickedActor.pos.z),
          6,
        );
        this.spatialAudio.playRandomVoiceline(clickedActor.id);
        return;
      }
    }

    // 2. Clicking directly on Winton makes him bounce and say a Winston voiceline!
    if (this.winton && this.winton.hitMeshes.length > 0) {
      const wintonHits = this.raycaster.intersectObjects(this.winton.hitMeshes, false);
      if (wintonHits.length > 0) {
        this.winton.triggerBounce();
        this.aquarium.spawnBubbleBurst(
          new THREE.Vector3(
            this.winton.root.position.x,
            this.winton.root.position.y + 0.55,
            this.winton.root.position.z,
          ),
          6,
        );
        this.spatialAudio.playWintonVoiceline();
        return;
      }
    }

    // 3. Clicking interactive Overwatch props (Pachimari, Loot Box, Symmetra Turret)
    for (const prop of this.decorProps) {
      if (prop.id !== 'pachimari' && prop.id !== 'lootbox' && prop.id !== 'sym_turret') continue;
      const propHits = this.raycaster.intersectObjects(prop.hitMeshes, false);
      if (propHits.length > 0) {
        prop.triggerInteract();
        const origin = prop.root.position.clone();
        origin.y += 0.35;
        this.aquarium.spawnBubbleBurst(origin, prop.id === 'lootbox' ? 10 : 6);
        this.spatialAudio.playPropSfx(
          prop.id === 'sym_turret' ? 'turret' : prop.id,
          origin,
        );
        return;
      }
    }

    const hits = this.raycaster.intersectObjects(this.aquarium.glassHitTargets, false);
    if (hits.length === 0) return;

    const hit = hits[0];
    if (hit.face) {
      _normalMatrix.getNormalMatrix(hit.object.matrixWorld);
      _worldNormal.copy(hit.face.normal).applyMatrix3(_normalMatrix).normalize();
    } else {
      _worldNormal.set(0, 0, 1);
    }

    this.handleGlassTap(hit.point, _worldNormal);
  };

  public triggerFrontGlassTap(): void {
    const first = this.actors[0];
    const tapPoint = new THREE.Vector3(
      THREE.MathUtils.clamp((first?.pos.x ?? 0) + (Math.random() - 0.5) * 0.6, -2.0, 2.0),
      THREE.MathUtils.clamp((first?.pos.y ?? 0.72) + 0.9, 0.7, 2.5),
      TANK_DEPTH / 2,
    );
    this.handleGlassTap(tapPoint, new THREE.Vector3(0, 0, 1));
  }

  private handleGlassTap(worldPoint: THREE.Vector3, worldNormal: THREE.Vector3): void {
    // 1. Expanding glass shockwave ripple & water surface wave
    this.aquarium.triggerGlassRipple(worldPoint, worldNormal);
    if (this.winton) {
      this.winton.triggerBounce();
      this.aquarium.spawnBubbleBurst(
        new THREE.Vector3(
          this.winton.root.position.x,
          this.winton.root.position.y + 0.45,
          this.winton.root.position.z,
        ),
        3,
      );
    }

    // 2. Spatially-positioned glass tap + underwater thump SFX
    this.spatialAudio.playGlassTapAt(worldPoint);

    // 3. Startle EVERY Juno in the aquarium!
    const sortedByDistance = [...this.actors].sort(
      (a, b) => a.pos.distanceToSquared(worldPoint) - b.pos.distanceToSquared(worldPoint),
    );

    for (const actor of this.actors) {
      // Cancel any active social interaction cleanly when startled
      actor.socialAction = 'none';
      actor.socialPartnerId = null;
      actor.socialTimer = 0;
      actor.pendingReplyTimer = 0;
      actor.socialCooldown = Math.max(actor.socialCooldown, 2.5);

      actor.scaredTimer = 1.65 + Math.random() * 0.25;
      actor.scaredFocusPoint.copy(worldPoint);

      _recoilDir.set(
        actor.pos.x - worldPoint.x,
        actor.pos.y + 0.85 - worldPoint.y,
        actor.pos.z - worldPoint.z,
      );
      if (_recoilDir.lengthSq() < 0.04) {
        _recoilDir.copy(worldNormal).negate();
      }
      _recoilDir.normalize();

      const speedBoost = 0.72 + Math.random() * 0.18;
      actor.vel.set(
        _recoilDir.x * speedBoost,
        THREE.MathUtils.clamp(_recoilDir.y * 0.35 + 0.14, -0.25, 0.38),
        _recoilDir.z * (speedBoost * 0.65),
      );

      actor.swimTarget.set(
        THREE.MathUtils.clamp(actor.pos.x + _recoilDir.x * 0.45, -1.85, 1.85),
        THREE.MathUtils.clamp(actor.pos.y + _recoilDir.y * 0.16 + 0.05, 0.4, 1.04),
        THREE.MathUtils.clamp(actor.pos.z + _recoilDir.z * 0.32, -0.68, 0.58),
      );
      actor.swimPauseTimer = 1.4;

      // Gentle startled bubble puff from jetpack thrusters
      actor.rig.thrusterLeftPos.getWorldPosition(_thrusterWorld);
      this.aquarium.spawnBubbleBurst(_thrusterWorld, Math.max(2, Math.floor(6 / this.actors.length)));
      actor.rig.thrusterRightPos.getWorldPosition(_thrusterWorld);
      this.aquarium.spawnBubbleBurst(_thrusterWorld, Math.max(2, Math.floor(6 / this.actors.length)));
    }

    // 4. Play trimmed "Oh Moons!" spatially from the closest startled Juno(s)
    this.spatialAudio.playScaredChorus(sortedByDistance.map((a) => a.id));
  }

  public setCameraPreset(presetId: CameraPresetId): void {
    const preset = CAMERA_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    _camGoalPos.set(...preset.position);
    _camGoalTarget.set(...preset.target);
    this.cameraTransitionActive = true;
  }

  public applyLightingPreset(presetId: LightingPresetId): void {
    const preset = LIGHTING_PRESETS[presetId];
    this.scene.background = new THREE.Color(preset.bgColor);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.setHex(preset.fogColor);
    }
    this.keyLight.color.setHex(preset.keyColor);
    this.keyLight.intensity = preset.keyIntensity;
    this.hemiLight.color.setHex(preset.hemiSky);
    this.hemiLight.groundColor.setHex(preset.hemiGround);
    this.tankSpotLight.color.setHex(preset.ledEmissive);
    if (this.rectLight) {
      this.rectLight.color.setHex(preset.ledColor);
    }
    this.aquarium.applyLightingPreset(preset);
  }

  private updateSocialInteractions(dt: number): void {
    if (this.actors.length < 2) return;

    // 1. Advance active social timers & paired chat replies
    for (const actor of this.actors) {
      if (actor.socialCooldown > 0) {
        actor.socialCooldown = Math.max(0, actor.socialCooldown - dt);
      }

      if (actor.pendingReplyTimer > 0) {
        actor.pendingReplyTimer -= dt;
        if (actor.pendingReplyTimer <= 0 && actor.scaredTimer <= 0 && actor.socialAction === 'chat') {
          this.spatialAudio.playRandomVoiceline(actor.id);
        }
      }

      if (actor.socialTimer > 0) {
        actor.socialTimer -= dt;
        if (actor.socialTimer <= 0) {
          actor.socialAction = 'none';
          actor.socialPartnerId = null;
          actor.socialDuration = 0;
          actor.pendingReplyTimer = 0;
          actor.socialCooldown = 3.5 + Math.random() * 4.0;
        }
      }
    }

    // 2. Periodically pair up two calm, available Junos for a friendly interaction
    this.socialCheckTimer -= dt;
    if (this.socialCheckTimer > 0) return;
    this.socialCheckTimer = 1.6 + Math.random() * 1.8;

    const available = this.actors.filter(
      (a) => a.scaredTimer <= 0 && a.socialAction === 'none' && a.socialCooldown <= 0,
    );
    if (available.length < 2) return;

    // Prefer the closest pair of available Junos
    let pairA = available[0];
    let pairB = available[1];
    let bestDistSq = Infinity;
    for (let i = 0; i < available.length; i++) {
      for (let j = i + 1; j < available.length; j++) {
        const dSq = available[i].pos.distanceToSquared(available[j].pos);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          pairA = available[i];
          pairB = available[j];
        }
      }
    }

    // Pick a playful multi-Juno interaction!
    const roll = Math.random();
    const clampX = TANK_WIDTH / 2 - 0.85;
    const clampZ = TANK_DEPTH / 2 - 0.65;

    if (roll < 0.34) {
      // Friendly Wave: swim close, face each other, wave enthusiastically + bubble puff!
      const dur = 3.2;
      const midX = THREE.MathUtils.clamp((pairA.pos.x + pairB.pos.x) * 0.5, -clampX + 0.8, clampX - 0.8);
      const midY = THREE.MathUtils.clamp((pairA.pos.y + pairB.pos.y) * 0.5, 0.42, 0.98);
      const midZ = THREE.MathUtils.clamp((pairA.pos.z + pairB.pos.z) * 0.5, -clampZ, clampZ);
      const side = pairA.pos.x <= pairB.pos.x ? -1 : 1;

      pairA.socialAction = 'wave';
      pairA.socialPartnerId = pairB.id;
      pairA.socialDuration = dur;
      pairA.socialTimer = dur;
      pairA.swimTarget.set(midX + side * 0.78, midY, midZ);

      pairB.socialAction = 'wave';
      pairB.socialPartnerId = pairA.id;
      pairB.socialDuration = dur;
      pairB.socialTimer = dur;
      pairB.swimTarget.set(midX - side * 0.78, midY, midZ);

      this.aquarium.spawnBubbleBurst(new THREE.Vector3(midX, midY + 1.0, midZ), 6);
    } else if (roll < 0.64) {
      // Underwater Chat: hover face-to-face, gesture, and trade voicelines!
      const dur = 5.2;
      const midX = THREE.MathUtils.clamp((pairA.pos.x + pairB.pos.x) * 0.5, -clampX + 0.8, clampX - 0.8);
      const midY = THREE.MathUtils.clamp((pairA.pos.y + pairB.pos.y) * 0.5, 0.42, 0.98);
      const midZ = THREE.MathUtils.clamp((pairA.pos.z + pairB.pos.z) * 0.5, -clampZ, clampZ);
      const side = pairA.pos.x <= pairB.pos.x ? -1 : 1;

      pairA.socialAction = 'chat';
      pairA.socialPartnerId = pairB.id;
      pairA.socialDuration = dur;
      pairA.socialTimer = dur;
      pairA.swimTarget.set(midX + side * 0.76, midY, midZ);

      pairB.socialAction = 'chat';
      pairB.socialPartnerId = pairA.id;
      pairB.socialDuration = dur;
      pairB.socialTimer = dur;
      pairB.swimTarget.set(midX - side * 0.76, midY, midZ);

      // First Juno speaks now, partner replies ~2.6s later!
      this.spatialAudio.playRandomVoiceline(pairA.id);
      pairB.pendingReplyTimer = 2.6;
    } else if (roll < 0.84) {
      // Synchronized Joyful Underwater Spin / Pirouette!
      const dur = 2.5;
      for (const [me, other] of [
        [pairA, pairB],
        [pairB, pairA],
      ] as const) {
        me.socialAction = 'spin';
        me.socialPartnerId = other.id;
        me.socialDuration = dur;
        me.socialTimer = dur;
        me.swimTarget.copy(me.pos);
        me.rig.thrusterLeftPos.getWorldPosition(_thrusterWorld);
        this.aquarium.spawnBubbleBurst(_thrusterWorld, 6);
        me.rig.thrusterRightPos.getWorldPosition(_thrusterWorld);
        this.aquarium.spawnBubbleBurst(_thrusterWorld, 6);
      }
    } else {
      // Buddy Follow: pairA gently cruises alongside pairB
      const dur = 5.0;
      pairA.socialAction = 'follow';
      pairA.socialPartnerId = pairB.id;
      pairA.socialDuration = dur;
      pairA.socialTimer = dur;
      pairB.swimTarget.copy(this.pickRandomInteriorPosition(false));
    }
  }

  private updateActors(elapsed: number, delta: number): void {
    const dt = Math.min(delta, 0.05);
    const clampX = TANK_WIDTH / 2 - 0.68;
    const clampZ = TANK_DEPTH / 2 - 0.56;
    const minY = 0.28;
    const maxY = WATER_LEVEL - 1.84;

    this.updateSocialInteractions(dt);

    let speechesDirty = false;

    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i];
      const partner =
        actor.socialPartnerId !== null
          ? this.actors.find((a) => a.id === actor.socialPartnerId) ?? null
          : null;

      // Smooth spawn scale pop-in for newly added Junos
      if (actor.spawnScale < 0.999) {
        actor.spawnScale = THREE.MathUtils.damp(actor.spawnScale, 1.0, 9.5, dt);
        actor.rig.root.scale.setScalar(actor.spawnScale);
      }

      // Decay scared timer
      if (actor.scaredTimer > 0) {
        actor.scaredTimer = Math.max(0, actor.scaredTimer - dt);
      }
      const scaredAmount =
        actor.scaredTimer > 0.85 ? 1 : THREE.MathUtils.smoothstep(actor.scaredTimer, 0, 0.85);

      // Decay speech bubble
      if (actor.speechClearTimer > 0) {
        actor.speechClearTimer -= dt;
        if (actor.speechClearTimer <= 0) {
          actor.isTalking = false;
          if (actor.activeSpeech) {
            actor.activeSpeech = null;
            speechesDirty = true;
          }
        }
      }

      // Update follow target to stay smoothly alongside buddy
      if (actor.socialAction === 'follow' && partner && scaredAmount < 0.1) {
        const offsetSide = actor.id % 2 === 0 ? 0.9 : -0.9;
        actor.swimTarget.set(
          THREE.MathUtils.clamp(partner.pos.x + offsetSide, -clampX, clampX),
          THREE.MathUtils.clamp(partner.pos.y + 0.08, minY, maxY),
          THREE.MathUtils.clamp(partner.pos.z - 0.18, -clampZ, clampZ),
        );
      }

      // If floating snacks are in the tank, calm Junos eagerly swim over to catch the nearest one!
      let chasingSnack = false;
      if (this.snacks.length > 0 && scaredAmount < 0.1) {
        let nearestSnack: FloatingSnack | null = null;
        let nearestDistSq = Infinity;
        for (const s of this.snacks) {
          const dx = s.pos.x - actor.pos.x;
          const dy = s.pos.y - (actor.pos.y + 1.05);
          const dz = s.pos.z - actor.pos.z;
          const dSq = dx * dx + dy * dy + dz * dz;
          if (dSq < nearestDistSq) {
            nearestDistSq = dSq;
            nearestSnack = s;
          }
        }
        if (nearestSnack) {
          chasingSnack = true;
          actor.swimTarget.set(
            THREE.MathUtils.clamp(nearestSnack.pos.x, -clampX, clampX),
            THREE.MathUtils.clamp(nearestSnack.pos.y - 0.95, minY, maxY),
            THREE.MathUtils.clamp(nearestSnack.pos.z, -clampZ, clampZ),
          );
          if (nearestDistSq < 0.34) {
            // Caught the snack!
            const idx = this.snacks.indexOf(nearestSnack);
            if (idx >= 0) {
              this.snacks.splice(idx, 1);
              this.scene.remove(nearestSnack.mesh);
            }
            this.aquarium.spawnBubbleBurst(nearestSnack.pos, 9);
            this.spatialAudio.playPropSfx('snack-catch', nearestSnack.pos);
            if (nearestSnack.isDinoNugget && !actor.isTalking && Math.random() < 0.6) {
              this.spatialAudio.playSpecificVoiceline(actor.id, 'chicken-nuggets');
            }
            if (actor.socialAction === 'none') {
              actor.socialAction = 'wave';
              actor.socialPartnerId = null;
              actor.socialDuration = 1.8;
              actor.socialTimer = 1.8;
            }
          }
        }
      }

      // Autonomous underwater buoyancy & waypoint gliding
      _toTarget.subVectors(actor.swimTarget, actor.pos);
      const dist = _toTarget.length();

      if (scaredAmount > 0.1) {
        actor.vel.multiplyScalar(Math.exp(-3.4 * dt));
      } else if (dist > 0.15) {
        _toTarget.normalize();
        const maxSpd = chasingSnack ? 1.15 : actor.socialAction === 'follow' ? 0.82 : 0.66;
        const desiredSpeed = Math.min(maxSpd, dist * (chasingSnack ? 0.95 : 0.56));
        actor.vel.x = THREE.MathUtils.damp(actor.vel.x, _toTarget.x * desiredSpeed, 2.4, dt);
        actor.vel.y = THREE.MathUtils.damp(actor.vel.y, _toTarget.y * desiredSpeed, 2.4, dt);
        actor.vel.z = THREE.MathUtils.damp(actor.vel.z, _toTarget.z * desiredSpeed, 2.4, dt);
      } else {
        actor.vel.multiplyScalar(Math.exp(-3.0 * dt));
        if (actor.socialAction === 'none') {
          actor.swimPauseTimer -= dt;
          if (actor.swimPauseTimer <= 0) {
            actor.swimTarget.copy(this.pickRandomInteriorPosition(false));
            actor.swimPauseTimer = 2.2 + Math.random() * 3.4;
          }
        }
      }

      // Soft Juno-to-Juno personal-space separation so multiple Junos don't overlap!
      for (let j = 0; j < this.actors.length; j++) {
        if (i === j) continue;
        const other = this.actors[j];
        _sepVec.subVectors(actor.pos, other.pos);
        const sepDistSq = _sepVec.lengthSq();
        const minSpace = 1.05;
        if (sepDistSq > 0.0001 && sepDistSq < minSpace * minSpace) {
          const sepDist = Math.sqrt(sepDistSq);
          const push = ((minSpace - sepDist) / minSpace) * 1.8 * dt;
          _sepVec.divideScalar(sepDist);
          actor.vel.addScaledVector(_sepVec, push);
        }
      }

      // Integrate position & clamp inside glass bounds
      actor.pos.addScaledVector(actor.vel, dt);
      if (actor.pos.x < -clampX || actor.pos.x > clampX) {
        actor.pos.x = THREE.MathUtils.clamp(actor.pos.x, -clampX, clampX);
        actor.vel.x *= -0.4;
      }
      if (actor.pos.z < -clampZ || actor.pos.z > clampZ) {
        actor.pos.z = THREE.MathUtils.clamp(actor.pos.z, -clampZ, clampZ);
        actor.vel.z *= -0.4;
      }
      actor.pos.y = THREE.MathUtils.clamp(actor.pos.y, minY, maxY);

      // Yaw orientation: face social partner during wave/chat, otherwise follow velocity or camera
      let desiredYaw = actor.yaw;
      const horizSpeed = Math.hypot(actor.vel.x, actor.vel.z);

      if (scaredAmount > 0.15) {
        desiredYaw = Math.atan2(
          actor.scaredFocusPoint.x - actor.pos.x,
          actor.scaredFocusPoint.z - actor.pos.z,
        );
      } else if (
        partner &&
        (actor.socialAction === 'wave' || actor.socialAction === 'chat')
      ) {
        // Angle halfway toward partner and slightly toward viewer so both expressions stay visible
        const toPartnerYaw = Math.atan2(partner.pos.x - actor.pos.x, partner.pos.z - actor.pos.z);
        desiredYaw = THREE.MathUtils.clamp(toPartnerYaw * 0.72, -1.15, 1.15);
      } else if (horizSpeed > 0.18) {
        desiredYaw = THREE.MathUtils.clamp(Math.atan2(actor.vel.x, actor.vel.z), -1.25, 1.25);
      } else {
        desiredYaw = THREE.MathUtils.clamp(
          Math.atan2(this.camera.position.x - actor.pos.x, this.camera.position.z - actor.pos.z),
          -1.05,
          1.05,
        );
      }

      let yawDiff = desiredYaw - actor.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      actor.yaw += yawDiff * (1 - Math.exp(-(scaredAmount > 0.2 ? 9.5 : 3.4) * dt));

      actor.rig.root.position.copy(actor.pos);
      actor.rig.root.rotation.y = actor.yaw;

      // Look target: tap point when startled, partner's head during social interactions, otherwise camera
      if (scaredAmount > 0.15) {
        _lookWorld.copy(actor.scaredFocusPoint);
      } else if (partner && actor.socialAction !== 'none') {
        partner.rig.headAnchor.getWorldPosition(_lookWorld);
        _lookWorld.y -= 0.18;
      } else {
        _lookWorld.copy(this.camera.position);
      }

      const socialProgress =
        actor.socialDuration > 0
          ? THREE.MathUtils.clamp(1 - actor.socialTimer / actor.socialDuration, 0, 1)
          : 0;

      actor.rig.update({
        elapsed,
        delta: dt,
        scaredAmount,
        isTalking: actor.isTalking,
        swimSpeed: THREE.MathUtils.clamp(horizSpeed / 0.85, 0, 1),
        lookTargetWorld: _lookWorld,
        socialAction: actor.socialAction,
        socialProgress,
      });

      // Occasional thruster bubbles (extra bubbly during joyful spin!)
      actor.ambientBubbleTimer -= dt;
      if (actor.ambientBubbleTimer <= 0) {
        actor.ambientBubbleTimer =
          actor.socialAction === 'spin'
            ? 0.16
            : scaredAmount > 0.2
              ? 0.24
              : 0.9 + Math.random() * 0.9 * this.actors.length;
        const anchor =
          Math.random() < 0.5 ? actor.rig.thrusterLeftPos : actor.rig.thrusterRightPos;
        anchor.getWorldPosition(_thrusterWorld);
        this.aquarium.spawnBubbleBurst(_thrusterWorld, scaredAmount > 0.2 ? 3 : 1);
      }
    }

    // Update floating feeding snacks (gentle drift downward & fade out on floor)
    for (let i = this.snacks.length - 1; i >= 0; i--) {
      const s = this.snacks[i];
      s.age += dt;
      if (s.pos.y > 0.14) {
        s.pos.y = Math.max(0.14, s.pos.y + s.velY * dt);
        s.pos.x += Math.sin(elapsed * 1.8 + s.phase) * 0.14 * dt;
        s.pos.z += Math.cos(elapsed * 1.5 + s.phase) * 0.1 * dt;
      }
      s.mesh.position.copy(s.pos);
      if (s.isDinoNugget) {
        s.mesh.rotation.y = elapsed * 1.35 + s.phase;
        s.mesh.rotation.x = Math.sin(elapsed * 1.15 + s.phase) * 0.42;
      } else {
        s.mesh.rotation.y = elapsed * 2.2 + s.phase;
        s.mesh.rotation.x = elapsed * 1.4;
      }

      // If a snack lands right next to Winton, Winton happily bounces!
      if (
        this.winton &&
        s.pos.y <= 0.25 &&
        s.pos.distanceToSquared(this.winton.root.position) < 0.85
      ) {
        this.winton.triggerBounce();
        this.aquarium.spawnBubbleBurst(s.pos, 6);
        this.spatialAudio.playPropSfx('snack-catch', s.pos);
        this.scene.remove(s.mesh);
        this.snacks.splice(i, 1);
        continue;
      }

      if (s.age > 16) {
        this.scene.remove(s.mesh);
        this.snacks.splice(i, 1);
      }
    }

    // Update Winton plushie & Overwatch 3D prop decorations
    if (this.winton) {
      this.winton.update(elapsed, dt, this.wintonIsTalking);
    }
    for (const prop of this.decorProps) {
      prop.update(elapsed, dt);
    }
    if (this.wintonSpeechClearTimer > 0) {
      this.wintonSpeechClearTimer -= dt;
      if (this.wintonSpeechClearTimer <= 0) {
        this.wintonIsTalking = false;
        if (this.wintonSpeech) {
          this.wintonSpeech = null;
          speechesDirty = true;
        }
      }
    }

    if (speechesDirty) {
      this.emitSpeeches();
    }
  }

  private updateCameraTransition(delta: number): void {
    if (!this.cameraTransitionActive) return;
    const dt = Math.min(delta, 0.05);
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camGoalPos.x, 5.5, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camGoalPos.y, 5.5, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camGoalPos.z, 5.5, dt);

    this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, _camGoalTarget.x, 5.5, dt);
    this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, _camGoalTarget.y, 5.5, dt);
    this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, _camGoalTarget.z, 5.5, dt);

    if (
      this.camera.position.distanceToSquared(_camGoalPos) < 0.0004 &&
      this.controls.target.distanceToSquared(_camGoalTarget) < 0.0004
    ) {
      this.cameraTransitionActive = false;
    }
  }

  private projectBubblePositions(): void {
    let anyActive = false;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;

    for (const actor of this.actors) {
      if (!actor.activeSpeech) continue;
      anyActive = true;
      actor.rig.headAnchor.getWorldPosition(_bubbleProj);
      _bubbleProj.project(this.camera);

      const inFront = _bubbleProj.z >= -1 && _bubbleProj.z <= 1;
      const rawX = ((_bubbleProj.x + 1) / 2) * width;
      const rawY = ((-_bubbleProj.y + 1) / 2) * height;

      const x = THREE.MathUtils.clamp(rawX, 150, Math.max(150, width - 150));
      const y = THREE.MathUtils.clamp(rawY, 82, Math.max(82, height - 135));

      let coords = this.bubbleCoordMap.get(actor.id);
      if (!coords) {
        coords = { x, y, visible: inFront };
        this.bubbleCoordMap.set(actor.id, coords);
      } else {
        coords.x = x;
        coords.y = y;
        coords.visible = inFront;
      }
    }

    if (this.winton && this.wintonSpeech) {
      anyActive = true;
      this.winton.headAnchor.getWorldPosition(_bubbleProj);
      _bubbleProj.project(this.camera);

      const inFront = _bubbleProj.z >= -1 && _bubbleProj.z <= 1;
      const rawX = ((_bubbleProj.x + 1) / 2) * width;
      const rawY = ((-_bubbleProj.y + 1) / 2) * height;
      const x = THREE.MathUtils.clamp(rawX, 150, Math.max(150, width - 150));
      const y = THREE.MathUtils.clamp(rawY, 82, Math.max(82, height - 135));

      let coords = this.bubbleCoordMap.get(WINTON_EMITTER_ID);
      if (!coords) {
        coords = { x, y, visible: inFront };
        this.bubbleCoordMap.set(WINTON_EMITTER_ID, coords);
      } else {
        coords.x = x;
        coords.y = y;
        coords.visible = inFront;
      }
    }

    if (anyActive) {
      this.callbacks.onBubblePositions(this.bubbleCoordMap);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed || this.isTabHidden) return;

    const delta = this.clock.getDelta();
    const elapsed = this.clock.elapsedTime;

    this.updateCameraTransition(delta);
    this.controls.update();
    this.updateActors(elapsed, delta);
    this.aquarium.update(elapsed, delta);

    this.renderer.render(this.scene, this.camera);
    this.projectBubblePositions();

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('pointerup', this.onPointerUp);
    dom.removeEventListener('pointermove', this.onPointerMove);
    dom.removeEventListener('webglcontextlost', this.onContextLost);
    dom.removeEventListener('webglcontextrestored', this.onContextRestored);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);

    this.controls.removeEventListener('start', this.onControlsStart);
    this.controls.dispose();
    this.spatialAudio.dispose();
    this.aquarium.dispose();
    for (const actor of this.actors) {
      actor.rig.dispose();
    }
    this.actors = [];
    for (const prop of this.decorProps) {
      prop.dispose();
    }
    this.decorProps = [];
    for (const s of this.snacks) {
      this.scene.remove(s.mesh);
    }
    this.snacks = [];
    this.snackGeo.dispose();
    this.snackMats.forEach((m) => m.dispose());
    this.dinoNuggetTemplate?.dispose();
    this.dinoNuggetTemplate = null;
    this.winton?.dispose();
    this.winton = null;
    for (const tpl of this.templateCache.values()) {
      tpl.dispose();
    }
    this.templateCache.clear();
    this.templateLoadPromises.clear();
    this.envRenderTarget.dispose();
    this.renderer.dispose();
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
