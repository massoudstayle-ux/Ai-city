import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { VehicleKind } from './types';
import { VehicleRig } from './models';

THREE.Cache.enabled = true;

const FERRARI_URLS = [
  'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/ferrari.glb',
  'https://cdn.jsdelivr.net/gh/mrdoob/three.js@dev/examples/models/gltf/ferrari.glb',
];

const CITY_CAR_BASE =
  'https://raw.githubusercontent.com/huangserva/manhattan-free-roam/main/public/models/cars';

const DRACO_DECODER_URL = 'https://www.gstatic.com/draco/versioned/decoders/1.5.7/';

let sharedLoader: GLTFLoader | null = null;
function getVehicleGlbLoader(): GLTFLoader {
  if (sharedLoader) return sharedLoader;
  const loader = new GLTFLoader();
  loader.setCrossOrigin('anonymous');
  const draco = new DRACOLoader();
  draco.setDecoderPath(DRACO_DECODER_URL);
  loader.setDRACOLoader(draco);
  sharedLoader = loader;
  return loader;
}

interface VehicleTemplate {
  kind: VehicleKind;
  scene: THREE.Group;
  targetLength: number;
  targetWidth: number;
}

const templateCache = new Map<VehicleKind, Promise<VehicleTemplate>>();

async function loadWithFallback(urls: string[]): Promise<THREE.Group> {
  const loader = getVehicleGlbLoader();
  let lastErr: unknown;
  for (const url of urls) {
    try {
      const gltf = await loader.loadAsync(url);
      return gltf.scene;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr ?? new Error('Failed to load vehicle GLB');
}

function getVehicleUrls(kind: VehicleKind): string[] {
  switch (kind) {
    case 'sports':
      return FERRARI_URLS;
    case 'police':
      return [`${CITY_CAR_BASE}/police.glb`];
    case 'taxi':
      return [`${CITY_CAR_BASE}/taxi.glb`];
    case 'suv':
      return [`${CITY_CAR_BASE}/suv.glb`];
    case 'muscle':
    default:
      return [`${CITY_CAR_BASE}/sedan.glb`];
  }
}

const TARGET_DIMS: Record<VehicleKind, { length: number; width: number }> = {
  sports: { length: 4.56, width: 2.02 },
  muscle: { length: 4.66, width: 1.98 },
  taxi: { length: 4.56, width: 1.96 },
  police: { length: 4.72, width: 2.0 },
  suv: { length: 4.78, width: 2.08 },
};

function getVehicleTemplate(kind: VehicleKind): Promise<VehicleTemplate> {
  const cached = templateCache.get(kind);
  if (cached) return cached;

  const promise = loadWithFallback(getVehicleUrls(kind))
    .then((scene) => ({
      kind,
      scene,
      targetLength: TARGET_DIMS[kind].length,
      targetWidth: TARGET_DIMS[kind].width,
    }))
    .catch((err) => {
      templateCache.delete(kind);
      throw err;
    });

  templateCache.set(kind, promise);
  return promise;
}

function buildFerrariInstance(
  template: VehicleTemplate,
  bodyColor: number,
  isSoftwareGl: boolean,
  maxAnisotropy: number,
  usePhysicalMaterials: boolean
): {
  modelRoot: THREE.Group;
  wheels: THREE.Object3D[];
  frontWheelPivots: THREE.Group[];
  headlights: THREE.Mesh[];
  taillights: THREE.Mesh[];
  bounds: THREE.Box3;
  disposables: Array<{ dispose: () => void }>;
} {
  const disposables: Array<{ dispose: () => void }> = [];
  const raw = template.scene.clone(true);

  const paintMat = usePhysicalMaterials
    ? new THREE.MeshPhysicalMaterial({
        color: bodyColor,
        metalness: 0.72,
        roughness: 0.22,
        clearcoat: isSoftwareGl ? 0.35 : 1.0,
        clearcoatRoughness: 0.08,
      })
    : new THREE.MeshStandardMaterial({
        color: bodyColor,
        metalness: 0.65,
        roughness: 0.24,
        envMapIntensity: 0.95,
      });
  const glassMat = usePhysicalMaterials
    ? new THREE.MeshPhysicalMaterial({
        color: 0xdbeafe,
        metalness: 0.1,
        roughness: 0.06,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
      })
    : new THREE.MeshStandardMaterial({
        color: 0xdbeafe,
        metalness: 0.15,
        roughness: 0.1,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
      });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0xef4444,
    emissiveIntensity: 0.95,
    roughness: 0.2,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfef3c7,
    emissiveIntensity: 1.5,
    roughness: 0.15,
  });
  disposables.push(paintMat, glassMat, tailMat, headMat);

  const headlights: THREE.Mesh[] = [];
  const taillights: THREE.Mesh[] = [];

  raw.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const nextMats = mats.map((m) => {
      if (!m) return m;
      if (m.name === 'Body_Color') return paintMat;
      if (m.name === 'Glass_Gray') return glassMat;
      if (m.name === 'Taillight_Glass') {
        taillights.push(mesh);
        return tailMat;
      }
      if (m.name === 'Projector_Glass') {
        headlights.push(mesh);
        return headMat;
      }
      const cloned = m.clone() as THREE.MeshStandardMaterial;
      if (cloned.map) {
        cloned.map.colorSpace = THREE.SRGBColorSpace;
        cloned.map.anisotropy = maxAnisotropy;
        cloned.map.needsUpdate = true;
      }
      if (typeof cloned.envMapIntensity === 'number') {
        cloned.envMapIntensity = 0.95;
      }
      disposables.push(cloned);
      return cloned;
    });
    mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
  });

  // Compute unscaled size (Ferrari faces -Z originally)
  raw.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(raw);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  const scale = template.targetLength / Math.max(0.1, rawSize.z);
  const centerX = (rawBox.min.x + rawBox.max.x) * 0.5;
  const centerZ = (rawBox.min.z + rawBox.max.z) * 0.5;

  const modelRoot = new THREE.Group();
  const bodyWrapper = new THREE.Group();
  bodyWrapper.rotation.y = Math.PI; // Flip -Z nose to +Z forward
  bodyWrapper.scale.setScalar(scale);
  bodyWrapper.position.set(centerX * scale, -rawBox.min.y * scale, centerZ * scale);
  bodyWrapper.add(raw);
  modelRoot.add(bodyWrapper);

  // Extract wheel nodes into clean un-rotated steerPivot -> spinPivot rigs on modelRoot
  const wheels: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Group[] = [];
  const wheelDefs: Array<{ name: string; isFront: boolean }> = [
    { name: 'wheel_fl', isFront: true },
    { name: 'wheel_fr', isFront: true },
    { name: 'wheel_rl', isFront: false },
    { name: 'wheel_rr', isFront: false },
  ];

  modelRoot.updateMatrixWorld(true);
  for (const def of wheelDefs) {
    const wheelObj = raw.getObjectByName(def.name);
    if (!wheelObj) continue;

    const worldPos = new THREE.Vector3();
    wheelObj.getWorldPosition(worldPos);

    // Detach wheel from raw so it spins around the centered steer/spin pivot
    wheelObj.removeFromParent();
    wheelObj.position.set(0, 0, 0);

    const steerPivot = new THREE.Group();
    steerPivot.position.copy(worldPos);

    const spinPivot = new THREE.Group();
    const alignWrap = new THREE.Group();
    alignWrap.rotation.y = Math.PI;
    alignWrap.scale.setScalar(scale);
    alignWrap.add(wheelObj);

    spinPivot.add(alignWrap);
    steerPivot.add(spinPivot);
    modelRoot.add(steerPivot);

    wheels.push(spinPivot);
    if (def.isFront) {
      frontWheelPivots.push(steerPivot);
    }
  }

  modelRoot.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(modelRoot);

  return {
    modelRoot,
    wheels,
    frontWheelPivots,
    headlights,
    taillights,
    bounds,
    disposables,
  };
}

