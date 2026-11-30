import * as THREE from 'three';
import type { LightingPreset } from '../data/voicelines';
import {
  createCausticTexture,
  createContactShadowTexture,
  createSubstrateTexture,
  createTapRippleTexture,
} from './textures';

export const TANK_WIDTH = 5.6;
export const TANK_HEIGHT = 3.2;
export const TANK_DEPTH = 2.8;
export const WATER_LEVEL = 2.94;

export interface AquariumRig {
  root: THREE.Group;
  glassHitTargets: THREE.Mesh[];
  triggerGlassRipple: (worldPoint: THREE.Vector3, worldNormal: THREE.Vector3) => void;
  spawnBubbleBurst: (origin: THREE.Vector3, count: number) => void;
  applyLightingPreset: (preset: LightingPreset) => void;
  update: (elapsed: number, delta: number) => void;
  dispose: () => void;
}

interface TapRippleState {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
  duration: number;
  active: boolean;
}

interface BubbleParticle {
  x: number;
  y: number;
  z: number;
  vy: number;
  radius: number;
  wobblePhase: number;
  wobbleAmp: number;
  burst: boolean;
}

// Reusable math objects (zero per-frame GC)
const _dummy = new THREE.Object3D();
const _quat = new THREE.Quaternion();
const _zAxis = new THREE.Vector3(0, 0, 1);

