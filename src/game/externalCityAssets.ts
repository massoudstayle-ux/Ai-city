import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Tree } from '@dgreenheck/ez-tree';
import { BenchSpot } from './types';

THREE.Cache.enabled = true;

const LANDMARK_BASE =
  'https://raw.githubusercontent.com/huangserva/manhattan-free-roam/main/public/models/landmarks';
const POLYHAVEN_TEX_BASE = 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k';
const POLYFORK_CDN = 'https://polyfork.dev/cdn';

const DOWNTOWN_BUILDINGS = [
  'onevanderbilt',
  'bankofamerica',
  'hudsonyards30',
  'citigroup',
  'empirestate',
] as const;

const MIDRISE_BUILDINGS = [
  'waldorf',
  'metlife',
  'worldwide',
  'chanin',
  'nytimes',
] as const;

const EZ_TREE_PRESETS = ['Oak Small', 'Ash Small', 'Aspen Small'] as const;

export interface BuildingSlot {
  group: THREE.Group;
  bw: number;
  bd: number;
  bh: number;
  isDowntown: boolean;
  variantSeed: number;
  cx: number;
  cz: number;
}

export interface PlazaSlot {
  cx: number;
  cz: number;
  variant: 'fountain' | 'kiosco';
  groundY: number;
  proceduralMeshes: THREE.Object3D[];
}

export interface CityExternalUpgradeTargets {
  scene: THREE.Scene;
  asphaltMat: THREE.MeshStandardMaterial;
  sidewalkMat: THREE.MeshStandardMaterial;
  curbMat: THREE.MeshStandardMaterial;
  seawallMat: THREE.MeshStandardMaterial;
  grassMat: THREE.MeshStandardMaterial;
  plazaWalkMat: THREE.MeshStandardMaterial;
  buildingSlots: BuildingSlot[];
  plazaSlots: PlazaSlot[];
  benchSpots: BenchSpot[];
  proceduralBenchMeshes: THREE.Object3D[];
  shadeTreePositions: Array<[number, number, number]>;
  proceduralShadeMeshes: THREE.Object3D[];
  podiumWallMat: THREE.Material;
  nightGlowMaterials: THREE.MeshStandardMaterial[];
}

let sharedGlbLoader: GLTFLoader | null = null;
function getCityGlbLoader(): GLTFLoader {
  if (sharedGlbLoader) return sharedGlbLoader;
  const loader = new GLTFLoader();
  loader.setCrossOrigin('anonymous');
  sharedGlbLoader = loader;
  return loader;
}

interface BuildingTemplate {
  scene: THREE.Group;
  size: THREE.Vector3;
  minY: number;
  centerX: number;
  centerZ: number;
}

export interface CityExternalLoadOptions {
  isMobile?: boolean;
  loadGroundPbrMaps?: boolean;
  onProgress?: (done: number, total: number, label: string) => void;
}

const buildingTemplateCache = new Map<string, Promise<BuildingTemplate>>();
const propTemplateCache = new Map<string, Promise<THREE.Group>>();

function normalizeGeometryForMerge(
  srcGeo: THREE.BufferGeometry,
  worldMatrix: THREE.Matrix4
): THREE.BufferGeometry {
  const cloned = srcGeo.clone();
  cloned.applyMatrix4(worldMatrix);
  const nonIndexed = cloned.index ? cloned.toNonIndexed() : cloned;
  if (nonIndexed !== cloned) {
    cloned.dispose();
  }

  if (!nonIndexed.attributes.normal) {
    nonIndexed.computeVertexNormals();
  }

  const posAttr = nonIndexed.attributes.position;
  const normAttr = nonIndexed.attributes.normal;
  let uvAttr = nonIndexed.attributes.uv;
  if (!uvAttr && posAttr) {
    uvAttr = new THREE.BufferAttribute(new Float32Array(posAttr.count * 2), 2);
  }

  const clean = new THREE.BufferGeometry();
  clean.setAttribute('position', posAttr);
  clean.setAttribute('normal', normAttr);
  if (uvAttr) {
    clean.setAttribute('uv', uvAttr);
  }
  return clean;
}