function buildCityGlbInstance(
  template: VehicleTemplate,
  bodyColor: number,
  maxAnisotropy: number
): {
  modelRoot: THREE.Group;
  bounds: THREE.Box3;
  disposables: Array<{ dispose: () => void }>;
} {
  const disposables: Array<{ dispose: () => void }> = [];
  const raw = template.scene.clone(true);

  const tintColor = new THREE.Color(0xffffff);
  if (template.kind === 'muscle' || template.kind === 'suv') {
    // Subtle automotive clearcoat tint that preserves baked windows/tires/details
    tintColor.setHex(bodyColor).lerp(new THREE.Color(0xffffff), 0.62);
  }

  raw.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const nextMats = mats.map((m) => {
      if (!m) return m;
      const std = m.clone() as THREE.MeshStandardMaterial;
      std.color.copy(tintColor);
      std.roughness = template.kind === 'police' || template.kind === 'taxi' ? 0.34 : 0.32;
      std.metalness = 0.22;
      if (std.map) {
        std.map.colorSpace = THREE.SRGBColorSpace;
        std.map.anisotropy = maxAnisotropy;
        std.map.needsUpdate = true;
      }
      if (typeof std.envMapIntensity === 'number') {
        std.envMapIntensity = 0.85;
      }
      std.needsUpdate = true;
      disposables.push(std);
      return std;
    });
    mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
  });

  raw.updateMatrixWorld(true);
  const initialBox = new THREE.Box3().setFromObject(raw);
  const initialSize = initialBox.getSize(new THREE.Vector3());

  // Rotate models exported along X (e.g. SUV) so forward length aligns along +Z
  if (initialSize.x > initialSize.z) {
    raw.rotation.y = Math.PI / 2;
    raw.updateMatrixWorld(true);
  }

  const orientedBox = new THREE.Box3().setFromObject(raw);
  const orientedSize = orientedBox.getSize(new THREE.Vector3());
  const orientedCenter = orientedBox.getCenter(new THREE.Vector3());

  const sUniform = Math.min(
    template.targetLength / Math.max(0.1, orientedSize.z),
    (template.targetWidth * 1.06) / Math.max(0.1, orientedSize.x)
  );
  const stretchZ = Math.min(
    template.targetLength / Math.max(0.1, orientedSize.z * sUniform),
    1.1
  );

  const modelRoot = new THREE.Group();
  const scaleWrap = new THREE.Group();
  scaleWrap.scale.set(sUniform, sUniform, sUniform * stretchZ);
  raw.position.set(-orientedCenter.x, -orientedBox.min.y, -orientedCenter.z);
  scaleWrap.add(raw);
  modelRoot.add(scaleWrap);

  modelRoot.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(modelRoot);

  return { modelRoot, bounds, disposables };
}

