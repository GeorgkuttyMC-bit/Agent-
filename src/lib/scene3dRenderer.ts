import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  AnimationEffectType,
  AspectRatio,
  CameraMotion,
  CharacterActorSpec,
  CharacterScenePlan,
  DrawingStyle,
  PresenterCostumePreset,
  SceneAnimationPlan,
  ScenePromptAsset,
  SceneStoryObject,
  StoryboardScene,
} from '../types/pipeline';
import {
  buildExactFacePortraitRig,
  drawEnvironmentEffect,
  drawRealisticCinemaPass,
  type ExactFacePortraitRig,
} from './canvasEffects';

// Pre-allocated math helpers (zero GC inside animation loop)
const _camPos = new THREE.Vector3();
const _lookAt = new THREE.Vector3();
const _projVec = new THREE.Vector3();

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * clamp(t, 0, 1)) - 1) / 2;
}

function sanitizeColorHex(hex: string | undefined, fallback: string): string {
  const clean = (hex || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(clean) ? clean : fallback;
}

function normalize3dStyle(style: string | undefined): DrawingStyle {
  if (style === 'clay-3d' || style === 'watercolor-2d') return 'clay-3d';
  if (style === 'cel-3d' || style === 'cel-cartoon') return 'cel-3d';
  if (style === 'cinematic-cgi' || style === 'chalk-sketch') return 'cinematic-cgi';
  return 'stylized-pbr';
}

interface SharedThreeRuntime {
  renderer: THREE.WebGLRenderer;
  envMap: THREE.Texture;
  isSoftwareGl: boolean;
  maxAnisotropy: number;
  width: number;
  height: number;
}

let cachedRuntime: SharedThreeRuntime | null = null;
let webglUnavailable = false;

function detectSoftwareGl(): boolean {
  try {
    const testCanvas = document.createElement('canvas');
    const gl = testCanvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function getSharedRuntime(width: number, height: number): SharedThreeRuntime | null {
  if (webglUnavailable) return null;

  if (!cachedRuntime) {
    try {
      const isSoftwareGl = detectSoftwareGl();
      const renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
        alpha: true,
      });
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      const envRT = pmrem.fromScene(roomEnv, 0.04);
      pmrem.dispose();
      roomEnv.dispose();

      cachedRuntime = {
        renderer,
        envMap: envRT.texture,
        isSoftwareGl,
        maxAnisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1),
        width,
        height,
      };
    } catch {
      webglUnavailable = true;
      return null;
    }
  }

  if (cachedRuntime.width !== width || cachedRuntime.height !== height) {
    cachedRuntime.renderer.setSize(width, height, false);
    cachedRuntime.width = width;
    cachedRuntime.height = height;
  }
  return cachedRuntime;
}

function createProceduralGridTileTexture(
  baseHex: string,
  lineHex: string,
  repeatX: number,
  repeatY: number,
  maxAniso: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle organic grain
  for (let i = 0; i < 650; i++) {
    const x = (i * 73) % 256;
    const y = (i * 137) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.045)';
    ctx.fillRect(x, y, 3, 3);
  }

  ctx.strokeStyle = lineHex;
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, 253, 253);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(128, 0);
  ctx.lineTo(128, 256);
  ctx.moveTo(0, 128);
  ctx.lineTo(256, 128);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAniso;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  g.addColorStop(0, 'rgba(6, 9, 16, 0.56)');
  g.addColorStop(0.55, 'rgba(6, 9, 16, 0.24)');
  g.addColorStop(1, 'rgba(6, 9, 16, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSkyDome(
  topHex: string,
  midHex: string,
  bottomHex: string
): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, topHex);
  grad.addColorStop(0.5, midHex);
  grad.addColorStop(0.72, bottomHex);
  grad.addColorStop(1, bottomHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.SphereGeometry(68, 24, 16);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  return new THREE.Mesh(geo, mat);
}

interface AnimatedRig3D {
  root: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  leftForearm: THREE.Group;
  rightArm: THREE.Group;
  rightForearm: THREE.Group;
  leftLeg: THREE.Group;
  leftShin: THREE.Group;
  rightLeg: THREE.Group;
  rightShin: THREE.Group;
  eyelids: THREE.Mesh[];
  eyebrows: THREE.Mesh[];
  mouthJaw: THREE.Group;
  photoJawMesh?: THREE.Mesh;
  photoJawBaseY?: number;
  spec: CharacterActorSpec;
  baseX: number;
  baseZ: number;
  baseRotY: number;
  localLight?: THREE.PointLight;
}

interface AnimatedStoryProp3D {
  group: THREE.Group;
  kind: SceneStoryObject['kind'];
  spinParts: THREE.Object3D[];
  bobParts: THREE.Object3D[];
  flickerParts: THREE.Object3D[];
  localLight?: THREE.PointLight;
}

function makeMaterial(
  style: DrawingStyle,
  params: THREE.MeshStandardMaterialParameters & { clearcoat?: number; clearcoatRoughness?: number }
): THREE.MeshStandardMaterial {
  const baseRough = params.roughness ?? 0.52;
  const roughness =
    style === 'clay-3d'
      ? Math.max(0.76, baseRough + 0.2)
      : style === 'cinematic-cgi'
        ? Math.max(0.14, baseRough - 0.12)
        : baseRough;
  const metalness = style === 'clay-3d' ? Math.min(0.25, params.metalness ?? 0) : params.metalness ?? 0.08;

  if (style === 'cinematic-cgi' || (params.clearcoat && params.clearcoat > 0)) {
    return new THREE.MeshPhysicalMaterial({
      ...params,
      roughness,
      metalness,
      clearcoat: params.clearcoat ?? 0.45,
      clearcoatRoughness: params.clearcoatRoughness ?? 0.2,
    });
  }
  return new THREE.MeshStandardMaterial({
    ...params,
    roughness,
    metalness,
  });
}