function mergeBuildingTemplateMeshes(
  root: THREE.Group,
  isGlassTower: boolean,
  maxAnisotropy: number,
  isMobile: boolean
): void {
  root.updateMatrixWorld(true);

  const buckets = new Map<
    string,
    { map: THREE.Texture | null; geos: THREE.BufferGeometry[] }
  >();
  const oldMaterials = new Set<THREE.Material>();
  const oldGeometries = new Set<THREE.BufferGeometry>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    oldGeometries.add(mesh.geometry);

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (m) oldMaterials.add(m);
    }

    const firstMat = mats[0] as THREE.MeshStandardMaterial | undefined;
    const map = firstMat?.map ?? null;
    if (map) {
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = maxAnisotropy;
      map.needsUpdate = true;
    }

    const bucketKey = map ? map.uuid : 'plain';
    let bucket = buckets.get(bucketKey);
    if (!bucket) {
      bucket = { map, geos: [] };
      buckets.set(bucketKey, bucket);
    }

    const normalized = normalizeGeometryForMerge(mesh.geometry, mesh.matrixWorld);
    if (normalized.attributes.position && normalized.attributes.position.count > 0) {
      bucket.geos.push(normalized);
    } else {
      normalized.dispose();
    }
  });

  if (buckets.size === 0) return;

  while (root.children.length > 0) {
    root.remove(root.children[0]);
  }
  oldGeometries.forEach((g) => g.dispose());
  oldMaterials.forEach((m) => m.dispose());

  for (const { map, geos } of buckets.values()) {
    if (geos.length === 0) continue;
    const mergedGeo = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (geos.length > 1) {
      geos.forEach((g) => g.dispose());
    }
    if (!mergedGeo) continue;

    mergedGeo.computeBoundingBox();
    mergedGeo.computeBoundingSphere();

    // Explicitly set non-1.0 metalness because GLTF2 defaults omitted metallicFactor to 1.0
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map,
      roughness: isGlassTower ? 0.44 : 0.66,
      metalness: isGlassTower ? 0.22 : 0.08,
      envMapIntensity: isGlassTower ? 0.95 : 0.65,
    });

    const mergedMesh = new THREE.Mesh(mergedGeo, mat);
    mergedMesh.castShadow = !isMobile;
    mergedMesh.receiveShadow = true;
    mergedMesh.frustumCulled = true;
    root.add(mergedMesh);
  }
}

function loadBuildingTemplate(
  id: string,
  isGlassTower: boolean,
  maxAnisotropy: number,
  isMobile: boolean
): Promise<BuildingTemplate> {
  const cacheKey = `${id}:${isMobile ? 'm' : 'd'}`;
  const cached = buildingTemplateCache.get(cacheKey);
  if (cached) return cached;

  const loader = getCityGlbLoader();
  const promise = loader
    .loadAsync(`${LANDMARK_BASE}/${id}.glb`)
    .then((gltf) => {
      const root = gltf.scene;
      mergeBuildingTemplateMeshes(root, isGlassTower, maxAnisotropy, isMobile);

      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());

      return {
        scene: root,
        size,
        minY: box.min.y,
        centerX: center.x,
        centerZ: center.z,
      };
    })
    .catch((err) => {
      buildingTemplateCache.delete(cacheKey);
      throw err;
    });

  buildingTemplateCache.set(cacheKey, promise);
  return promise;
}

function loadPropGlb(
  filename: string,
  maxAnisotropy: number,
  isMobile: boolean
): Promise<THREE.Group> {
  const cacheKey = `${filename}:${isMobile ? 'm' : 'd'}`;
  const cached = propTemplateCache.get(cacheKey);
  if (cached) return cached;

  const loader = getCityGlbLoader();
  const promise = loader
    .loadAsync(`${POLYFORK_CDN}/${filename}`)
    .then((gltf) => {
      const root = gltf.scene;
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = !isMobile;
        mesh.receiveShadow = true;

        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const std = m as THREE.MeshStandardMaterial | undefined;
          if (!std) continue;
          if (std.map) {
            std.map.colorSpace = THREE.SRGBColorSpace;
            std.map.anisotropy = maxAnisotropy;
            std.map.needsUpdate = true;
          }
          if (typeof std.metalness === 'number' && !std.metalnessMap && std.metalness > 0.85) {
            std.metalness = 0.14;
          }
          if (typeof std.roughness === 'number' && std.roughness < 0.2) {
            std.roughness = 0.45;
          }
          std.envMapIntensity = 0.78;
          std.needsUpdate = true;
        }
      });
      return root;
    })
    .catch((err) => {
      propTemplateCache.delete(cacheKey);
      throw err;
    });

  propTemplateCache.set(cacheKey, promise);
  return promise;
}