/**
 * Asynchronously upgrades an existing VehicleRig in-place with a real 3D model
 * loaded from the internet while keeping contact shadow, nitro flames,
 * police roof strobe lights, and interactive driving physics intact.
 */
export async function upgradeVehicleWithExternalGlb(
  rig: VehicleRig,
  kind: VehicleKind,
  bodyColor: number,
  isSoftwareGl: boolean,
  maxAnisotropy: number,
  isDisposed: () => boolean,
  onDisposables: (items: Array<{ dispose: () => void }>) => void,
  usePhysicalMaterials = true
): Promise<{ hasTransparentCabin: boolean }> {
  const template = await getVehicleTemplate(kind);
  if (isDisposed()) return { hasTransparentCabin: false };

  // Preserve the ground contact shadow mesh (first PlaneGeometry child) & nitro flame meshes
  const preservedShadow = rig.group.children[0];
  const flameMat =
    rig.nitroFlames[0]?.material ??
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 });
  const flameGeo =
    rig.nitroFlames[0]?.geometry ?? new THREE.ConeGeometry(0.1, 0.65, 8).rotateX(-Math.PI / 2);

  const clearExistingMeshes = () => {
    for (let i = rig.group.children.length - 1; i >= 0; i--) {
      const ch = rig.group.children[i];
      if (ch === preservedShadow) continue;
      if (ch.userData.keepDriverMount) continue;
      rig.group.remove(ch);
    }
  };

  if (kind === 'sports') {
    const ferrari = buildFerrariInstance(
      template,
      bodyColor,
      isSoftwareGl,
      maxAnisotropy,
      usePhysicalMaterials
    );
    if (isDisposed()) {
      ferrari.disposables.forEach((d) => d.dispose());
      return { hasTransparentCabin: false };
    }

    clearExistingMeshes();
    rig.group.add(ferrari.modelRoot);
    rig.wheels = ferrari.wheels;
    rig.frontWheelPivots = ferrari.frontWheelPivots;
    if (ferrari.headlights.length) rig.headlights = ferrari.headlights;
    if (ferrari.taillights.length) rig.taillights = ferrari.taillights;

    const b = ferrari.bounds;
    const size = b.getSize(new THREE.Vector3());
    rig.width = size.x;
    rig.length = size.z;
    rig.height = size.y;
    rig.driverSeatPos.set(0.34, 0.38, -0.06);
    rig.cabinHeadroom = Math.max(0.55, b.max.y - 0.38);

    // Reposition nitro flames cleanly behind rear diffuser
    const newFlames: THREE.Mesh[] = [];
    for (const ox of [-0.52, 0.52]) {
      const fl = new THREE.Mesh(flameGeo, flameMat);
      fl.position.set(ox, 0.24, b.min.z - 0.34);
      fl.visible = false;
      rig.group.add(fl);
      newFlames.push(fl);
    }
    rig.nitroFlames = newFlames;

    onDisposables(ferrari.disposables);
    return { hasTransparentCabin: true };
  }

  // City GLB vehicles (police, taxi, sedan/muscle, suv)
  const car = buildCityGlbInstance(template, bodyColor, maxAnisotropy);
  if (isDisposed()) {
    car.disposables.forEach((d) => d.dispose());
    return { hasTransparentCabin: false };
  }

  clearExistingMeshes();
  rig.group.add(car.modelRoot);
  rig.wheels = [];
  rig.frontWheelPivots = [];

  const b = car.bounds;
  const size = b.getSize(new THREE.Vector3());
  rig.width = size.x;
  rig.length = size.z;
  rig.height = size.y;

  // Reposition nitro flames at rear bumper
  const newFlames: THREE.Mesh[] = [];
  for (const ox of [-0.46, 0.46]) {
    const fl = new THREE.Mesh(flameGeo, flameMat);
    fl.position.set(ox, 0.24, b.min.z - 0.32);
    fl.visible = false;
    rig.group.add(fl);
    newFlames.push(fl);
  }
  rig.nitroFlames = newFlames;

  // Add subtle emissive headlight & brake-light glow lenses aligned to car bounds
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0xef4444,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });
  const lensGeo = new THREE.BoxGeometry(0.28, 0.09, 0.04);
  car.disposables.push(headMat, tailMat, lensGeo);

  const newHeadlights: THREE.Mesh[] = [];
  const newTaillights: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(lensGeo, headMat);
    hl.position.set(side * (size.x * 0.34), size.y * 0.42, b.max.z - 0.03);
    rig.group.add(hl);
    newHeadlights.push(hl);

    const tl = new THREE.Mesh(lensGeo, tailMat.clone());
    car.disposables.push(tl.material);
    tl.position.set(side * (size.x * 0.34), size.y * 0.46, b.min.z + 0.03);
    rig.group.add(tl);
    newTaillights.push(tl);
  }
  rig.headlights = newHeadlights;
  rig.taillights = newTaillights;

  // Synchronize flashing red/blue police lightbar pods onto the real police cruiser roof
  if (kind === 'police') {
    const strobeGeo = new THREE.BoxGeometry(0.36, 0.085, 0.16);
    const sirenRedMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.6,
      roughness: 0.18,
    });
    const sirenBlueMat = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      emissive: 0x3b82f6,
      emissiveIntensity: 1.6,
      roughness: 0.18,
    });
    car.disposables.push(strobeGeo, sirenRedMat, sirenBlueMat);

    const redPod = new THREE.Mesh(strobeGeo, sirenRedMat);
    redPod.position.set(-0.24, b.max.y - 0.03, -0.1);
    const bluePod = new THREE.Mesh(strobeGeo, sirenBlueMat);
    bluePod.position.set(0.24, b.max.y - 0.03, -0.1);
    rig.group.add(redPod, bluePod);
    rig.sirenRed = redPod;
    rig.sirenBlue = bluePod;
  }

  onDisposables(car.disposables);
  return { hasTransparentCabin: false };
}

export function clearExternalVehicleCache(): void {
  templateCache.clear();
}