function build3dCharacterRig(
  spec: CharacterActorSpec,
  idx: number,
  totalChars: number,
  style: DrawingStyle,
  contactTex: THREE.CanvasTexture,
  accentColor: string,
  faceRig: ExactFacePortraitRig | null = null,
  defaultCostumePreset?: PresenterCostumePreset
): AnimatedRig3D {
  const root = new THREE.Group();
  const spreadX =
    typeof spec.poseX === 'number' && Number.isFinite(spec.poseX)
      ? (clamp(spec.poseX, 0.18, 0.82) - 0.5) * 6.8
      : totalChars === 1
        ? 0
        : idx === 0
          ? -1.65
          : 1.65;
  const baseZ = idx === 0 ? 0.35 : -0.45;
  const baseRotY = spec.facing === 'left' ? -0.42 : 0.42;
  root.position.set(spreadX, 0, baseZ);
  root.rotation.y = baseRotY;

  // Soft contact shadow grounded on y = 0.012
  const shadowDisc = new THREE.Mesh(
    new THREE.PlaneGeometry(1.75, 1.75),
    new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.78,
    })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.015;
  root.add(shadowDisc);

  const activeCostume: PresenterCostumePreset =
    spec.costumePreset || defaultCostumePreset || 'exact-photo';

  const costumeTheme: Record<
    PresenterCostumePreset,
    { outfit: string; sleeve: string; pants: string; accent: string; shoe: string }
  > = {
    'exact-photo': {
      outfit: faceRig?.sampledOutfitHex || sanitizeColorHex(spec.outfitColor, '#2563EB'),
      sleeve: faceRig?.sampledSleeveHex || faceRig?.sampledOutfitHex || sanitizeColorHex(spec.outfitColor, '#2563EB'),
      pants: spec.outfitStyle === 'drape' ? '#F5ECD5' : '#1E293B',
      accent: accentColor,
      shoe: '#1F1612',
    },
    'executive-suit': {
      outfit: '#1E293B',
      sleeve: '#1E293B',
      pants: '#0F172A',
      accent: '#3B82F6',
      shoe: '#17110E',
    },
    'casual-shirt': {
      outfit: '#2563EB',
      sleeve: '#2563EB',
      pants: '#334155',
      accent: '#F59E0B',
      shoe: '#27272A',
    },
    'hoodie-creator': {
      outfit: '#374151',
      sleeve: '#374151',
      pants: '#111827',
      accent: '#10B981',
      shoe: '#E2E8F0',
    },
    'lab-coat': {
      outfit: '#F1F5F9',
      sleeve: '#F1F5F9',
      pants: '#1E293B',
      accent: '#0284C7',
      shoe: '#18181B',
    },
    'traditional-kasavu': {
      outfit: '#FAF5E8',
      sleeve: '#FAF5E8',
      pants: '#F7F0DC',
      accent: '#D97706',
      shoe: '#451A03',
    },
    'academic-robe': {
      outfit: '#312E81',
      sleeve: '#312E81',
      pants: '#1E1B4B',
      accent: '#F59E0B',
      shoe: '#111827',
    },
    'explorer-jacket': {
      outfit: '#785A3C',
      sleeve: '#785A3C',
      pants: '#4B5340',
      accent: '#D97706',
      shoe: '#3B2818',
    },
  };

  const theme = costumeTheme[activeCostume] || costumeTheme['exact-photo'];
  const skinHex = faceRig?.sampledSkinHex || sanitizeColorHex(spec.skinTone, '#D99B72');
  const outfitHex = theme.outfit;
  const sleeveHex = theme.sleeve;
  const hairHex = sanitizeColorHex(spec.hairColor, '#1F2937');
  const outfitStyle =
    spec.outfitStyle ||
    (spec.archetype === 'priest' || spec.archetype === 'mystic'
      ? 'robe'
      : spec.archetype === 'warrior'
        ? 'armor'
        : 'tunic');

  const skinMat = makeMaterial(style, { color: skinHex, roughness: 0.48, metalness: 0.02, clearcoat: 0.1 });
  const clothMat = makeMaterial(style, {
    color: outfitHex,
    roughness: outfitStyle === 'armor' ? 0.25 : 0.72,
    metalness: outfitStyle === 'armor' ? 0.85 : 0.04,
  });
  const sleeveMat = makeMaterial(style, { color: sleeveHex, roughness: 0.72, metalness: 0.04 });
  const trimMat = makeMaterial(style, { color: theme.accent, roughness: 0.28, metalness: 0.68 });
  const pantsMat = makeMaterial(style, {
    color: outfitStyle === 'robe' || outfitStyle === 'drape' ? outfitHex : theme.pants,
    roughness: 0.74,
    metalness: 0.04,
  });
  const bootMat = makeMaterial(style, { color: theme.shoe, roughness: 0.36, metalness: 0.14, clearcoat: 0.22 });
  const hairMat = makeMaterial(style, { color: hairHex, roughness: 0.76, metalness: 0.04 });

  const pelvis = new THREE.Group();
  pelvis.position.y = 0.96;
  root.add(pelvis);

  // Pelvis / belt
  const hipMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.245, 0.22, 18), pantsMat);
  hipMesh.castShadow = true;
  hipMesh.receiveShadow = true;
  pelvis.add(hipMesh);

  const beltMat =
    activeCostume === 'traditional-kasavu'
      ? makeMaterial(style, { color: '#D97706', roughness: 0.28, metalness: 0.72 })
      : makeMaterial(style, { color: '#1F2937', roughness: 0.42, metalness: 0.2 });
  const beltMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.242, 0.242, 0.06, 18), beltMat);
  beltMesh.position.y = 0.08;
  pelvis.add(beltMesh);

  // Helper to build anatomically proportioned 2-bone walking leg with rounded shoe
  const buildLeg = (side: -1 | 1): { thigh: THREE.Group; shin: THREE.Group } => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.135, -0.06, 0);

    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.076, 0.44, 16), pantsMat);
    upper.position.y = -0.22;
    upper.castShadow = true;
    thigh.add(upper);

    const kneeSphere = new THREE.Mesh(new THREE.SphereGeometry(0.078, 12, 12), pantsMat);
    kneeSphere.position.y = -0.44;
    thigh.add(kneeSphere);

    const shin = new THREE.Group();
    shin.position.y = -0.44;
    thigh.add(shin);

    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.058, 0.38, 16), pantsMat);
    lower.position.y = -0.19;
    lower.castShadow = true;
    shin.add(lower);

    if (activeCostume === 'traditional-kasavu') {
      const zariHem = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.064, 0.045, 14), trimMat);
      zariHem.position.y = -0.34;
      shin.add(zariHem);
    }

    // Contoured rounded shoe (heel + midsole + toe cap)
    const shoeGroup = new THREE.Group();
    shoeGroup.position.set(0, -0.41, 0.03);
    const heel = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.06, 0.09, 12), bootMat);
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), bootMat);
    toe.scale.set(0.95, 0.65, 1.55);
    toe.position.set(0, -0.01, 0.08);
    const sole = new THREE.Mesh(
      new THREE.BoxGeometry(0.115, 0.024, 0.24),
      makeMaterial(style, { color: activeCostume === 'hoodie-creator' ? '#F8FAFC' : '#0F172A', roughness: 0.7 })
    );
    sole.position.set(0, -0.04, 0.055);
    heel.castShadow = true;
    toe.castShadow = true;
    shoeGroup.add(heel, toe, sole);
    shin.add(shoeGroup);

    pelvis.add(thigh);
    return { thigh, shin };
  };

  const leftLegBuilt = buildLeg(-1);
  const rightLegBuilt = buildLeg(1);

  // Flowing robe skirt or Kerala Kasavu mundu lower drape
  if (activeCostume === 'traditional-kasavu' || activeCostume === 'academic-robe' || outfitStyle === 'robe') {
    const drapeCol = activeCostume === 'traditional-kasavu' ? '#F7F0DC' : outfitHex;
    const drapeMat = makeMaterial(style, { color: drapeCol, roughness: 0.72, metalness: 0.03 });
    const robeSkirt = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 0.74, 20), drapeMat);
    robeSkirt.position.y = -0.35;
    robeSkirt.castShadow = true;
    robeSkirt.receiveShadow = true;
    pelvis.add(robeSkirt);

    if (activeCostume === 'traditional-kasavu') {
      const kasavuBorder = new THREE.Mesh(
        new THREE.CylinderGeometry(0.328, 0.342, 0.055, 20),
        makeMaterial(style, { color: '#D97706', roughness: 0.24, metalness: 0.78 })
      );
      kasavuBorder.position.y = -0.68;
      pelvis.add(kasavuBorder);
    }
  }

  // Sculpted anatomical torso (clavicle taper + chest + natural waist)
  const torso = new THREE.Group();
  torso.position.y = 0.11;
  pelvis.add(torso);

  const chestMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.282, 0.222, 0.62, 24), clothMat);
  chestMesh.position.y = 0.31;
  chestMesh.scale.set(1.06, 1, 0.76);
  chestMesh.castShadow = true;
  chestMesh.receiveShadow = true;
  torso.add(chestMesh);

  const clavicleCollar = new THREE.Mesh(
    new THREE.TorusGeometry(0.115, 0.028, 10, 20),
    makeMaterial(style, { color: activeCostume === 'exact-photo' ? outfitHex : theme.accent, roughness: 0.65 })
  );
  clavicleCollar.rotation.x = Math.PI / 2;
  clavicleCollar.position.y = 0.62;
  torso.add(clavicleCollar);

  // Exact-costume curved chest photography shell when user selects "Exact Costume from Photo (Auto)"
  if (activeCostume === 'exact-photo' && faceRig?.torsoCanvas) {
    const torsoTex = new THREE.CanvasTexture(faceRig.torsoCanvas);
    torsoTex.colorSpace = THREE.SRGBColorSpace;
    torsoTex.anisotropy = 8;
    const shellGeo = new THREE.CylinderGeometry(
      0.292,
      0.232,
      0.60,
      26,
      1,
      true,
      -Math.PI * 0.44,
      Math.PI * 0.88
    );
    const shellMat = new THREE.MeshStandardMaterial({
      map: torsoTex,
      transparent: true,
      alphaTest: 0.015,
      depthWrite: false,
      roughness: 0.58,
      metalness: 0.03,
      side: THREE.FrontSide,
    });
    const chestPhotoShell = new THREE.Mesh(shellGeo, shellMat);
    chestPhotoShell.position.y = 0.31;
    chestPhotoShell.scale.set(1.06, 1, 0.78);
    torso.add(chestPhotoShell);
  } else if (activeCostume === 'executive-suit') {
    const shirtV = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.02, 0.32, 10),
      makeMaterial(style, { color: '#F8FAFC', roughness: 0.65 })
    );
    shirtV.position.set(0, 0.44, 0.19);
    const tie = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.36, 6), trimMat);
    tie.rotation.x = Math.PI;
    tie.position.set(0, 0.36, 0.26);
    torso.add(shirtV, tie);
  } else if (activeCostume === 'lab-coat') {
    const innerShirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.04, 0.38, 10),
      makeMaterial(style, { color: '#1E293B', roughness: 0.68 })
    );
    innerShirt.position.set(0, 0.42, 0.19);
    const steth = new THREE.Mesh(
      new THREE.TorusGeometry(0.14, 0.018, 8, 18, Math.PI * 1.15),
      makeMaterial(style, { color: '#334155', roughness: 0.4, metalness: 0.45 })
    );
    steth.rotation.set(Math.PI * 0.42, 0, Math.PI);
    steth.position.set(0, 0.52, 0.14);
    const badge = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.1, 0.02),
      trimMat
    );
    badge.position.set(0.16, 0.42, 0.26);
    torso.add(innerShirt, steth, badge);
  } else if (activeCostume === 'traditional-kasavu') {
    const kasavuSash = new THREE.Mesh(
      new THREE.BoxGeometry(0.13, 0.64, 0.48),
      makeMaterial(style, { color: '#FAF5E8', roughness: 0.68 })
    );
    kasavuSash.position.set(-0.04, 0.31, 0.01);
    kasavuSash.rotation.z = -0.32;
    const goldEdge = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.64, 0.49), trimMat);
    goldEdge.position.set(0.01, 0.31, 0.01);
    goldEdge.rotation.z = -0.32;
    torso.add(kasavuSash, goldEdge);
  } else if (activeCostume === 'hoodie-creator') {
    const hoodRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.16, 0.055, 10, 18),
      makeMaterial(style, { color: '#1F2937', roughness: 0.8 })
    );
    hoodRing.rotation.x = Math.PI / 2;
    hoodRing.position.set(0, 0.59, -0.02);
    const drawL = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.22, 6),
      makeMaterial(style, { color: '#F8FAFC', roughness: 0.5 })
    );
    drawL.position.set(-0.055, 0.48, 0.26);
    const drawR = drawL.clone();
    drawR.position.x = 0.055;
    torso.add(hoodRing, drawL, drawR);
  } else if (activeCostume === 'academic-robe' || outfitStyle === 'robe' || outfitStyle === 'drape') {
    const stole = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.64, 0.49), trimMat);
    stole.position.y = 0.31;
    torso.add(stole);
  } else if (activeCostume === 'explorer-jacket') {
    const pocketMat = makeMaterial(style, { color: '#5C422B', roughness: 0.78 });
    for (const px of [-0.14, 0.14]) {
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.04), pocketMat);
      pocket.position.set(px, 0.38, 0.26);
      torso.add(pocket);
    }
    const strap = new THREE.Mesh(
      new THREE.BoxGeometry(0.055, 0.66, 0.49),
      makeMaterial(style, { color: '#451A03', roughness: 0.45 })
    );
    strap.rotation.z = -0.38;
    strap.position.y = 0.31;
    torso.add(strap);
  } else if (outfitStyle === 'armor') {
    const breastplate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.31, 0.25, 0.46, 12),
      makeMaterial(style, { color: '#CBD5E1', metalness: 0.9, roughness: 0.22 })
    );
    breastplate.position.y = 0.36;
    breastplate.castShadow = true;
    torso.add(breastplate);
    for (const side of [-1, 1]) {
      const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), trimMat);
      pauldron.position.set(side * 0.33, 0.56, 0);
      torso.add(pauldron);
    }
  } else if (outfitStyle === 'suit') {
    const tie = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.38, 6), trimMat);
    tie.rotation.x = Math.PI;
    tie.position.set(0, 0.35, 0.26);
    torso.add(tie);
  }

  // Arms with matched sleeve & forearm fabric
  const bareForearms = activeCostume === 'casual-shirt' || activeCostume === 'traditional-kasavu';
  const buildArm = (side: -1 | 1): { shoulder: THREE.Group; forearm: THREE.Group; handSocket: THREE.Group } => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.32, 0.56, 0);

    const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(0.092, 12, 12), sleeveMat);
    shoulder.add(shoulderCap);

    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.062, 0.34, 14), sleeveMat);
    upper.position.y = -0.17;
    upper.castShadow = true;
    shoulder.add(upper);

    const forearm = new THREE.Group();
    forearm.position.y = -0.34;
    shoulder.add(forearm);

    const foreMat = bareForearms ? skinMat : sleeveMat;
    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), foreMat);
    forearm.add(elbow);

    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.044, 0.31, 16), foreMat);
    lower.position.y = -0.16;
    lower.castShadow = true;
    forearm.add(lower);

    // Wrist cuff + anatomical palm, thumb & articulated fingers
    const handGroup = new THREE.Group();
    handGroup.position.set(0, -0.325, 0.008);
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.072, 0.036), skinMat);
    palm.castShadow = true;
    const thumb = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.009, 0.046, 8), skinMat);
    thumb.position.set(-side * 0.04, -0.01, 0.014);
    thumb.rotation.z = side * 0.48;
    handGroup.add(palm, thumb);
    for (let fi = -1.5; fi <= 1.5; fi += 1) {
      const fLen = 0.048 - Math.abs(fi) * 0.006;
      const finger = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.007, fLen, 8), skinMat);
      finger.position.set(fi * 0.016, -0.045 - fLen * 0.4, 0.004);
      handGroup.add(finger);
    }
    forearm.add(handGroup);

    const handSocket = new THREE.Group();
    handSocket.position.set(0, -0.35, 0.04);
    forearm.add(handSocket);

    torso.add(shoulder);
    return { shoulder, forearm, handSocket };
  };

  const leftArmBuilt = buildArm(-1);
  const rightArmBuilt = buildArm(1);

  // Attach 3D Prop to Right Hand Socket
  let localLight: THREE.PointLight | undefined;
  const propWood = makeMaterial(style, { color: '#78350F', roughness: 0.72, metalness: 0.05 });
  const propGold = makeMaterial(style, { color: '#F59E0B', roughness: 0.2, metalness: 0.88 });
  const propSteel = makeMaterial(style, { color: '#E2E8F0', roughness: 0.18, metalness: 0.92 });
  const propGlow = new THREE.MeshStandardMaterial({
    color: '#FEF08A',
    emissive: '#F59E0B',
    emissiveIntensity: 2.0,
    roughness: 0.2,
  });

  switch (spec.prop) {
    case 'lantern':
    case 'lamp-oil': {
      const frame = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.07, 0.24, 8), propGold);
      frame.position.set(0, -0.14, 0.06);
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), propGlow);
      core.position.set(0, -0.14, 0.06);
      rightArmBuilt.handSocket.add(frame, core);
      localLight = new THREE.PointLight('#FBBF24', 2.4, 5.5, 1.8);
      localLight.position.set(0, -0.14, 0.1);
      rightArmBuilt.handSocket.add(localLight);
      break;
    }
    case 'staff':
    case 'wand': {
      const len = spec.prop === 'staff' ? 1.55 : 0.65;
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.022, len, 8), propWood);
      rod.rotation.x = Math.PI / 5;
      rod.position.set(0, len * 0.12, 0.24);
      const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), propGlow);
      orb.position.set(0, len * 0.45, 0.44);
      rightArmBuilt.handSocket.add(rod, orb);
      break;
    }
    case 'sword': {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.82, 0.09), propSteel);
      blade.rotation.x = Math.PI / 3;
      blade.position.set(0, 0.18, 0.36);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.06), propGold);
      guard.rotation.x = Math.PI / 3;
      guard.position.set(0, -0.02, 0.08);
      rightArmBuilt.handSocket.add(blade, guard);
      break;
    }
    case 'cross': {
      const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.46, 0.04), propGold);
      const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.04), propGold);
      vBar.position.set(0, 0.14, 0.14);
      hBar.position.set(0, 0.24, 0.14);
      rightArmBuilt.handSocket.add(vBar, hBar);
      break;
    }
    case 'book':
    case 'scroll':
    case 'document': {
      const book = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.06, 0.3),
        makeMaterial(style, { color: spec.prop === 'scroll' ? '#FEF3C7' : '#7C2D12', roughness: 0.65 })
      );
      book.position.set(0, 0.02, 0.16);
      rightArmBuilt.handSocket.add(book);
      break;
    }
    case 'telescope':
    case 'tools':
    case 'flask': {
      const item = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.065, 0.38, 10),
        spec.prop === 'flask' ? propGlow : propGold
      );
      item.rotation.x = Math.PI / 2.6;
      item.position.set(0, 0.04, 0.2);
      rightArmBuilt.handSocket.add(item);
      break;
    }
    case 'ship-wheel': {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.028, 8, 16), propWood);
      rim.position.set(0, 0.06, 0.24);
      rightArmBuilt.handSocket.add(rim);
      break;
    }
    default:
      break;
  }

  // Head group
  const head = new THREE.Group();
  head.position.y = 0.68;
  torso.add(head);

  // Tapered anatomical neck matched to chin skin tone
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.098, 0.17, 16), skinMat);
  neck.position.y = 0.025;
  neck.castShadow = true;
  head.add(neck);

  const eyelids: THREE.Mesh[] = [];
  const eyebrows: THREE.Mesh[] = [];
  const mouthJaw = new THREE.Group();
  let photoJawMesh: THREE.Mesh | undefined;
  let photoJawBaseY: number | undefined;

  if (faceRig) {
    // Natural back cranium volume behind the high-resolution contoured portrait shield (no flesh distortion)
    const backHead = new THREE.Mesh(new THREE.SphereGeometry(0.206, 20, 18), hairMat);
    backHead.position.set(0, 0.255, -0.052);
    backHead.scale.set(0.95, 1.06, 0.96);
    backHead.castShadow = true;
    head.add(backHead);

    // Gently contoured 1:1 UV portrait shield preserving exact photo likeness, proportions, and realistic scene lighting
    const planeSize = 0.56;
    const faceGeo = new THREE.PlaneGeometry(planeSize, planeSize, 18, 18);
    const posAttr = faceGeo.getAttribute('position') as THREE.BufferAttribute;
    const shieldZ = (vx: number, vyRel: number) => {
      const nx = vx / (planeSize * 0.5);
      const ny = vyRel / (planeSize * 0.5);
      const r2 = Math.min(1, nx * nx + ny * ny);
      return 0.205 + (1 - r2) * 0.052;
    };
    for (let vi = 0; vi < posAttr.count; vi++) {
      const vx = posAttr.getX(vi);
      const vy = posAttr.getY(vi);
      posAttr.setZ(vi, shieldZ(vx, vy));
    }
    posAttr.needsUpdate = true;
    faceGeo.computeVertexNormals();

    const headPhotoTex = new THREE.CanvasTexture(faceRig.headCanvas);
    headPhotoTex.colorSpace = THREE.SRGBColorSpace;
    headPhotoTex.anisotropy = 8;
    const faceCapMat = new THREE.MeshStandardMaterial({
      map: headPhotoTex,
      emissiveMap: headPhotoTex,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.34,
      transparent: true,
      depthWrite: false,
      roughness: 0.62,
      metalness: 0.0,
      alphaTest: 0.015,
    });
    const faceCapMesh = new THREE.Mesh(faceGeo, faceCapMat);
    faceCapMesh.position.y = 0.25;
    head.add(faceCapMesh);

    const mapRigToShield = (rx: number, ry: number, lift = 0.008) => {
      const vx = (rx / faceRig.size - 0.5) * planeSize;
      const vyRel = (0.5 - ry / faceRig.size) * planeSize;
      const vz = shieldZ(vx, vyRel) + lift;
      return { vx, vy: 0.25 + vyRel, vz };
    };

    // Ultra-thin blink lash arcs hidden until active blink phase so eyes remain 100% pure photo
    const lashMat = new THREE.MeshStandardMaterial({
      color: '#2A1812',
      transparent: true,
      opacity: 0.65,
      roughness: 0.75,
    });
    for (const eyePt of [faceRig.leftEye, faceRig.rightEye]) {
      const p3 = mapRigToShield(eyePt.x, eyePt.y, 0.007);
      const eyeW = Math.max(0.038, ((eyePt.rx * 1.9) / faceRig.size) * planeSize);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(eyeW, 0.006, 0.004), lashMat);
      lid.position.set(p3.vx, p3.vy, p3.vz);
      lid.visible = false;
      eyelids.push(lid);
      head.add(lid);
    }

    // Oral cavity + 1:1 photographic jaw piece activated subtly only when speaking
    const m3 = mapRigToShield(faceRig.mouth.x, faceRig.mouth.y, 0.004);
    const mW = Math.max(0.04, (faceRig.mouth.width / faceRig.size) * planeSize * 0.76);
    mouthJaw.position.set(m3.vx, m3.vy, m3.vz);
    mouthJaw.visible = false;
    const mouthCavity = new THREE.Mesh(
      new THREE.PlaneGeometry(mW, 0.018),
      new THREE.MeshBasicMaterial({ color: '#3B080C', transparent: true, opacity: 0.85 })
    );
    mouthJaw.add(mouthCavity);
    head.add(mouthJaw);

    const jPlaneW = Math.max(0.08, (faceRig.jawWidth / faceRig.size) * planeSize);
    const jPlaneH = Math.max(0.05, (faceRig.jawHeight / faceRig.size) * planeSize);
    const jawTex = new THREE.CanvasTexture(faceRig.jawCanvas);
    jawTex.colorSpace = THREE.SRGBColorSpace;
    jawTex.anisotropy = 8;
    const jawGeo = new THREE.PlaneGeometry(jPlaneW, jPlaneH, 4, 4);
    photoJawMesh = new THREE.Mesh(
      jawGeo,
      new THREE.MeshStandardMaterial({
        map: jawTex,
        emissiveMap: jawTex,
        emissive: new THREE.Color('#ffffff'),
        emissiveIntensity: 0.48,
        transparent: true,
        roughness: 0.78,
        metalness: 0.0,
      })
    );
    photoJawBaseY = m3.vy - jPlaneH * 0.48;
    photoJawMesh.position.set(m3.vx, photoJawBaseY, m3.vz + 0.005);
    photoJawMesh.visible = false;
    head.add(photoJawMesh);
  } else {
    const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.23, 20, 18), skinMat);
    cranium.position.y = 0.25;
    cranium.castShadow = true;
    cranium.receiveShadow = true;
    head.add(cranium);
    // Stylized Nose
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.09, 8), skinMat);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 0.23, 0.24);
    head.add(nose);

    // Eyes + blinking eyelids + eyebrows
    const scleraMat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.2 });
    const irisMat = new THREE.MeshStandardMaterial({ color: '#0F172A', roughness: 0.15 });
    for (const side of [-1, 1]) {
      const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 10), scleraMat);
      sclera.position.set(side * 0.082, 0.28, 0.195);
      const iris = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 8), irisMat);
      iris.position.set(side * 0.084, 0.28, 0.225);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.012, 0.06), skinMat);
      lid.position.set(side * 0.082, 0.315, 0.215);
      lid.scale.y = 0.05;
      eyelids.push(lid);

      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.018, 0.025), hairMat);
      brow.position.set(side * 0.082, 0.342, 0.216);
      brow.rotation.z = side * -0.06;
      eyebrows.push(brow);

      head.add(sclera, iris, lid, brow);
    }

    if (spec.hasGlasses) {
      const frameMat = makeMaterial(style, { color: '#1E293B', roughness: 0.25, metalness: 0.72 });
      const lensMat = new THREE.MeshStandardMaterial({
        color: '#BAE6FD',
        transparent: true,
        opacity: 0.24,
        roughness: 0.1,
        metalness: 0.1,
      });
      for (const side of [-1, 1]) {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.008, 8, 18), frameMat);
        rim.position.set(side * 0.084, 0.28, 0.244);
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.052, 16), lensMat);
        lens.position.set(side * 0.084, 0.28, 0.242);
        const temple = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.19), frameMat);
        temple.position.set(side * 0.145, 0.284, 0.15);
        head.add(rim, lens, temple);
      }
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.012, 0.012), frameMat);
      bridge.position.set(0, 0.286, 0.244);
      head.add(bridge);
    }

    mouthJaw.position.set(0, 0.148, 0.216);
    const mouthCavity = new THREE.Mesh(
      new THREE.BoxGeometry(0.085, 0.026, 0.024),
      new THREE.MeshStandardMaterial({ color: '#6D1A22', roughness: 0.65 })
    );
    const teethMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.062, 0.009, 0.026),
      new THREE.MeshStandardMaterial({ color: '#FFFBEB', roughness: 0.3 })
    );
    teethMesh.position.y = 0.006;
    mouthJaw.add(mouthCavity, teethMesh);
    head.add(mouthJaw);

    if (spec.facialHair === 'beard' || spec.archetype === 'priest' || spec.archetype === 'mystic') {
      const beard = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.24, 10), hairMat);
      beard.rotation.x = Math.PI;
      beard.position.set(0, 0.08, 0.13);
      head.add(beard);
    } else if (spec.facialHair === 'mustache') {
      const stache = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.05), hairMat);
      stache.position.set(0, 0.18, 0.22);
      head.add(stache);
    }
  }

  // Headwear / Hair Crown (only full back/crown volume when photo face is mounted so front face stays unobstructed)
  const hw = spec.headwear || 'short';
  if (hw === 'crown') {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.22, 0.11, 12), propGold);
    band.position.y = 0.44;
    head.add(band);
    for (let k = 0; k < 5; k++) {
      const a = (k * Math.PI * 2) / 5;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.11, 6), propGold);
      spike.position.set(Math.cos(a) * 0.18, 0.54, Math.sin(a) * 0.18);
      head.add(spike);
    }
  } else if (hw === 'turban') {
    const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.095, 10, 18), trimMat);
    wrap.rotation.x = Math.PI / 2;
    wrap.position.y = 0.4;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.21, 12, 10), clothMat);
    dome.position.y = 0.43;
    head.add(wrap, dome);
  } else if (hw === 'helmet') {
    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.26, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.65), propSteel);
    helm.position.y = 0.27;
    head.add(helm);
  } else if (hw === 'mitre') {
    const mitre = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.34, 8), trimMat);
    mitre.position.y = 0.54;
    head.add(mitre);
  } else if (hw === 'hat') {
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.03, 16), propWood);
    brim.position.y = 0.42;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.18, 14), propWood);
    top.position.y = 0.51;
    head.add(brim, top);
  } else if (hw === 'hood' || hw === 'veil') {
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.255, 14, 12), clothMat);
    hood.position.set(0, 0.28, -0.04);
    head.add(hood);
  } else if (!faceRig) {
    const hairCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.242, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
      hairMat
    );
    hairCap.position.set(0, 0.27, 0);
    head.add(hairCap);
    if (hw === 'bun') {
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 10), hairMat);
      bun.position.set(0, 0.46, -0.14);
      head.add(bun);
    } else if (hw === 'long') {
      const backHair = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.23, 0.38, 12), hairMat);
      backHair.position.set(0, 0.14, -0.09);
      head.add(backHair);
    }
  }

  return {
    root,
    pelvis,
    torso,
    head,
    leftArm: leftArmBuilt.shoulder,
    leftForearm: leftArmBuilt.forearm,
    rightArm: rightArmBuilt.shoulder,
    rightForearm: rightArmBuilt.forearm,
    leftLeg: leftLegBuilt.thigh,
    leftShin: leftLegBuilt.shin,
    rightLeg: rightLegBuilt.thigh,
    rightShin: rightLegBuilt.shin,
    eyelids,
    eyebrows,
    mouthJaw,
    photoJawMesh,
    photoJawBaseY,
    spec,
    baseX: spreadX,
    baseZ,
    baseRotY,
    localLight,
  };
}