function groundAndScaleModel(
  model: THREE.Group,
  targetSpanXZ?: number,
  targetHeight?: number
): void {
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());

  let scale = 1;
  if (targetSpanXZ && Math.max(size.x, size.z) > 0.05) {
    scale = targetSpanXZ / Math.max(size.x, size.z);
  } else if (targetHeight && size.y > 0.05) {
    scale = targetHeight / size.y;
  }

  model.scale.multiplyScalar(scale);
  model.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(model);
  const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
  model.position.set(
    model.position.x - scaledCenter.x,
    model.position.y - scaledBox.min.y,
    model.position.z - scaledCenter.z
  );
  // Suppress unused warning on center
  void center;
}

function buildBotanicalTreeTemplate(
  presetName: string,
  seed: number,
  maxAnisotropy: number
): {
  branchesGeo: THREE.BufferGeometry;
  branchesMat: THREE.MeshStandardMaterial;
  leavesGeo: THREE.BufferGeometry;
  leavesMat: THREE.MeshStandardMaterial;
  height: number;
} {
  const tree = new Tree();
  tree.loadPreset(presetName);
  tree.options.seed = seed;
  tree.generate();

  const bGeo = tree.branchesMesh.geometry.clone();
  const lGeo = tree.leavesMesh.geometry.clone();

  bGeo.computeBoundingBox();
  lGeo.computeBoundingBox();
  const combinedMinY = Math.min(
    bGeo.boundingBox?.min.y ?? 0,
    lGeo.boundingBox?.min.y ?? 0
  );
  const combinedMaxY = Math.max(
    bGeo.boundingBox?.max.y ?? 5,
    lGeo.boundingBox?.max.y ?? 5
  );
  if (combinedMinY !== 0) {
    bGeo.translate(0, -combinedMinY, 0);
    lGeo.translate(0, -combinedMinY, 0);
  }
  const height = Math.max(0.5, combinedMaxY - combinedMinY);

  const srcBranchMat = tree.branchesMesh.material as THREE.MeshPhongMaterial;
  if (srcBranchMat.map) {
    srcBranchMat.map.colorSpace = THREE.SRGBColorSpace;
    srcBranchMat.map.anisotropy = maxAnisotropy;
    srcBranchMat.map.needsUpdate = true;
  }
  const branchesMat = new THREE.MeshStandardMaterial({
    color: 0xd6c3ad,
    map: srcBranchMat.map ?? null,
    normalMap: srcBranchMat.normalMap ?? null,
    roughness: 0.9,
    metalness: 0.02,
  });

  const srcLeavesMat = tree.leavesMesh.material as THREE.MeshPhongMaterial;
  if (srcLeavesMat.map) {
    srcLeavesMat.map.colorSpace = THREE.SRGBColorSpace;
    srcLeavesMat.map.anisotropy = maxAnisotropy;
    srcLeavesMat.map.needsUpdate = true;
  }
  const leavesMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: srcLeavesMat.map ?? null,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.02,
  });

  tree.branchesMesh.geometry.dispose();
  tree.leavesMesh.geometry.dispose();
  (tree.branchesMesh.material as THREE.Material).dispose();
  (tree.leavesMesh.material as THREE.Material).dispose();

  return {
    branchesGeo: bGeo,
    branchesMat,
    leavesGeo: lGeo,
    leavesMat,
    height,
  };
}

function loadPbrTex(
  loader: THREE.TextureLoader,
  url: string,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
  maxAnisotropy: number
): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (tex) => {
        tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX, repeatY);
        tex.anisotropy = maxAnisotropy;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      reject
    );
  });
}

