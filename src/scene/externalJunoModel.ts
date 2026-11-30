import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const TARGET_JUNO_HEIGHT = 1.72;

/**
 * Resolves a root-relative asset path (e.g. "Models/...") against Vite's BASE_URL
 * so assets work identically on localhost (/) and GitHub Pages (/juno-aquarium/).
 */
function resolveAssetUrl(assetPath: string): string {
  const clean = assetPath.replace(/^\/+/, '');
  const encoded = clean
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  const base = import.meta.env.BASE_URL || './';
  return base.endsWith('/') ? `${base}${encoded}` : `${base}/${encoded}`;
}

export type JunoSocialAction = 'none' | 'wave' | 'chat' | 'spin' | 'follow';

export interface JunoUpdateInput {
  elapsed: number;
  delta: number;
  scaredAmount: number; // 0 = calm, 1 = fully startled
  isTalking: boolean;
  swimSpeed: number; // 0..1 normalized horizontal movement speed
  lookTargetWorld: THREE.Vector3;
  socialAction?: JunoSocialAction;
  socialProgress?: number; // 0..1 normalized progress of current social animation
}

export interface JunoRig {
  root: THREE.Group;
  headAnchor: THREE.Object3D;
  thrusterLeftPos: THREE.Object3D;
  thrusterRightPos: THREE.Object3D;
  update: (input: JunoUpdateInput) => void;
  dispose: () => void;
}

export interface BuiltinJunoModelOption {
  id: 'uravity' | 'classic' | 'freshman';
  label: string;
  url: string;
  fileName: string;
}

export const BUILTIN_JUNO_MODELS: BuiltinJunoModelOption[] = [
  {
    id: 'uravity',
    label: 'Uravity',
    url: '/Models/overwatch_2_-_juno_uravity.glb',
    fileName: 'overwatch_2_-_juno_uravity.glb',
  },
  {
    id: 'classic',
    label: 'Classic OW2',
    url: '/Models/Juno/Juno OW2.fbx',
    fileName: 'Juno OW2.fbx',
  },
  {
    id: 'freshman',
    label: 'Freshman',
    url: '/Models/overwatch-ii-juno-freshman-teo-mihn/source/Raw Files/Juno Freshman Teo Minh.fbx',
    fileName: 'Juno Freshman Teo Minh.fbx',
  },
];

export const DEFAULT_BUILTIN_MODEL_ID: BuiltinJunoModelOption['id'] = 'uravity';

export interface ExternalJunoTemplate {
  name: string;
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
  scaleFactor: number;
  offset: THREE.Vector3;
  dispose: () => void;
}

const _localLook = new THREE.Vector3();
const _qPitch = new THREE.Quaternion();
const _qYaw = new THREE.Quaternion();
const _qRoll = new THREE.Quaternion();
const _parentWorldQuat = new THREE.Quaternion();
const _rootWorldQuatInv = new THREE.Quaternion();
const _relParentQuatInv = new THREE.Quaternion();
const _parentWorldScale = new THREE.Vector3();
const _rootWorldScale = new THREE.Vector3();
const _charDelta = new THREE.Vector3();

/**
 * Lightweight invisible placeholder rig held briefly while a Juno 3D model is fetching.
 */
export function createPlaceholderJunoRig(): JunoRig {
  const root = new THREE.Group();
  root.name = 'JunoLoadingPlaceholder';

  const headAnchor = new THREE.Object3D();
  headAnchor.position.set(0, TARGET_JUNO_HEIGHT + 0.16, 0);
  root.add(headAnchor);

  const thrusterLeftPos = new THREE.Object3D();
  thrusterLeftPos.position.set(-0.18, TARGET_JUNO_HEIGHT * 0.5 + 0.18, -0.22);
  root.add(thrusterLeftPos);

  const thrusterRightPos = new THREE.Object3D();
  thrusterRightPos.position.set(0.18, TARGET_JUNO_HEIGHT * 0.5 + 0.18, -0.22);
  root.add(thrusterRightPos);

  return {
    root,
    headAnchor,
    thrusterLeftPos,
    thrusterRightPos,
    update: () => {},
    dispose: () => {},
  };
}

// ============================================================================
// GLB / GLTF / FBX Loader + Normalization
// ============================================================================
function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      mesh.geometry?.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m) continue;
        const std = m as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.normalMap?.dispose();
        std.roughnessMap?.dispose();
        std.metalnessMap?.dispose();
        std.emissiveMap?.dispose();
        std.aoMap?.dispose();
        m.dispose();
      }
    }
  });
}

async function loadFromSingleBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  manager: THREE.LoadingManager,
  resourceDir: string,
): Promise<{ rawScene: THREE.Object3D; animations: THREE.AnimationClip[] }> {
  const lower = fileName.toLowerCase();

  if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
    const loader = new GLTFLoader(manager);
    const dracoLoader = new DRACOLoader(manager);
    dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
    loader.setDRACOLoader(dracoLoader);

    try {
      const gltf = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>(
        (resolve, reject) => {
          loader.parse(buffer.slice(0), resourceDir, resolve, reject);
        },
      );
      return { rawScene: gltf.scene, animations: gltf.animations ?? [] };
    } finally {
      dracoLoader.dispose();
    }
  }

  if (lower.endsWith('.fbx')) {
    const fbxLoader = new FBXLoader(manager);
    const fbxGroup = fbxLoader.parse(buffer.slice(0), resourceDir);
    return { rawScene: fbxGroup, animations: fbxGroup.animations ?? [] };
  }

  throw new Error(`Unsupported 3D model format: ${fileName}`);
}

/**
 * Removes common Sketchfab/Blender scene-backdrop artifacts (e.g. floor planes or
 * bounding cubes named Plane / Cube / Plane_316 / Cube_317) and unattached Overwatch
 * weapon child entities sitting at the floor origin (Child Entity ...) so they don't
 * float under Juno's boots or skew her bounding-box normalization.
 */