function build3dStoryObject(
  obj: SceneStoryObject,
  style: DrawingStyle,
  accent: string,
  contactTex: THREE.CanvasTexture
): AnimatedStoryProp3D {
  const group = new THREE.Group();
  const x = (clamp(obj.xNorm ?? 0.5, 0.1, 0.9) - 0.5) * 9.0;
  const z = (clamp(obj.yNorm ?? 0.6, 0.2, 0.85) - 0.5) * 4.5 - 1.2;
  const s = clamp(obj.scale ?? 1.0, 0.7, 1.45);
  group.position.set(x, 0, z);
  group.scale.setScalar(s);

  const col = sanitizeColorHex(obj.color, accent);
  const spinParts: THREE.Object3D[] = [];
  const bobParts: THREE.Object3D[] = [];
  const flickerParts: THREE.Object3D[] = [];
  let localLight: THREE.PointLight | undefined;

  const brassMat = makeMaterial(style, { color: '#D97706', metalness: 0.88, roughness: 0.22 });
  const stoneMat = makeMaterial(style, { color: '#94A3B8', metalness: 0.08, roughness: 0.84 });
  const woodMat = makeMaterial(style, { color: '#78350F', metalness: 0.04, roughness: 0.78 });
  const leafMat = makeMaterial(style, { color: '#15803D', metalness: 0.02, roughness: 0.72 });
  const accentMat = makeMaterial(style, { color: col, metalness: 0.45, roughness: 0.35 });
  const flameMat = new THREE.MeshStandardMaterial({
    color: '#FEF08A',
    emissive: '#F97316',
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });

  // Ground shadow disc
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 1.5),
    new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, depthWrite: false, opacity: 0.52 })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.012;
  group.add(shadow);

  switch (obj.kind) {
    case 'oil-lamp': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.44, 0.14, 16), brassMat);
      base.position.y = 0.07;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 1.18, 12), brassMat);
      stem.position.y = 0.7;
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.12, 0.18, 16), brassMat);
      bowl.position.y = 1.32;
      const finial = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.22, 10), brassMat);
      finial.position.y = 1.48;
      group.add(base, stem, bowl, finial);
      for (const fx of [-0.26, 0.26]) {
        const flame = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.18, 8), flameMat);
        flame.position.set(fx, 1.42, 0);
        flickerParts.push(flame);
        group.add(flame);
      }
      localLight = new THREE.PointLight('#FBBF24', 3.0, 7, 1.8);
      localLight.position.set(0, 1.55, 0.2);
      group.add(localLight);
      break;
    }
    case 'church-altar': {
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.9, 0.9), stoneMat);
      plinth.position.y = 0.45;
      const cloth = new THREE.Mesh(
        new THREE.BoxGeometry(1.9, 0.18, 0.96),
        makeMaterial(style, { color: '#FFFBEB', roughness: 0.75 })
      );
      cloth.position.y = 0.94;
      const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.64, 0.08), brassMat);
      crossV.position.y = 1.34;
      const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 0.08), brassMat);
      crossH.position.y = 1.48;
      group.add(plinth, cloth, crossV, crossH);
      break;
    }
    case 'temple-gopuram': {
      const gopuramMat = makeMaterial(style, { color: '#9A3412', roughness: 0.72, metalness: 0.1 });
      for (let t = 0; t < 4; t++) {
        const tier = new THREE.Mesh(
          new THREE.BoxGeometry(1.5 - t * 0.28, 0.48, 1.1 - t * 0.2),
          gopuramMat
        );
        tier.position.y = 0.24 + t * 0.48;
        tier.castShadow = true;
        group.add(tier);
      }
      const kalasam = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.34, 10), brassMat);
      kalasam.position.y = 2.08;
      group.add(kalasam);
      break;
    }
    case 'magic-aura':
    case 'spirit-wisp': {
      const auraMat = new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 1.8,
        roughness: 0.15,
      });
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 1), auraMat);
      core.position.y = 1.25;
      const r1 = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.04, 10, 28), auraMat);
      r1.position.y = 1.25;
      const r2 = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.03, 10, 28), auraMat);
      r2.position.y = 1.25;
      r2.rotation.x = Math.PI / 3;
      spinParts.push(r1, r2, core);
      bobParts.push(core);
      group.add(core, r1, r2);
      localLight = new THREE.PointLight(col, 2.8, 6.5, 1.8);
      localLight.position.set(0, 1.3, 0);
      group.add(localLight);
      break;
    }
    case 'coconut-palm': {
      for (let seg = 0; seg < 6; seg++) {
        const piece = new THREE.Mesh(new THREE.CylinderGeometry(0.11 - seg * 0.01, 0.13 - seg * 0.01, 0.56, 8), woodMat);
        piece.position.set(Math.sin(seg * 0.2) * 0.18, 0.28 + seg * 0.5, 0);
        piece.rotation.z = -0.06 * seg;
        piece.castShadow = true;
        group.add(piece);
      }
      const crown = new THREE.Group();
      crown.position.set(0.16, 3.05, 0);
      for (let f = 0; f < 6; f++) {
        const frond = new THREE.Mesh(new THREE.ConeGeometry(0.24, 1.35, 6), leafMat);
        frond.rotation.z = Math.PI / 2.4;
        frond.rotation.y = (f * Math.PI * 2) / 6;
        frond.position.set(Math.cos((f * Math.PI * 2) / 6) * 0.55, 0.05, Math.sin((f * Math.PI * 2) / 6) * 0.55);
        crown.add(frond);
      }
      bobParts.push(crown);
      group.add(crown);
      break;
    }
    case 'houseboat': {
      const hull = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.34, 0.86), woodMat);
      hull.position.y = 0.18;
      const canopy = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.42, 1.35, 12, 1, false, 0, Math.PI),
        makeMaterial(style, { color: '#D97706', roughness: 0.85 })
      );
      canopy.rotation.z = Math.PI / 2;
      canopy.position.y = 0.36;
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), flameMat);
      lantern.position.set(0.88, 0.56, 0);
      bobParts.push(hull, canopy, lantern);
      group.add(hull, canopy, lantern);
      break;
    }
    case 'campfire': {
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI * 2) / 6;
        const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), stoneMat);
        stone.position.set(Math.cos(a) * 0.42, 0.09, Math.sin(a) * 0.42);
        group.add(stone);
      }
      for (let k = 0; k < 3; k++) {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.72, 8), woodMat);
        log.rotation.z = Math.PI / 2.2;
        log.rotation.y = (k * Math.PI) / 3;
        log.position.y = 0.14;
        group.add(log);
      }
      const fire = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.68, 8), flameMat);
      fire.position.y = 0.46;
      flickerParts.push(fire);
      group.add(fire);
      localLight = new THREE.PointLight('#F97316', 3.4, 7.5, 1.8);
      localLight.position.set(0, 0.65, 0);
      group.add(localLight);
      break;
    }
    case 'rocket': {
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.34, 1.45, 14),
        makeMaterial(style, { color: '#F8FAFC', metalness: 0.5, roughness: 0.25 })
      );
      body.position.y = 1.05;
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.58, 14), makeMaterial(style, { color: '#DC2626', roughness: 0.3 }));
      nose.position.y = 2.06;
      const nozzle = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.6, 10), flameMat);
      nozzle.rotation.x = Math.PI;
      nozzle.position.y = 0.18;
      bobParts.push(body, nose, nozzle);
      flickerParts.push(nozzle);
      group.add(body, nose, nozzle);
      break;
    }
    case 'planet-ringed': {
      const planet = new THREE.Mesh(new THREE.SphereGeometry(0.7, 20, 16), accentMat);
      planet.position.y = 1.65;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.08, 8, 28), brassMat);
      ring.position.y = 1.65;
      ring.rotation.x = Math.PI / 2.6;
      ring.rotation.y = 0.3;
      spinParts.push(planet, ring);
      group.add(planet, ring);
      break;
    }
    case 'dna-helix': {
      const helixGroup = new THREE.Group();
      helixGroup.position.y = 1.25;
      for (let r = -4; r <= 4; r++) {
        const y = r * 0.24;
        const a = r * 0.58;
        const dx = Math.cos(a) * 0.42;
        const dz = Math.sin(a) * 0.42;
        const s1 = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 10), accentMat);
        s1.position.set(dx, y, dz);
        const s2 = new THREE.Mesh(
          new THREE.SphereGeometry(0.085, 10, 10),
          makeMaterial(style, { color: '#38BDF8', roughness: 0.25, metalness: 0.4 })
        );
        s2.position.set(-dx, y, -dz);
        const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.84, 6), stoneMat);
        rung.position.y = y;
        rung.rotation.z = Math.PI / 2;
        rung.rotation.y = -a;
        helixGroup.add(s1, s2, rung);
      }
      spinParts.push(helixGroup);
      group.add(helixGroup);
      break;
    }
    case 'gear-machine': {
      const gear1 = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.16, 12), brassMat);
      gear1.rotation.x = Math.PI / 2;
      gear1.position.set(-0.26, 0.9, 0);
      const gear2 = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.16, 10), accentMat);
      gear2.rotation.x = Math.PI / 2;
      gear2.position.set(0.45, 1.32, 0.02);
      const stand = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.42, 0.44), stoneMat);
      stand.position.y = 0.21;
      spinParts.push(gear1, gear2);
      group.add(stand, gear1, gear2);
      break;
    }
    case 'microscope': {
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.12, 0.72), stoneMat);
      base.position.y = 0.06;
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.92, 10), stoneMat);
      arm.position.set(0, 0.52, -0.2);
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.065, 0.68, 12), brassMat);
      tube.rotation.x = 0.32;
      tube.position.set(0, 0.88, 0.04);
      group.add(base, arm, tube);
      break;
    }
    case 'bookshelf': {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.45, 2.0, 0.46), woodMat);
      frame.position.y = 1.0;
      group.add(frame);
      const colors = ['#DC2626', '#2563EB', '#059669', '#D97706', '#7C3AED'];
      for (let shelf = 0; shelf < 3; shelf++) {
        for (let b = 0; b < 5; b++) {
          const bk = new THREE.Mesh(
            new THREE.BoxGeometry(0.18, 0.38, 0.34),
            makeMaterial(style, { color: colors[(shelf + b) % colors.length], roughness: 0.68 })
          );
          bk.position.set(-0.46 + b * 0.23, 0.42 + shelf * 0.56, 0.12);
          group.add(bk);
        }
      }
      break;
    }
    case 'royal-throne': {
      const dais = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.22, 1.3), stoneMat);
      dais.position.y = 0.11;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.48, 0.82), brassMat);
      seat.position.y = 0.46;
      const back = new THREE.Mesh(
        new THREE.BoxGeometry(0.92, 1.35, 0.18),
        makeMaterial(style, { color: '#991B1B', roughness: 0.65 })
      );
      back.position.set(0, 1.15, -0.32);
      group.add(dais, seat, back);
      break;
    }
    case 'bridge-arch': {
      const pierL = new THREE.Mesh(new THREE.BoxGeometry(0.46, 1.05, 0.86), stoneMat);
      pierL.position.set(-0.95, 0.52, 0);
      const pierR = new THREE.Mesh(new THREE.BoxGeometry(0.46, 1.05, 0.86), stoneMat);
      pierR.position.set(0.95, 0.52, 0);
      const span = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.28, 0.9), stoneMat);
      span.position.y = 1.06;
      group.add(pierL, pierR, span);
      break;
    }
    case 'banyan-tree': {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.48, 1.5, 10), woodMat);
      trunk.position.y = 0.75;
      group.add(trunk);
      for (const rx of [-0.65, -0.35, 0.35, 0.65]) {
        const root = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.35, 6), woodMat);
        root.position.set(rx, 0.68, 0.1);
        group.add(root);
      }
      const c1 = new THREE.Mesh(new THREE.SphereGeometry(0.92, 12, 10), leafMat);
      c1.position.set(0, 2.0, 0);
      const c2 = new THREE.Mesh(new THREE.SphereGeometry(0.68, 10, 10), leafMat);
      c2.position.set(-0.62, 1.72, 0.1);
      const c3 = new THREE.Mesh(new THREE.SphereGeometry(0.68, 10, 10), leafMat);
      c3.position.set(0.62, 1.72, -0.1);
      group.add(c1, c2, c3);
      break;
    }
    case 'mountain-peak': {
      const peak = new THREE.Mesh(new THREE.ConeGeometry(1.15, 2.2, 6), stoneMat);
      peak.position.y = 1.1;
      const cap = new THREE.Mesh(
        new THREE.ConeGeometry(0.42, 0.78, 6),
        makeMaterial(style, { color: '#F8FAFC', roughness: 0.7 })
      );
      cap.position.y = 1.82;
      group.add(peak, cap);
      break;
    }
    case 'lightning-storm': {
      const cloudMat = makeMaterial(style, { color: '#475569', roughness: 0.9 });
      for (const [cx, cy, r] of [
        [-0.45, 2.1, 0.48],
        [0.05, 2.24, 0.58],
        [0.52, 2.08, 0.44],
      ]) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), cloudMat);
        puff.position.set(cx, cy, 0);
        group.add(puff);
      }
      const bolt = new THREE.Mesh(new THREE.ConeGeometry(0.11, 1.15, 4), flameMat);
      bolt.rotation.x = Math.PI;
      bolt.position.y = 1.25;
      flickerParts.push(bolt);
      group.add(bolt);
      break;
    }
    case 'spice-vessel':
    default: {
      const pot = new THREE.Mesh(
        new THREE.SphereGeometry(0.46, 14, 12),
        makeMaterial(style, { color: '#B45309', roughness: 0.58, metalness: 0.15 })
      );
      pot.scale.y = 1.18;
      pot.position.y = 0.54;
      const neck = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.06, 8, 16), brassMat);
      neck.rotation.x = Math.PI / 2;
      neck.position.y = 1.02;
      const mound = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.22, 10), accentMat);
      mound.position.y = 1.1;
      group.add(pot, neck, mound);
      break;
    }
  }

  group.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });

  return { group, kind: obj.kind, spinParts, bobParts, flickerParts, localLight };
}