function applyBuildingToSlot(
  slot: BuildingSlot,
  tpl: BuildingTemplate,
  podiumMat: THREE.Material,
  disposables: Array<{ dispose: () => void }>,
  isMobile: boolean
): void {
  while (slot.group.children.length > 0) {
    const oldChild = slot.group.children[0];
    slot.group.remove(oldChild);
    if ((oldChild as THREE.Mesh).isMesh) {
      (oldChild as THREE.Mesh).geometry?.dispose();
    }
  }

  const plinthH = 0.34;
  const plinthGeo = new THREE.BoxGeometry(slot.bw + 0.42, plinthH, slot.bd + 0.42);
  disposables.push(plinthGeo);
  const plinth = new THREE.Mesh(plinthGeo, podiumMat);
  plinth.position.y = plinthH * 0.5;
  plinth.castShadow = !isMobile;
  plinth.receiveShadow = true;
  slot.group.add(plinth);

  const model = tpl.scene.clone(true);
  const needsQuarterTurn =
    (tpl.size.x > tpl.size.z) !== (slot.bw > slot.bd);
  const rawW = needsQuarterTurn ? tpl.size.z : tpl.size.x;
  const rawD = needsQuarterTurn ? tpl.size.x : tpl.size.z;

  const fitRatio = Math.min(
    (slot.bw * 0.96) / Math.max(0.05, rawW),
    (slot.bd * 0.96) / Math.max(0.05, rawD)
  );
  const sx = Math.min((slot.bw * 0.96) / Math.max(0.05, rawW), fitRatio * 1.45);
  const sz = Math.min((slot.bd * 0.96) / Math.max(0.05, rawD), fitRatio * 1.45);
  const sy = slot.bh / Math.max(0.1, tpl.size.y);

  const innerPivot = new THREE.Group();
  innerPivot.position.y = plinthH;
  innerPivot.scale.set(sx, sy, sz);
  if (needsQuarterTurn) {
    innerPivot.rotation.y = Math.PI / 2;
  }

  model.position.set(-tpl.centerX, -tpl.minY, -tpl.centerZ);
  innerPivot.add(model);
  slot.group.add(innerPivot);
}

/**
 * Upgrades the city's streets, green plazas (fountain, gazebo, hedges, planters, park lamps),
 * real GLB park benches, botanical trees (@dgreenheck/ez-tree), and textured skyscrapers.
 */
