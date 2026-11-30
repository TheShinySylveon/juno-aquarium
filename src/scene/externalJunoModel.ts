import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { createContactShadowTexture } from './textures';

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
  hitMesh: THREE.Object3D;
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

  const hitMesh = new THREE.Object3D();
  root.add(hitMesh);

  return {
    root,
    headAnchor,
    thrusterLeftPos,
    thrusterRightPos,
    hitMesh,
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
    const [{ FBXLoader }, { TGALoader }] = await Promise.all([
      import('three/addons/loaders/FBXLoader.js'),
      import('three/addons/loaders/TGALoader.js'),
    ]);
    manager.addHandler(/\.tga$/i, new TGALoader(manager));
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
      map: '/Models/web_textures/classic/00000004E068.webp',
      normalMap: '/Models/web_textures/classic/00000004E06B.webp',
      roughness: 0.44,
      metalness: 0.14,
    },
    '00000000FA21': {
      kind: 'standard',
      map: '/Models/web_textures/classic/00000004E068.webp',
      normalMap: '/Models/web_textures/classic/00000004E06B.webp',
      roughness: 0.42,
      metalness: 0.16,
    },
    '00000000FA23': {
      kind: 'standard',
      map: '/Models/web_textures/classic/00000004E068.webp',
      normalMap: '/Models/web_textures/classic/00000004E06B.webp',
      roughness: 0.56,
      metalness: 0.04,
    },
    '00000000FA25': {
      kind: 'standard',
      map: '/Models/web_textures/classic/00000004E079.webp',
      normalMap: '/Models/web_textures/classic/00000004E07C.webp',
      roughness: 0.34,
      metalness: 0.28,
    },
    '00000000E770': {
      kind: 'standard',
      map: '/Models/web_textures/classic/000000049739.webp',
      roughness: 0.55,
      metalness: 0.05,
      alphaTest: 0.35,
      doubleSide: true,
    },
    '00000000FA26': {
      kind: 'standard',
      map: '/Models/web_textures/classic/00000004E07F.webp',
      roughness: 0.14,
      metalness: 0.04,
    },
    '00000000FA27': { kind: 'visor' },
    '00000000FA22': { kind: 'hud', alphaMap: '/Models/web_textures/classic/00000004E075.webp' },
    '00000000FA24': { kind: 'hud', alphaMap: '/Models/web_textures/classic/00000004E075.webp' },
    '00000000FA66': { kind: 'hud', alphaMap: '/Models/web_textures/classic/00000004E075.webp' },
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
      map: '/Models/web_textures/freshman/00000005DAAF.webp',
      roughness: 0.52,
      metalness: 0.05,
    },
    '000000012635': {
      kind: 'standard',
      map: '/Models/web_textures/freshman/00000005DAAF.webp',
      roughness: 0.44,
      metalness: 0.14,
    },
    '00000001277F': {
      kind: 'standard',
      map: '/Models/web_textures/freshman/00000005FB26.webp',
      roughness: 0.34,
      metalness: 0.25,
    },
    '000000012636': {
      kind: 'standard',
      map: '/Models/web_textures/freshman/00000005DAB7.webp',
      roughness: 0.55,
      metalness: 0.05,
      alphaTest: 0.35,
      doubleSide: true,
    },
    '000000012631': {
      kind: 'standard',
      map: '/Models/web_textures/freshman/00000005DAB5.webp',
      roughness: 0.4,
      metalness: 0.2,
    },
    '000000012790': {
      kind: 'standard',
      map: '/Models/web_textures/freshman/00000005DAB6.webp',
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
          std.envMapIntensity = Math.min(std.envMapIntensity, 0.65);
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

export interface AquariumPropRig {
  id: string;
  root: THREE.Group;
  hitMeshes: THREE.Object3D[];
  triggerInteract: () => void;
  update: (elapsed: number, delta: number) => void;
  dispose: () => void;
}

export interface AquariumPropSpec {
  id: string;
  url: string;
  position: [number, number, number];
  rotationY: number;
  targetHeight: number;
  bobAmp?: number;
  swayAmp?: number;
  spinSpeed?: number;
}

export const OVERWATCH_AQUARIUM_PROPS: AquariumPropSpec[] = [
  // --- Left Edge (Hanamura Corner): Sakura Tree -> Torii Gate -> Pachimari ---
  {
    id: 'sakura_tree',
    url: '/Models/decor/sakura_tree.glb',
    position: [-2.12, 0.02, -0.94],
    rotationY: 0.45,
    targetHeight: 1.12,
    swayAmp: 0.018,
  },
  {
    id: 'torii_gate',
    url: '/Models/decor/torii_gate.glb',
    position: [-2.22, 0.02, -0.1],
    rotationY: 1.18,
    targetHeight: 1.04,
  },
  {
    id: 'pachimari',
    url: '/Models/decor/pachimari.glb',
    position: [-2.22, 0.02, 0.78],
    rotationY: -0.92,
    targetHeight: 0.42,
    bobAmp: 0.014,
    swayAmp: 0.038,
  },

  // --- Back Edge: Hanamura Vending -> Dorado Payload -> Loot Box ---
  {
    id: 'hanamura_vending',
    url: '/Models/decor/hanamura_vending.glb',
    position: [-1.24, 0.02, -1.06],
    rotationY: 0.14,
    targetHeight: 0.88,
  },
  {
    id: 'dorado_truck',
    url: '/Models/decor/dorado_truck.glb',
    position: [0.16, 0.02, -0.96],
    rotationY: 0.16,
    targetHeight: 0.72,
  },
  {
    id: 'lootbox',
    url: '/Models/decor/lootbox.glb',
    position: [1.3, 0.02, -1.02],
    rotationY: -0.36,
    targetHeight: 0.44,
  },

  // --- Right Edge (Watchpoint Corner): Spawn Locker -> Hovering Sym Turret -> Winton ---
  {
    id: 'ow_locker',
    url: '/Models/decor/ow_locker.glb',
    position: [2.22, 0.02, -0.92],
    rotationY: -0.62,
    targetHeight: 0.96,
  },
  {
    id: 'sym_turret',
    url: '/Models/decor/sym_turret.glb',
    position: [2.22, 1.14, -0.18],
    rotationY: -0.95,
    targetHeight: 0.3,
    bobAmp: 0.032,
    swayAmp: 0.03,
    spinSpeed: 0.45,
  },
];

/**
 * Loads a real Sketchfab/Overwatch .glb prop model, strips stray backdrop artifacts,
 * normalizes its height and floor alignment, and applies optional subtle underwater motion.
 */
export async function loadAquariumProp(
  spec: AquariumPropSpec,
  maxAnisotropy: number,
): Promise<AquariumPropRig> {
  const resolvedUrl = resolveAssetUrl(spec.url);
  const res = await fetch(resolvedUrl);
  if (!res.ok) {
    throw new Error(`Could not fetch prop "${spec.id}" (${res.status})`);
  }
  const buffer = await res.arrayBuffer();
  const manager = new THREE.LoadingManager();
  const { rawScene } = await loadFromSingleBuffer(buffer, `${spec.id}.glb`, manager, '');

  stripBackdropArtifacts(rawScene);

  const hitMeshes: THREE.Object3D[] = [];
  rawScene.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      hitMeshes.push(mesh);

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m) continue;
        const std = m as THREE.MeshStandardMaterial;
        if (std.map) {
          std.map.colorSpace = THREE.SRGBColorSpace;
          std.map.anisotropy = maxAnisotropy;
        }
        if ('envMapIntensity' in std && typeof std.envMapIntensity === 'number') {
          std.envMapIntensity = Math.min(std.envMapIntensity, 0.65);
        }
      }
    }
  });

  rawScene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rawScene);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const height = size.y > 0.0001 ? size.y : Math.max(size.x, size.z, 1);
  const scaleFactor = spec.targetHeight / height;

  const root = new THREE.Group();
  root.name = `Prop:${spec.id}`;
  root.position.set(...spec.position);
  root.rotation.y = spec.rotationY;

  const motionPivot = new THREE.Group();
  root.add(motionPivot);

  rawScene.scale.setScalar(scaleFactor);
  rawScene.position.set(
    -center.x * scaleFactor,
    -box.min.y * scaleFactor,
    -center.z * scaleFactor,
  );
  motionPivot.add(rawScene);

  // Soft contact shadow directly under grounded props (skip hovering turret)
  let shadowGeo: THREE.PlaneGeometry | null = null;
  let shadowMat: THREE.MeshBasicMaterial | null = null;
  let shadowTex: THREE.CanvasTexture | null = null;
  if (spec.position[1] < 0.15) {
    const footW = Math.max(0.32, size.x * scaleFactor * 1.28);
    const footD = Math.max(0.32, size.z * scaleFactor * 1.28);
    shadowTex = createContactShadowTexture();
    shadowGeo = new THREE.PlaneGeometry(footW, footD);
    shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.y = 0.025;
    root.add(shadowMesh);
  }

  const bobAmp = spec.bobAmp ?? 0;
  const swayAmp = spec.swayAmp ?? 0;
  const spinSpeed = spec.spinSpeed ?? 0;
  const phase = Math.random() * Math.PI * 2;
  let interactBounceVel = 0;
  let interactBounceY = 0;
  let interactPulse = 0;

  const triggerInteract = () => {
    interactBounceVel = spec.id === 'sym_turret' ? 0.35 : 1.55;
    interactPulse = 1.0;
  };

  const update = (elapsed: number, delta: number) => {
    const dt = Math.min(delta, 0.05);
    if (interactBounceY > 0.0005 || Math.abs(interactBounceVel) > 0.005) {
      interactBounceVel -= 10.5 * dt;
      interactBounceY += interactBounceVel * dt;
      if (interactBounceY <= 0) {
        interactBounceY = 0;
        interactBounceVel = Math.abs(interactBounceVel) > 0.35 ? -interactBounceVel * 0.32 : 0;
      }
    }
    if (interactPulse > 0) {
      interactPulse = Math.max(0, interactPulse - dt * 1.8);
    }

    const baseBob = bobAmp > 0 ? Math.sin(elapsed * 1.45 + phase) * bobAmp : 0;
    motionPivot.position.y = baseBob + interactBounceY;

    const baseSway = swayAmp > 0 ? Math.sin(elapsed * 0.95 + phase) * swayAmp : 0;
    const jiggle = interactPulse > 0 ? Math.sin(elapsed * 28) * 0.1 * interactPulse : 0;
    motionPivot.rotation.z = baseSway + jiggle;

    if (spinSpeed !== 0) {
      motionPivot.rotation.y += dt * (spinSpeed + interactPulse * 5.2);
    }

    const squash = interactPulse > 0 ? Math.sin(elapsed * 20) * 0.08 * interactPulse : 0;
    motionPivot.scale.set(1 - squash * 0.5, 1 + squash, 1 - squash * 0.5);
  };

  const dispose = () => {
    disposeObject3D(rawScene);
    shadowGeo?.dispose();
    shadowMat?.dispose();
    shadowTex?.dispose();
  };

  return { id: spec.id, root, hitMeshes, triggerInteract, update, dispose };
}