interface Env3DExtras {
  animatedNodes: Array<{ obj: THREE.Object3D; mode: 'bob' | 'spin' | 'sway'; amp: number; phase: number }>;
  particlePoints?: THREE.Points;
  particleEffect?: AnimationEffectType;
  basePositions?: Float32Array;
}

function build3dEnvironment(
  threeScene: THREE.Scene,
  plan: CharacterScenePlan,
  style: DrawingStyle,
  accent: string,
  maxAniso: number,
  transparentBackdrop = false
): Env3DExtras {
  const animatedNodes: Env3DExtras['animatedNodes'] = [];
  const isNight = plan.timeOfDay === 'night' || plan.setting === 'cosmos';
  const isGolden = plan.timeOfDay === 'golden-hour';
  const isDawn = plan.timeOfDay === 'dawn';

  if (!transparentBackdrop) {
    const skyTop = isNight ? '#070B19' : isGolden ? '#9A3412' : isDawn ? '#4338CA' : '#0284C7';
    const skyMid = isNight ? '#15203E' : isGolden ? '#F97316' : isDawn ? '#EC4899' : '#7DD3FC';
    const skyBottom = isNight ? '#1E293B' : isGolden ? '#FDE68A' : isDawn ? '#FDE68A' : '#E0F2FE';

    threeScene.background = new THREE.Color(skyBottom);
    threeScene.fog = new THREE.FogExp2(skyBottom, isNight ? 0.022 : 0.018);
    threeScene.add(createSkyDome(skyTop, skyMid, skyBottom));
  }

  // Three-Point Studio Rig
  const keyColor = isNight ? '#93C5FD' : isGolden ? '#FDBA74' : '#FFF7ED';
  const keyLight = new THREE.DirectionalLight(keyColor, isNight ? 1.55 : 2.35);
  keyLight.position.set(6, 11, 7);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 36;
  keyLight.shadow.camera.left = -11;
  keyLight.shadow.camera.right = 11;
  keyLight.shadow.camera.top = 11;
  keyLight.shadow.camera.bottom = -11;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  threeScene.add(keyLight);

  const hemiLight = new THREE.HemisphereLight(
    isNight ? '#60A5FA' : '#BAE6FD',
    isNight ? '#1E1B4B' : '#78350F',
    isNight ? 0.72 : 0.92
  );
  threeScene.add(hemiLight);

  const rimLight = new THREE.DirectionalLight(accent, isNight ? 1.45 : 0.9);
  rimLight.position.set(-7, 5, -8);
  threeScene.add(rimLight);

  if (transparentBackdrop) {
    // Invisible shadow-catcher plane so characters cast natural grounded shadows onto full-screen AI video
    const shadowCatcher = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 36),
      new THREE.ShadowMaterial({ opacity: 0.34 })
    );
    shadowCatcher.rotation.x = -Math.PI / 2;
    shadowCatcher.receiveShadow = true;
    threeScene.add(shadowCatcher);
    return { animatedNodes };
  }

  // Ground Plane extended cleanly toward horizon
  const isHarbor = plan.setting === 'harbor';
  const isIndoor =
    plan.setting === 'palace' ||
    plan.setting === 'church' ||
    plan.setting === 'workshop' ||
    plan.setting === 'classroom' ||
    plan.setting === 'laboratory';

  const groundBase = isHarbor
    ? '#0369A1'
    : plan.setting === 'cosmos'
      ? '#1E293B'
      : plan.setting === 'forest'
        ? '#14532D'
        : plan.setting === 'palace' || plan.setting === 'church'
          ? '#CBD5E1'
          : plan.setting === 'laboratory'
            ? '#334155'
            : '#A18862';
  const groundLine = isHarbor
    ? 'rgba(186,230,253,0.18)'
    : isIndoor
      ? 'rgba(15,23,42,0.22)'
      : 'rgba(0,0,0,0.08)';

  const groundTex = createProceduralGridTileTexture(groundBase, groundLine, 18, 18, maxAniso);
  const groundMat = makeMaterial(style, {
    map: groundTex,
    roughness: isHarbor ? 0.16 : isIndoor ? 0.34 : 0.88,
    metalness: isHarbor ? 0.25 : isIndoor ? 0.12 : 0.02,
  });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(62, 48), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  threeScene.add(ground);

  const stoneMat = makeMaterial(style, { color: '#64748B', roughness: 0.82, metalness: 0.08 });
  const warmStoneMat = makeMaterial(style, { color: '#D6C7A3', roughness: 0.78, metalness: 0.05 });
  const woodMat = makeMaterial(style, { color: '#78350F', roughness: 0.76, metalness: 0.04 });
  const leafMat = makeMaterial(style, { color: isNight ? '#14532D' : '#15803D', roughness: 0.74 });
  const goldMat = makeMaterial(style, { color: '#F59E0B', roughness: 0.22, metalness: 0.88 });

  // Setting-specific 3D Architecture & Natural Perimeter Terrain
  if (isHarbor) {
    // Timber dock pier + moored sailboat
    const pier = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.26, 2.6), woodMat);
    pier.position.set(0, 0.13, 0.4);
    pier.receiveShadow = true;
    threeScene.add(pier);

    for (const bx of [-2.8, 0, 2.8]) {
      const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.56, 10), woodMat);
      bollard.position.set(bx, 0.28, 1.55);
      bollard.castShadow = true;
      threeScene.add(bollard);
    }

    const boat = new THREE.Group();
    boat.position.set(3.8, 0.08, -4.6);
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.55, 1.1), woodMat);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 3.2, 8), woodMat);
    mast.position.y = 1.6;
    const sail = new THREE.Mesh(
      new THREE.ConeGeometry(1.15, 2.4, 4),
      makeMaterial(style, { color: '#FFFBEB', roughness: 0.65 })
    );
    sail.scale.set(0.16, 1, 1);
    sail.position.set(0.15, 1.7, 0);
    boat.add(hull, mast, sail);
    threeScene.add(boat);
    animatedNodes.push({ obj: boat, mode: 'bob', amp: 0.12, phase: 0 });
  } else if (plan.setting === 'palace' || plan.setting === 'church' || plan.setting === 'temple') {
    // Carved 3D Pillars Colonnade + Focal Architectural Arch / Altar
    const colMat = plan.setting === 'temple' ? woodMat : warmStoneMat;
    for (const side of [-1, 1]) {
      for (const zPos of [-1.5, -4.2, -6.9]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 4.4, 14), colMat);
        col.position.set(side * 4.4, 2.2, zPos);
        col.castShadow = true;
        col.receiveShadow = true;
        threeScene.add(col);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.28, 0.84), goldMat);
        cap.position.set(side * 4.4, 4.45, zPos);
        threeScene.add(cap);
      }
    }
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(10.5, 5.2, 0.45), colMat);
    backWall.position.set(0, 2.6, -8.5);
    backWall.receiveShadow = true;
    threeScene.add(backWall);

    if (plan.setting === 'church') {
      const roseGlow = new THREE.Mesh(
        new THREE.CircleGeometry(1.15, 24),
        new THREE.MeshStandardMaterial({
          color: '#FDE047',
          emissive: accent,
          emissiveIntensity: 1.4,
          roughness: 0.2,
        })
      );
      roseGlow.position.set(0, 3.3, -8.24);
      threeScene.add(roseGlow);
    }
  } else if (plan.setting === 'forest' || plan.setting === 'village') {
    // Natural outer ring of 3D trees & hills (no floating walls!)
    for (let t = 0; t < 10; t++) {
      const angle = (t / 10) * Math.PI * 1.4 - Math.PI * 0.7;
      const dist = 7.5 + (t % 3) * 2.4;
      const tx = Math.sin(angle) * dist;
      const tz = -Math.cos(angle) * dist - 1.5;
      const scale = 0.85 + (t % 3) * 0.25;
      const tree = new THREE.Group();
      tree.position.set(tx, 0, tz);
      tree.scale.setScalar(scale);

      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 1.9, 8), woodMat);
      trunk.position.y = 0.95;
      trunk.castShadow = true;
      const c1 = new THREE.Mesh(new THREE.ConeGeometry(1.15, 1.8, 9), leafMat);
      c1.position.y = 2.4;
      c1.castShadow = true;
      const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.86, 1.45, 9), leafMat);
      c2.position.y = 3.3;
      c2.castShadow = true;
      tree.add(trunk, c1, c2);
      threeScene.add(tree);
      animatedNodes.push({ obj: tree, mode: 'sway', amp: 0.03, phase: t * 0.7 });
    }
  } else if (plan.setting === 'mountain') {
    for (let m = 0; m < 6; m++) {
      const mx = (m - 2.5) * 4.8;
      const mz = -9.5 - (m % 2) * 3.5;
      const h = 5.5 + (m % 3) * 2.2;
      const crag = new THREE.Mesh(new THREE.ConeGeometry(3.6, h, 7), stoneMat);
      crag.position.set(mx, h / 2, mz);
      threeScene.add(crag);
      const snow = new THREE.Mesh(
        new THREE.ConeGeometry(1.3, h * 0.36, 7),
        makeMaterial(style, { color: '#F8FAFC', roughness: 0.7 })
      );
      snow.position.set(mx, h * 0.82, mz);
      threeScene.add(snow);
    }
  } else if (plan.setting === 'cosmos') {
    const planet = new THREE.Mesh(
      new THREE.SphereGeometry(2.6, 28, 22),
      makeMaterial(style, { color: accent, roughness: 0.55, metalness: 0.15 })
    );
    planet.position.set(-4.6, 4.2, -12);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(4.1, 0.22, 10, 36), goldMat);
    ring.position.copy(planet.position);
    ring.rotation.x = Math.PI / 2.6;
    ring.rotation.y = 0.25;
    threeScene.add(planet, ring);
    animatedNodes.push({ obj: planet, mode: 'spin', amp: 0.4, phase: 0 });
  } else if (plan.setting === 'city') {
    for (let b = 0; b < 8; b++) {
      const bx = (b - 3.5) * 3.2;
      const bz = -9.5 - (b % 2) * 2.5;
      const bh = 3.6 + (b % 3) * 1.9;
      const tower = new THREE.Mesh(new THREE.BoxGeometry(2.1, bh, 2.1), stoneMat);
      tower.position.set(bx, bh / 2, bz);
      tower.castShadow = true;
      threeScene.add(tower);
    }
  } else if (plan.setting === 'workshop' || plan.setting === 'classroom' || plan.setting === 'laboratory') {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.9, 1.15), woodMat);
    bench.position.set(0, 0.45, -3.4);
    bench.castShadow = true;
    bench.receiveShadow = true;
    threeScene.add(bench);
    const screenBoard = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 2.8, 0.18),
      makeMaterial(style, { color: '#0F172A', roughness: 0.35, metalness: 0.2 })
    );
    screenBoard.position.set(0, 2.5, -5.6);
    threeScene.add(screenBoard);
  }

  return { animatedNodes };
}