function stripBackdropArtifacts(root: THREE.Object3D): void {
  const toRemove: THREE.Object3D[] = [];
  root.traverse((child) => {
    const name = child.name ?? '';
    if (
      /^(Plane|Cube)(_\d+)?$/i.test(name) ||
      /^Child[\s_]Entity\b/i.test(name) ||
      /(FB937723108D9669|A6BBE4054F3206A7|29B1D237F7A296E3|F3CDA873B926A3C6)/i.test(name)
    ) {
      toRemove.push(child);
      return;
    }
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      if (
        mats.length > 0 &&
        mats.every(
          (m) =>
            m &&
            /^(Plane|Cube|00000000FF17|00000000FF18|00000000FF19)$/i.test(m.name ?? ''),
        )
      ) {
        toRemove.push(mesh);
      }
    }
  });
  for (const obj of toRemove) {
    obj.parent?.remove(obj);
    disposeObject3D(obj);
  }
}

/**
 * Applies curated PBR texture & material overrides for the raw Overwatch DataTool
 * FBX models (Classic OW2 & Freshman), whose FBX files store material hex IDs without
 * internal texture links, and hides their unattached floor-origin Mediblaster meshes.
 */
async function applyBuiltinMaterialOverrides(
  root: THREE.Object3D,
  modelId: BuiltinJunoModelOption['id'],
  maxAnisotropy: number,
): Promise<void> {
  if (modelId === 'uravity') return;

  const texLoader = new THREE.TextureLoader();
  const texCache = new Map<string, Promise<THREE.Texture>>();

  const loadTex = (url: string, isColor: boolean): Promise<THREE.Texture> => {
    const key = `${url}|${isColor ? 'srgb' : 'linear'}`;
    let promise = texCache.get(key);
    if (!promise) {
      promise = texLoader.loadAsync(resolveAssetUrl(url)).then((tex) => {
        tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.anisotropy = maxAnisotropy;
        tex.needsUpdate = true;
        return tex;
      });
      texCache.set(key, promise);
    }
    return promise;
  };

  interface MatSpec {
    kind: 'standard' | 'visor' | 'cornea' | 'hud' | 'hide';
    map?: string;
    normalMap?: string;
    alphaMap?: string;
    roughness?: number;
    metalness?: number;
    alphaTest?: number;
    doubleSide?: boolean;
  }

  const CLASSIC_MAP: Record<string, MatSpec> = {
    '__DEFAULT': {
      kind: 'standard',
      map: '/Models/web_textures/classic/00000004E068.png',
      normalMap: '/Models/web_textures/classic/00000004E06B.png',
      roughness: 0.44,
      metalness: 0.14,
    },
    '00000000FA21': {
      kind: 'standard',
      map: '/Models/web_textures/classic/00000004E068.png',
      normalMap: '/Models/web_textures/classic/00000004E06B.png',
      roughness: 0.42,
      metalness: 0.16,
    },
    '00000000FA23': {
      kind: 'standard',
      map: '/Models/web_textures/classic/00000004E068.png',
      normalMap: '/Models/web_textures/classic/00000004E06B.png',
      roughness: 0.56,
      metalness: 0.04,
    },
    '00000000FA25': {
      kind: 'standard',
      map: '/Models/web_textures/classic/00000004E079.png',
      normalMap: '/Models/web_textures/classic/00000004E07C.png',
      roughness: 0.34,
      metalness: 0.28,
    },
    '00000000E770': {
      kind: 'standard',
      map: '/Models/web_textures/classic/000000049739.png',
      roughness: 0.55,
      metalness: 0.05,
      alphaTest: 0.35,
      doubleSide: true,
    },
    '00000000FA26': {
      kind: 'standard',
      map: '/Models/web_textures/classic/00000004E07F.png',
      roughness: 0.14,
      metalness: 0.04,
    },
    '00000000FA27': { kind: 'visor' },
    '00000000FA22': { kind: 'hud', alphaMap: '/Models/web_textures/classic/00000004E075.png' },
    '00000000FA24': { kind: 'hud', alphaMap: '/Models/web_textures/classic/00000004E075.png' },
    '00000000FA66': { kind: 'hud', alphaMap: '/Models/web_textures/classic/00000004E075.png' },
    '000000008210': { kind: 'cornea' },
    '0000000082FB': { kind: 'cornea' },
    '000000008226': { kind: 'cornea' },
    '00000000FBB8': { kind: 'hide' },
    '00000000FB30': { kind: 'hide' },
    '00000000FBC0': { kind: 'hide' },
  };

  const FRESHMAN_MAP: Record<string, MatSpec> = {
    '00000001262F': {
      kind: 'standard',
      map: '/Models/web_textures/freshman/00000005DAAF.png',
      roughness: 0.52,
      metalness: 0.05,
    },
    '000000012635': {
      kind: 'standard',
      map: '/Models/web_textures/freshman/00000005DAAF.png',
      roughness: 0.44,
      metalness: 0.14,
    },
    '00000001277F': {
      kind: 'standard',
      map: '/Models/web_textures/freshman/00000005FB26.png',
      roughness: 0.34,
      metalness: 0.25,
    },
    '000000012636': {
      kind: 'standard',
      map: '/Models/web_textures/freshman/00000005DAB7.png',
      roughness: 0.55,
      metalness: 0.05,
      alphaTest: 0.35,
      doubleSide: true,
    },
    '000000012631': {
      kind: 'standard',
      map: '/Models/web_textures/freshman/00000005DAB5.png',
      roughness: 0.4,
      metalness: 0.2,
    },
    '000000012790': {
      kind: 'standard',
      map: '/Models/web_textures/freshman/00000005DAB6.png',
      roughness: 0.14,
      metalness: 0.04,
    },
    '000000008210': { kind: 'cornea' },
    '0000000082FB': { kind: 'cornea' },
    '000000008226': { kind: 'cornea' },
    '000000012630': { kind: 'hide' },
    '000000012632': { kind: 'hide' },
    '000000012633': { kind: 'hide' },
  };

  const specTable = modelId === 'classic' ? CLASSIC_MAP : FRESHMAN_MAP;
  const builtMaterials = new Map<string, THREE.Material>();

  const buildMaterial = async (matName: string, spec: MatSpec): Promise<THREE.Material> => {
    const cached = builtMaterials.get(matName);
    if (cached) return cached;

    let mat: THREE.Material;
    if (spec.kind === 'visor') {
      mat = new THREE.MeshPhysicalMaterial({
        name: matName,
        color: 0xdff6ff,
        roughness: 0.08,
        metalness: 0.05,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        envMapIntensity: 1.4,
      });
    } else if (spec.kind === 'cornea') {
      mat = new THREE.MeshPhysicalMaterial({
        name: matName,
        color: 0xffffff,
        roughness: 0.05,
        metalness: 0.0,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.08,
        depthWrite: false,
      });
    } else if (spec.kind === 'hud') {
      const alphaTex = spec.alphaMap ? await loadTex(spec.alphaMap, false) : null;
      mat = new THREE.MeshStandardMaterial({
        name: matName,
        color: 0x66f3ff,
        emissive: 0x2ce6ff,
        emissiveIntensity: 1.35,
        alphaMap: alphaTex,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
    } else {
      const [mapTex, normalTex] = await Promise.all([
        spec.map ? loadTex(spec.map, true) : Promise.resolve(null),
        spec.normalMap ? loadTex(spec.normalMap, false) : Promise.resolve(null),
      ]);
      mat = new THREE.MeshStandardMaterial({
        name: matName,
        color: 0xffffff,
        map: mapTex,
        normalMap: normalTex,
        roughness: spec.roughness ?? 0.45,
        metalness: spec.metalness ?? 0.12,
        alphaTest: spec.alphaTest ?? 0,
        side: spec.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
        envMapIntensity: 0.9,
      });
    }

    builtMaterials.set(matName, mat);
    return mat;
  };

  const meshesToRemove: THREE.Mesh[] = [];
  const meshList: THREE.Mesh[] = [];
  root.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      meshList.push(child as THREE.Mesh);
    }
  });

  for (const mesh of meshList) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const allHidden = mats.length > 0 && mats.every((m) => m && specTable[m.name]?.kind === 'hide');
    if (allHidden) {
      meshesToRemove.push(mesh);
      continue;
    }

    const nextMats = await Promise.all(
      mats.map(async (m) => {
        if (!m) return m;
        const spec = specTable[m.name];
        if (!spec || spec.kind === 'hide') return m;
        const replacement = await buildMaterial(m.name, spec);
        m.dispose();
        return replacement;
      }),
    );

    mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
  }

  for (const m of meshesToRemove) {
    m.parent?.remove(m);
    disposeObject3D(m);
  }
}