export interface SnackTemplate {
  scene: THREE.Object3D;
  dispose: () => void;
}

/**
 * Loads the 3D dinosaur chicken nugget GLB template normalized to a cute bite-sized
 * aquarium snack (~0.24m) so Feed drops can clone it instantaneously.
 */
export async function loadDinoNuggetTemplate(maxAnisotropy: number): Promise<SnackTemplate> {
  const TARGET_NUGGET_SIZE = 0.24;
  const resolvedUrl = resolveAssetUrl('/Models/decor/dino_nugget.glb');
  const res = await fetch(resolvedUrl);
  if (!res.ok) {
    throw new Error(`Could not fetch dino nugget (${res.status})`);
  }
  const buffer = await res.arrayBuffer();
  const manager = new THREE.LoadingManager();
  const { rawScene } = await loadFromSingleBuffer(buffer, 'dino_nugget.glb', manager, '');

  stripBackdropArtifacts(rawScene);

  rawScene.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = false;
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
          std.envMapIntensity = Math.min(std.envMapIntensity, 0.55);
        }
      }
    }
  });

  rawScene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rawScene);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const scaleFactor = TARGET_NUGGET_SIZE / maxDim;

  const wrapper = new THREE.Group();
  rawScene.scale.setScalar(scaleFactor);
  rawScene.position.set(
    -center.x * scaleFactor,
    -center.y * scaleFactor,
    -center.z * scaleFactor,
  );
  wrapper.add(rawScene);

  return {
    scene: wrapper,
    dispose: () => disposeObject3D(rawScene),
  };
}