function build3dParticleSystem(
  threeScene: THREE.Scene,
  effect: AnimationEffectType,
  accent: string
): { points: THREE.Points; basePositions: Float32Array } {
  const count = effect === 'rain-streaks' ? 140 : effect === 'starfield' ? 160 : 75;
  const positions = new Float32Array(count * 3);
  const basePositions = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const px = ((i * 1.73) % 14) - 7;
    const py = 0.3 + ((i * 0.97) % 5.5);
    const pz = -6 + ((i * 1.31) % 9);
    positions[i * 3] = px;
    positions[i * 3 + 1] = py;
    positions[i * 3 + 2] = pz;
    basePositions[i * 3] = px;
    basePositions[i * 3 + 1] = py;
    basePositions[i * 3 + 2] = pz;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const color =
    effect === 'rain-streaks'
      ? '#BAE6FD'
      : effect === 'ember-sparks'
        ? '#FB923C'
        : effect === 'starfield'
          ? '#F8FAFC'
          : accent;

  const mat = new THREE.PointsMaterial({
    color,
    size: effect === 'starfield' ? 0.12 : 0.16,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  threeScene.add(points);
  return { points, basePositions };
}

function build3dExplainerMonitor(params: {
  scene: StoryboardScene;
  accent: string;
  style: DrawingStyle;
  topicStillImg?: HTMLImageElement | null;
}): THREE.Group {
  const { scene, accent, style, topicStillImg } = params;
  const boardGroup = new THREE.Group();
  boardGroup.position.set(1.55, 0, -1.18);
  boardGroup.rotation.y = -0.28;

  const standMat = makeMaterial(style, { color: '#1E293B', metalness: 0.72, roughness: 0.28 });
  const trimMat = makeMaterial(style, { color: accent, metalness: 0.55, roughness: 0.3 });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.52, 0.08, 16), standMat);
  base.position.y = 0.04;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.55, 12), standMat);
  pole.position.y = 0.82;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(3.05, 1.88, 0.1), standMat);
  frame.position.y = 1.82;
  const rim = new THREE.Mesh(new THREE.BoxGeometry(3.12, 1.94, 0.06), trimMat);
  rim.position.set(0, 1.82, -0.03);
  boardGroup.add(base, pole, rim, frame);

  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = 640;
  screenCanvas.height = 380;
  const sCtx = screenCanvas.getContext('2d')!;
  sCtx.fillStyle = '#0B111E';
  sCtx.fillRect(0, 0, 640, 380);

  if (topicStillImg && topicStillImg.naturalWidth > 0) {
    try {
      const scale = Math.max(640 / topicStillImg.naturalWidth, 300 / topicStillImg.naturalHeight);
      const dw = topicStillImg.naturalWidth * scale;
      const dh = topicStillImg.naturalHeight * scale;
      sCtx.drawImage(topicStillImg, (640 - dw) / 2, 54 + (300 - dh) / 2, dw, dh);
      const shade = sCtx.createLinearGradient(0, 54, 0, 380);
      shade.addColorStop(0, 'rgba(11, 17, 30, 0.22)');
      shade.addColorStop(1, 'rgba(11, 17, 30, 0.84)');
      sCtx.fillStyle = shade;
      sCtx.fillRect(0, 54, 640, 326);
    } catch {
      // Ignore cross-origin draw failure
    }
  } else {
    const grad = sCtx.createLinearGradient(0, 0, 640, 380);
    grad.addColorStop(0, '#0F172A');
    grad.addColorStop(1, '#1E293B');
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, 640, 380);
  }

  // Screen Header & Key Metric Strip
  sCtx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  sCtx.fillRect(0, 0, 640, 54);
  sCtx.fillStyle = accent;
  sCtx.fillRect(0, 52, 640, 3);
  sCtx.font = '700 20px "Plus Jakarta Sans", sans-serif';
  sCtx.fillStyle = '#F8FAFC';
  sCtx.textBaseline = 'middle';
  sCtx.fillText(scene.title.slice(0, 46), 24, 27, 592);

  if (scene.keyStatLabel || scene.keyStatValue) {
    sCtx.fillStyle = 'rgba(9, 13, 22, 0.88)';
    sCtx.fillRect(20, 294, 600, 66);
    sCtx.strokeStyle = accent;
    sCtx.lineWidth = 2;
    sCtx.strokeRect(20, 294, 600, 66);
    sCtx.font = '600 15px "JetBrains Mono", sans-serif';
    sCtx.fillStyle = accent;
    sCtx.fillText((scene.keyStatLabel || 'KEY INSIGHT').toUpperCase().slice(0, 38), 36, 316, 568);
    sCtx.font = '700 22px "Plus Jakarta Sans", sans-serif';
    sCtx.fillStyle = '#FFFFFF';
    sCtx.fillText((scene.keyStatValue || '').slice(0, 38), 36, 344, 568);
  }

  const screenTex = new THREE.CanvasTexture(screenCanvas);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  const screenMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.88, 1.72),
    new THREE.MeshBasicMaterial({ map: screenTex })
  );
  screenMesh.position.set(0, 1.82, 0.056);
  boardGroup.add(screenMesh);

  return boardGroup;
}