export async function loadExternalJunoFromUrl(
  url: string,
  fileName: string,
  displayName: string,
  maxAnisotropy: number,
  builtinModelId?: BuiltinJunoModelOption['id'],
): Promise<ExternalJunoTemplate> {
  const resolvedUrl = resolveAssetUrl(url);
  const res = await fetch(resolvedUrl);
  if (!res.ok) {
    throw new Error(`Could not fetch model "${displayName}" (${res.status})`);
  }
  const buffer = await res.arrayBuffer();
  const lastSlash = resolvedUrl.lastIndexOf('/');
  const resourceDir = lastSlash >= 0 ? resolvedUrl.slice(0, lastSlash + 1) : './';
  return parseExternalJunoModel(
    buffer,
    fileName,
    maxAnisotropy,
    resourceDir,
    displayName,
    builtinModelId,
  );
}

export async function parseExternalJunoModel(
  buffer: ArrayBuffer,
  fileName: string,
  maxAnisotropy: number,
  resourceDir = '',
  overrideDisplayName?: string,
  builtinModelId?: BuiltinJunoModelOption['id'],
): Promise<ExternalJunoTemplate> {
  const displayName = overrideDisplayName ?? fileName;
  const manager = new THREE.LoadingManager();
  manager.addHandler(/\.tga$/i, new TGALoader(manager));
  if (resourceDir) {
    manager.setURLModifier((requestedUrl) => {
      if (/^(blob:|data:|https?:)/i.test(requestedUrl)) {
        return requestedUrl;
      }
      const normalized = requestedUrl.replace(/\\/g, '/');
      if (normalized.startsWith(resourceDir)) {
        return normalized;
      }
      const base = normalized.split('/').pop();
      if (base) {
        return `${resourceDir}${encodeURIComponent(decodeURIComponent(base))}`;
      }
      return requestedUrl;
    });
  }

  const { rawScene, animations } = await loadFromSingleBuffer(buffer, fileName, manager, resourceDir);

  // Strip Sketchfab / Blender floor planes & backdrop cubes before measuring height
  stripBackdropArtifacts(rawScene);

  // Apply curated textures & glass visor/cornea materials for raw Overwatch FBX models
  if (builtinModelId) {
    await applyBuiltinMaterialOverrides(rawScene, builtinModelId, maxAnisotropy);
  }

  // Ensure crisp textures, proper shadows, and underwater PBR reflections
  rawScene.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m) continue;
        const std = m as THREE.MeshStandardMaterial;
        if (std.map) {
          std.map.colorSpace = THREE.SRGBColorSpace;
          std.map.anisotropy = maxAnisotropy;
        }
        if ('envMapIntensity' in std && typeof std.envMapIntensity === 'number') {
          std.envMapIntensity = Math.max(std.envMapIntensity, 0.85);
        }
      }
    }
  });

  // Compute bounding box to auto-normalize any unit scale (mm/cm/m) to aquarium Juno height
  rawScene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rawScene);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const height = size.y > 0.0001 ? size.y : Math.max(size.x, size.z, 1);
  const scaleFactor = TARGET_JUNO_HEIGHT / height;
  const offset = new THREE.Vector3(
    -center.x * scaleFactor,
    -box.min.y * scaleFactor,
    -center.z * scaleFactor,
  );

  return {
    name: displayName.replace(/\.(glb|gltf|fbx)$/i, ''),
    scene: rawScene,
    animations,
    scaleFactor,
    offset,
    dispose: () => {
      disposeObject3D(rawScene);
    },
  };
}