export interface WintonDecorationRig {
  root: THREE.Group;
  headAnchor: THREE.Object3D;
  hitMeshes: THREE.Object3D[];
  triggerBounce: () => void;
  update: (elapsed: number, delta: number, isTalking: boolean) => void;
  dispose: () => void;
}

/**
 * Loads the Winton plushie GLB decoration, normalizes it to a cozy aquarium floor
 * ornament (~0.64m tall), and adds a subtle plushie underwater wobble + talking bounce.
 */
export async function loadWintonDecoration(maxAnisotropy: number): Promise<WintonDecorationRig> {
  const TARGET_WINTON_HEIGHT = 0.64;
  const resolvedUrl = resolveAssetUrl('/Models/winton.glb');
  const res = await fetch(resolvedUrl);
  if (!res.ok) {
    throw new Error(`Could not fetch Winton decoration (${res.status})`);
  }
  const buffer = await res.arrayBuffer();
  const manager = new THREE.LoadingManager();
  const { rawScene } = await loadFromSingleBuffer(buffer, 'winton.glb', manager, '');

  const hitMeshes: THREE.Object3D[] = [];
  rawScene.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      hitMeshes.push(mesh);

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m) continue;
        const std = m as THREE.MeshStandardMaterial;
        if (std.map) {
          std.map.colorSpace = THREE.SRGBColorSpace;
          std.map.anisotropy = maxAnisotropy;
        }
        if ('envMapIntensity' in std && typeof std.envMapIntensity === 'number') {
          std.envMapIntensity = 0.65;
        }
      }
    }
  });

  rawScene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rawScene);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const height = size.y > 0.0001 ? size.y : Math.max(size.x, size.z, 1);
  const scaleFactor = TARGET_WINTON_HEIGHT / height;

  const root = new THREE.Group();
  root.name = 'WintonDecoration';

  const bouncePivot = new THREE.Group();
  root.add(bouncePivot);

  rawScene.scale.setScalar(scaleFactor);
  rawScene.position.set(
    -center.x * scaleFactor,
    -box.min.y * scaleFactor,
    -center.z * scaleFactor,
  );
  bouncePivot.add(rawScene);

  const headAnchor = new THREE.Object3D();
  headAnchor.position.set(0, TARGET_WINTON_HEIGHT + 0.14, 0);
  bouncePivot.add(headAnchor);

  // Soft contact shadow directly under Winton
  const wShadowTex = createContactShadowTexture();
  const wShadowGeo = new THREE.PlaneGeometry(0.86, 0.78);
  const wShadowMat = new THREE.MeshBasicMaterial({
    map: wShadowTex,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  const wShadowMesh = new THREE.Mesh(wShadowGeo, wShadowMat);
  wShadowMesh.rotation.x = -Math.PI / 2;
  wShadowMesh.position.y = 0.008;
  root.add(wShadowMesh);

  let bounceVel = 0;
  let bounceHeight = 0;

  const triggerBounce = () => {
    bounceVel = 1.45;
  };

  const update = (elapsed: number, delta: number, isTalking: boolean) => {
    const dt = Math.min(delta, 0.05);

    // Spring-damped plush bounce when clicked, startled, or speaking
    if (bounceHeight > 0.0005 || Math.abs(bounceVel) > 0.005) {
      bounceVel -= 9.5 * dt;
      bounceHeight += bounceVel * dt;
      if (bounceHeight <= 0) {
        bounceHeight = 0;
        bounceVel = Math.abs(bounceVel) > 0.35 ? -bounceVel * 0.35 : 0;
      }
    }

    const talkBob = isTalking ? Math.abs(Math.sin(elapsed * 8.5)) * 0.032 : 0;
    const talkSquash = isTalking ? Math.sin(elapsed * 8.5) * 0.045 : 0;
    const gentleSway = Math.sin(elapsed * 0.85 + 1.2) * 0.035;

    bouncePivot.position.y = bounceHeight + talkBob;
    bouncePivot.rotation.z = gentleSway + (isTalking ? Math.sin(elapsed * 5.5) * 0.055 : 0);
    bouncePivot.rotation.x = Math.cos(elapsed * 0.7) * 0.02;
    bouncePivot.scale.set(
      1 - talkSquash * 0.5,
      1 + talkSquash,
      1 - talkSquash * 0.5,
    );
  };

  const dispose = () => {
    disposeObject3D(rawScene);
    wShadowGeo.dispose();
    wShadowMat.dispose();
    wShadowTex.dispose();
  };

  return {
    root,
    headAnchor,
    hitMeshes,
    triggerBounce,
    update,
    dispose,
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
  pelvis: BoneRecord[];
  lowerSpine: BoneRecord[];
  midSpine: BoneRecord[];
  head: BoneRecord[];
  neck: BoneRecord[];
  spine: BoneRecord[];
  leftClavicle: BoneRecord[];
  rightClavicle: BoneRecord[];
  leftUpperArm: BoneRecord[];
  rightUpperArm: BoneRecord[];
  leftForearm: BoneRecord[];
  rightForearm: BoneRecord[];
  leftHand: BoneRecord[];
  rightHand: BoneRecord[];
  leftThigh: BoneRecord[];
  rightThigh: BoneRecord[];
  leftShin: BoneRecord[];
  rightShin: BoneRecord[];
  leftFoot: BoneRecord[];
  rightFoot: BoneRecord[];
  // Overwatch facial expression bones
  jaw: BoneRecord[];
  upperEyelids: BoneRecord[];
  lowerEyelids: BoneRecord[];
  eyebrows: BoneRecord[];
  leftMouthCorner: BoneRecord[];
  rightMouthCorner: BoneRecord[];
  smileCheeks: BoneRecord[];
  isOverwatchRig: boolean;
}

/**
 * Multi-harmonic organic wave so underwater buoyancy and limb drift feel fluid
 * and never metronomic/robotic.
 */
function organicWave(t: number, f1: number, f2: number, phase = 0): number {
  return Math.sin(t * f1 + phase) * 0.68 + Math.sin(t * f2 + phase * 1.73 + 0.9) * 0.32;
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
    pelvis: [],
    lowerSpine: [],
    midSpine: [],
    head: [],
    neck: [],
    spine: [],
    leftClavicle: [],
    rightClavicle: [],
    leftUpperArm: [],
    rightUpperArm: [],
    leftForearm: [],
    rightForearm: [],
    leftHand: [],
    rightHand: [],
    leftThigh: [],
    rightThigh: [],
    leftShin: [],
    rightShin: [],
    leftFoot: [],
    rightFoot: [],
    jaw: [],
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
      if (id === '0002') {
        found.isOverwatchRig = true;
        addRecord('pelvis', obj);
      } else if (id === '0003') {
        found.isOverwatchRig = true;
        addRecord('lowerSpine', obj);
      } else if (id === '0004') {
        found.isOverwatchRig = true;
        addRecord('midSpine', obj);
      } else if (id === '0011') {
        found.isOverwatchRig = true;
        addRecord('head', obj);
      } else if (id === '0010') {
        found.isOverwatchRig = true;
        addRecord('neck', obj);
      } else if (id === '0005') {
        found.isOverwatchRig = true;
        addRecord('spine', obj);
      } else if (id === '0050') {
        found.isOverwatchRig = true;
        addRecord('leftClavicle', obj);
      } else if (id === '0035') {
        found.isOverwatchRig = true;
        addRecord('rightClavicle', obj);
      } else if (id === '000d') {
        found.isOverwatchRig = true;
        addRecord('leftUpperArm', obj);
      } else if (id === '000e') {
        found.isOverwatchRig = true;
        addRecord('leftForearm', obj);
      } else if (id === '001c') {
        found.isOverwatchRig = true;
        addRecord('leftHand', obj);
      } else if (id === '0036') {
        found.isOverwatchRig = true;
        addRecord('rightUpperArm', obj);
      } else if (id === '0037') {
        found.isOverwatchRig = true;
        addRecord('rightForearm', obj);
      } else if (id === '003a') {
        found.isOverwatchRig = true;
        addRecord('rightHand', obj);
      } else if (id === '0055') {
        found.isOverwatchRig = true;
        addRecord('leftThigh', obj);
      } else if (id === '0059') {
        found.isOverwatchRig = true;
        addRecord('leftShin', obj);
      } else if (id === '005a') {
        found.isOverwatchRig = true;
        addRecord('leftFoot', obj);
      } else if (id === '005f') {
        found.isOverwatchRig = true;
        addRecord('rightThigh', obj);
      } else if (id === '0063') {
        found.isOverwatchRig = true;
        addRecord('rightShin', obj);
      } else if (id === '0064') {
        found.isOverwatchRig = true;
        addRecord('rightFoot', obj);
      } else if (id === '03bc') {
        addRecord('jaw', obj);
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

  // Invisible lightweight raycast collider for instant direct-click Juno greeting
  const hitGeo = new THREE.CapsuleGeometry(0.28, 1.15, 4, 8);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  extraGeos.push(hitGeo);
  extraMats.push(hitMat);
  const hitMesh = new THREE.Mesh(hitGeo, hitMat);
  hitMesh.position.set(0, 0, 0);
  bodyPivot.add(hitMesh);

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
  let smoothSwim = 0;
  let smoothWave = 0;
  let smoothChat = 0;
  let smoothSpin = 0;
  let smoothFollow = 0;
  let smoothTalking = 0;
  let headYaw = 0;
  let headPitch = 0;
  let prevRootYaw = 0;
  let turnBank = 0;
  let kickPhase = phaseOffset;
  let blinkTimer = 2.6 + Math.random() * 2.5;
  let blinkAmount = 0;

  const update = ({
    elapsed,
    delta,
    scaredAmount,
    isTalking,
    swimSpeed,
    lookTargetWorld,
    socialAction = 'none',
    socialProgress = 0,
  }: JunoUpdateInput) => {
    const dt = Math.min(delta, 0.05);
    const t = elapsed + phaseOffset;

    // Smoothly damped state weights so every animation transition glides like water
    smoothScared = THREE.MathUtils.damp(smoothScared, scaredAmount, 7.5, dt);
    smoothSwim = THREE.MathUtils.damp(smoothSwim, swimSpeed, 3.8, dt);
    smoothTalking = THREE.MathUtils.damp(smoothTalking, isTalking ? 1 : 0, 9.0, dt);

    const socialEnv =
      socialAction !== 'none' && smoothScared < 0.25
        ? Math.sin(THREE.MathUtils.clamp(socialProgress, 0, 1) * Math.PI)
        : 0;
    const rawSocial = Math.min(1, socialEnv * 2.0);
    smoothWave = THREE.MathUtils.damp(smoothWave, socialAction === 'wave' ? rawSocial : 0, 6.5, dt);
    smoothChat = THREE.MathUtils.damp(smoothChat, socialAction === 'chat' ? rawSocial : 0, 5.5, dt);
    smoothSpin = THREE.MathUtils.damp(smoothSpin, socialAction === 'spin' ? rawSocial : 0, 6.0, dt);
    smoothFollow = THREE.MathUtils.damp(smoothFollow, socialAction === 'follow' ? 1 : 0, 4.0, dt);

    // Track yaw turn velocity so Juno banks naturally into underwater turns
    let yawDelta = root.rotation.y - prevRootYaw;
    while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    prevRootYaw = root.rotation.y;
    const targetBank = THREE.MathUtils.clamp(-(yawDelta / Math.max(dt, 0.008)) * 0.12, -0.18, 0.18);
    turnBank = THREE.MathUtils.damp(turnBank, targetBank, 5.0, dt);

    // Continuously integrate flutter-kick phase so speed changes never cause phase jumps!
    const kickRate = 1.65 + smoothSwim * 1.9 + smoothFollow * 0.45;
    kickPhase += dt * kickRate;

    if (mixer) {
      mixer.timeScale = 1 + smoothScared * 0.35;
      mixer.update(dt);
    }

    // Organic multi-harmonic buoyancy & weightless drift
    const breathCycle = organicWave(t, 1.15, 0.47, 0);
    const swayCycle = organicWave(t, 0.72, 0.31, 1.2);
    const contrappostoShift = Math.sin(t * 0.36 + 0.5); // slow ~17s weight-shift between legs

    const floatBob =
      organicWave(t, 1.18, 0.53, 0.2) * 0.052 +
      smoothSpin * 0.065;
    const driftX = organicWave(t, 0.62, 0.29, 2.1) * 0.022 * (1 - smoothScared);
    const shiverX = Math.sin(elapsed * 20) * 0.006 * smoothScared;
    const shiverY = Math.cos(elapsed * 17) * 0.004 * smoothScared;
    bodyPivot.position.set(driftX + shiverX, TARGET_JUNO_HEIGHT * 0.5 + floatBob + shiverY, 0);

    const calmPitch =
      0.06 +
      smoothSwim * 0.18 +
      smoothFollow * 0.05 +
      breathCycle * 0.035 -
      smoothWave * 0.04;
    bodyPivot.rotation.x = THREE.MathUtils.lerp(calmPitch, -0.06, smoothScared);
    bodyPivot.rotation.z =
      (swayCycle * 0.055 + turnBank * 0.85) * (1 - smoothScared) +
      smoothWave * 0.065 +
      Math.sin(elapsed * 16) * 0.014 * smoothScared;

    // Joyful 360° underwater pirouette during 'spin' interaction
    if (socialAction === 'spin' && smoothScared < 0.25) {
      const easedSpin = THREE.MathUtils.smoothstep(socialProgress, 0.04, 0.96);
      bodyPivot.rotation.y = easedSpin * Math.PI * 2;
    } else {
      bodyPivot.rotation.y = THREE.MathUtils.damp(bodyPivot.rotation.y, 0, 7, dt);
    }

    // Subtle panic sweat-drop & sparks when briefly startled
    if (smoothScared > 0.25) {
      panicGroup.visible = true;
      const pop = THREE.MathUtils.clamp((smoothScared - 0.25) / 0.5, 0, 1) * 0.68;
      panicGroup.scale.setScalar(pop);
      panicGroup.position.y = TARGET_JUNO_HEIGHT * 0.5 - 0.15 + Math.sin(elapsed * 10) * 0.008;
    } else {
      panicGroup.visible = false;
    }

    // Procedural full-body fluid underwater animation
    if (!hasEmbeddedAnim) {
      // 1. Pelvis & 3-segment S-curve Spine Wave (hips -> lowerSpine -> midSpine -> chest)
      if (bones.pelvis.length > 0) {
        const hipPitch = -0.04 + organicWave(t, 1.15, 0.47, -0.4) * 0.035 - smoothSwim * 0.05;
        const hipYaw = contrappostoShift * 0.055 + swayCycle * 0.04;
        const hipRoll = contrappostoShift * 0.045 + swayCycle * 0.035 + turnBank * 0.25;
        applyCharRotation(bones.pelvis, hipPitch, hipYaw, hipRoll);
      }

      if (bones.lowerSpine.length > 0) {
        const s1Pitch = organicWave(t, 1.15, 0.47, 0.15) * 0.035 + smoothSwim * 0.04;
        const s1Yaw = organicWave(t, 0.72, 0.31, 0.4) * 0.045;
        const s1Roll = organicWave(t, 0.72, 0.31, 0.4) * 0.035 - contrappostoShift * 0.025;
        applyCharRotation(bones.lowerSpine, s1Pitch, s1Yaw, s1Roll);
      }

      if (bones.midSpine.length > 0) {
        const s2Pitch = organicWave(t, 1.15, 0.47, 0.55) * 0.038 - smoothScared * 0.03;
        const s2Yaw = organicWave(t, 0.72, 0.31, 0.85) * 0.05;
        const s2Roll = organicWave(t, 0.72, 0.31, 0.85) * 0.038 + smoothWave * 0.03;
        applyCharRotation(bones.midSpine, s2Pitch, s2Yaw, s2Roll);
      }

      if (bones.spine.length > 0) {
        const chestPitch =
          organicWave(t, 1.15, 0.47, 0.95) * 0.045 -
          smoothScared * 0.04 +
          smoothChat * Math.sin(elapsed * 2.8 + phaseOffset) * 0.03;
        const chestYaw = organicWave(t, 0.72, 0.31, 1.25) * 0.055 * (1 - smoothScared);
        const chestRoll =
          organicWave(t, 0.72, 0.31, 1.25) * 0.035 +
          smoothWave * 0.05 -
          contrappostoShift * 0.02;
        applyCharRotation(bones.spine, chestPitch, chestYaw, chestRoll);
      }

      // 2. Neck & Head: fluid look tracking + subtle curious tilt + talking nods
      if (bones.head.length > 0 || bones.neck.length > 0) {
        _localLook.copy(lookTargetWorld);
        bodyPivot.worldToLocal(_localLook);
        const targetYaw = THREE.MathUtils.clamp(
          Math.atan2(_localLook.x, Math.max(0.4, _localLook.z)),
          -0.48,
          0.48,
        );
        const targetPitch = THREE.MathUtils.clamp(
          -Math.atan2(_localLook.y - 0.45, Math.max(0.8, _localLook.z)),
          -0.24,
          0.24,
        );
        headYaw = THREE.MathUtils.damp(headYaw, targetYaw, smoothScared > 0.3 ? 7.5 : 3.8, dt);
        headPitch = THREE.MathUtils.damp(headPitch, targetPitch, smoothScared > 0.3 ? 7.5 : 3.8, dt);

        const chatNod =
          (smoothChat * 0.09 + smoothTalking * 0.045) *
          organicWave(elapsed, 4.6, 2.3, phaseOffset);
        const curiousTilt = organicWave(t, 0.65, 0.27, 0.8) * 0.075 * (1 - smoothScared);
        const headRoll =
          curiousTilt +
          smoothWave * 0.15 +
          smoothChat * Math.sin(elapsed * 2.3 + phaseOffset) * 0.075;
        const headShiver = Math.sin(elapsed * 20) * 0.01 * smoothScared;

        if (bones.neck.length > 0) {
          applyCharRotation(
            bones.neck,
            (headPitch + chatNod - smoothScared * 0.025) * 0.38,
            headYaw * 0.38,
            headRoll * 0.35,
          );
        }
        if (bones.head.length > 0) {
          applyCharRotation(
            bones.head,
            (headPitch + chatNod - smoothScared * 0.035) * 0.62,
            headYaw * 0.62 + headShiver,
            headRoll * 0.65,
          );
        }
      }

      // 3. Facial Expression: open eyes, natural periodic blinks, happy smile, talking jaw
      blinkTimer -= dt;
      if (blinkTimer <= 0) {
        blinkTimer = 3.2 + Math.random() * 3.0;
      }
      const isBlinking = blinkTimer > 0 && blinkTimer < 0.15 && smoothScared < 0.3;
      const targetBlink = isBlinking ? Math.sin((blinkTimer / 0.15) * Math.PI) : 0;
      blinkAmount = THREE.MathUtils.damp(blinkAmount, targetBlink, 26, dt);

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
        const socialCheer = (smoothWave + smoothChat + smoothSpin + smoothTalking * 0.4) * 0.0008;
        const browLift = THREE.MathUtils.lerp(0.0024 + socialCheer, 0.0038, smoothScared);
        applyCharTranslation(bones.eyebrows, 0, browLift, 0);
      }

      if (bones.leftMouthCorner.length > 0 && bones.rightMouthCorner.length > 0) {
        const socialSmileBoost =
          1 + Math.min(0.32, (smoothWave + smoothChat + smoothSpin) * 0.32);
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

      if (bones.jaw.length > 0) {
        // Gentle syllable-like jaw movement while speaking a voiceline
        const talkSyllable =
          smoothTalking > 0.02
            ? Math.max(0, Math.sin(elapsed * 12.5) * 0.55 + Math.sin(elapsed * 7.8 + 1.1) * 0.45) *
              0.085 *
              smoothTalking
            : 0;
        const startledGasp = smoothScared * 0.045;
        applyCharRotation(bones.jaw, talkSyllable + startledGasp, 0, 0);
      }

      // 4. Clavicles / Shoulders: organic breathing rise + natural lift when arm raises!
      const leftArmTread = organicWave(t, 1.25, 0.58, 0.3);
      const rightArmTread = organicWave(t, 1.25, 0.58, 2.7); // asymmetric phase!
      const gentleFlutter = Math.sin(elapsed * 13) * 0.04;

      if (bones.leftClavicle.length > 0) {
        const lClavRoll =
          breathCycle * 0.035 +
          leftArmTread * 0.03 +
          smoothChat * 0.05 +
          smoothSpin * 0.08 +
          smoothScared * 0.08;
        const lClavYaw = -leftArmTread * 0.025;
        applyCharRotation(bones.leftClavicle, 0, lClavYaw, lClavRoll);
      }
      if (bones.rightClavicle.length > 0) {
        const rClavRoll =
          -breathCycle * 0.035 -
          rightArmTread * 0.03 -
          smoothWave * 0.16 -
          smoothChat * 0.05 -
          smoothSpin * 0.08 -
          smoothScared * 0.08;
        const rClavYaw = rightArmTread * 0.025;
        applyCharRotation(bones.rightClavicle, 0, rClavYaw, rClavRoll);
      }

      // 5. Upper Arms: weightless asymmetric underwater treading + smooth social gestures
      if (bones.leftUpperArm.length > 0 && bones.rightUpperArm.length > 0) {
        const calmArmRoll = bones.isOverwatchRig ? -0.42 : -0.14;
        const leftFloatOut = organicWave(t, 1.05, 0.44, 0.6) * 0.11;
        const rightFloatOut = organicWave(t, 1.05, 0.44, 3.1) * 0.11;

        let leftPitch = THREE.MathUtils.lerp(
          -0.18 + leftArmTread * 0.15 + smoothSwim * 0.12,
          -0.36 + gentleFlutter,
          smoothScared,
        );
        let rightPitch = THREE.MathUtils.lerp(
          -0.22 + rightArmTread * 0.15 + smoothSwim * 0.12,
          -0.36 - gentleFlutter,
          smoothScared,
        );
        let leftRoll = THREE.MathUtils.lerp(
          calmArmRoll + leftFloatOut + 0.04,
          -0.12 + gentleFlutter * 0.35,
          smoothScared,
        );
        let rightRoll = THREE.MathUtils.lerp(
          -calmArmRoll - rightFloatOut - 0.02,
          0.12 - gentleFlutter * 0.35,
          smoothScared,
        );
        let leftYaw = leftArmTread * 0.08;
        let rightYaw = -rightArmTread * 0.08;

        if (smoothWave > 0.005) {
          const handWaveSwing = Math.sin(elapsed * 9.5) * 0.14;
          rightPitch = THREE.MathUtils.lerp(rightPitch, -1.42, smoothWave);
          rightRoll = THREE.MathUtils.lerp(rightRoll, -0.32 + handWaveSwing, smoothWave);
          rightYaw = THREE.MathUtils.lerp(rightYaw, 0.16, smoothWave);
          leftPitch = THREE.MathUtils.lerp(leftPitch, -0.16, smoothWave);
          leftRoll = THREE.MathUtils.lerp(leftRoll, calmArmRoll - 0.06, smoothWave);
        }
        if (smoothChat > 0.005) {
          const g1 = organicWave(elapsed, 3.8, 1.9, phaseOffset) * 0.18;
          const g2 = organicWave(elapsed, 3.4, 1.7, phaseOffset + 1.8) * 0.16;
          leftPitch = THREE.MathUtils.lerp(leftPitch, -0.5 + g1, smoothChat);
          rightPitch = THREE.MathUtils.lerp(rightPitch, -0.52 + g2, smoothChat);
          leftRoll = THREE.MathUtils.lerp(leftRoll, -0.2 + g1 * 0.35, smoothChat);
          rightRoll = THREE.MathUtils.lerp(rightRoll, 0.2 - g2 * 0.35, smoothChat);
          leftYaw = THREE.MathUtils.lerp(leftYaw, -0.14, smoothChat);
          rightYaw = THREE.MathUtils.lerp(rightYaw, 0.14, smoothChat);
        }
        if (smoothSpin > 0.005) {
          leftPitch = THREE.MathUtils.lerp(leftPitch, -0.26, smoothSpin);
          rightPitch = THREE.MathUtils.lerp(rightPitch, -0.26, smoothSpin);
          leftRoll = THREE.MathUtils.lerp(leftRoll, 0.26, smoothSpin);
          rightRoll = THREE.MathUtils.lerp(rightRoll, -0.26, smoothSpin);
        }

        applyCharRotation(bones.leftUpperArm, leftPitch, leftYaw, leftRoll);
        applyCharRotation(bones.rightUpperArm, rightPitch, rightYaw, rightRoll);
      }

      // 6. Forearms: phase-lagged trailing elbow follow-through in water!
      if (bones.leftForearm.length > 0 && bones.rightForearm.length > 0) {
        const leftElbowLag = organicWave(t, 1.25, 0.58, 0.3 - 0.85) * 0.15;
        const rightElbowLag = organicWave(t, 1.25, 0.58, 2.7 - 0.85) * 0.15;
        let leftElbowPitch = THREE.MathUtils.lerp(-0.34 + leftElbowLag, -0.52, smoothScared);
        let rightElbowPitch = THREE.MathUtils.lerp(-0.38 + rightElbowLag, -0.52, smoothScared);
        let rightElbowRoll = 0;

        if (smoothWave > 0.005) {
          rightElbowPitch = THREE.MathUtils.lerp(rightElbowPitch, -0.76, smoothWave);
          rightElbowRoll = Math.sin(elapsed * 9.5 - 0.55) * 0.32 * smoothWave;
        }
        if (smoothChat > 0.005) {
          leftElbowPitch = THREE.MathUtils.lerp(
            leftElbowPitch,
            -0.68 + organicWave(elapsed, 3.8, 1.9, phaseOffset - 0.6) * 0.16,
            smoothChat,
          );
          rightElbowPitch = THREE.MathUtils.lerp(
            rightElbowPitch,
            -0.68 + organicWave(elapsed, 3.4, 1.7, phaseOffset + 1.2) * 0.16,
            smoothChat,
          );
        }
        if (smoothSpin > 0.005) {
          leftElbowPitch = THREE.MathUtils.lerp(leftElbowPitch, -0.22, smoothSpin);
          rightElbowPitch = THREE.MathUtils.lerp(rightElbowPitch, -0.22, smoothSpin);
        }

        applyCharRotation(bones.leftForearm, leftElbowPitch, 0, 0);
        applyCharRotation(bones.rightForearm, rightElbowPitch, 0, rightElbowRoll);
      }

      // 7. Wrists / Hands: soft phase-lagged underwater hand drag + expressive wave flick!
      if (bones.leftHand.length > 0 && bones.rightHand.length > 0) {
        const leftWristLag = organicWave(t, 1.25, 0.58, 0.3 - 1.55) * 0.22;
        const rightWristLag = organicWave(t, 1.25, 0.58, 2.7 - 1.55) * 0.22;
        const leftWristPitch = 0.08 + leftWristLag;
        let rightWristPitch = 0.08 + rightWristLag;
        let rightWristRoll = 0;

        if (smoothWave > 0.005) {
          rightWristPitch = THREE.MathUtils.lerp(rightWristPitch, -0.12, smoothWave);
          rightWristRoll = Math.sin(elapsed * 9.5 - 1.1) * 0.28 * smoothWave;
        }
        if (smoothChat > 0.005) {
          rightWristPitch = THREE.MathUtils.lerp(
            rightWristPitch,
            -0.14 + Math.sin(elapsed * 3.4) * 0.14,
            smoothChat,
          );
        }

        applyCharRotation(bones.leftHand, leftWristPitch, 0, leftWristLag * 0.35);
        applyCharRotation(bones.rightHand, rightWristPitch, 0, rightWristRoll + rightWristLag * 0.35);
      }

      // 8. Thighs: asymmetric weightless hover pose + smooth flutter kicks
      if (bones.leftThigh.length > 0 && bones.rightThigh.length > 0) {
        const kickAmp = 0.09 + smoothSwim * 0.14;
        const leftKick = Math.sin(kickPhase) * kickAmp;
        const rightKick = Math.sin(kickPhase + Math.PI) * kickAmp;
        const legInward = bones.isOverwatchRig ? 0.055 : 0;

        // Contrapposto hover: one thigh subtly higher/forward while the other trails gracefully
        const leftHoverBase = -0.14 - contrappostoShift * 0.09 + smoothSwim * 0.08;
        const rightHoverBase = -0.06 + contrappostoShift * 0.09 + smoothSwim * 0.08;

        const leftThighPitch = THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(leftHoverBase + leftKick, -0.28, smoothSpin),
          -0.2,
          smoothScared,
        );
        const rightThighPitch = THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(rightHoverBase + rightKick, -0.12, smoothSpin),
          -0.14,
          smoothScared,
        );

        applyCharRotation(bones.leftThigh, leftThighPitch, 0, legInward + contrappostoShift * 0.025);
        applyCharRotation(bones.rightThigh, rightThighPitch, 0, -legInward + contrappostoShift * 0.025);
      }

      // 9. Knees / Shins: phase-lagged trailing knee bend so kicks glide smoothly through water
      if (bones.leftShin.length > 0 && bones.rightShin.length > 0) {
        const leftKneeBase = 0.28 + Math.max(0, contrappostoShift) * 0.16;
        const rightKneeBase = 0.22 + Math.max(0, -contrappostoShift) * 0.16;
        const leftKneeKick = Math.max(0, Math.sin(kickPhase - 0.85)) * (0.16 + smoothSwim * 0.18);
        const rightKneeKick =
          Math.max(0, Math.sin(kickPhase + Math.PI - 0.85)) * (0.16 + smoothSwim * 0.18);

        applyCharRotation(
          bones.leftShin,
          THREE.MathUtils.lerp(
            THREE.MathUtils.lerp(leftKneeBase + leftKneeKick, 0.62, smoothSpin),
            0.4,
            smoothScared,
          ),
          0,
          0,
        );
        applyCharRotation(
          bones.rightShin,
          THREE.MathUtils.lerp(
            THREE.MathUtils.lerp(rightKneeBase + rightKneeKick, 0.3, smoothSpin),
            0.32,
            smoothScared,
          ),
          0,
          0,
        );
      }

      // 10. Ankles / Space Boots: gently pointed & weightless with phase-lagged water drag!
      if (bones.leftFoot.length > 0 && bones.rightFoot.length > 0) {
        const leftAnkle = 0.24 + Math.sin(kickPhase - 1.45) * (0.14 + smoothSwim * 0.14);
        const rightAnkle = 0.24 + Math.sin(kickPhase + Math.PI - 1.45) * (0.14 + smoothSwim * 0.14);
        applyCharRotation(bones.leftFoot, leftAnkle, 0, 0);
        applyCharRotation(bones.rightFoot, rightAnkle, 0, 0);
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
    hitMesh,
    update,
    dispose,
  };
}