export function upgradeCityWithExternalAssets(
  targets: CityExternalUpgradeTargets,
  maxAnisotropy: number,
  isDisposed: () => boolean,
  options?: CityExternalLoadOptions
): { dispose: () => void; readyPromise: Promise<void> } {
  const disposables: Array<{ dispose: () => void }> = [];
  const texLoader = new THREE.TextureLoader();
  texLoader.setCrossOrigin('anonymous');

  const isMobile = Boolean(options?.isMobile);
  const loadGroundPbrMaps = options?.loadGroundPbrMaps ?? !isMobile;
  const pendingTasks: Array<Promise<unknown>> = [];

  const totalUnits =
    5 + // ground surface sets
    (targets.plazaSlots.length > 0 ? 1 : 0) +
    (targets.benchSpots.length > 0 ? 1 : 0) +
    DOWNTOWN_BUILDINGS.length +
    MIDRISE_BUILDINGS.length;
  let completedUnits = 0;
  const trackUnit = <T,>(promise: Promise<T>, label: string): Promise<T> => {
    const wrapped = promise.finally(() => {
      completedUnits += 1;
      if (!isDisposed()) {
        options?.onProgress?.(completedUnits, totalUnits, label);
      }
    });
    pendingTasks.push(wrapped);
    return wrapped;
  };

  // 1. Upgrade Asphalt Road, Sidewalk Bricks, Seawall, Park Grass & Plaza Cobblestones
  const asphaltLoads = loadGroundPbrMaps
    ? [
        loadPbrTex(texLoader, `${POLYHAVEN_TEX_BASE}/asphalt_03/asphalt_03_diff_1k.jpg`, 38, 38, true, maxAnisotropy),
        loadPbrTex(texLoader, `${POLYHAVEN_TEX_BASE}/asphalt_03/asphalt_03_nor_gl_1k.jpg`, 38, 38, false, maxAnisotropy),
        loadPbrTex(texLoader, `${POLYHAVEN_TEX_BASE}/asphalt_03/asphalt_03_rough_1k.jpg`, 38, 38, false, maxAnisotropy),
      ]
    : [
        loadPbrTex(texLoader, `${POLYHAVEN_TEX_BASE}/asphalt_03/asphalt_03_diff_1k.jpg`, 38, 38, true, maxAnisotropy),
      ];

  trackUnit(
    Promise.all(asphaltLoads)
      .then(([diff, nor, rough]) => {
        if (isDisposed()) {
          diff?.dispose();
          nor?.dispose();
          rough?.dispose();
          return;
        }
        if (diff) {
          disposables.push(diff);
          targets.asphaltMat.map = diff;
        }
        if (nor) {
          disposables.push(nor);
          targets.asphaltMat.normalMap = nor;
          targets.asphaltMat.normalScale.set(0.65, 0.65);
        }
        if (rough) {
          disposables.push(rough);
          targets.asphaltMat.roughnessMap = rough;
        }
        targets.asphaltMat.roughness = 0.94;
        targets.asphaltMat.needsUpdate = true;
      })
      .catch(() => {}),
    'جاري تحميل خامات الطرق...'
  );

  const sidewalkLoads = loadGroundPbrMaps
    ? [
        loadPbrTex(texLoader, `${POLYHAVEN_TEX_BASE}/brick_pavement_02/brick_pavement_02_diff_1k.jpg`, 5, 5, true, maxAnisotropy),
        loadPbrTex(texLoader, `${POLYHAVEN_TEX_BASE}/brick_pavement_02/brick_pavement_02_nor_gl_1k.jpg`, 5, 5, false, maxAnisotropy),
        loadPbrTex(texLoader, `${POLYHAVEN_TEX_BASE}/brick_pavement_02/brick_pavement_02_rough_1k.jpg`, 5, 5, false, maxAnisotropy),
      ]
    : [
        loadPbrTex(texLoader, `${POLYHAVEN_TEX_BASE}/brick_pavement_02/brick_pavement_02_diff_1k.jpg`, 5, 5, true, maxAnisotropy),
      ];

  trackUnit(
    Promise.all(sidewalkLoads)
      .then(([diff, nor, rough]) => {
        if (isDisposed()) {
          diff?.dispose();
          nor?.dispose();
          rough?.dispose();
          return;
        }
        if (diff) {
          disposables.push(diff);
          targets.sidewalkMat.map = diff;
        }
        if (nor) {
          disposables.push(nor);
          targets.sidewalkMat.normalMap = nor;
          targets.sidewalkMat.normalScale.set(0.55, 0.55);
        }
        if (rough) {
          disposables.push(rough);
          targets.sidewalkMat.roughnessMap = rough;
        }
        targets.sidewalkMat.roughness = 0.88;
        targets.sidewalkMat.needsUpdate = true;
      })
      .catch(() => {}),
    'جاري تحميل خامات الأرصفة...'
  );

  // Realistic 1K PBR Grass for the Green Plazas
  const grassLoads = loadGroundPbrMaps
    ? [
        loadPbrTex(texLoader, `${POLYHAVEN_TEX_BASE}/grass_path_2/grass_path_2_diff_1k.jpg`, 6, 6, true, maxAnisotropy),
        loadPbrTex(texLoader, `${POLYHAVEN_TEX_BASE}/grass_path_2/grass_path_2_nor_gl_1k.jpg`, 6, 6, false, maxAnisotropy),
        loadPbrTex(texLoader, `${POLYHAVEN_TEX_BASE}/grass_path_2/grass_path_2_rough_1k.jpg`, 6, 6, false, maxAnisotropy),
      ]
    : [
        loadPbrTex(texLoader, `${POLYHAVEN_TEX_BASE}/grass_path_2/grass_path_2_diff_1k.jpg`, 6, 6, true, maxAnisotropy),
      ];

  trackUnit(
    Promise.all(grassLoads)
      .then(([diff, nor, rough]) => {
        if (isDisposed()) {
          diff?.dispose();
          nor?.dispose();
          rough?.dispose();
          return;
        }
        targets.grassMat.color.setHex(0xffffff);
        if (diff) {
          disposables.push(diff);
          targets.grassMat.map = diff;
        }
        if (nor) {
          disposables.push(nor);
          targets.grassMat.normalMap = nor;
          targets.grassMat.normalScale.set(0.7, 0.7);
        }
        if (rough) {
          disposables.push(rough);
          targets.grassMat.roughnessMap = rough;
        }
        targets.grassMat.roughness = 0.92;
        targets.grassMat.needsUpdate = true;
      })
      .catch(() => {}),
    'جاري تحميل خامات الحدائق...'
  );

  // Realistic 1K PBR Cobblestone for Plaza Central Terrace & Walkways
  const plazaWalkLoads = loadGroundPbrMaps
    ? [
        loadPbrTex(texLoader, `${POLYHAVEN_TEX_BASE}/cobblestone_pavement/cobblestone_pavement_diff_1k.jpg`, 4, 4, true, maxAnisotropy),
        loadPbrTex(texLoader, `${POLYHAVEN_TEX_BASE}/cobblestone_pavement/cobblestone_pavement_nor_gl_1k.jpg`, 4, 4, false, maxAnisotropy),
        loadPbrTex(texLoader, `${POLYHAVEN_TEX_BASE}/cobblestone_pavement/cobblestone_pavement_rough_1k.jpg`, 4, 4, false, maxAnisotropy),
      ]
    : [
        loadPbrTex(texLoader, `${POLYHAVEN_TEX_BASE}/cobblestone_pavement/cobblestone_pavement_diff_1k.jpg`, 4, 4, true, maxAnisotropy),
      ];

  trackUnit(
    Promise.all(plazaWalkLoads)
      .then(([diff, nor, rough]) => {
        if (isDisposed()) {
          diff?.dispose();
          nor?.dispose();
          rough?.dispose();
          return;
        }
        targets.plazaWalkMat.color.setHex(0xffffff);
        if (diff) {
          disposables.push(diff);
          targets.plazaWalkMat.map = diff;
        }
        if (nor) {
          disposables.push(nor);
          targets.plazaWalkMat.normalMap = nor;
          targets.plazaWalkMat.normalScale.set(0.6, 0.6);
        }
        if (rough) {
          disposables.push(rough);
          targets.plazaWalkMat.roughnessMap = rough;
        }
        targets.plazaWalkMat.roughness = 0.84;
        targets.plazaWalkMat.needsUpdate = true;
      })
      .catch(() => {}),
    'جاري تحميل الساحات...'
  );

  trackUnit(
    loadPbrTex(texLoader, `${POLYHAVEN_TEX_BASE}/concrete_floor_01/concrete_floor_01_diff_1k.jpg`, 12, 1, true, maxAnisotropy)
      .then((diff) => {
        if (isDisposed()) {
          diff.dispose();
          return;
        }
        disposables.push(diff);
        targets.seawallMat.map = diff;
        targets.seawallMat.needsUpdate = true;
      })
      .catch(() => {}),
    'جاري تحميل الكورنيش البحري...'
  );

  // 2. Upgrade Green Plazas with Realistic Internet GLB Landmarks, Hedges, Planters & Globe Lamps
  if (targets.plazaSlots.length > 0) {
    trackUnit(
      Promise.all([
        loadPropGlb('campus-plaza-fountain-a0cab1.glb', maxAnisotropy, isMobile),
        loadPropGlb('plaza-kiosco-4a6c6e.glb', maxAnisotropy, isMobile),
        loadPropGlb('hedgerow-run-7ffc62.glb', maxAnisotropy, isMobile),
        loadPropGlb('flower-planter-550bfb.glb', maxAnisotropy, isMobile),
        loadPropGlb('globe-lamp-346cb6.glb', maxAnisotropy, isMobile),
      ])
        .then(([fountainTpl, kioscoTpl, hedgeTpl, planterTpl, lampTpl]) => {
          if (isDisposed()) return;

          // Shared glowing bulb material for the park globe lamps
          const parkLampGlowMat = new THREE.MeshStandardMaterial({
            color: 0xfffbeb,
            emissive: 0xfde68a,
            emissiveIntensity: 0.4,
            roughness: 0.2,
            metalness: 0.05,
          });
          disposables.push(parkLampGlowMat);
          targets.nightGlowMaterials.push(parkLampGlowMat);

          for (const plaza of targets.plazaSlots) {
            // Remove placeholder primitive basin/obelisk meshes
            for (const oldMesh of plaza.proceduralMeshes) {
              targets.scene.remove(oldMesh);
            }

            const plazaGroup = new THREE.Group();
            plazaGroup.position.set(plaza.cx, plaza.groundY, plaza.cz);

            if (plaza.variant === 'fountain') {
              const fountain = fountainTpl.clone(true);
              groundAndScaleModel(fountain, 5.4);
              plazaGroup.add(fountain);
            } else {
              const kiosco = kioscoTpl.clone(true);
              groundAndScaleModel(kiosco, 7.2);
              plazaGroup.add(kiosco);
            }

            // Ornamental trimmed hedgerows framing the 4 lawn quadrants
            const hedgeConfigs: Array<[number, number, number]> = [
              [0, -10.8, 0],
              [0, 10.8, Math.PI],
              [-10.8, 0, Math.PI / 2],
              [10.8, 0, -Math.PI / 2],
            ];
            for (const [hx, hz, rot] of hedgeConfigs) {
              const hedge = hedgeTpl.clone(true);
              groundAndScaleModel(hedge, 3.8);
              hedge.position.set(hx, 0, hz);
              hedge.rotation.y = rot;
              plazaGroup.add(hedge);
            }

            // Colorful flower planters flanking plaza entry paths
            const planterCoords: Array<[number, number, number]> = [
              [-4.6, -4.6, 0.3],
              [4.6, -4.6, -0.3],
              [-4.6, 4.6, 2.8],
              [4.6, 4.6, -2.8],
            ];
            for (const [px, pz, rot] of planterCoords) {
              const planter = planterTpl.clone(true);
              groundAndScaleModel(planter, 1.35);
              planter.position.set(px, 0, pz);
              planter.rotation.y = rot;
              plazaGroup.add(planter);
            }

            // Classic park globe lamp posts around the plaza paths
            const lampCoords: Array<[number, number]> = [
              [-7.6, -7.6],
              [7.6, -7.6],
              [-7.6, 7.6],
              [7.6, 7.6],
            ];
            for (const [lx, lz] of lampCoords) {
              const lamp = lampTpl.clone(true);
              groundAndScaleModel(lamp, undefined, 3.6);
              lamp.position.set(lx, 0, lz);
              // Make top globe glass emissive at night
              lamp.traverse((child) => {
                const m = child as THREE.Mesh;
                if (!m.isMesh) return;
                const box = new THREE.Box3().setFromObject(m);
                if (box.min.y > 2.4) {
                  m.material = parkLampGlowMat;
                }
              });
              plazaGroup.add(lamp);
            }

            targets.scene.add(plazaGroup);
          }
        })
        .catch(() => {
          // Keep procedural plaza centerpiece on unexpected offline failure
        }),
      'جاري تجهيز الساحة والحدائق...'
    );
  }

  // 3. Upgrade City Park & Sidewalk Benches with Real Internet GLB Benches
  if (targets.benchSpots.length > 0) {
    trackUnit(
      Promise.all([
        loadPropGlb('park-bench-dc8b62.glb', maxAnisotropy, isMobile),
        loadPropGlb('slatted-park-bench-24b90b.glb', maxAnisotropy, isMobile),
      ])
        .then(([nycBenchTpl, slattedBenchTpl]) => {
          if (isDisposed()) return;
          for (const oldMesh of targets.proceduralBenchMeshes) {
            targets.scene.remove(oldMesh);
          }

          targets.benchSpots.forEach((spot, idx) => {
            const tpl = idx % 2 === 0 ? nycBenchTpl : slattedBenchTpl;
            const bench = tpl.clone(true);
            // Ground cleanly without shifting XZ away from backrest center
            bench.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(bench);
            bench.position.set(spot.x, spot.y - box.min.y, spot.z);
            bench.rotation.y = spot.heading;
            targets.scene.add(bench);
          });
        })
        .catch(() => {
          // Keep procedural benches if network unavailable
        }),
      'جاري تجهيز المقاعد...'
    );
  }

  // 4. Replace Procedural Blob Trees with Botanical Multi-Branch EZ-Tree InstancedMeshes
  if (targets.shadeTreePositions.length > 0) {
    try {
      const speciesTemplates = EZ_TREE_PRESETS.map((preset, idx) =>
        buildBotanicalTreeTemplate(preset, 1024 + idx * 313, maxAnisotropy)
      );

      for (const obj of targets.proceduralShadeMeshes) {
        targets.scene.remove(obj);
      }

      const buckets = speciesTemplates.map(
        () => [] as Array<[number, number, number, number]>
      );
      targets.shadeTreePositions.forEach(([sx, sz, scale], idx) => {
        buckets[idx % buckets.length].push([sx, sz, scale, idx]);
      });

      const dummy = new THREE.Object3D();
      const tintHelper = new THREE.Color();
      buckets.forEach((items, spIdx) => {
        if (items.length === 0) return;
        const tpl = speciesTemplates[spIdx];
        disposables.push(
          tpl.branchesGeo,
          tpl.branchesMat,
          tpl.leavesGeo,
          tpl.leavesMat
        );

        const branchInst = new THREE.InstancedMesh(
          tpl.branchesGeo,
          tpl.branchesMat,
          items.length
        );
        branchInst.castShadow = !isMobile;
        branchInst.receiveShadow = true;

        const leafInst = new THREE.InstancedMesh(
          tpl.leavesGeo,
          tpl.leavesMat,
          items.length
        );
        leafInst.castShadow = !isMobile;
        leafInst.receiveShadow = true;

        items.forEach(([sx, sz, scale, seedIdx], i) => {
          const targetH = 7.4 * scale;
          const s = targetH / tpl.height;
          dummy.position.set(sx, 0.14, sz);
          dummy.rotation.set(0, (seedIdx * 1.73) % (Math.PI * 2), 0);
          dummy.scale.setScalar(s);
          dummy.updateMatrix();
          branchInst.setMatrixAt(i, dummy.matrix);
          leafInst.setMatrixAt(i, dummy.matrix);

          const shade = 0.86 + (seedIdx % 4) * 0.06;
          tintHelper.setRGB(shade * 0.96, shade * 1.04, shade * 0.9);
          leafInst.setColorAt(i, tintHelper);
        });

        branchInst.instanceMatrix.needsUpdate = true;
        leafInst.instanceMatrix.needsUpdate = true;
        if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
        branchInst.computeBoundingSphere();
        leafInst.computeBoundingSphere();
        targets.scene.add(branchInst, leafInst);
      });
    } catch {
      // Keep procedural shade trees on unexpected failure
    }
  }

  // 5. Load Real Textured Architectural Skyscrapers & Mid-Rise Buildings
  for (const id of DOWNTOWN_BUILDINGS) {
    trackUnit(
      loadBuildingTemplate(id, true, maxAnisotropy, isMobile)
        .then((tpl) => {
          if (isDisposed()) return;
          for (const slot of targets.buildingSlots) {
            if (!slot.isDowntown) continue;
            const assignedId = DOWNTOWN_BUILDINGS[slot.variantSeed % DOWNTOWN_BUILDINGS.length];
            if (assignedId === id) {
              applyBuildingToSlot(slot, tpl, targets.podiumWallMat, disposables, isMobile);
            }
          }
        })
        .catch(() => {}),
      'جاري تحميل الأبراج والمباني...'
    );
  }

  for (const id of MIDRISE_BUILDINGS) {
    trackUnit(
      loadBuildingTemplate(id, false, maxAnisotropy, isMobile)
        .then((tpl) => {
          if (isDisposed()) return;
          for (const slot of targets.buildingSlots) {
            if (slot.isDowntown) continue;
            const assignedId = MIDRISE_BUILDINGS[slot.variantSeed % MIDRISE_BUILDINGS.length];
            if (assignedId === id) {
              applyBuildingToSlot(slot, tpl, targets.podiumWallMat, disposables, isMobile);
            }
          }
        })
        .catch(() => {}),
      'جاري تحميل مباني المدينة...'
    );
  }

  const readyPromise = Promise.allSettled(pendingTasks).then(() => {});

  return {
    readyPromise,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
      buildingTemplateCache.clear();
      propTemplateCache.clear();
    },
  };
}