// ============================================================================
// Auto-Rigged & Static External Model Controller (JunoRig interface)
// ============================================================================
interface BoneRecord {
  bone: THREE.Object3D;
  restQuat: THREE.Quaternion;
  restPos: THREE.Vector3;
  // Character-space basis axes expressed in this bone's parent-local frame:
  //   localX = character pitch (+X nods down / swings limb back, -X tilts up / raises arm forward)
  //   localY = character yaw   (+Y turns left, -Y turns right)
  //   localZ = character roll  (+Z tilts CCW / raises right arm out, -Z raises left arm out)
  localX: THREE.Vector3;
  localY: THREE.Vector3;
  localZ: THREE.Vector3;
  // Converts character-space meters into this bone's parent-local translation units
  invParentScale: number;
}

interface DetectedHumanoidBones {
  head: BoneRecord[];
  neck: BoneRecord[];
  spine: BoneRecord[];
  leftUpperArm: BoneRecord[];
  rightUpperArm: BoneRecord[];
  leftForearm: BoneRecord[];
  rightForearm: BoneRecord[];
  leftThigh: BoneRecord[];
  rightThigh: BoneRecord[];
  leftShin: BoneRecord[];
  rightShin: BoneRecord[];
  // Overwatch facial expression bones
  upperEyelids: BoneRecord[];
  lowerEyelids: BoneRecord[];
  eyebrows: BoneRecord[];
  leftMouthCorner: BoneRecord[];
  rightMouthCorner: BoneRecord[];
  smileCheeks: BoneRecord[];
  isOverwatchRig: boolean;
}

function applyCharRotation(
  records: BoneRecord[],
  pitch: number,
  yaw: number,
  roll: number,
): void {
  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    rec.bone.quaternion.copy(rec.restQuat);
    if (yaw !== 0) {
      _qYaw.setFromAxisAngle(rec.localY, yaw);
      rec.bone.quaternion.premultiply(_qYaw);
    }
    if (pitch !== 0) {
      _qPitch.setFromAxisAngle(rec.localX, pitch);
      rec.bone.quaternion.premultiply(_qPitch);
    }
    if (roll !== 0) {
      _qRoll.setFromAxisAngle(rec.localZ, roll);
      rec.bone.quaternion.premultiply(_qRoll);
    }
  }
}

function applyCharTranslation(
  records: BoneRecord[],
  dxMeters: number,
  dyMeters: number,
  dzMeters: number,
): void {
  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const s = rec.invParentScale;
    _charDelta
      .set(0, 0, 0)
      .addScaledVector(rec.localX, dxMeters * s)
      .addScaledVector(rec.localY, dyMeters * s)
      .addScaledVector(rec.localZ, dzMeters * s);
    rec.bone.position.copy(rec.restPos).add(_charDelta);
  }
}