export function createAquarium(maxAnisotropy: number, isSoftwareGl: boolean): AquariumRig {
  const root = new THREE.Group();
  root.name = 'AquariumTank';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const halfW = TANK_WIDTH / 2;
  const halfD = TANK_DEPTH / 2;

  // ============================================================================
  // 1. MODERN AQUARIUM CABINET STAND & GALLERY FLOOR GROUNDING
  // ============================================================================
  const standHeight = 2.2;

  // Subtle dark studio floor plane
  const floorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x09111a,
      roughness: 0.85,
      metalness: 0.08,
    }),
  );
  const studioFloor = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(42, 42)), floorMat);
  studioFloor.rotation.x = -Math.PI / 2;
  studioFloor.position.y = -standHeight;
  studioFloor.receiveShadow = true;
  root.add(studioFloor);

  // Soft radial contact shadow under cabinet stand (offset +0.02 to prevent Z-fighting)
  const shadowTex = createContactShadowTexture();
  textures.push(shadowTex);
  const contactShadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    }),
  );
  const contactShadow = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(TANK_WIDTH + 2.8, TANK_DEPTH + 2.4)),
    contactShadowMat,
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = -standHeight + 0.02;
  root.add(contactShadow);

  // Matte obsidian cabinet plinth
  const cabinetMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x131b26,
      roughness: 0.62,
      metalness: 0.18,
    }),
  );
  const cabinetTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x222f40,
      roughness: 0.34,
      metalness: 0.72,
    }),
  );

  const cabinetMain = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(TANK_WIDTH + 0.12, standHeight - 0.12, TANK_DEPTH + 0.12)),
    cabinetMat,
  );
  cabinetMain.position.y = -standHeight / 2 - 0.06;
  cabinetMain.receiveShadow = true;
  cabinetMain.castShadow = true;
  root.add(cabinetMain);

  // Top brushed-metal aquarium pad deck
  const cabinetDeck = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(TANK_WIDTH + 0.18, 0.12, TANK_DEPTH + 0.18)),
    cabinetTrimMat,
  );
  cabinetDeck.position.y = -0.06;
  cabinetDeck.receiveShadow = true;
  root.add(cabinetDeck);

  // Subtle recessed cabinet door seam lines
  const doorSeam = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.02, standHeight - 0.32, 0.02)),
    trackMat(new THREE.MeshBasicMaterial({ color: 0x090e14 })),
  );
  doorSeam.position.set(0, -standHeight / 2 - 0.06, halfD + 0.065);
  root.add(doorSeam);

  // ============================================================================
  // 2. SANDY/PEBBLE AQUARIUM SUBSTRATE FLOOR & ANIMATED UNDERWATER CAUSTICS
  // ============================================================================
  const substrateTex = createSubstrateTexture(maxAnisotropy);
  textures.push(substrateTex);
  const tankFloorMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: substrateTex,
      color: 0xb8d8e0,
      roughness: 0.86,
      metalness: 0.04,
    }),
  );
  const tankFloor = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(TANK_WIDTH - 0.06, TANK_DEPTH - 0.06)),
    tankFloorMat,
  );
  tankFloor.rotation.x = -Math.PI / 2;
  tankFloor.position.y = 0.02;
  tankFloor.receiveShadow = true;
  root.add(tankFloor);

  // Scrolling caustic web projection across tank bottom (offset +0.022 above floor)
  const causticTex1 = createCausticTexture(maxAnisotropy);
  const causticTex2 = causticTex1.clone();
  causticTex2.needsUpdate = true;
  causticTex2.repeat.set(1.7, 1.1);
  textures.push(causticTex1, causticTex2);

  const causticMat1 = trackMat(
    new THREE.MeshBasicMaterial({
      map: causticTex1,
      color: 0x7ef2ff,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const causticPlane1 = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(TANK_WIDTH - 0.08, TANK_DEPTH - 0.08)),
    causticMat1,
  );
  causticPlane1.rotation.x = -Math.PI / 2;
  causticPlane1.position.y = 0.042;
  root.add(causticPlane1);

  const causticMat2 = trackMat(
    new THREE.MeshBasicMaterial({
      map: causticTex2,
      color: 0x7ef2ff,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const causticPlane2 = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(TANK_WIDTH - 0.08, TANK_DEPTH - 0.08)),
    causticMat2,
  );
  causticPlane2.rotation.x = -Math.PI / 2;
  causticPlane2.position.y = 0.062;
  root.add(causticPlane2);

  // Subtle aquatic back tint panel (gives depth while remaining translucent)
  const waterVolumeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x3ecbe6,
      transparent: true,
      opacity: 0.065,
      side: THREE.BackSide,
      depthWrite: false,
    }),
  );
  const waterVolume = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(TANK_WIDTH - 0.08, WATER_LEVEL - 0.04, TANK_DEPTH - 0.08)),
    waterVolumeMat,
  );
  waterVolume.position.y = WATER_LEVEL / 2 + 0.01;
  waterVolume.renderOrder = 2;
  root.add(waterVolume);

  // Subtle volumetric light shafts hanging down through water from LED bar
  const shaftMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x8af4ff,
      transparent: true,
      opacity: 0.055,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const lightShafts: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const shaft = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(1.15, WATER_LEVEL - 0.25)),
      shaftMat,
    );
    shaft.position.set(-1.65 + i * 1.1, WATER_LEVEL * 0.5, -0.35 + (i % 2) * 0.55);
    shaft.rotation.z = -0.14 + (i % 2) * 0.08;
    shaft.rotation.y = (i - 1.5) * 0.16;
    shaft.renderOrder = 3;
    root.add(shaft);
    lightShafts.push(shaft);
  }

  // ============================================================================
  // 3. ANIMATED WATER SURFACE WITH DYNAMIC TAP WAVE
  // ============================================================================
  const waterGeo = trackGeo(
    new THREE.PlaneGeometry(TANK_WIDTH - 0.06, TANK_DEPTH - 0.06, 40, 20),
  );
  waterGeo.rotateX(-Math.PI / 2);
  const baseWaterY = new Float32Array(waterGeo.attributes.position.count);
  for (let i = 0; i < baseWaterY.length; i++) {
    baseWaterY[i] = waterGeo.attributes.position.getY(i);
  }

  const waterSurfaceMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x58d4e8,
      roughness: 0.08,
      metalness: 0.05,
      transparent: true,
      opacity: 0.42,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const waterSurface = new THREE.Mesh(waterGeo, waterSurfaceMat);
  waterSurface.position.y = WATER_LEVEL;
  waterSurface.renderOrder = 8;
  root.add(waterSurface);

  // Subtle bright water meniscus line around the inner glass perimeter
  const meniscusPoints = [
    new THREE.Vector3(-halfW + 0.025, WATER_LEVEL, halfD - 0.025),
    new THREE.Vector3(halfW - 0.025, WATER_LEVEL, halfD - 0.025),
    new THREE.Vector3(halfW - 0.025, WATER_LEVEL, -halfD + 0.025),
    new THREE.Vector3(-halfW + 0.025, WATER_LEVEL, -halfD + 0.025),
    new THREE.Vector3(-halfW + 0.025, WATER_LEVEL, halfD - 0.025),
  ];
  const meniscusGeo = trackGeo(new THREE.BufferGeometry().setFromPoints(meniscusPoints));
  const meniscusMat = trackMat(
    new THREE.LineBasicMaterial({
      color: 0xaef6ff,
      transparent: true,
      opacity: 0.55,
    }),
  );
  root.add(new THREE.Line(meniscusGeo, meniscusMat));

  // ============================================================================
  // 4. OPTICAL GLASS WALLS, SILICONE SEAMS & INTERACTIVE RAYCAST TARGETS
  // ============================================================================
  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xdff8ff,
      roughness: 0.04,
      metalness: 0.02,
      transparent: true,
      opacity: isSoftwareGl ? 0.07 : 0.08,
      clearcoat: 0.85,
      clearcoatRoughness: 0.05,
      ior: 1.5,
      reflectivity: 0.65,
      envMapIntensity: 0.45,
      depthWrite: false,
      side: THREE.FrontSide,
    }),
  );

  // Invisible raycast proxy material for crisp glass tap picking from any angle
  const hitProxyMat = trackMat(
    new THREE.MeshBasicMaterial({
      visible: false,
      side: THREE.FrontSide,
    }),
  );

  const glassHitTargets: THREE.Mesh[] = [];

  const wallConfigs: Array<{
    w: number;
    h: number;
    pos: [number, number, number];
    rotY: number;
    name: string;
  }> = [
    { w: TANK_WIDTH, h: TANK_HEIGHT, pos: [0, TANK_HEIGHT / 2, halfD], rotY: 0, name: 'frontGlass' },
    { w: TANK_WIDTH, h: TANK_HEIGHT, pos: [0, TANK_HEIGHT / 2, -halfD], rotY: Math.PI, name: 'backGlass' },
    { w: TANK_DEPTH, h: TANK_HEIGHT, pos: [halfW, TANK_HEIGHT / 2, 0], rotY: Math.PI / 2, name: 'rightGlass' },
    { w: TANK_DEPTH, h: TANK_HEIGHT, pos: [-halfW, TANK_HEIGHT / 2, 0], rotY: -Math.PI / 2, name: 'leftGlass' },
  ];

  for (const cfg of wallConfigs) {
    const panelGeo = trackGeo(new THREE.PlaneGeometry(cfg.w, cfg.h));
    const visualPanel = new THREE.Mesh(panelGeo, glassMat);
    visualPanel.position.set(...cfg.pos);
    visualPanel.rotation.y = cfg.rotY;
    visualPanel.renderOrder = 10;
    root.add(visualPanel);

    const hitPanel = new THREE.Mesh(panelGeo, hitProxyMat);
    hitPanel.position.set(...cfg.pos);
    hitPanel.rotation.y = cfg.rotY;
    hitPanel.name = cfg.name;
    root.add(hitPanel);
    glassHitTargets.push(hitPanel);
  }

  // Dark aquarium silicone corner edges + slim top/bottom glass edge highlights
  const seamMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x162432,
      roughness: 0.4,
      metalness: 0.55,
    }),
  );
  const cornerPostGeo = trackGeo(new THREE.BoxGeometry(0.036, TANK_HEIGHT + 0.02, 0.036));
  const corners: Array<[number, number]> = [
    [-halfW, -halfD],
    [halfW, -halfD],
    [-halfW, halfD],
    [halfW, halfD],
  ];
  for (const [cx, cz] of corners) {
    const post = new THREE.Mesh(cornerPostGeo, seamMat);
    post.position.set(cx, TANK_HEIGHT / 2, cz);
    root.add(post);
  }

  // Crisp subtle glass edge wireframe outline at top & bottom rims
  const rimEdgeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8be2f0,
      emissive: 0x268ca8,
      emissiveIntensity: 0.35,
      roughness: 0.15,
      metalness: 0.2,
      transparent: true,
      opacity: 0.55,
    }),
  );
  const topRimLongGeo = trackGeo(new THREE.BoxGeometry(TANK_WIDTH + 0.02, 0.022, 0.024));
  const topRimShortGeo = trackGeo(new THREE.BoxGeometry(0.024, 0.022, TANK_DEPTH + 0.02));
  const topFront = new THREE.Mesh(topRimLongGeo, rimEdgeMat);
  topFront.position.set(0, TANK_HEIGHT, halfD);
  const topBack = new THREE.Mesh(topRimLongGeo, rimEdgeMat);
  topBack.position.set(0, TANK_HEIGHT, -halfD);
  const topLeft = new THREE.Mesh(topRimShortGeo, rimEdgeMat);
  topLeft.position.set(-halfW, TANK_HEIGHT, 0);
  const topRight = new THREE.Mesh(topRimShortGeo, rimEdgeMat);
  topRight.position.set(halfW, TANK_HEIGHT, 0);
  root.add(topFront, topBack, topLeft, topRight);

  // ============================================================================
  // 5. OVERHEAD SUSPENDED AQUARIUM LED LIGHT FIXTURE
  // ============================================================================
  const fixtureGroup = new THREE.Group();
  root.add(fixtureGroup);

  const fixtureMetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1d2530,
      roughness: 0.32,
      metalness: 0.82,
    }),
  );
  const ledStripMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdff8ff,
      emissive: 0x9ef0ff,
      emissiveIntensity: 2.2,
      roughness: 0.15,
    }),
  );

  // Main overhead LED bar housing
  const ledBar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(TANK_WIDTH - 0.65, 0.09, 0.38)),
    fixtureMetalMat,
  );
  ledBar.position.set(0, TANK_HEIGHT + 0.34, 0);
  ledBar.castShadow = true;
  fixtureGroup.add(ledBar);

  // Emissive LED lens panel on underside
  const ledDiffuser = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(TANK_WIDTH - 0.85, 0.025, 0.24)),
    ledStripMat,
  );
  ledDiffuser.position.set(0, TANK_HEIGHT + 0.285, 0);
  fixtureGroup.add(ledDiffuser);

  // Left & right brushed steel mounting brackets gripping tank edges
  for (const side of [-1, 1]) {
    const verticalArm = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.036, 0.36, 0.06)),
      fixtureMetalMat,
    );
    verticalArm.position.set(side * (halfW - 0.01), TANK_HEIGHT + 0.17, 0);
    fixtureGroup.add(verticalArm);

    const horizontalArm = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.38, 0.036, 0.06)),
      fixtureMetalMat,
    );
    horizontalArm.position.set(side * (halfW - 0.19), TANK_HEIGHT + 0.34, 0);
    fixtureGroup.add(horizontalArm);

    const clampFoot = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.08, 0.07, 0.14)),
      fixtureMetalMat,
    );
    clampFoot.position.set(side * (halfW - 0.01), TANK_HEIGHT + 0.01, 0);
    fixtureGroup.add(clampFoot);
  }

  // ============================================================================
  // 6. GLASS TAP RIPPLE RING POOL
  // ============================================================================
  const tapRippleTex = createTapRippleTexture(maxAnisotropy);
  textures.push(tapRippleTex);

  const rippleGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
  const tapRipples: TapRippleState[] = [];
  for (let i = 0; i < 4; i++) {
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        map: tapRippleTex,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const mesh = new THREE.Mesh(rippleGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 14;
    root.add(mesh);
    tapRipples.push({ mesh, material: mat, age: 0, duration: 0.72, active: false });
  }
  let nextRippleIdx = 0;
  let waterShockIntensity = 0;
  const waterShockOrigin = new THREE.Vector2(0, 0);

  const triggerGlassRipple = (worldPoint: THREE.Vector3, worldNormal: THREE.Vector3) => {
    const slot = tapRipples[nextRippleIdx];
    nextRippleIdx = (nextRippleIdx + 1) % tapRipples.length;

    slot.active = true;
    slot.age = 0;
    slot.mesh.visible = true;
    slot.mesh.position.copy(worldPoint).addScaledVector(worldNormal, 0.025);
    _quat.setFromUnitVectors(_zAxis, worldNormal);
    slot.mesh.quaternion.copy(_quat);
    slot.mesh.scale.setScalar(0.18);
    slot.material.opacity = 0.95;

    // Trigger wave across top water surface
    waterShockIntensity = 1.0;
    waterShockOrigin.set(worldPoint.x, worldPoint.z);
  };

  // ============================================================================
  // 7. INSTANCED RISING UNDERWATER MICRO-BUBBLES
  // ============================================================================
  const BUBBLE_COUNT = 120;
  const bubbleGeo = trackGeo(new THREE.SphereGeometry(1, 10, 8));
  const bubbleMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xe6fbff,
      roughness: 0.08,
      metalness: 0.05,
      transparent: true,
      opacity: 0.48,
      clearcoat: 1.0,
      depthWrite: false,
    }),
  );
  const bubbleMesh = new THREE.InstancedMesh(bubbleGeo, bubbleMat, BUBBLE_COUNT);
  bubbleMesh.frustumCulled = false;
  bubbleMesh.renderOrder = 7;
  root.add(bubbleMesh);

  const bubbles: BubbleParticle[] = [];
  for (let i = 0; i < BUBBLE_COUNT; i++) {
    const isBurstSlot = i >= 72;
    bubbles.push({
      x: (Math.random() - 0.5) * (TANK_WIDTH - 0.5),
      y: isBurstSlot ? -10 : 0.1 + Math.random() * (WATER_LEVEL - 0.25),
      z: (Math.random() - 0.5) * (TANK_DEPTH - 0.5),
      vy: 0.18 + Math.random() * 0.28,
      radius: 0.012 + Math.random() * 0.022,
      wobblePhase: Math.random() * Math.PI * 2,
      wobbleAmp: 0.004 + Math.random() * 0.008,
      burst: isBurstSlot,
    });
  }
  let burstCursor = 72;

  const spawnBubbleBurst = (origin: THREE.Vector3, count: number) => {
    const n = Math.min(count, BUBBLE_COUNT - 72);
    for (let i = 0; i < n; i++) {
      const b = bubbles[burstCursor];
      burstCursor++;
      if (burstCursor >= BUBBLE_COUNT) burstCursor = 72;

      b.x = origin.x + (Math.random() - 0.5) * 0.35;
      b.y = Math.max(0.12, origin.y + (Math.random() - 0.5) * 0.28);
      b.z = origin.z + (Math.random() - 0.5) * 0.32;
      b.vy = 0.45 + Math.random() * 0.55;
      b.radius = 0.016 + Math.random() * 0.032;
      b.wobblePhase = Math.random() * Math.PI * 2;
      b.wobbleAmp = 0.012 + Math.random() * 0.014;
    }
  };

  // ============================================================================
  // 8. LIGHTING PRESET & PER-FRAME ANIMATION UPDATE
  // ============================================================================
  const applyLightingPreset = (preset: LightingPreset) => {
    ledStripMat.color.setHex(preset.ledColor);
    ledStripMat.emissive.setHex(preset.ledEmissive);
    waterSurfaceMat.color.setHex(preset.waterTint);
    waterVolumeMat.color.setHex(preset.waterTint);
    causticMat1.color.setHex(preset.causticColor);
    causticMat2.color.setHex(preset.causticColor);
    shaftMat.color.setHex(preset.causticColor);
  };

  const update = (elapsed: number, delta: number) => {
    const dt = Math.min(delta, 0.05);

    // 1. Animate scrolling dual-layer caustics
    causticTex1.offset.set(elapsed * 0.035, Math.sin(elapsed * 0.22) * 0.08);
    causticTex2.offset.set(-elapsed * 0.028, elapsed * 0.022);
    causticMat1.opacity = 0.29 + Math.sin(elapsed * 1.3) * 0.05;

    // 2. Subtle swaying volumetric light shafts
    for (let i = 0; i < lightShafts.length; i++) {
      lightShafts[i].rotation.z = -0.14 + Math.sin(elapsed * 0.55 + i * 1.1) * 0.04;
    }

    // 3. Animate water surface waves + decaying glass tap shockwave
    waterShockIntensity = THREE.MathUtils.damp(waterShockIntensity, 0, 2.6, dt);
    const posAttr = waterGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      let wave =
        Math.sin(vx * 2.1 + elapsed * 1.9) * 0.016 +
        Math.cos(vz * 2.6 - elapsed * 1.55) * 0.014 +
        Math.sin((vx + vz) * 1.4 + elapsed * 1.1) * 0.008;

      if (waterShockIntensity > 0.01) {
        const dx = vx - waterShockOrigin.x;
        const dz = vz - waterShockOrigin.y;
        const dist = Math.sqrt(dx * dx + dz * dz);
        wave += Math.sin(dist * 7.5 - elapsed * 16) * 0.045 * waterShockIntensity * Math.exp(-dist * 0.45);
      }
      posAttr.setY(i, baseWaterY[i] + wave);
    }
    posAttr.needsUpdate = true;
    waterGeo.computeVertexNormals();

    // 4. Update expanding glass tap shockwave rings
    for (let i = 0; i < tapRipples.length; i++) {
      const r = tapRipples[i];
      if (!r.active) continue;
      r.age += dt;
      const t = r.age / r.duration;
      if (t >= 1) {
        r.active = false;
        r.mesh.visible = false;
      } else {
        const eased = 1 - Math.pow(1 - t, 3);
        r.mesh.scale.setScalar(0.18 + eased * 1.35);
        r.material.opacity = (1 - t) * (1 - t) * 0.92;
      }
    }

    // 5. Update instanced micro-bubbles
    for (let i = 0; i < BUBBLE_COUNT; i++) {
      const b = bubbles[i];
      if (b.y < -5) {
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0.0001);
        _dummy.updateMatrix();
        bubbleMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      b.y += b.vy * dt;
      const wx = Math.sin(elapsed * 2.6 + b.wobblePhase) * b.wobbleAmp;
      const wz = Math.cos(elapsed * 2.1 + b.wobblePhase) * b.wobbleAmp;

      if (b.y >= WATER_LEVEL - 0.04) {
        if (b.burst) {
          b.y = -10; // retire burst bubble until next spawn
        } else {
          // Respawn ambient micro-bubble gently near bottom
          b.y = 0.08 + Math.random() * 0.25;
          b.x = (Math.random() - 0.5) * (TANK_WIDTH - 0.55);
          b.z = (Math.random() - 0.5) * (TANK_DEPTH - 0.55);
        }
      }

      _dummy.position.set(
        THREE.MathUtils.clamp(b.x + wx, -halfW + 0.1, halfW - 0.1),
        b.y,
        THREE.MathUtils.clamp(b.z + wz, -halfD + 0.1, halfD - 0.1),
      );
      _dummy.scale.setScalar(b.radius);
      _dummy.updateMatrix();
      bubbleMesh.setMatrixAt(i, _dummy.matrix);
    }
    bubbleMesh.instanceMatrix.needsUpdate = true;
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
  };

  return {
    root,
    glassHitTargets,
    triggerGlassRipple,
    spawnBubbleBurst,
    applyLightingPreset,
    update,
    dispose,
  };
}