function pose3dCharacterRig(
  rig: AnimatedRig3D,
  progress: number,
  idx: number,
  speechAmplitude = 0
) {
  const theta = progress * Math.PI * 2;
  const action = rig.spec.action;
  const breath = Math.sin(theta * 2 + idx) * 0.015;
  const isPatrolWalker = rig.spec.isPresenter || action === 'walking';

  // Reset base transforms
  rig.pelvis.position.set(0, 0.96 + breath, 0);
  rig.pelvis.rotation.set(0, 0, 0);
  rig.torso.rotation.set(0, 0, 0);
  rig.torso.scale.set(1 + breath * 0.45, 1 + breath * 0.45, 1 + breath * 0.45);
  rig.head.rotation.set(0, 0, 0);
  rig.leftArm.rotation.set(0, 0, 0.14);
  rig.leftForearm.rotation.set(-0.25, 0, 0);
  rig.rightArm.rotation.set(0, 0, -0.14);
  rig.rightForearm.rotation.set(-0.25, 0, 0);
  rig.leftLeg.rotation.set(0, 0, 0);
  rig.leftShin.rotation.set(0, 0, 0);
  rig.rightLeg.rotation.set(0, 0, 0);
  rig.rightShin.rotation.set(0, 0, 0);

  // Periodic blinking
  const blinkPhase = (progress * 3 + idx * 0.4) % 1;
  const isBlinking = blinkPhase > 0.92 && blinkPhase < 0.98;
  for (const lid of rig.eyelids) {
    if (rig.photoJawMesh) {
      lid.visible = isBlinking;
      lid.scale.y = isBlinking ? 1.8 : 0.05;
    } else {
      lid.scale.y = isBlinking ? 5.5 : 0.05;
    }
  }

  // Real-time audio lip-sync & eyebrow lift
  const isTalker = rig.spec.isPresenter || action === 'speaking';
  const effectiveSpeech =
    speechAmplitude > 0.02
      ? clamp(speechAmplitude, 0, 1)
      : isTalker
        ? clamp(0.32 + 0.28 * Math.sin(theta * 5 + idx) + 0.16 * Math.cos(theta * 8), 0.05, 0.9)
        : 0.04;
  if (rig.photoJawMesh && rig.photoJawBaseY !== undefined) {
    const talking = effectiveSpeech > 0.16;
    rig.mouthJaw.visible = talking;
    rig.photoJawMesh.visible = talking;
    if (talking) {
      rig.mouthJaw.scale.y = 0.25 + (effectiveSpeech - 0.12) * 1.15;
      rig.photoJawMesh.position.y = rig.photoJawBaseY - (effectiveSpeech - 0.12) * 0.022;
    }
  } else {
    rig.mouthJaw.scale.y = 0.35 + effectiveSpeech * 2.25;
    rig.mouthJaw.position.y = 0.148 - effectiveSpeech * 0.015;
  }
  for (const brow of rig.eyebrows) {
    brow.position.y = 0.342 + effectiveSpeech * 0.02;
  }

  // Smooth stage patrol walking locomotion for lead presenter or walking characters
  if (isPatrolWalker) {
    const pathAt = (t: number) => {
      const ph = t * Math.PI * 2 + idx * 1.1;
      const xOff = Math.sin(ph) * 0.95;
      const zOff = Math.cos(ph * 1.5) * 0.38;
      return { x: rig.baseX + xOff, z: rig.baseZ + zOff };
    };
    const curr = pathAt(progress);
    const next = pathAt(Math.min(1, progress + 0.012));
    const prev = pathAt(Math.max(0, progress - 0.012));
    const vx = next.x - prev.x;
    const vz = next.z - prev.z;
    const speed = Math.hypot(vx, vz);

    rig.root.position.x = curr.x;
    rig.root.position.z = curr.z;

    const strideIntensity = clamp(speed * 22 + (action === 'walking' ? 0.45 : 0.2), 0.2, 1.15);
    const walkPhase = progress * Math.PI * 8 + idx;
    const stride = Math.sin(walkPhase) * strideIntensity;

    // Orient character subtly into walking direction while keeping presenter face front-facing to audience
    const moveYaw = rig.spec.isPresenter
      ? clamp(Math.atan2(vx, vz + 0.03) * 0.18, -0.22, 0.22)
      : clamp(Math.atan2(vx, vz + 0.03) * 0.32, -0.55, 0.65);
    rig.root.rotation.y = lerp(rig.baseRotY, moveYaw, rig.spec.isPresenter ? 0.35 : 0.45);

    rig.pelvis.position.x = Math.sin(walkPhase) * 0.028 * strideIntensity;
    rig.pelvis.position.y = 0.96 + Math.abs(Math.cos(walkPhase)) * 0.055 * strideIntensity + breath;
    rig.pelvis.rotation.z = Math.sin(walkPhase) * 0.036 * strideIntensity;
    rig.torso.rotation.x = 0.045 * strideIntensity;
    rig.torso.rotation.y = Math.cos(walkPhase) * 0.055 * strideIntensity;
    rig.torso.rotation.z = -Math.sin(walkPhase) * 0.022 * strideIntensity;

    rig.leftLeg.rotation.x = stride * 0.52;
    rig.rightLeg.rotation.x = -stride * 0.52;
    rig.leftShin.rotation.x = Math.max(0, -stride) * 0.68 + 0.08 * strideIntensity;
    rig.rightShin.rotation.x = Math.max(0, stride) * 0.68 + 0.08 * strideIntensity;

    // Arms counter-swing naturally while speaking or pointing toward explainer monitor
    const gest = Math.sin(theta * 3 + idx) * (0.45 + effectiveSpeech * 0.55);
    rig.leftArm.rotation.x = -stride * 0.44 - gest * 0.14;
    rig.leftForearm.rotation.x = -0.45 - Math.max(0, stride) * 0.22;

    if (action === 'pointing' || curr.x > rig.baseX + 0.18) {
      rig.rightArm.rotation.x = -1.18 + stride * 0.16;
      rig.rightArm.rotation.z = -0.22 - effectiveSpeech * 0.14;
      rig.rightForearm.rotation.x = -0.18;
    } else if (action === 'celebrating') {
      rig.leftArm.rotation.z = 2.3 + Math.sin(theta * 4) * 0.18;
      rig.rightArm.rotation.z = -2.3 - Math.sin(theta * 4) * 0.18;
    } else {
      rig.rightArm.rotation.x = stride * 0.36 - 0.52 + gest * 0.24;
      rig.rightForearm.rotation.x = -0.72 - gest * 0.18;
    }

    rig.head.rotation.x = Math.sin(theta * 3) * (0.035 + effectiveSpeech * 0.045);
    rig.head.rotation.y = rig.spec.isPresenter
      ? clamp(-rig.root.rotation.y * 0.6 + Math.cos(theta * 1.5) * 0.06, -0.1, 0.1)
      : -rig.root.rotation.y * 0.35 + Math.cos(theta * 1.5) * 0.12;
    return;
  }

  switch (action) {
    case 'casting':
    case 'blessing': {
      const lift = Math.sin(theta * 2) * 0.25;
      rig.rightArm.rotation.x = -1.65 + lift;
      rig.rightArm.rotation.z = -0.35;
      rig.rightForearm.rotation.x = -0.35;
      rig.leftArm.rotation.x = -1.15 - lift * 0.5;
      rig.torso.rotation.x = -0.06;
      rig.head.rotation.x = -0.1;
      break;
    }
    case 'celebrating': {
      const bounce = Math.abs(Math.sin(theta * 3));
      rig.pelvis.position.y = 0.96 + bounce * 0.14;
      rig.leftArm.rotation.z = 2.4 + Math.sin(theta * 4) * 0.2;
      rig.rightArm.rotation.z = -2.4 - Math.sin(theta * 4) * 0.2;
      rig.head.rotation.z = Math.sin(theta * 2) * 0.1;
      break;
    }
    case 'pointing': {
      rig.rightArm.rotation.x = -1.35;
      rig.rightArm.rotation.z = -0.22 - effectiveSpeech * 0.12;
      rig.rightForearm.rotation.x = -0.1;
      rig.head.rotation.y = 0.18 + Math.sin(theta * 2) * 0.08;
      break;
    }
    case 'rowing': {
      const row = Math.sin(theta * 2.5);
      rig.torso.rotation.x = 0.2 + row * 0.24;
      rig.leftArm.rotation.x = -0.9 + row * 0.45;
      rig.rightArm.rotation.x = -0.9 + row * 0.45;
      rig.leftForearm.rotation.x = -0.6;
      rig.rightForearm.rotation.x = -0.6;
      break;
    }
    case 'working': {
      const hammer = Math.sin(theta * 4);
      rig.torso.rotation.x = 0.14;
      rig.rightArm.rotation.x = -0.95 + hammer * 0.55;
      rig.rightForearm.rotation.x = -0.65 + hammer * 0.35;
      break;
    }
    case 'thinking': {
      rig.rightArm.rotation.x = -1.15;
      rig.rightArm.rotation.z = 0.35;
      rig.rightForearm.rotation.x = -1.25;
      rig.head.rotation.z = 0.12 + Math.sin(theta) * 0.04;
      break;
    }
    case 'observing': {
      rig.rightArm.rotation.x = -1.25;
      rig.rightForearm.rotation.x = -0.75;
      rig.head.rotation.y = Math.sin(theta) * 0.28;
      break;
    }
    case 'speaking':
    default: {
      const gest = Math.sin(theta * 3 + idx) * (0.65 + effectiveSpeech * 0.65);
      rig.rightArm.rotation.x = -0.55 + gest * 0.28;
      rig.rightForearm.rotation.x = -0.75 - gest * 0.2;
      rig.leftArm.rotation.x = -0.25 - gest * 0.15;
      rig.head.rotation.x = Math.sin(theta * 3) * (0.06 + effectiveSpeech * 0.06);
      rig.head.rotation.y = Math.cos(theta * 1.5) * 0.12;
      break;
    }
  }
}