function detectBones(cloned: THREE.Object3D, characterRoot: THREE.Object3D): DetectedHumanoidBones {
  characterRoot.updateMatrixWorld(true);
  characterRoot.getWorldQuaternion(_rootWorldQuatInv).invert();
  characterRoot.getWorldScale(_rootWorldScale);
  const rootScale = Math.max(0.0001, (_rootWorldScale.x + _rootWorldScale.y + _rootWorldScale.z) / 3);

  const found: DetectedHumanoidBones = {
    head: [],
    neck: [],
    spine: [],
    leftUpperArm: [],
    rightUpperArm: [],
    leftForearm: [],
    rightForearm: [],
    leftThigh: [],
    rightThigh: [],
    leftShin: [],
    rightShin: [],
    upperEyelids: [],
    lowerEyelids: [],
    eyebrows: [],
    leftMouthCorner: [],
    rightMouthCorner: [],
    smileCheeks: [],
    isOverwatchRig: false,
  };

  const addRecord = (
    key: Exclude<keyof DetectedHumanoidBones, 'isOverwatchRig'>,
    obj: THREE.Object3D,
  ) => {
    // Skip duplicate nested bones: Overwatch DataTool FBX exports nest identically-named
    // bones 12–24 levels deep (e.g. bone_0011 -> bone_0011 -> ...). Animating only the
    // outermost bone drives every descendant submesh cleanly at 1x instead of multiplying!
    if (obj.parent && obj.parent.name === obj.name) {
      return;
    }

    let parentScale = rootScale;
    if (obj.parent) {
      obj.parent.getWorldQuaternion(_parentWorldQuat);
      _relParentQuatInv.copy(_rootWorldQuatInv).multiply(_parentWorldQuat).invert();
      obj.parent.getWorldScale(_parentWorldScale);
      parentScale = Math.max(
        0.0001,
        (_parentWorldScale.x + _parentWorldScale.y + _parentWorldScale.z) / 3,
      );
    } else {
      _relParentQuatInv.identity();
    }

    found[key].push({
      bone: obj,
      restQuat: obj.quaternion.clone(),
      restPos: obj.position.clone(),
      localX: new THREE.Vector3(1, 0, 0).applyQuaternion(_relParentQuatInv).normalize(),
      localY: new THREE.Vector3(0, 1, 0).applyQuaternion(_relParentQuatInv).normalize(),
      localZ: new THREE.Vector3(0, 0, 1).applyQuaternion(_relParentQuatInv).normalize(),
      invParentScale: rootScale / parentScale,
    });
  };

  cloned.traverse((obj) => {
    const isBone = (obj as THREE.Bone).isBone || /bone|joint|rig|bip/i.test(obj.name);
    if (!isBone || !obj.name) return;
    const n = obj.name.toLowerCase();

    // 1. Overwatch 2 DataTool hex bone IDs (e.g. bone_0011 or bone_0011_229)
    const owMatch = /^bone_([0-9a-f]{4})(?:_\d+)?$/.exec(n);
    if (owMatch) {
      const id = owMatch[1];
      if (id === '0011') {
        found.isOverwatchRig = true;
        addRecord('head', obj);
      } else if (id === '0010') {
        found.isOverwatchRig = true;
        addRecord('neck', obj);
      } else if (id === '0005') {
        found.isOverwatchRig = true;
        addRecord('spine', obj);
      } else if (id === '000d') {
        found.isOverwatchRig = true;
        addRecord('leftUpperArm', obj);
      } else if (id === '000e') {
        found.isOverwatchRig = true;
        addRecord('leftForearm', obj);
      } else if (id === '0036') {
        found.isOverwatchRig = true;
        addRecord('rightUpperArm', obj);
      } else if (id === '0037') {
        found.isOverwatchRig = true;
        addRecord('rightForearm', obj);
      } else if (id === '0055') {
        found.isOverwatchRig = true;
        addRecord('leftThigh', obj);
      } else if (id === '0059') {
        found.isOverwatchRig = true;
        addRecord('leftShin', obj);
      } else if (id === '005f') {
        found.isOverwatchRig = true;
        addRecord('rightThigh', obj);
      } else if (id === '0063') {
        found.isOverwatchRig = true;
        addRecord('rightShin', obj);
      } else if (id === '0399' || id === '0397') {
        // Upper eyelid pivots (right & left)
        addRecord('upperEyelids', obj);
      } else if (id === '0398' || id === '0396') {
        // Lower eyelid pivots (right & left)
        addRecord('lowerEyelids', obj);
      } else if (id === '0013' || id === '0014' || id === '0018' || id === '0019') {
        // Mid & outer eyebrows
        addRecord('eyebrows', obj);
      } else if (id === '03a8' || id === '03b0' || id === '03af') {
        // Left mouth corner (+X)
        addRecord('leftMouthCorner', obj);
      } else if (id === '03b5' || id === '03b3' || id === '03b2') {
        // Right mouth corner (-X)
        addRecord('rightMouthCorner', obj);
      } else if (id === '039e' || id === '039f') {
        // Smile cheeks
        addRecord('smileCheeks', obj);
      }
      return;
    }

    // 2. Standard humanoid / Mixamo / Blender bone names
    if (/(^|[_\s.:-])head($|[_\s.:0-9-])/.test(n) && !/end|top|hair|helmet/.test(n)) {
      addRecord('head', obj);
    } else if (/(^|[_\s.:-])neck($|[_\s.:0-9-])/.test(n)) {
      addRecord('neck', obj);
    } else if (/spine2|chest|upperchest|spine_02|spine1/.test(n)) {
      addRecord('spine', obj);
    } else if (/(left|l[._-]|_l$|\bl\b)/.test(n)) {
      if (/upperarm|upper_arm|arm(?!ature|or)|shoulder_arm/.test(n) && !/fore|lower|hand/.test(n)) {
        addRecord('leftUpperArm', obj);
      } else if (/forearm|lowerarm|lower_arm/.test(n)) {
        addRecord('leftForearm', obj);
      } else if (/thigh|upleg|upperleg|upper_leg/.test(n)) {
        addRecord('leftThigh', obj);
      } else if (/shin|calf|lowerleg|lower_leg|knee/.test(n)) {
        addRecord('leftShin', obj);
      }
    } else if (/(right|r[._-]|_r$|\br\b)/.test(n)) {
      if (/upperarm|upper_arm|arm(?!ature|or)|shoulder_arm/.test(n) && !/fore|lower|hand/.test(n)) {
        addRecord('rightUpperArm', obj);
      } else if (/forearm|lowerarm|lower_arm/.test(n)) {
        addRecord('rightForearm', obj);
      } else if (/thigh|upleg|upperleg|upper_leg/.test(n)) {
        addRecord('rightThigh', obj);
      } else if (/shin|calf|lowerleg|lower_leg|knee/.test(n)) {
        addRecord('rightShin', obj);
      }
    }
  });

  return found;
}

export function createJunoFromTemplate(template: ExternalJunoTemplate): JunoRig {
  const root = new THREE.Group();
  root.name = `ExternalJuno:${template.name}`;

  const bodyPivot = new THREE.Group();
  bodyPivot.position.set(0, TARGET_JUNO_HEIGHT * 0.5, 0);
  root.add(bodyPivot);

  // Clone with SkeletonUtils so SkinnedMeshes support multiple independent Junos
  const cloned = SkeletonUtils.clone(template.scene);
  cloned.scale.setScalar(template.scaleFactor);
  cloned.position.set(
    template.offset.x,
    template.offset.y - TARGET_JUNO_HEIGHT * 0.5,
    template.offset.z,
  );
  bodyPivot.add(cloned);

  // Speech bubble & PositionalAudio anchor right above Juno's helmet
  const headAnchor = new THREE.Object3D();
  headAnchor.position.set(0, TARGET_JUNO_HEIGHT * 0.5 + 0.16, 0);
  bodyPivot.add(headAnchor);

  // Thruster bubble emitter points at Juno's upper back
  const thrusterLeftPos = new THREE.Object3D();
  thrusterLeftPos.position.set(-0.18, 0.18, -0.22);
  bodyPivot.add(thrusterLeftPos);

  const thrusterRightPos = new THREE.Object3D();
  thrusterRightPos.position.set(0.18, 0.18, -0.22);
  bodyPivot.add(thrusterRightPos);

  // Subtle 3D startled panic cues (sweat-drop + radial exclamation ticks) so startled reaction pops visually
  const extraGeos: THREE.BufferGeometry[] = [];
  const extraMats: THREE.Material[] = [];

  const panicGroup = new THREE.Group();
  panicGroup.position.set(0, TARGET_JUNO_HEIGHT * 0.5 - 0.15, 0.05);
  panicGroup.visible = false;
  bodyPivot.add(panicGroup);

  const dropMat = new THREE.MeshPhysicalMaterial({
    color: 0x7ceeff,
    emissive: 0x2cc8ff,
    emissiveIntensity: 0.65,
    roughness: 0.12,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.92,
  });
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xff7b4d });
  extraMats.push(dropMat, sparkMat);

  const dropConeGeo = new THREE.ConeGeometry(0.03, 0.08, 12);
  const dropSphereGeo = new THREE.SphereGeometry(0.03, 12, 10);
  extraGeos.push(dropConeGeo, dropSphereGeo);

  const dropTop = new THREE.Mesh(dropConeGeo, dropMat);
  dropTop.position.set(0.28, 0.14, 0.2);
  const dropBulb = new THREE.Mesh(dropSphereGeo, dropMat);
  dropBulb.position.set(0.28, 0.102, 0.2);
  panicGroup.add(dropTop, dropBulb);

  const sparkGeo = new THREE.CapsuleGeometry(0.0085, 0.058, 4, 6);
  extraGeos.push(sparkGeo);
  for (const ang of [0.45, 0.85, 1.25]) {
    const spark = new THREE.Mesh(sparkGeo, sparkMat);
    spark.position.set(-Math.cos(ang) * 0.42, 0.06 + Math.sin(ang) * 0.42, 0.08);
    spark.rotation.z = ang - Math.PI / 2;
    panicGroup.add(spark);
  }

  // Optional embedded AnimationMixer playback (if the .glb/.fbx includes animations)
  let mixer: THREE.AnimationMixer | null = null;
  if (template.animations.length > 0) {
    mixer = new THREE.AnimationMixer(cloned);
    const idleClip =
      template.animations.find((c) => /idle|float|hover|swim|stand/i.test(c.name)) ??
      template.animations[0];
    const action = mixer.clipAction(idleClip);
    action.play();
  }

  // Detect bones for procedural startled / underwater animation if no embedded clip overrides them
  const bones = detectBones(cloned, bodyPivot);
  const hasEmbeddedAnim = mixer !== null;
  const phaseOffset = Math.random() * Math.PI * 2;
  let smoothScared = 0;
  let headYaw = 0;
  let headPitch = 0;
  let blinkTimer = 2.6 + Math.random() * 2.5;
  let blinkAmount = 0;

  const update = ({
    elapsed,
    delta,
    scaredAmount,
    swimSpeed,
    lookTargetWorld,
    socialAction = 'none',
    socialProgress = 0,
  }: JunoUpdateInput) => {
    const dt = Math.min(delta, 0.05);
    const t = elapsed + phaseOffset;
    smoothScared = THREE.MathUtils.damp(smoothScared, scaredAmount, 9, dt);

    if (mixer) {
      mixer.timeScale = 1 + smoothScared * 0.35;
      mixer.update(dt);
    }

    const isWaving = socialAction === 'wave' && smoothScared < 0.2;
    const isChatting = socialAction === 'chat' && smoothScared < 0.2;
    const isSpinning = socialAction === 'spin' && smoothScared < 0.2;
    const isFollowing = socialAction === 'follow' && smoothScared < 0.2;

    // Smooth 0..1 envelope for social actions so transitions in & out are silky
    const socialEnv =
      socialAction !== 'none' && smoothScared < 0.2
        ? Math.sin(THREE.MathUtils.clamp(socialProgress, 0, 1) * Math.PI)
        : 0;
    const waveWeight = isWaving ? Math.min(1, socialEnv * 2.2) : 0;
    const chatWeight = isChatting ? Math.min(1, socialEnv * 2.2) : 0;
    const spinWeight = isSpinning ? Math.min(1, socialEnv * 2.2) : 0;

    // Whole-body buoyant underwater bobbing, swim lean, joyful spin & gentle startled flinch
    const floatBob = Math.sin(t * 1.45) * 0.045 + (isSpinning ? socialEnv * 0.07 : 0);
    const shiverX = Math.sin(elapsed * 22) * 0.007 * smoothScared;
    const shiverY = Math.cos(elapsed * 19) * 0.005 * smoothScared;
    bodyPivot.position.set(shiverX, TARGET_JUNO_HEIGHT * 0.5 + floatBob + shiverY, 0);

    const calmPitch =
      0.05 +
      swimSpeed * 0.14 +
      (isFollowing ? 0.06 : 0) +
      Math.sin(t * 1.1) * 0.03 -
      waveWeight * 0.04;
    bodyPivot.rotation.x = THREE.MathUtils.lerp(calmPitch, -0.07, smoothScared);
    bodyPivot.rotation.z =
      Math.sin(t * 0.95) * 0.045 * (1 - smoothScared) +
      waveWeight * 0.06 +
      Math.sin(elapsed * 18) * 0.016 * smoothScared;

    // Joyful 360° underwater pirouette during 'spin' interaction
    if (isSpinning) {
      const easedSpin = THREE.MathUtils.smoothstep(socialProgress, 0.05, 0.95);
      bodyPivot.rotation.y = easedSpin * Math.PI * 2;
    } else {
      bodyPivot.rotation.y = THREE.MathUtils.damp(bodyPivot.rotation.y, 0, 8, dt);
    }

    // Subtle panic sweat-drop & sparks when briefly startled
    if (smoothScared > 0.25) {
      panicGroup.visible = true;
      const pop = THREE.MathUtils.clamp((smoothScared - 0.25) / 0.5, 0, 1) * 0.72;
      panicGroup.scale.setScalar(pop);
      panicGroup.position.y = TARGET_JUNO_HEIGHT * 0.5 - 0.15 + Math.sin(elapsed * 10) * 0.009;
    } else {
      panicGroup.visible = false;
    }

    // Procedural bone animation layered cleanly when model is rigged without overriding clips
    if (!hasEmbeddedAnim) {
      if (bones.head.length > 0 || bones.neck.length > 0) {
        _localLook.copy(lookTargetWorld);
        bodyPivot.worldToLocal(_localLook);
        const targetYaw = THREE.MathUtils.clamp(
          Math.atan2(_localLook.x, Math.max(0.4, _localLook.z)),
          -0.46,
          0.46,
        );
        const targetPitch = THREE.MathUtils.clamp(
          -Math.atan2(_localLook.y - 0.45, Math.max(0.8, _localLook.z)),
          -0.22,
          0.22,
        );
        headYaw = THREE.MathUtils.damp(headYaw, targetYaw, smoothScared > 0.3 ? 8 : 4.5, dt);
        headPitch = THREE.MathUtils.damp(headPitch, targetPitch, smoothScared > 0.3 ? 8 : 4.5, dt);

        const chatNod = chatWeight * Math.sin(elapsed * 5.2 + phaseOffset) * 0.11;
        const headRoll =
          Math.sin(t * 0.9) * 0.05 * (1 - smoothScared) +
          waveWeight * 0.14 +
          chatWeight * Math.sin(elapsed * 2.6 + phaseOffset) * 0.07;
        const headShiver = Math.sin(elapsed * 22) * 0.012 * smoothScared;

        if (bones.neck.length > 0) {
          applyCharRotation(
            bones.neck,
            (headPitch + chatNod - smoothScared * 0.03) * 0.35,
            headYaw * 0.35,
            headRoll * 0.35,
          );
        }
        if (bones.head.length > 0) {
          applyCharRotation(
            bones.head,
            (headPitch + chatNod - smoothScared * 0.04) * 0.65,
            headYaw * 0.65 + headShiver,
            headRoll * 0.65,
          );
        }
      }

      // Facial expression: bright open eyes with natural periodic blinks + happy smile
      blinkTimer -= dt;
      if (blinkTimer <= 0) {
        blinkTimer = 3.2 + Math.random() * 3.0;
      }
      const isBlinking = blinkTimer > 0 && blinkTimer < 0.14 && smoothScared < 0.3;
      const targetBlink = isBlinking ? Math.sin((blinkTimer / 0.14) * Math.PI) : 0;
      blinkAmount = THREE.MathUtils.damp(blinkAmount, targetBlink, 28, dt);

      if (bones.upperEyelids.length > 0) {
        const openPitch = THREE.MathUtils.lerp(-0.24, -0.32, smoothScared);
        const lidPitch = THREE.MathUtils.lerp(openPitch, 0.36, blinkAmount);
        applyCharRotation(bones.upperEyelids, lidPitch, 0, 0);
      }

      if (bones.lowerEyelids.length > 0) {
        const lowerPitch = THREE.MathUtils.lerp(0.06, 0.12, smoothScared);
        applyCharRotation(bones.lowerEyelids, lowerPitch, 0, 0);
      }

      if (bones.eyebrows.length > 0) {
        const socialCheer = (waveWeight + chatWeight + spinWeight) * 0.0009;
        const browLift = THREE.MathUtils.lerp(0.0024 + socialCheer, 0.0038, smoothScared);
        applyCharTranslation(bones.eyebrows, 0, browLift, 0);
      }

      if (bones.leftMouthCorner.length > 0 && bones.rightMouthCorner.length > 0) {
        // Extra bright happy smile when waving, chatting, or spinning with another Juno!
        const socialSmileBoost = 1 + Math.min(0.3, (waveWeight + chatWeight + spinWeight) * 0.3);
        const smileStrength = (1 - smoothScared * 0.7) * socialSmileBoost;
        const cornerUp = 0.0046 * smileStrength;
        const cornerOut = 0.0022 * smileStrength;
        const cornerBack = -0.0018 * smileStrength;
        applyCharTranslation(bones.leftMouthCorner, cornerOut, cornerUp, cornerBack);
        applyCharTranslation(bones.rightMouthCorner, -cornerOut, cornerUp, cornerBack);
      }

      if (bones.smileCheeks.length > 0) {
        const cheekLift = 0.0022 * (1 - smoothScared * 0.7);
        applyCharTranslation(bones.smileCheeks, 0, cheekLift, 0);
      }

      if (bones.spine.length > 0) {
        const breathPitch = Math.sin(t * 1.45) * 0.04;
        const swimYaw = Math.sin(t * 1.1) * 0.045 * (1 - smoothScared);
        applyCharRotation(
          bones.spine,
          THREE.MathUtils.lerp(breathPitch, -0.05, smoothScared),
          swimYaw,
          Math.sin(t * 0.95) * 0.03 + waveWeight * 0.05,
        );
      }

      // Arms: relaxed float, friendly right-hand wave, expressive chat gestures, graceful spin, or gentle startle
      if (bones.leftUpperArm.length > 0 && bones.rightUpperArm.length > 0) {
        const gentleFlutter = Math.sin(elapsed * 14) * 0.045;
        const armWave = Math.sin(t * 1.55) * 0.09;
        const calmArmRoll = bones.isOverwatchRig ? -0.45 : -0.15;
        const floatOut = Math.sin(t * 1.35 + 0.6) * 0.07;

        let leftPitch = THREE.MathUtils.lerp(-0.16 + armWave, -0.38 + gentleFlutter, smoothScared);
        let rightPitch = THREE.MathUtils.lerp(-0.16 - armWave, -0.38 - gentleFlutter, smoothScared);
        let leftRoll = THREE.MathUtils.lerp(calmArmRoll + floatOut, -0.12 + gentleFlutter * 0.4, smoothScared);
        let rightRoll = THREE.MathUtils.lerp(-calmArmRoll - floatOut, 0.12 - gentleFlutter * 0.4, smoothScared);

        if (waveWeight > 0.01) {
          // Raise right arm high for a cheerful wave!
          const handWaveSwing = Math.sin(elapsed * 10.5) * 0.18;
          rightPitch = THREE.MathUtils.lerp(rightPitch, -1.45, waveWeight);
          rightRoll = THREE.MathUtils.lerp(rightRoll, -0.35 + handWaveSwing, waveWeight);
          leftPitch = THREE.MathUtils.lerp(leftPitch, -0.18, waveWeight);
        } else if (chatWeight > 0.01) {
          // Expressive open-hand underwater conversation gestures
          const g1 = Math.sin(elapsed * 4.4 + phaseOffset) * 0.16;
          const g2 = Math.cos(elapsed * 3.8 + phaseOffset) * 0.14;
          leftPitch = THREE.MathUtils.lerp(leftPitch, -0.52 + g1, chatWeight);
          rightPitch = THREE.MathUtils.lerp(rightPitch, -0.52 + g2, chatWeight);
          leftRoll = THREE.MathUtils.lerp(leftRoll, -0.22 + g1 * 0.35, chatWeight);
          rightRoll = THREE.MathUtils.lerp(rightRoll, 0.22 - g2 * 0.35, chatWeight);
        } else if (spinWeight > 0.01) {
          // Graceful outstretched arms during underwater pirouette
          leftPitch = THREE.MathUtils.lerp(leftPitch, -0.22, spinWeight);
          rightPitch = THREE.MathUtils.lerp(rightPitch, -0.22, spinWeight);
          leftRoll = THREE.MathUtils.lerp(leftRoll, 0.28, spinWeight);
          rightRoll = THREE.MathUtils.lerp(rightRoll, -0.28, spinWeight);
        }

        applyCharRotation(bones.leftUpperArm, leftPitch, 0, leftRoll);
        applyCharRotation(bones.rightUpperArm, rightPitch, 0, rightRoll);
      }

      if (bones.leftForearm.length > 0 && bones.rightForearm.length > 0) {
        const elbowWave = Math.sin(t * 1.55 - 0.5) * 0.07;
        let leftElbowPitch = THREE.MathUtils.lerp(-0.28 + elbowWave, -0.52, smoothScared);
        let rightElbowPitch = THREE.MathUtils.lerp(-0.28 - elbowWave, -0.52, smoothScared);
        let rightElbowRoll = 0;

        if (waveWeight > 0.01) {
          rightElbowPitch = THREE.MathUtils.lerp(rightElbowPitch, -0.78, waveWeight);
          rightElbowRoll = Math.sin(elapsed * 11) * 0.34 * waveWeight;
        } else if (chatWeight > 0.01) {
          leftElbowPitch = THREE.MathUtils.lerp(
            leftElbowPitch,
            -0.66 + Math.sin(elapsed * 4.4 + phaseOffset + 0.7) * 0.14,
            chatWeight,
          );
          rightElbowPitch = THREE.MathUtils.lerp(
            rightElbowPitch,
            -0.66 + Math.cos(elapsed * 3.8 + phaseOffset + 0.7) * 0.14,
            chatWeight,
          );
        }

        applyCharRotation(bones.leftForearm, leftElbowPitch, 0, 0);
        applyCharRotation(bones.rightForearm, rightElbowPitch, 0, rightElbowRoll);
      }

      // Legs: gentle underwater flutter kick + trailing knee bend, slight tuck when spinning or startled
      if (bones.leftThigh.length > 0 && bones.rightThigh.length > 0) {
        const kickFreq = 2.0 + swimSpeed * 1.5 + (isFollowing ? 0.6 : 0);
        const kickAmp = 0.1 + swimSpeed * 0.11;
        const kick = Math.sin(t * kickFreq) * kickAmp;
        const legInward = bones.isOverwatchRig ? 0.06 : 0;

        const leftThighPitch = THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(-0.08 + kick, -0.26, spinWeight),
          -0.18,
          smoothScared,
        );
        const rightThighPitch = THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(-0.08 - kick, -0.14, spinWeight),
          -0.14,
          smoothScared,
        );

        applyCharRotation(bones.leftThigh, leftThighPitch, 0, legInward);
        applyCharRotation(bones.rightThigh, rightThighPitch, 0, -legInward);
      }

      if (bones.leftShin.length > 0 && bones.rightShin.length > 0) {
        const kickFreq = 2.0 + swimSpeed * 1.5;
        const leftKnee = 0.22 + Math.max(0, Math.sin(t * kickFreq - 0.8)) * (0.16 + swimSpeed * 0.14);
        const rightKnee = 0.22 + Math.max(0, Math.sin(t * kickFreq + Math.PI - 0.8)) * (0.16 + swimSpeed * 0.14);
        applyCharRotation(
          bones.leftShin,
          THREE.MathUtils.lerp(THREE.MathUtils.lerp(leftKnee, 0.56, spinWeight), 0.38, smoothScared),
          0,
          0,
        );
        applyCharRotation(
          bones.rightShin,
          THREE.MathUtils.lerp(THREE.MathUtils.lerp(rightKnee, 0.32, spinWeight), 0.34, smoothScared),
          0,
          0,
        );
      }
    }
  };

  const dispose = () => {
    if (mixer) {
      mixer.stopAllAction();
      mixer.uncacheRoot(cloned);
    }
    extraGeos.forEach((g) => g.dispose());
    extraMats.forEach((m) => m.dispose());
    // Note: cloned shares template geometries/materials, which are disposed when template is replaced
  };

  return {
    root,
    headAnchor,
    thrusterLeftPos,
    thrusterRightPos,
    update,
    dispose,
  };
}