export interface Scene3dController {
  renderToCanvas: (
    ctx: CanvasRenderingContext2D,
    progress: number,
    caption?: string,
    disableEdgeFade?: boolean,
    speechAmplitude?: number
  ) => void;
  dispose: () => void;
}

function drawSceneEditorialOverlay(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  progress: number;
  scene: StoryboardScene;
  accent: string;
  presenterName?: string;
  caption?: string;
  disableEdgeFade?: boolean;
  speechCues: Array<{ text: string; screenX: number; screenY: number }>;
}) {
  const { ctx, width, height, progress, scene, accent, presenterName, caption, disableEdgeFade, speechCues } = params;

  // Speech cues anchored over 3D character heads
  for (const cue of speechCues) {
    if (!cue.text) continue;
    ctx.save();
    ctx.font = '600 13px "Plus Jakarta Sans", "Noto Sans Malayalam", sans-serif';
    const tw = Math.min(220, ctx.measureText(cue.text).width + 24);
    const bx = clamp(cue.screenX - tw / 2, 24, width - tw - 24);
    const by = clamp(cue.screenY - 46, 68, height - 130);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
    ctx.strokeStyle = `${accent}AA`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(bx, by, tw, 28, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(cue.text, bx + tw / 2, by + 14, tw - 16);
    ctx.restore();
  }

  // Top-left Scene Badge (with Host label when presenter explainer is active)
  ctx.save();
  const label = presenterName
    ? `HOST: ${presenterName} · SCENE ${String(scene.sceneNumber).padStart(2, '0')} · ${scene.title}`
    : `SCENE ${String(scene.sceneNumber).padStart(2, '0')} · ${scene.title}`;
  ctx.font = '600 14px "Plus Jakarta Sans", "Noto Sans Malayalam", sans-serif';
  const badgeW = Math.min(width - 64, ctx.measureText(label).width + 36);
  ctx.fillStyle = 'rgba(10, 13, 20, 0.78)';
  ctx.strokeStyle = `${accent}66`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(28, 24, badgeW, 32, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(44, 40, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#E2E8F0';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 56, 40, badgeW - 36);
  ctx.restore();

  // Soft Filmic Vignette
  const vig = ctx.createRadialGradient(
    width / 2,
    height / 2,
    Math.min(width, height) * 0.36,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.76
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(5,7,12,0.44)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  if (!disableEdgeFade) {
    let fadeAlpha = 0;
    if (progress < 0.08) fadeAlpha = 1 - progress / 0.08;
    else if (progress > 0.92) fadeAlpha = (progress - 0.92) / 0.08;
    if (fadeAlpha > 0) {
      ctx.fillStyle = `rgba(9, 11, 16, ${Math.min(0.88, fadeAlpha).toFixed(2)})`;
      ctx.fillRect(0, 0, width, height);
    }
  }

  if (caption) {
    ctx.save();
    ctx.font = '600 21px "Plus Jakarta Sans", "Noto Sans Malayalam", sans-serif';
    const textW = Math.min(width - 110, ctx.measureText(caption).width + 44);
    const boxX = (width - textW) / 2;
    const boxY = height - 66;
    ctx.fillStyle = 'rgba(10, 13, 20, 0.84)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, textW, 42, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(caption, width / 2, boxY + 21, width - 140);
    ctx.restore();
  }
}

export function createScene3dController(params: {
  scene: StoryboardScene;
  asset: ScenePromptAsset;
  width: number;
  height: number;
  aspectRatio: AspectRatio;
  topicStillImg?: HTMLImageElement | null;
  presenterPortraitImg?: HTMLImageElement | null;
  transparentBackdrop?: boolean;
}): Scene3dController {
  const {
    scene,
    asset,
    width,
    height,
    aspectRatio,
    topicStillImg = null,
    presenterPortraitImg = null,
    transparentBackdrop = true,
  } = params;
  const accent = sanitizeColorHex(asset.colorPalette?.[2], '#F59E0B');
  const realistic = asset.realisticScene;
  const isRealisticEnvOnly = !asset.characterScene && Boolean(realistic);
  const plan: CharacterScenePlan = asset.characterScene || {
    drawingStyle: 'cinematic-cgi',
    setting: realistic?.setting || 'palace',
    timeOfDay: realistic?.timeOfDay || 'golden-hour',
    storyObjects: realistic?.storyObjects || [],
    characters: [],
  };
  const presenterName = plan.presenterProfile?.enabled ? plan.presenterProfile.name : undefined;
  const style = normalize3dStyle(plan.drawingStyle);
  const animPlan: SceneAnimationPlan = asset.animationPlan || {
    environmentEffect: 'fireflies',
    animatedMotifs: [],
  };

  const runtime = getSharedRuntime(width, height);
  if (!runtime) {
    // Graceful software 3D fallback if WebGL is unavailable in environment
    return {
      renderToCanvas(ctx, progress, caption, disableEdgeFade) {
        if (!transparentBackdrop) {
          const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
          bgGrad.addColorStop(0, asset.colorPalette?.[0] || '#0F172A');
          bgGrad.addColorStop(0.6, asset.colorPalette?.[1] || '#1E293B');
          bgGrad.addColorStop(1, '#05070B');
          ctx.fillStyle = bgGrad;
          ctx.fillRect(0, 0, width, height);
        }
        drawEnvironmentEffect(ctx, width, height, progress, animPlan.environmentEffect, accent, scene.sceneNumber, transparentBackdrop ? 0.45 : 1);
        drawSceneEditorialOverlay({
          ctx,
          width,
          height,
          progress,
          scene,
          accent,
          presenterName,
          caption,
          disableEdgeFade,
          speechCues: [],
        });
      },
      dispose() {
        // No WebGL resources
      },
    };
  }

  const { renderer, envMap, maxAnisotropy } = runtime;
  const threeScene = new THREE.Scene();
  threeScene.environment = envMap;

  const camera = new THREE.PerspectiveCamera(aspectRatio === '16:9' ? 42 : 52, width / height, 0.1, 160);
  const contactTex = createContactShadowTexture();
  const envExtras = build3dEnvironment(threeScene, plan, style, accent, maxAnisotropy, transparentBackdrop);
  const particles = build3dParticleSystem(threeScene, animPlan.environmentEffect, accent);

  // Only show the mini 3D monitor stand if rendering without a full-screen background video
  if (plan.presenterProfile?.enabled && !transparentBackdrop) {
    const monitor = build3dExplainerMonitor({
      scene,
      accent,
      style,
      topicStillImg,
    });
    threeScene.add(monitor);
  }

  // Skip low-poly 3D storyProps when compositing directly over realistic video backgrounds
  const storyProps: AnimatedStoryProp3D[] = transparentBackdrop
    ? []
    : (plan.storyObjects || []).slice(0, 4).map((obj) => {
        const built = build3dStoryObject(obj, style, accent, contactTex);
        threeScene.add(built.group);
        return built;
      });

  // Build Articulated 3D Characters (mount exact photographic face onto presenter when photo is attached)
  const presenterFaceRig =
    plan.presenterProfile?.enabled && presenterPortraitImg
      ? buildExactFacePortraitRig(presenterPortraitImg, plan.presenterProfile)
      : null;
  const charList = (plan.characters || []).slice(0, 2);
  const rigs: AnimatedRig3D[] = charList.map((spec, idx) => {
    const built = build3dCharacterRig(
      spec,
      idx,
      charList.length,
      style,
      contactTex,
      accent,
      idx === 0 && (spec.isPresenter || plan.presenterProfile?.enabled) ? presenterFaceRig : null,
      idx === 0 ? plan.presenterProfile?.costumePreset : undefined
    );
    threeScene.add(built.root);
    return built;
  });

  // Pre-compile WebGL shaders on GPU devices to avoid first-frame stutter
  if (!runtime.isSoftwareGl) {
    renderer.compile(threeScene, camera);
  }

  const baseFov = aspectRatio === '16:9' ? 42 : 52;
  const baseDist = presenterName
    ? aspectRatio === '16:9'
      ? 5.95
      : 7.45
    : aspectRatio === '16:9'
      ? 7.2
      : 8.6;
  const camMotion: CameraMotion = asset.cameraMotion || 'zoom-in';

  return {
    renderToCanvas(ctx, progress, caption, disableEdgeFade, speechAmplitude = 0) {
      const p = clamp(progress, 0, 1);
      const eased = easeInOutSine(p);
      const theta = p * Math.PI * 2;
      let targetFov = baseFov;

      // 1. Update 3D Camera Motion (standard + Higgsfield Cinema presets)
      switch (camMotion) {
        case 'dolly-zoom': {
          // Vertigo effect: camera dollies forward while optical FOV widens inversely
          _camPos.set(lerp(-0.15, 0.15, eased), 2.15, lerp(baseDist * 1.18, baseDist * 0.58, eased));
          targetFov = lerp(baseFov - 10, baseFov + 18, eased);
          break;
        }
        case 'orbit-360': {
          const arc = lerp(-0.68, 0.68, eased);
          const radius = baseDist * 0.92;
          _camPos.set(Math.sin(arc) * radius, lerp(2.35, 2.05, eased), Math.cos(arc) * radius - 0.35);
          break;
        }
        case 'crane-up':
          _camPos.set(lerp(-0.5, 0.4, eased), lerp(1.25, 4.35, eased), lerp(baseDist * 0.84, baseDist * 1.12, eased));
          break;
        case 'crash-zoom': {
          const snap = p < 0.25 ? Math.pow(p / 0.25, 2.2) : 1.0;
          _camPos.set(0, lerp(2.35, 1.9, snap), lerp(baseDist * 1.16, baseDist * 0.62, snap));
          targetFov = lerp(baseFov, baseFov - 8, snap);
          break;
        }
        case 'bullet-time': {
          const arc = lerp(-0.92, 0.92, p);
          const radius = baseDist * 0.84;
          _camPos.set(Math.sin(arc) * radius, 2.18 + Math.sin(p * Math.PI) * 0.35, Math.cos(arc) * radius - 0.25);
          break;
        }
        case 'handheld-cinema':
          _camPos.set(
            Math.sin(theta * 2.4) * 0.24 + lerp(-0.25, 0.25, eased),
            2.12 + Math.sin(theta * 3.7) * 0.08,
            baseDist * 0.88 + Math.cos(theta * 1.8) * 0.18
          );
          break;
        case 'zoom-out':
          _camPos.set(lerp(-0.4, 0.2, eased), lerp(2.1, 2.7, eased), lerp(baseDist * 0.78, baseDist * 1.08, eased));
          break;
        case 'pan-right':
          _camPos.set(lerp(-2.2, 2.2, eased), 2.25, baseDist * 0.94);
          break;
        case 'pan-left':
          _camPos.set(lerp(2.2, -2.2, eased), 2.25, baseDist * 0.94);
          break;
        case 'drift':
          _camPos.set(
            Math.sin(theta) * 1.45,
            2.15 + Math.cos(theta * 2) * 0.22,
            baseDist * 0.92 + Math.cos(theta) * 0.55
          );
          break;
        case 'zoom-in':
        default:
          _camPos.set(lerp(-0.35, 0.35, eased), lerp(2.45, 1.95, eased), lerp(baseDist * 1.04, baseDist * 0.76, eased));
          break;
      }
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = targetFov;
        camera.updateProjectionMatrix();
      }
      _lookAt.set(presenterName ? 0.14 : 0, presenterName ? 1.48 : 1.35, -0.35);
      camera.position.copy(_camPos);
      camera.lookAt(_lookAt);

      // 2. Animate 3D Environment landmarks
      for (const node of envExtras.animatedNodes) {
        if (node.mode === 'bob') {
          node.obj.position.y = 0.08 + Math.sin(theta * 2 + node.phase) * node.amp;
          node.obj.rotation.z = Math.cos(theta * 2 + node.phase) * 0.04;
        } else if (node.mode === 'spin') {
          node.obj.rotation.y = theta * node.amp;
        } else if (node.mode === 'sway') {
          node.obj.rotation.z = Math.sin(theta + node.phase) * node.amp;
        }
      }

      // 3. Animate 3D Story Objects
      for (let i = 0; i < storyProps.length; i++) {
        const sp = storyProps[i];
        for (const pSpin of sp.spinParts) {
          pSpin.rotation.y = theta * 1.2 + i;
          pSpin.rotation.z = theta * 0.4;
        }
        for (const pBob of sp.bobParts) {
          pBob.position.y += Math.sin(theta * 2 + i) * 0.004;
        }
        for (const pFlk of sp.flickerParts) {
          const s = 0.88 + 0.24 * Math.abs(Math.sin(theta * 5 + i));
          pFlk.scale.set(1, s, 1);
        }
        if (sp.localLight) {
          sp.localLight.intensity = 2.6 + Math.sin(theta * 6 + i) * 0.65;
        }
      }

      // 4. Animate Articulated 3D Characters
      for (let i = 0; i < rigs.length; i++) {
        pose3dCharacterRig(rigs[i], p, i, i === 0 ? speechAmplitude : 0);
      }

      // 5. Animate 3D Particles
      const posAttr = particles.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const base = particles.basePositions;
      const count = arr.length / 3;
      for (let i = 0; i < count; i++) {
        const ix = i * 3;
        if (animPlan.environmentEffect === 'rain-streaks') {
          arr[ix] = base[ix] - p * 0.6;
          arr[ix + 1] = ((base[ix + 1] - p * 9) % 5.5 + 5.5) % 5.5 + 0.2;
        } else if (animPlan.environmentEffect === 'ember-sparks') {
          arr[ix] = base[ix] + Math.sin(theta * 2 + i) * 0.35;
          arr[ix + 1] = ((base[ix + 1] + p * 4.5) % 5.5) + 0.2;
        } else {
          arr[ix] = base[ix] + Math.sin(theta + i * 0.9) * 0.35;
          arr[ix + 1] = base[ix + 1] + Math.cos(theta * 1.4 + i) * 0.28;
        }
      }
      posAttr.needsUpdate = true;

      // 6. Render WebGL Frame -> Composite cleanly over Full-Screen AI Video on Output 2D Canvas
      renderer.setClearColor(0x000000, transparentBackdrop ? 0 : 1);
      renderer.clear();
      renderer.render(threeScene, camera);
      ctx.drawImage(renderer.domElement, 0, 0, width, height);

      if (isRealisticEnvOnly && !transparentBackdrop) {
        drawRealisticCinemaPass({
          ctx,
          width,
          height,
          progress: p,
          accentColor: accent,
          lightingStyle: realistic?.lightingStyle,
          colorGrade: realistic?.colorGrade,
          seed: scene.sceneNumber,
        });
      }

      // 7. Project 3D character head world positions to 2D HUD for speech cues
      const speechCues: Array<{ text: string; screenX: number; screenY: number }> = [];
      for (const rig of rigs) {
        if (!rig.spec.speechCue) continue;
        _projVec.set(rig.root.position.x, 2.25, rig.root.position.z);
        _projVec.project(camera);
        if (_projVec.z < 1) {
          speechCues.push({
            text: rig.spec.speechCue,
            screenX: (_projVec.x * 0.5 + 0.5) * width,
            screenY: (-_projVec.y * 0.5 + 0.5) * height,
          });
        }
      }

      drawSceneEditorialOverlay({
        ctx,
        width,
        height,
        progress: p,
        scene,
        accent,
        presenterName,
        caption,
        disableEdgeFade,
        speechCues,
      });
    },

    dispose() {
      threeScene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.Points).isPoints) {
          const renderable = obj as THREE.Mesh | THREE.Points;
          renderable.geometry?.dispose();
          const mat = renderable.material;
          const mats = Array.isArray(mat) ? mat : [mat];
          for (const m of mats) {
            if (!m) continue;
            const std = m as THREE.MeshStandardMaterial;
            std.map?.dispose();
            m.dispose();
          }
        }
      });
      contactTex.dispose();
    },
  };
}
