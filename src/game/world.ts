import * as THREE from 'three';
import { BenchSpot, BuildingCollider, CircleCollider, CityVenue, RampCollider } from './types';
import {
  createAwningStripeTexture,
  createBillboardTexture,
  createBuildingFacadeTexture,
  createPalmBarkTexture,
  createPalmFrondTexture,
  createRoadTexture,
  createSidewalkTexture,
  createSkyDomeTexture,
  createStorefrontSignTexture,
} from './textures';

import {
  BuildingSlot,
  PlazaSlot,
  VenueSlot,
  VenueSlotKind,
  upgradeCityWithExternalAssets,
} from './externalCityAssets';

export interface BuildCityWorldOptions {
  isMobile?: boolean;
  usePhysicalMaterials?: boolean;
  loadGroundPbrMaps?: boolean;
  onExternalAssetProgress?: (done: number, total: number, label: string) => void;
}

export type TrafficSignalAspect = 'green' | 'amber' | 'red';

export function getTrafficSignalState(elapsed: number): {
  ns: TrafficSignalAspect;
  ew: TrafficSignalAspect;
} {
  const t = ((elapsed % 16) + 16) % 16;
  if (t < 6.2) return { ns: 'green', ew: 'red' };
  if (t < 7.8) return { ns: 'amber', ew: 'red' };
  if (t < 8.2) return { ns: 'red', ew: 'red' };
  if (t < 14.4) return { ns: 'red', ew: 'green' };
  if (t < 15.8) return { ns: 'red', ew: 'amber' };
  return { ns: 'red', ew: 'red' };
}

export interface CityWorld {
  buildings: BuildingCollider[];
  props: CircleCollider[];
  ramps: RampCollider[];
  benches: BenchSpot[];
  venues: CityVenue[];
  fountainCenters: Array<{ x: number; z: number }>;
  roadCoords: number[];
  cityBounds: number;
  missionBeacon: THREE.Group;
  oceanUniforms: { uTime: { value: number } };
  skyDomeMat: THREE.MeshBasicMaterial;
  asphaltMat: THREE.MeshStandardMaterial;
  sidewalkMat: THREE.MeshStandardMaterial;
  shopWindowMat: THREE.MeshStandardMaterial;
  bulbMat: THREE.MeshStandardMaterial;
  nightGlowMaterials: THREE.MeshStandardMaterial[];
  nightclubGlowMaterials: THREE.MeshStandardMaterial[];
  signMaterials: THREE.MeshStandardMaterial[];
  assetsReadyPromise: Promise<void>;
  updateTrafficLights: (elapsed: number) => void;
  getDistrictName: (x: number, z: number) => string;
  dispose: () => void;
}

function mergeSimpleGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = geos.map((g) => {
    const nonIdx = g.index ? g.toNonIndexed() : g.clone();
    if (!nonIdx.attributes.normal) {
      nonIdx.computeVertexNormals();
    }
    return nonIdx;
  });

  let totalVerts = 0;
  for (const g of normalized) {
    totalVerts += g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  let offset = 0;
  for (const g of normalized) {
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const uv = g.attributes.uv;
    const count = pos.count;

    positions.set(pos.array as Float32Array, offset * 3);
    normals.set(norm.array as Float32Array, offset * 3);
    if (uv) {
      uvs.set(uv.array as Float32Array, offset * 2);
    }
    offset += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return merged;
}

function buildCurvedPalmTrunkGeometry(): THREE.BufferGeometry {
  const rings = 9;
  const radial = 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < rings; r++) {
    const t = r / (rings - 1);
    const y = t * 5.6;
    const bendX = Math.sin(t * Math.PI * 0.65) * 0.42;
    const bendZ = Math.pow(t, 1.5) * 0.14;
    const radius = THREE.MathUtils.lerp(0.3, 0.145, t) + (r === 0 ? 0.07 : 0);

    for (let c = 0; c <= radial; c++) {
      const u = c / radial;
      const th = u * Math.PI * 2;
      positions.push(bendX + Math.cos(th) * radius, y, bendZ + Math.sin(th) * radius);
      uvs.push(u, t);
    }
  }

  const cols = radial + 1;
  for (let r = 0; r < rings - 1; r++) {
    for (let c = 0; c < radial; c++) {
      const a = r * cols + c;
      const b = (r + 1) * cols + c;
      const d = (r + 1) * cols + (c + 1);
      const e = r * cols + (c + 1);
      indices.push(a, b, e);
      indices.push(b, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildSinglePalmFrondGeometry(length: number, width: number, lift: number, droop: number): THREE.BufferGeometry {
  const segL = 7;
  const segW = 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segL; i++) {
    const t = i / segL;
    const z = t * length;
    const yArch = Math.sin(t * Math.PI * 0.75) * lift - Math.pow(t, 2.2) * droop;
    const halfW = width * 0.5 * (0.28 + Math.sin(t * Math.PI * 0.92) * 0.72);

    for (let j = 0; j <= segW; j++) {
      const u = j / segW - 0.5;
      const x = u * 2 * halfW;
      const vFold = -Math.abs(u) * 0.22;
      positions.push(x, yArch + vFold, z);
      uvs.push(u + 0.5, t);
    }
  }

  const cols = segW + 1;
  for (let i = 0; i < segL; i++) {
    for (let j = 0; j < segW; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const d = (i + 1) * cols + (j + 1);
      const e = i * cols + (j + 1);
      indices.push(a, b, e);
      indices.push(b, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildPalmCrownGeometry(): THREE.BufferGeometry {
  const fronds: THREE.BufferGeometry[] = [];
  const tipX = 0.42;
  const tipY = 5.6;
  const tipZ = 0.14;

  // Lower arching tier (6 fronds)
  for (let i = 0; i < 6; i++) {
    const yaw = (i / 6) * Math.PI * 2;
    const f = buildSinglePalmFrondGeometry(2.85, 1.25, 0.75, 1.35);
    f.rotateX(0.12);
    f.rotateY(yaw);
    f.translate(tipX, tipY, tipZ);
    fronds.push(f);
  }

  // Upper lively tier (4 shorter fronds)
  for (let i = 0; i < 4; i++) {
    const yaw = (i / 4) * Math.PI * 2 + 0.45;
    const f = buildSinglePalmFrondGeometry(2.15, 1.05, 0.95, 0.75);
    f.rotateX(-0.28);
    f.rotateY(yaw);
    f.translate(tipX, tipY + 0.1, tipZ);
    fronds.push(f);
  }

  return mergeSimpleGeometries(fronds);
}

function buildShadeTreeTrunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const mainTrunk = new THREE.CylinderGeometry(0.18, 0.34, 2.5, 7);
  mainTrunk.translate(0, 1.25, 0);
  parts.push(mainTrunk);

  const branches: Array<[number, number, number, number]> = [
    [0.35, 0.3, 0.45, 0.25],
    [-0.38, 0.22, -0.4, -0.32],
    [0.12, -0.35, -0.35, 0.42],
  ];
  branches.forEach(([ox, oz, rx, rz]) => {
    const b = new THREE.CylinderGeometry(0.09, 0.16, 1.6, 6);
    b.rotateX(rx);
    b.rotateZ(rz);
    b.translate(ox, 2.75, oz);
    parts.push(b);
  });

  return mergeSimpleGeometries(parts);
}

function buildShadeTreeCanopyGeometry(): THREE.BufferGeometry {
  const puffs: Array<[number, number, number, number, number, number]> = [
    [0, 3.9, 0, 1.45, 1.15, 1.45],
    [0.85, 3.45, 0.55, 1.1, 0.92, 1.1],
    [-0.85, 3.55, 0.45, 1.15, 0.9, 1.08],
    [0.45, 3.5, -0.82, 1.12, 0.88, 1.12],
    [-0.65, 3.4, -0.68, 1.05, 0.86, 1.05],
    [0.1, 4.65, 0.1, 0.98, 0.82, 0.98],
  ];

  const geos = puffs.map(([x, y, z, sx, sy, sz]) => {
    const g = new THREE.IcosahedronGeometry(1, 1);
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    return g;
  });
  return mergeSimpleGeometries(geos);
}

function buildCurvedStreetlightArmGeometry(): THREE.BufferGeometry {
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, 4.9, 0),
    new THREE.Vector3(0.45, 5.75, 0),
    new THREE.Vector3(1.45, 5.6, 0)
  );
  const pole = new THREE.CylinderGeometry(0.075, 0.125, 5.05, 8);
  pole.translate(0, 2.52, 0);
  const arm = new THREE.TubeGeometry(curve, 8, 0.058, 6, false);
  return mergeSimpleGeometries([pole, arm]);
}

function buildFireHydrantGeometry(): THREE.BufferGeometry {
  const body = new THREE.CylinderGeometry(0.11, 0.13, 0.58, 8);
  body.translate(0, 0.29, 0);
  const cap = new THREE.SphereGeometry(0.12, 8, 6);
  cap.translate(0, 0.58, 0);
  const nozzle = new THREE.CylinderGeometry(0.045, 0.045, 0.3, 6);
  nozzle.rotateZ(Math.PI / 2);
  nozzle.translate(0, 0.43, 0);
  return mergeSimpleGeometries([body, cap, nozzle]);
}

function buildParkBenchGeometry(): { woodGeo: THREE.BufferGeometry; frameGeo: THREE.BufferGeometry } {
  const seat = new THREE.BoxGeometry(1.7, 0.07, 0.48);
  seat.translate(0, 0.44, 0.02);
  const back = new THREE.BoxGeometry(1.7, 0.36, 0.06);
  back.rotateX(-0.18);
  back.translate(0, 0.68, -0.22);
  const woodGeo = mergeSimpleGeometries([seat, back]);

  const legL = new THREE.BoxGeometry(0.08, 0.44, 0.46);
  legL.translate(-0.7, 0.22, 0);
  const legR = new THREE.BoxGeometry(0.08, 0.44, 0.46);
  legR.translate(0.7, 0.22, 0);
  const frameGeo = mergeSimpleGeometries([legL, legR]);

  return { woodGeo, frameGeo };
}

export function buildCityWorld(
  scene: THREE.Scene,
  maxAnisotropy: number,
  options?: BuildCityWorldOptions
): CityWorld {
  const isMobile = Boolean(options?.isMobile);
  const usePhysical = options?.usePhysicalMaterials ?? !isMobile;
  const loadGroundPbrMaps = options?.loadGroundPbrMaps ?? !isMobile;

  const buildings: BuildingCollider[] = [];
  const props: CircleCollider[] = [];
  const ramps: RampCollider[] = [];

  const roadCoords = [-120, -80, -40, 0, 40, 80, 120];
  const roadWidth = 12;
  const blockSpan = 40;
  const blockInner = blockSpan - roadWidth; // 28
  const islandHalf = 148;

  // 0. Sunny Coastal Sky Dome (GTA 5 Los Santos vibe)
  const skyDomeGeo = new THREE.SphereGeometry(560, 24, 16);
  const skyDomeMat = new THREE.MeshBasicMaterial({
    map: createSkyDomeTexture(),
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  const skyDome = new THREE.Mesh(skyDomeGeo, skyDomeMat);
  scene.add(skyDome);

  // 1. Ocean surrounding the island (horizon-blended with gentle swells)
  const oceanUniforms = { uTime: { value: 0 } };
  const oceanSegs = isMobile ? 28 : 48;
  const oceanGeo = new THREE.PlaneGeometry(1600, 1600, oceanSegs, oceanSegs);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = new THREE.MeshStandardMaterial({
    color: 0x0b5b88,
    roughness: 0.2,
    metalness: 0.38,
  });
  oceanMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = oceanUniforms.uTime;
    shader.vertexShader = `
      uniform float uTime;
      ${shader.vertexShader}
    `.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      float wave = sin(position.x * 0.04 + uTime * 1.4) * cos(position.z * 0.04 + uTime * 1.1) * 0.28;
      transformed.y += wave;
      `
    );
  };
  const ocean = new THREE.Mesh(oceanGeo, oceanMat);
  ocean.position.y = -0.88;
  ocean.receiveShadow = true;
  scene.add(ocean);

  // Sandy coastal beach perimeter
  const beachGeo = new THREE.BoxGeometry(islandHalf * 2 + 28, 0.9, islandHalf * 2 + 28);
  const beachMat = new THREE.MeshStandardMaterial({
    color: 0xdec291,
    roughness: 0.92,
    metalness: 0.0,
  });
  const beach = new THREE.Mesh(beachGeo, beachMat);
  beach.position.y = -0.54;
  beach.receiveShadow = true;
  scene.add(beach);

  // 2. Main asphalt island base
  const roadTex = createRoadTexture(maxAnisotropy);
  const asphaltGeo = new THREE.BoxGeometry(islandHalf * 2, 0.4, islandHalf * 2);
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    roughness: 0.84,
    metalness: 0.05,
  });
  const asphalt = new THREE.Mesh(asphaltGeo, asphaltMat);
  asphalt.position.y = -0.2;
  asphalt.receiveShadow = true;
  scene.add(asphalt);

  // Corniche coastal seawall & walkway border
  const seawallMat = new THREE.MeshStandardMaterial({ color: 0xb6bec9, roughness: 0.72 });
  const wallN = new THREE.Mesh(new THREE.BoxGeometry(islandHalf * 2 + 1.5, 0.62, 1.5), seawallMat);
  wallN.position.set(0, 0.2, -islandHalf);
  const wallS = wallN.clone();
  wallS.position.z = islandHalf;
  const wallW = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.62, islandHalf * 2 + 1.5), seawallMat);
  wallW.position.set(-islandHalf, 0.2, 0);
  const wallE = wallW.clone();
  wallE.position.x = islandHalf;
  scene.add(wallN, wallS, wallW, wallE);

  // Distant layered coastal mountains on horizon
  const hillMat = new THREE.MeshStandardMaterial({ color: 0x456078, roughness: 0.92 });
  const hillPositions: Array<[number, number, number, number]> = [
    [-380, -340, 155, 56],
    [340, -390, 190, 74],
    [-420, 310, 175, 48],
    [390, 350, 165, 58],
    [0, -450, 210, 68],
  ];
  hillPositions.forEach(([hx, hz, hr, hh]) => {
    const hill = new THREE.Mesh(new THREE.ConeGeometry(hr, hh, 8), hillMat);
    hill.position.set(hx, hh * 0.34 - 2, hz);
    scene.add(hill);
  });

  // 3. Realistic Road Markings (Double Yellow Centerlines + Zebra Crosswalks + Stop Lines + Manholes)
  const dummy = new THREE.Object3D();

  const yellowLineGeo = new THREE.PlaneGeometry(0.14, 2.8);
  yellowLineGeo.rotateX(-Math.PI / 2);
  const yellowLineMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    roughness: 0.68,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const yellowMatrices: THREE.Matrix4[] = [];
  for (const rc of roadCoords) {
    for (let pos = -134; pos <= 134; pos += 6.2) {
      if (roadCoords.some((cross) => Math.abs(pos - cross) < 9.8)) continue;
      // Double yellow centerline (North-South)
      [-0.16, 0.16].forEach((offset) => {
        dummy.position.set(rc + offset, 0.02, pos);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        yellowMatrices.push(dummy.matrix.clone());
      });
      // Double yellow centerline (East-West)
      [-0.16, 0.16].forEach((offset) => {
        dummy.position.set(pos, 0.02, rc + offset);
        dummy.rotation.set(0, Math.PI / 2, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        yellowMatrices.push(dummy.matrix.clone());
      });
    }
  }
  const yellowInst = new THREE.InstancedMesh(yellowLineGeo, yellowLineMat, yellowMatrices.length);
  yellowMatrices.forEach((m, i) => yellowInst.setMatrixAt(i, m));
  yellowInst.instanceMatrix.needsUpdate = true;
  yellowInst.computeBoundingSphere();
  scene.add(yellowInst);

  // White Zebra Crosswalks & Stop Lines at every intersection
  const whitePaintMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.65,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const zebraGeo = new THREE.PlaneGeometry(0.56, 2.4);
  zebraGeo.rotateX(-Math.PI / 2);
  const stopLineGeo = new THREE.PlaneGeometry(5.2, 0.36);
  stopLineGeo.rotateX(-Math.PI / 2);

  const zebraMatrices: THREE.Matrix4[] = [];
  const stopLineMatrices: THREE.Matrix4[] = [];
  const stripeOffsets = [-4.2, -2.5, -0.85, 0.85, 2.5, 4.2];

  for (const rx of roadCoords) {
    for (const rz of roadCoords) {
      // North & South crosswalks
      for (const dir of [-1, 1]) {
        const cz = rz + dir * 7.6;
        for (const sx of stripeOffsets) {
          dummy.position.set(rx + sx, 0.022, cz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          zebraMatrices.push(dummy.matrix.clone());
        }
        // Stop line on right-hand approach lane
        dummy.position.set(rx + dir * 2.9, 0.022, rz + dir * 9.6);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        stopLineMatrices.push(dummy.matrix.clone());
      }

      // East & West crosswalks
      for (const dir of [-1, 1]) {
        const cx = rx + dir * 7.6;
        for (const sz of stripeOffsets) {
          dummy.position.set(cx, 0.022, rz + sz);
          dummy.rotation.set(0, Math.PI / 2, 0);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          zebraMatrices.push(dummy.matrix.clone());
        }
        dummy.position.set(rx + dir * 9.6, 0.022, rz - dir * 2.9);
        dummy.rotation.set(0, Math.PI / 2, 0);
        dummy.updateMatrix();
        stopLineMatrices.push(dummy.matrix.clone());
      }
    }
  }

  const zebraInst = new THREE.InstancedMesh(zebraGeo, whitePaintMat, zebraMatrices.length);
  zebraMatrices.forEach((m, i) => zebraInst.setMatrixAt(i, m));
  zebraInst.instanceMatrix.needsUpdate = true;
  zebraInst.computeBoundingSphere();

  const stopInst = new THREE.InstancedMesh(stopLineGeo, whitePaintMat, stopLineMatrices.length);
  stopLineMatrices.forEach((m, i) => stopInst.setMatrixAt(i, m));
  stopInst.instanceMatrix.needsUpdate = true;
  stopInst.computeBoundingSphere();
  scene.add(zebraInst, stopInst);

  // Manhole covers along road shoulders
  const manholeGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.02, 12);
  const manholeMat = new THREE.MeshStandardMaterial({ color: 0x333a45, metalness: 0.72, roughness: 0.52 });
  const manholeMatrices: THREE.Matrix4[] = [];
  for (const rc of roadCoords) {
    for (let pos = -100; pos <= 100; pos += 40) {
      dummy.position.set(rc + 4.4, 0.012, pos);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      manholeMatrices.push(dummy.matrix.clone());
    }
  }
  const manholeInst = new THREE.InstancedMesh(manholeGeo, manholeMat, manholeMatrices.length);
  manholeMatrices.forEach((m, i) => manholeInst.setMatrixAt(i, m));
  manholeInst.instanceMatrix.needsUpdate = true;
  manholeInst.computeBoundingSphere();
  scene.add(manholeInst);

  // 4. Architectural Facade Materials & Storefront Assets (cached)
  const facadeMaterials = [
    new THREE.MeshStandardMaterial({
      map: createBuildingFacadeTexture('#2b4664', '#bae6fd', 'glass', maxAnisotropy),
      roughness: 0.18,
      metalness: 0.68,
    }),
    new THREE.MeshStandardMaterial({
      map: createBuildingFacadeTexture('#1d3557', '#7dd3fc', 'glass', maxAnisotropy),
      roughness: 0.16,
      metalness: 0.72,
    }),
    new THREE.MeshStandardMaterial({
      map: createBuildingFacadeTexture('#e2d6c5', '#e0f2fe', 'condo', maxAnisotropy),
      roughness: 0.58,
      metalness: 0.15,
    }),
    new THREE.MeshStandardMaterial({
      map: createBuildingFacadeTexture('#cbd5e1', '#bae6fd', 'condo', maxAnisotropy),
      roughness: 0.52,
      metalness: 0.22,
    }),
    new THREE.MeshStandardMaterial({
      map: createBuildingFacadeTexture('#475569', '#fef08a', 'modern', maxAnisotropy),
      roughness: 0.5,
      metalness: 0.24,
    }),
    new THREE.MeshStandardMaterial({
      map: createBuildingFacadeTexture('#a7795c', '#fde68a', 'warm', maxAnisotropy),
      roughness: 0.74,
      metalness: 0.06,
    }),
  ];

  const roofTrimMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.68, metalness: 0.28 });
  const balconyGlassMat = usePhysical
    ? new THREE.MeshPhysicalMaterial({
        color: 0x38bdf8,
        roughness: 0.12,
        metalness: 0.2,
        transparent: true,
        opacity: 0.55,
      })
    : new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        roughness: 0.16,
        metalness: 0.2,
        transparent: true,
        opacity: 0.55,
      });
  const balconySlabMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 });
  const podiumWallMat = new THREE.MeshStandardMaterial({ color: 0x222a36, roughness: 0.62, metalness: 0.18 });
  const shopWindowMat = new THREE.MeshStandardMaterial({
    color: 0x1e3a5f,
    emissive: 0xfef08a,
    emissiveIntensity: 0.26,
    roughness: 0.12,
    metalness: 0.65,
  });
  const sidewalkTex = createSidewalkTexture(maxAnisotropy);
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: sidewalkTex,
    roughness: 0.86,
    metalness: 0.02,
  });
  const curbMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.78 });
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x3b845a, roughness: 0.9 });
  const plazaWalkMat = new THREE.MeshStandardMaterial({ color: 0xc8c2b8, roughness: 0.84 });
  const nightGlowMaterials: THREE.MeshStandardMaterial[] = [];
  const nightclubGlowMaterials: THREE.MeshStandardMaterial[] = [];

  const signMaterials = [
    new THREE.MeshStandardMaterial({ map: createStorefrontSignTexture('CAFE · كافيه', '#111827', '#fbbf24'), emissive: 0xf59e0b, emissiveIntensity: 0.22 }),
    new THREE.MeshStandardMaterial({ map: createStorefrontSignTexture('MART 24/7', '#0f172a', '#38bdf8'), emissive: 0x0284c7, emissiveIntensity: 0.25 }),
    new THREE.MeshStandardMaterial({ map: createStorefrontSignTexture('BAY HOTEL', '#1e293b', '#f8fafc'), emissive: 0xf8fafc, emissiveIntensity: 0.15 }),
    new THREE.MeshStandardMaterial({ map: createStorefrontSignTexture('LUXE AUTO', '#18181b', '#f43f5e'), emissive: 0xe11d48, emissiveIntensity: 0.25 }),
  ];

  const venueSignSpecs: Record<
    VenueSlotKind,
    { label: string; bg: string; fg: string; accent: number }
  > = {
    hospital: { label: 'HOSPITAL · المستشفى', bg: '#7f1d1d', fg: '#ffffff', accent: 0xef4444 },
    police_hq: { label: 'POLICE HQ · الشرطة', bg: '#1e3a8a', fg: '#f8fafc', accent: 0x3b82f6 },
    restaurant: { label: 'BISTRO · مطعم الغروب', bg: '#7c2d12', fg: '#fde68a', accent: 0xf97316 },
    restaurant_diner: { label: 'DINER · داينر الطريق', bg: '#991b1b', fg: '#fef08a', accent: 0xf59e0b },
    cafe: { label: 'PALM CAFE · مقهى', bg: '#451a03', fg: '#fcd34d', accent: 0xd97706 },
    cafe_beach: { label: 'BEACH CAFE · كافيه', bg: '#164e63', fg: '#fef3c7', accent: 0x06b6d4 },
    nightclub: { label: 'MIRAGE CLUB · ملهى', bg: '#3b0764', fg: '#f0abfc', accent: 0xd946ef },
  };

  const awningMaterials = [
    new THREE.MeshStandardMaterial({ map: createAwningStripeTexture('#dc2626', '#f8fafc'), roughness: 0.82 }),
    new THREE.MeshStandardMaterial({ map: createAwningStripeTexture('#0284c7', '#f8fafc'), roughness: 0.82 }),
    new THREE.MeshStandardMaterial({ map: createAwningStripeTexture('#059669', '#fef3c7'), roughness: 0.82 }),
    new THREE.MeshStandardMaterial({ map: createAwningStripeTexture('#d97706', '#1e293b'), roughness: 0.82 }),
  ];

  const billboardMaterials = [
    new THREE.MeshStandardMaterial({
      map: createBillboardTexture('MIDAN BAY', 'LUXURY COASTAL LIVING', '#0f172a', '#1e3a8a', '#38bdf8'),
      roughness: 0.35,
    }),
    new THREE.MeshStandardMaterial({
      map: createBillboardTexture('SUNSET GT', 'NEW TURBO COUPE · TEST DRIVE', '#18181b', '#7f1d1d', '#fbbf24'),
      roughness: 0.35,
    }),
    new THREE.MeshStandardMaterial({
      map: createBillboardTexture('PALM PLAZA', 'CAFE · SHOPPING · MARINA', '#064e3b', '#0f766e', '#fde047'),
      roughness: 0.35,
    }),
  ];

  // 5. Populate City Blocks, Venues, Storefronts, Curbs & Props
  const blockCenters = [-100, -60, -20, 20, 60, 100];
  const palmPositions: Array<[number, number, number]> = [];
  const shadeTreePositions: Array<[number, number, number]> = [];
  const buildingSlots: BuildingSlot[] = [];
  const plazaSlots: PlazaSlot[] = [];
  const venueSlots: VenueSlot[] = [];
  const venues: CityVenue[] = [];
  const fountainCenters: Array<{ x: number; z: number }> = [];
  const proceduralShadeMeshes: THREE.Object3D[] = [];
  const proceduralBenchMeshes: THREE.Object3D[] = [];
  const lampPositions: Array<[number, number, number]> = [];
  const hydrantPositions: Array<[number, number]> = [];
  const benchSpots: BenchSpot[] = [];
  const busStopPositions: Array<[number, number, number]> = [];

  const VENUE_BLOCK_MAP = new Map<
    string,
    {
      id: string;
      kind: CityVenue['kind'];
      slotKind: VenueSlotKind;
      nameAr: string;
      nameEn: string;
      courtyardX: number;
      courtyardZ: number;
      placeholderColor: number;
      placeholderH: number;
      colliders: Array<{ minX: number; maxX: number; minZ: number; maxZ: number; h: number }>;
      circleProps?: Array<{ x: number; z: number; r: number }>;
    }
  >([
    [
      '-20,20',
      {
        id: 'hospital-main',
        kind: 'hospital',
        slotKind: 'hospital',
        nameAr: 'المستشفى العام',
        nameEn: 'Midan Hospital',
        courtyardX: -20.5,
        courtyardZ: 27.6,
        placeholderColor: 0xf1f5f9,
        placeholderH: 13.5,
        colliders: [{ minX: -30.8, maxX: -10.8, minZ: 10.2, maxZ: 22.4, h: 13.5 }],
        circleProps: [{ x: -12.8, z: 26.2, r: 1.9 }],
      },
    ],
    [
      '20,-20',
      {
        id: 'police-hq',
        kind: 'police_hq',
        slotKind: 'police_hq',
        nameAr: 'مركز الشرطة',
        nameEn: 'Police HQ',
        courtyardX: 25.0,
        courtyardZ: -12.5,
        placeholderColor: 0x1e3a8a,
        placeholderH: 11.5,
        colliders: [{ minX: 14.8, maxX: 29.6, minZ: -30.4, maxZ: -18.0, h: 11.5 }],
        circleProps: [
          { x: 12.2, z: -12.6, r: 1.6 },
          { x: 18.5, z: -12.2, r: 1.8 },
        ],
      },
    ],
    [
      '-20,60',
      {
        id: 'restaurant-main',
        kind: 'restaurant',
        slotKind: 'restaurant',
        nameAr: 'مطعم الغروب',
        nameEn: 'Sunset Bistro',
        courtyardX: -24.5,
        courtyardZ: 67.0,
        placeholderColor: 0xc2410c,
        placeholderH: 6.8,
        colliders: [
          { minX: -29.2, maxX: -15.6, minZ: 50.6, maxZ: 62.6, h: 6.8 },
          { minX: -18.2, maxX: -10.8, minZ: 62.6, maxZ: 69.0, h: 3.4 },
        ],
      },
    ],
    [
      '60,-20',
      {
        id: 'restaurant-diner',
        kind: 'restaurant',
        slotKind: 'restaurant_diner',
        nameAr: 'داينر الطريق',
        nameEn: 'Route Diner',
        courtyardX: 64.0,
        courtyardZ: -12.5,
        placeholderColor: 0xb91c1c,
        placeholderH: 5.5,
        colliders: [{ minX: 55.8, maxX: 69.2, minZ: -29.6, maxZ: -17.8, h: 5.5 }],
        circleProps: [{ x: 53.6, z: -13.8, r: 2.0 }],
      },
    ],
    [
      '20,60',
      {
        id: 'cafe-main',
        kind: 'cafe',
        slotKind: 'cafe',
        nameAr: 'مقهى النخيل',
        nameEn: 'Palm Cafe',
        courtyardX: 16.5,
        courtyardZ: 66.8,
        placeholderColor: 0x78350f,
        placeholderH: 6.2,
        colliders: [{ minX: 15.8, maxX: 28.6, minZ: 50.4, maxZ: 62.0, h: 6.2 }],
      },
    ],
    [
      '-60,20',
      {
        id: 'cafe-beach',
        kind: 'cafe',
        slotKind: 'cafe_beach',
        nameAr: 'كافيه الشاطئ',
        nameEn: 'Beach Cafe',
        courtyardX: -59.5,
        courtyardZ: 27.0,
        placeholderColor: 0x0e7490,
        placeholderH: 4.8,
        colliders: [{ minX: -68.4, maxX: -57.6, minZ: 11.4, maxZ: 21.8, h: 4.8 }],
        circleProps: [{ x: -53.8, z: 17.5, r: 2.1 }],
      },
    ],
    [
      '60,20',
      {
        id: 'nightclub-mirage',
        kind: 'nightclub',
        slotKind: 'nightclub',
        nameAr: 'ملهي ميراج الليلي',
        nameEn: 'Club Mirage',
        courtyardX: 55.2,
        courtyardZ: 25.0,
        placeholderColor: 0x581c87,
        placeholderH: 9.5,
        colliders: [{ minX: 55.5, maxX: 69.6, minZ: 9.6, maxZ: 22.2, h: 9.5 }],
      },
    ],
  ]);

  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (const bx of blockCenters) {
    for (const bz of blockCenters) {
      // Outer granite curb base (top at 0.132m) + inner paved sidewalk slab (top at 0.144m)
      const curbRim = new THREE.Mesh(
        new THREE.BoxGeometry(blockInner, 0.132, blockInner),
        curbMat
      );
      curbRim.position.set(bx, 0.066, bz);
      curbRim.receiveShadow = true;
      scene.add(curbRim);

      const sw = new THREE.Mesh(
        new THREE.BoxGeometry(blockInner - 0.56, 0.144, blockInner - 0.56),
        sidewalkMat
      );
      sw.position.set(bx, 0.072, bz);
      sw.receiveShadow = true;
      scene.add(sw);

      // Curved streetlights at opposite corners (tucked cleanly at curb margin 13.45m)
      lampPositions.push([bx - blockInner * 0.48, bz - blockInner * 0.48, Math.PI * 0.25]);
      lampPositions.push([bx + blockInner * 0.48, bz + blockInner * 0.48, -Math.PI * 0.75]);

      // Fire hydrants near opposite curb corners
      if (rand() > 0.35) {
        hydrantPositions.push([bx + blockInner * 0.475, bz - blockInner * 0.38]);
      }

      // Central Midan Plazas at (20, 20) and (-20, -20)
      const isPlaza = (bx === 20 && bz === 20) || (bx === -20 && bz === -20);
      if (isPlaza) {
        const lawn = new THREE.Mesh(
          new THREE.BoxGeometry(blockInner - 4.2, 0.08, blockInner - 4.2),
          grassMat
        );
        lawn.position.set(bx, 0.16, bz);
        lawn.receiveShadow = true;
        scene.add(lawn);

        // Cobblestone central terrace & radial walkways inside the green plaza
        const centerPad = new THREE.Mesh(
          new THREE.CylinderGeometry(4.6, 4.8, 0.03, 28),
          plazaWalkMat
        );
        centerPad.position.set(bx, 0.205, bz);
        centerPad.receiveShadow = true;
        scene.add(centerPad);

        const walkNS = new THREE.Mesh(
          new THREE.BoxGeometry(3.2, 0.025, blockInner - 3.6),
          plazaWalkMat
        );
        walkNS.position.set(bx, 0.202, bz);
        walkNS.receiveShadow = true;
        const walkEW = new THREE.Mesh(
          new THREE.BoxGeometry(blockInner - 3.6, 0.025, 3.2),
          plazaWalkMat
        );
        walkEW.position.set(bx, 0.202, bz);
        walkEW.receiveShadow = true;
        scene.add(walkNS, walkEW);

        // Procedural fallback plaza centerpiece (replaced cleanly by internet GLB fountain / kiosco)
        const basin = new THREE.Mesh(
          new THREE.CylinderGeometry(3.2, 3.6, 0.52, 22),
          new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.42 })
        );
        basin.position.set(bx, 0.46, bz);
        basin.castShadow = !isMobile;
        basin.receiveShadow = true;
        scene.add(basin);

        const waterDisk = new THREE.Mesh(
          new THREE.CylinderGeometry(2.8, 2.8, 0.1, 22),
          new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.08, metalness: 0.45 })
        );
        waterDisk.position.set(bx, 0.7, bz);
        scene.add(waterDisk);

        const obelisk = new THREE.Mesh(
          new THREE.CylinderGeometry(0.3, 0.65, 4.0, 8),
          new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.22, metalness: 0.78 })
        );
        obelisk.position.set(bx, 2.65, bz);
        obelisk.castShadow = !isMobile;
        scene.add(obelisk);

        const variant = bx > 0 ? 'fountain' : 'kiosco';
        if (variant === 'fountain') {
          fountainCenters.push({ x: bx, z: bz });
        }
        plazaSlots.push({
          cx: bx,
          cz: bz,
          variant,
          groundY: 0.22,
          proceduralMeshes: [basin, waterDisk, obelisk],
        });

        // Solid circular collider for plaza fountain basin / gazebo centerpiece
        props.push({
          x: bx,
          z: bz,
          radius: 3.35,
          kind: 'fountain',
        });

        // Mix of realistic palms and leafy shade trees in plazas
        palmPositions.push([bx - 9.4, bz - 9.4, 0.96]);
        palmPositions.push([bx + 9.4, bz + 9.4, 0.94]);
        shadeTreePositions.push([bx + 9.2, bz - 9.2, 1.05]);
        shadeTreePositions.push([bx - 9.2, bz + 9.2, 0.98]);

        // Park benches facing the central fountain / gazebo
        benchSpots.push(
          { id: `plaza-${bx}-${bz}-n`, x: bx, y: 0.215, z: bz - 6.6, heading: 0, seatY: 0.425 },
          { id: `plaza-${bx}-${bz}-s`, x: bx, y: 0.215, z: bz + 6.6, heading: Math.PI, seatY: 0.425 },
          { id: `plaza-${bx}-${bz}-w`, x: bx - 6.6, y: 0.215, z: bz, heading: Math.PI / 2, seatY: 0.425 },
          { id: `plaza-${bx}-${bz}-e`, x: bx + 6.6, y: 0.215, z: bz, heading: -Math.PI / 2, seatY: 0.425 }
        );

        venues.push({
          id: variant === 'fountain' ? 'plaza-fountain' : 'plaza-gazebo',
          kind: 'plaza',
          nameAr: variant === 'fountain' ? 'ساحة النافورة' : 'حديقة الشرق',
          nameEn: variant === 'fountain' ? 'Central Plaza' : 'Palm Gazebo',
          x: bx,
          z: bz,
          courtyardX: bx,
          courtyardZ: bz + 8.5,
        });
        continue;
      }

      // Dedicated City Service & Lifestyle Venue Blocks (Hospital, Police HQ, Restaurants, Cafes, Nightclub)
      const venueDef = VENUE_BLOCK_MAP.get(`${bx},${bz}`);
      if (venueDef) {
        // Paved forecourt deck
        const deck = new THREE.Mesh(
          new THREE.BoxGeometry(blockInner - 2.4, 0.03, blockInner - 2.4),
          plazaWalkMat
        );
        deck.position.set(bx, 0.16, bz);
        deck.receiveShadow = true;
        scene.add(deck);

        const proceduralMeshes: THREE.Object3D[] = [];
        const primaryCol = venueDef.colliders[0];
        const pw = primaryCol.maxX - primaryCol.minX;
        const pd = primaryCol.maxZ - primaryCol.minZ;
        const pcx = (primaryCol.minX + primaryCol.maxX) * 0.5;
        const pcz = (primaryCol.minZ + primaryCol.maxZ) * 0.5;

        const fallbackMesh = new THREE.Mesh(
          new THREE.BoxGeometry(pw * 0.92, venueDef.placeholderH, pd * 0.92),
          new THREE.MeshStandardMaterial({
            color: venueDef.placeholderColor,
            roughness: 0.52,
            metalness: 0.15,
          })
        );
        fallbackMesh.position.set(pcx, 0.16 + venueDef.placeholderH * 0.5, pcz);
        fallbackMesh.castShadow = !isMobile;
        fallbackMesh.receiveShadow = true;
        scene.add(fallbackMesh);
        proceduralMeshes.push(fallbackMesh);

        // Bilingual illuminated monument sign at the accessible front corner of the venue block
        const signSpec = venueSignSpecs[venueDef.slotKind];
        const signPostX = bx + 11.4;
        const signPostZ = bz + 11.4;
        const signPostGroup = new THREE.Group();
        signPostGroup.position.set(signPostX, 0.16, signPostZ);
        signPostGroup.rotation.y = Math.PI * 0.25;

        const totemBase = new THREE.Mesh(
          new THREE.BoxGeometry(2.6, 2.5, 0.42),
          podiumWallMat
        );
        totemBase.position.y = 1.25;
        const signMat = new THREE.MeshStandardMaterial({
          map: createStorefrontSignTexture(signSpec.label, signSpec.bg, signSpec.fg),
          emissive: signSpec.accent,
          emissiveIntensity: 0.32,
          roughness: 0.28,
        });
        signMaterials.push(signMat);
        if (venueDef.kind === 'nightclub') {
          nightclubGlowMaterials.push(signMat);
        }
        const signFace = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.85, 0.46), signMat);
        signFace.position.y = 2.0;
        signPostGroup.add(totemBase, signFace);

        if (venueDef.kind === 'hospital') {
          const crossMat = new THREE.MeshStandardMaterial({
            color: 0xef4444,
            emissive: 0xef4444,
            emissiveIntensity: 0.9,
          });
          nightGlowMaterials.push(crossMat);
          const ch = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.28, 0.48), crossMat);
          ch.position.y = 0.85;
          const cv = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.9, 0.48), crossMat);
          cv.position.y = 0.85;
          signPostGroup.add(ch, cv);
        } else if (venueDef.kind === 'police_hq') {
          const redLamp = new THREE.Mesh(
            new THREE.BoxGeometry(0.55, 0.2, 0.36),
            new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.1 })
          );
          redLamp.position.set(-0.6, 2.6, 0);
          const blueLamp = new THREE.Mesh(
            new THREE.BoxGeometry(0.55, 0.2, 0.36),
            new THREE.MeshStandardMaterial({ color: 0x3b82f6, emissive: 0x3b82f6, emissiveIntensity: 1.1 })
          );
          blueLamp.position.set(0.6, 2.6, 0);
          signPostGroup.add(redLamp, blueLamp);
        }

        scene.add(signPostGroup);
        props.push({ x: signPostX, z: signPostZ, radius: 1.45, kind: 'pole' });

        for (const col of venueDef.colliders) {
          buildings.push({
            minX: col.minX,
            maxX: col.maxX,
            minZ: col.minZ,
            maxZ: col.maxZ,
            height: col.h,
            color: '#475569',
          });
        }
        if (venueDef.circleProps) {
          for (const cp of venueDef.circleProps) {
            props.push({ x: cp.x, z: cp.z, radius: cp.r, kind: 'pole' });
          }
        }

        venueSlots.push({
          id: venueDef.id,
          kind: venueDef.slotKind,
          cx: bx,
          cz: bz,
          groundY: 0.175,
          proceduralMeshes,
        });

        venues.push({
          id: venueDef.id,
          kind: venueDef.kind,
          nameAr: venueDef.nameAr,
          nameEn: venueDef.nameEn,
          x: bx,
          z: bz,
          courtyardX: venueDef.courtyardX,
          courtyardZ: venueDef.courtyardZ,
        });

        palmPositions.push([bx - 12.2, bz + 12.2, 0.94]);
        continue;
      }

      // Build 2 multi-tier realistic buildings per block
      const splitHorizontal = rand() > 0.5;
      const distFromCenter = Math.hypot(bx, bz);
      const isDowntown = distFromCenter < 68;

      const subConfigs = splitHorizontal
        ? [
            { ox: 0, oz: -5.8, w: 20.2, d: 9.0, faceDir: -1 as const },
            { ox: 0, oz: 5.8, w: 20.2, d: 9.0, faceDir: 1 as const },
          ]
        : [
            { ox: -5.8, oz: 0, w: 9.0, d: 20.2, faceDir: -1 as const },
            { ox: 5.8, oz: 0, w: 9.0, d: 20.2, faceDir: 1 as const },
          ];

      subConfigs.forEach((cfg, subIdx) => {
        const bw = cfg.w - rand() * 1.2;
        const bd = cfg.d - rand() * 1.2;
        const bh = isDowntown
          ? 22 + Math.floor(rand() * 28)
          : 11 + Math.floor(rand() * 15);

        const cx = bx + cfg.ox;
        const cz = bz + cfg.oz;
        const facadeIdx = isDowntown
          ? Math.floor(rand() * 4) // glass & coastal condos dominate downtown
          : 2 + Math.floor(rand() * 4);
        const facadeMat = facadeMaterials[facadeIdx];
        const isGlassTower = facadeIdx <= 1;
        const isCondo = facadeIdx === 2 || facadeIdx === 3;

        const bGroup = new THREE.Group();
        bGroup.position.set(cx, 0.14, cz);

        // Part 1: Ground commercial storefront podium
        const podiumH = 3.5;
        const podiumW = bw + 0.45;
        const podiumD = bd + 0.45;
        const podium = new THREE.Mesh(
          new THREE.BoxGeometry(podiumW, podiumH, podiumD),
          podiumWallMat
        );
        podium.position.y = podiumH * 0.5;
        podium.castShadow = !isMobile;
        podium.receiveShadow = true;
        bGroup.add(podium);

        // Glowing shopfront display windows & striped awning on the street-facing side
        const signMat = signMaterials[Math.floor(rand() * signMaterials.length)];
        const awningMat = awningMaterials[Math.floor(rand() * awningMaterials.length)];
        const frontLen = splitHorizontal ? podiumW : podiumD;
        const shopWinW = Math.min(frontLen * 0.72, 9.5);

        const shopWin = new THREE.Mesh(new THREE.BoxGeometry(shopWinW, 2.05, 0.12), shopWindowMat);
        const shopSign = new THREE.Mesh(new THREE.BoxGeometry(Math.min(shopWinW, 4.6), 0.72, 0.12), signMat);
        const awning = new THREE.Mesh(new THREE.BoxGeometry(shopWinW * 0.85, 0.12, 1.05), awningMat);

        if (splitHorizontal) {
          const zFace = cfg.faceDir * (podiumD * 0.5 + 0.02);
          shopWin.position.set(0, 1.25, zFace);
          shopSign.position.set(0, 2.85, zFace + cfg.faceDir * 0.04);
          awning.position.set(0, 2.32, zFace + cfg.faceDir * 0.45);
          awning.rotation.x = cfg.faceDir * 0.25;
        } else {
          const xFace = cfg.faceDir * (podiumW * 0.5 + 0.02);
          shopWin.rotation.y = Math.PI / 2;
          shopWin.position.set(xFace, 1.25, 0);
          shopSign.rotation.y = Math.PI / 2;
          shopSign.position.set(xFace + cfg.faceDir * 0.04, 2.85, 0);
          awning.rotation.y = Math.PI / 2;
          awning.position.set(xFace + cfg.faceDir * 0.45, 2.32, 0);
          awning.rotation.z = -cfg.faceDir * 0.25;
        }
        bGroup.add(shopWin, shopSign, awning);

        // Part 2: Main tower or stepped setback skyscraper
        const hasSetback = isGlassTower && bh > 26;
        const lowerTowerH = hasSetback ? (bh - podiumH) * 0.66 : bh - podiumH;
        const tower = new THREE.Mesh(new THREE.BoxGeometry(bw, lowerTowerH, bd), facadeMat);
        tower.position.y = podiumH + lowerTowerH * 0.5;
        tower.castShadow = !isMobile;
        tower.receiveShadow = true;
        bGroup.add(tower);

        let topWidth = bw;
        let topDepth = bd;
        let topY = podiumH + lowerTowerH;

        if (hasSetback) {
          const upperH = bh - podiumH - lowerTowerH;
          topWidth = bw * 0.78;
          topDepth = bd * 0.78;

          const midLedge = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.35, 0.45, bd + 0.35), roofTrimMat);
          midLedge.position.y = topY + 0.2;
          bGroup.add(midLedge);

          const upperTower = new THREE.Mesh(
            new THREE.BoxGeometry(topWidth, upperH, topDepth),
            facadeMat
          );
          upperTower.position.y = topY + upperH * 0.5;
          upperTower.castShadow = !isMobile;
          upperTower.receiveShadow = true;
          bGroup.add(upperTower);
          topY += upperH;
        } else if (isCondo && bh < 26) {
          // Projecting 3D coastal balconies on alternating floor bands
          const levels = Math.min(4, Math.floor((bh - podiumH) / 3.8));
          for (let lv = 1; lv <= levels; lv++) {
            const byPos = podiumH + lv * 3.4;
            const balSlab = new THREE.Mesh(
              new THREE.BoxGeometry(bw + 0.65, 0.18, bd + 0.65),
              balconySlabMat
            );
            balSlab.position.y = byPos;
            const balRail = new THREE.Mesh(
              new THREE.BoxGeometry(bw + 0.68, 0.55, bd + 0.68),
              balconyGlassMat
            );
            balRail.position.y = byPos + 0.35;
            bGroup.add(balSlab, balRail);
          }
        }

        // Part 3: Rooftop parapet, HVAC chillers, water tower / helipad / billboard
        const parapet = new THREE.Mesh(
          new THREE.BoxGeometry(topWidth + 0.32, 0.62, topDepth + 0.32),
          roofTrimMat
        );
        parapet.position.y = topY + 0.31;
        bGroup.add(parapet);

        const acUnit = new THREE.Mesh(
          new THREE.BoxGeometry(topWidth * 0.34, 1.25, topDepth * 0.34),
          roofTrimMat
        );
        acUnit.position.set(topWidth * 0.15, topY + 0.92, -topDepth * 0.14);
        bGroup.add(acUnit);

        if (bh > 32) {
          // Tall skyscraper spire + aviation beacon
          const spire = new THREE.Mesh(
            new THREE.CylinderGeometry(0.08, 0.24, 5.8, 8),
            roofTrimMat
          );
          spire.position.set(-topWidth * 0.18, topY + 3.2, topDepth * 0.18);
          bGroup.add(spire);
        } else if (facadeIdx === 5 && subIdx === 0) {
          // Classic rooftop water tower on brick mid-rise
          const tank = new THREE.Mesh(
            new THREE.CylinderGeometry(0.95, 0.95, 1.5, 10),
            new THREE.MeshStandardMaterial({ color: 0x7c5838, roughness: 0.85 })
          );
          tank.position.set(-topWidth * 0.22, topY + 1.55, topDepth * 0.16);
          const tankRoof = new THREE.Mesh(
            new THREE.ConeGeometry(1.05, 0.65, 10),
            roofTrimMat
          );
          tankRoof.position.set(-topWidth * 0.22, topY + 2.6, topDepth * 0.16);
          bGroup.add(tank, tankRoof);
        } else if (subIdx === 0 && bh < 22 && rand() > 0.55) {
          // Rooftop billboard overlooking the boulevard
          const bbMat = billboardMaterials[Math.floor(rand() * billboardMaterials.length)];
          const board = new THREE.Mesh(new THREE.BoxGeometry(6.8, 3.2, 0.24), bbMat);
          board.position.set(0, topY + 2.8, 0);
          if (!splitHorizontal) board.rotation.y = Math.PI / 2;
          const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.2, 6), roofTrimMat);
          legL.position.set(splitHorizontal ? -2.2 : 0, topY + 1.1, splitHorizontal ? 0 : -2.2);
          const legR = legL.clone();
          legR.position.set(splitHorizontal ? 2.2 : 0, topY + 1.1, splitHorizontal ? 0 : 2.2);
          bGroup.add(board, legL, legR);
        }

        scene.add(bGroup);

        buildingSlots.push({
          group: bGroup,
          bw,
          bd,
          bh,
          isDowntown,
          variantSeed: buildingSlots.length,
          cx,
          cz,
        });

        buildings.push({
          minX: cx - podiumW * 0.5,
          maxX: cx + podiumW * 0.5,
          minZ: cz - podiumD * 0.5,
          maxZ: cz + podiumD * 0.5,
          height: bh,
          color: isGlassTower ? '#3b82f6' : isCondo ? '#cbd5e1' : '#94a3b8',
        });
      });

      // Sidewalk trees (real textured oak/elm/ginkgo/plane trees + coastal palms)
      if (rand() > 0.22) {
        if (rand() > 0.55) {
          palmPositions.push([bx - 13.1, bz + 12.6, 0.88 + rand() * 0.24]);
        } else {
          shadeTreePositions.push([bx - 13.0, bz + 12.6, 0.94 + rand() * 0.22]);
        }
      }
      if (rand() > 0.42) {
        if (rand() > 0.55) {
          palmPositions.push([bx + 13.1, bz - 12.6, 0.9 + rand() * 0.22]);
        } else {
          shadeTreePositions.push([bx + 13.0, bz - 12.6, 0.92 + rand() * 0.2]);
        }
      }

      // Bus stop shelters along main boulevards
      if ((bx === -20 || bx === 20) && Math.abs(bz) === 60) {
        busStopPositions.push([bx - 12.3, bz, Math.PI / 2]);
      }
    }
  }

  // Coastal palms + Corniche promenade benches along boardwalk + downtown sidewalk benches
  for (let p = -128; p <= 128; p += 26) {
    palmPositions.push([p, -142.5, 0.98 + (Math.abs(p) % 3) * 0.08]);
    palmPositions.push([p, 142.5, 1.02 + (Math.abs(p) % 2) * 0.08]);
    palmPositions.push([-142.5, p, 0.96 + (Math.abs(p) % 3) * 0.07]);
    palmPositions.push([142.5, p, 1.0 + (Math.abs(p) % 2) * 0.08]);
  }
  for (let p = -112; p <= 112; p += 56) {
    benchSpots.push(
      { id: `corniche-s-${p}`, x: p, y: 0, z: 145.6, heading: Math.PI, seatY: 0.425 },
      { id: `corniche-n-${p}`, x: p, y: 0, z: -145.6, heading: 0, seatY: 0.425 }
    );
  }
  // Convenient boulevard benches near central downtown avenue
  benchSpots.push(
    { id: 'blvd-e1', x: 7.4, y: 0.144, z: 15.5, heading: -Math.PI / 2, seatY: 0.425 },
    { id: 'blvd-e2', x: 7.4, y: 0.144, z: 24.5, heading: -Math.PI / 2, seatY: 0.425 },
    { id: 'blvd-w1', x: -7.4, y: 0.144, z: 15.5, heading: Math.PI / 2, seatY: 0.425 },
    { id: 'blvd-w2', x: -7.4, y: 0.144, z: 24.5, heading: Math.PI / 2, seatY: 0.425 },
    // Outdoor patio seating positioned cleanly along open forecourt edges (clear of GLB cafe tables)
    { id: 'patio-cafe-main-1', x: 11.4, y: 0.16, z: 68.0, heading: Math.PI, seatY: 0.425 },
    { id: 'patio-cafe-main-2', x: 25.0, y: 0.16, z: 68.0, heading: Math.PI, seatY: 0.425 },
    { id: 'patio-rest-main-1', x: -26.4, y: 0.16, z: 68.0, heading: Math.PI, seatY: 0.425 },
    { id: 'patio-rest-diner-1', x: 56.8, y: 0.16, z: -12.4, heading: Math.PI, seatY: 0.425 },
    { id: 'patio-cafe-beach-1', x: -52.4, y: 0.16, z: 27.8, heading: Math.PI, seatY: 0.425 }
  );

  // 6. Realistic Multi-Frond Palm Trees (InstancedMesh)
  const palmTrunkGeo = buildCurvedPalmTrunkGeometry();
  const palmTrunkMat = new THREE.MeshStandardMaterial({
    map: createPalmBarkTexture(),
    roughness: 0.9,
  });
  const palmTrunkInst = new THREE.InstancedMesh(palmTrunkGeo, palmTrunkMat, palmPositions.length);

  const coconutCluster = mergeSimpleGeometries([
    new THREE.SphereGeometry(0.15, 7, 6).translate(0.55, 5.42, 0.15),
    new THREE.SphereGeometry(0.14, 7, 6).translate(0.28, 5.44, 0.28),
    new THREE.SphereGeometry(0.15, 7, 6).translate(0.38, 5.42, -0.02),
  ]);
  const coconutMat = new THREE.MeshStandardMaterial({ color: 0x4a321d, roughness: 0.85 });
  const coconutInst = new THREE.InstancedMesh(coconutCluster, coconutMat, palmPositions.length);

  const palmCrownGeo = buildPalmCrownGeometry();
  const palmFrondMat = new THREE.MeshStandardMaterial({
    map: createPalmFrondTexture(),
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.04,
  });
  const palmCrownInst = new THREE.InstancedMesh(palmCrownGeo, palmFrondMat, palmPositions.length);

  const colorHelper = new THREE.Color();
  palmPositions.forEach(([px, pz, scale], i) => {
    dummy.position.set(px, 0.08, pz);
    dummy.rotation.set(0, (i * 1.37) % (Math.PI * 2), 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    palmTrunkInst.setMatrixAt(i, dummy.matrix);
    coconutInst.setMatrixAt(i, dummy.matrix);
    palmCrownInst.setMatrixAt(i, dummy.matrix);

    const tint = 0.88 + (i % 5) * 0.05;
    colorHelper.setRGB(tint, Math.min(1, tint * 1.04), tint * 0.92);
    palmCrownInst.setColorAt(i, colorHelper);

    props.push({
      x: px,
      z: pz,
      radius: 0.36 * scale,
      kind: 'tree',
    });
  });
  palmTrunkInst.instanceMatrix.needsUpdate = true;
  coconutInst.instanceMatrix.needsUpdate = true;
  palmCrownInst.instanceMatrix.needsUpdate = true;
  if (palmCrownInst.instanceColor) palmCrownInst.instanceColor.needsUpdate = true;
  palmTrunkInst.computeBoundingSphere();
  coconutInst.computeBoundingSphere();
  palmCrownInst.computeBoundingSphere();
  scene.add(palmTrunkInst, coconutInst, palmCrownInst);

  // 6b. Leafy Urban Shade Trees (InstancedMesh)
  if (shadeTreePositions.length > 0) {
    const shadeTrunkGeo = buildShadeTreeTrunkGeometry();
    const shadeTrunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4330, roughness: 0.92 });
    const shadeTrunkInst = new THREE.InstancedMesh(shadeTrunkGeo, shadeTrunkMat, shadeTreePositions.length);

    const shadeCanopyGeo = buildShadeTreeCanopyGeometry();
    const shadeCanopyMat = new THREE.MeshStandardMaterial({ color: 0x3b8c47, roughness: 0.84 });
    const shadeCanopyInst = new THREE.InstancedMesh(shadeCanopyGeo, shadeCanopyMat, shadeTreePositions.length);

    shadeTreePositions.forEach(([sx, sz, scale], i) => {
      dummy.position.set(sx, 0.14, sz);
      dummy.rotation.set(0, (i * 1.7) % (Math.PI * 2), 0);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      shadeTrunkInst.setMatrixAt(i, dummy.matrix);
      shadeCanopyInst.setMatrixAt(i, dummy.matrix);

      const tint = 0.84 + (i % 4) * 0.08;
      colorHelper.setRGB(0.24 * tint, 0.62 * tint, 0.28 * tint);
      shadeCanopyInst.setColorAt(i, colorHelper);

      props.push({
        x: sx,
        z: sz,
        radius: 0.42 * scale,
        kind: 'tree',
      });
    });
    shadeTrunkInst.instanceMatrix.needsUpdate = true;
    shadeCanopyInst.instanceMatrix.needsUpdate = true;
    if (shadeCanopyInst.instanceColor) shadeCanopyInst.instanceColor.needsUpdate = true;
    shadeTrunkInst.computeBoundingSphere();
    shadeCanopyInst.computeBoundingSphere();
    scene.add(shadeTrunkInst, shadeCanopyInst);
    proceduralShadeMeshes.push(shadeTrunkInst, shadeCanopyInst);
  }

  // 7. Curved Modern Streetlights (InstancedMesh)
  const poleArmGeo = buildCurvedStreetlightArmGeometry();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a3342, metalness: 0.68, roughness: 0.38 });
  const poleInst = new THREE.InstancedMesh(poleArmGeo, poleMat, lampPositions.length);

  const fixtureGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.1, 8);
  fixtureGeo.scale(1.6, 1, 0.9);
  fixtureGeo.translate(1.52, 5.56, 0);
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xfef9c3,
    emissive: 0xfde047,
    emissiveIntensity: 1.0,
  });
  const bulbInst = new THREE.InstancedMesh(fixtureGeo, bulbMat, lampPositions.length);

  lampPositions.forEach(([lx, lz, rot], i) => {
    dummy.position.set(lx, 0.14, lz);
    dummy.rotation.set(0, rot, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);
    bulbInst.setMatrixAt(i, dummy.matrix);

    props.push({
      x: lx,
      z: lz,
      radius: 0.24,
      kind: 'pole',
    });
  });
  poleInst.instanceMatrix.needsUpdate = true;
  bulbInst.instanceMatrix.needsUpdate = true;
  poleInst.computeBoundingSphere();
  bulbInst.computeBoundingSphere();
  scene.add(poleInst, bulbInst);

  // 7b. Intersection Traffic Lights (Dynamic NS & EW 3-Color Signals)
  const tlCoords = [-80, -40, 0, 40, 80];
  const tlNsTransforms: THREE.Matrix4[] = [];
  const tlEwTransforms: THREE.Matrix4[] = [];
  for (const rx of tlCoords) {
    for (const rz of tlCoords) {
      // North-South facing poles
      dummy.position.set(rx - 6.55, 0.14, rz - 6.55);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      tlNsTransforms.push(dummy.matrix.clone());
      props.push({ x: rx - 6.55, z: rz - 6.55, radius: 0.25, kind: 'pole' });

      dummy.position.set(rx + 6.55, 0.14, rz + 6.55);
      dummy.rotation.set(0, Math.PI, 0);
      dummy.updateMatrix();
      tlNsTransforms.push(dummy.matrix.clone());
      props.push({ x: rx + 6.55, z: rz + 6.55, radius: 0.25, kind: 'pole' });

      // East-West facing poles
      dummy.position.set(rx + 6.55, 0.14, rz - 6.55);
      dummy.rotation.set(0, -Math.PI / 2, 0);
      dummy.updateMatrix();
      tlEwTransforms.push(dummy.matrix.clone());
      props.push({ x: rx + 6.55, z: rz - 6.55, radius: 0.25, kind: 'pole' });

      dummy.position.set(rx - 6.55, 0.14, rz + 6.55);
      dummy.rotation.set(0, Math.PI / 2, 0);
      dummy.updateMatrix();
      tlEwTransforms.push(dummy.matrix.clone());
      props.push({ x: rx - 6.55, z: rz + 6.55, radius: 0.25, kind: 'pole' });
    }
  }
  const tlAllTransforms = [...tlNsTransforms, ...tlEwTransforms];
  const tlPost = new THREE.CylinderGeometry(0.09, 0.12, 5.4, 8).translate(0, 2.7, 0);
  const tlArm = new THREE.CylinderGeometry(0.065, 0.08, 3.2, 8).rotateZ(Math.PI / 2).translate(1.6, 5.25, 0);
  const tlBox = new THREE.BoxGeometry(0.32, 0.96, 0.3).translate(2.55, 5.05, 0);
  const tlPostGeo = mergeSimpleGeometries([tlPost, tlArm, tlBox]);
  const tlPostInst = new THREE.InstancedMesh(tlPostGeo, poleMat, tlAllTransforms.length);
  tlAllTransforms.forEach((m, i) => tlPostInst.setMatrixAt(i, m));
  tlPostInst.instanceMatrix.needsUpdate = true;
  tlPostInst.computeBoundingSphere();
  scene.add(tlPostInst);

  const makeBulbPairGeo = (yPos: number) =>
    mergeSimpleGeometries([
      new THREE.SphereGeometry(0.085, 8, 6).translate(2.55, yPos, 0.14),
      new THREE.SphereGeometry(0.085, 8, 6).translate(2.55, yPos, -0.14),
    ]);

  const tlRedGeo = makeBulbPairGeo(5.33);
  const tlAmberGeo = makeBulbPairGeo(5.05);
  const tlGreenGeo = makeBulbPairGeo(4.77);

  const nsRedMat = new THREE.MeshStandardMaterial({ color: 0x3f1215, emissive: 0xef4444, emissiveIntensity: 0.08 });
  const nsAmberMat = new THREE.MeshStandardMaterial({ color: 0x452b09, emissive: 0xf59e0b, emissiveIntensity: 0.08 });
  const nsGreenMat = new THREE.MeshStandardMaterial({ color: 0x0e3b1e, emissive: 0x22c55e, emissiveIntensity: 2.2 });

  const ewRedMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 2.2 });
  const ewAmberMat = new THREE.MeshStandardMaterial({ color: 0x452b09, emissive: 0xf59e0b, emissiveIntensity: 0.08 });
  const ewGreenMat = new THREE.MeshStandardMaterial({ color: 0x0e3b1e, emissive: 0x22c55e, emissiveIntensity: 0.08 });

  const addSignalMesh = (
    geo: THREE.BufferGeometry,
    mat: THREE.MeshStandardMaterial,
    matsList: THREE.Matrix4[]
  ) => {
    const inst = new THREE.InstancedMesh(geo, mat, matsList.length);
    matsList.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    scene.add(inst);
  };

  addSignalMesh(tlRedGeo, nsRedMat, tlNsTransforms);
  addSignalMesh(tlAmberGeo, nsAmberMat, tlNsTransforms);
  addSignalMesh(tlGreenGeo, nsGreenMat, tlNsTransforms);
  addSignalMesh(tlRedGeo, ewRedMat, tlEwTransforms);
  addSignalMesh(tlAmberGeo, ewAmberMat, tlEwTransforms);
  addSignalMesh(tlGreenGeo, ewGreenMat, tlEwTransforms);

  let lastTlKey = '';
  const updateTrafficLights = (elapsed: number) => {
    const state = getTrafficSignalState(elapsed);
    const key = `${state.ns}:${state.ew}`;
    if (key === lastTlKey) return;
    lastTlKey = key;

    nsRedMat.emissiveIntensity = state.ns === 'red' ? 2.4 : 0.08;
    nsRedMat.color.setHex(state.ns === 'red' ? 0xef4444 : 0x3f1215);
    nsAmberMat.emissiveIntensity = state.ns === 'amber' ? 2.4 : 0.08;
    nsAmberMat.color.setHex(state.ns === 'amber' ? 0xf59e0b : 0x452b09);
    nsGreenMat.emissiveIntensity = state.ns === 'green' ? 2.4 : 0.08;
    nsGreenMat.color.setHex(state.ns === 'green' ? 0x22c55e : 0x0e3b1e);

    ewRedMat.emissiveIntensity = state.ew === 'red' ? 2.4 : 0.08;
    ewRedMat.color.setHex(state.ew === 'red' ? 0xef4444 : 0x3f1215);
    ewAmberMat.emissiveIntensity = state.ew === 'amber' ? 2.4 : 0.08;
    ewAmberMat.color.setHex(state.ew === 'amber' ? 0xf59e0b : 0x452b09);
    ewGreenMat.emissiveIntensity = state.ew === 'green' ? 2.4 : 0.08;
    ewGreenMat.color.setHex(state.ew === 'green' ? 0x22c55e : 0x0e3b1e);
  };

  // 7c. Urban Sidewalk Furniture: Fire Hydrants, Park Benches, Bus Stop Shelters
  if (hydrantPositions.length > 0) {
    const hydrantGeo = buildFireHydrantGeometry();
    const hydrantMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.42, metalness: 0.25 });
    const hydrantInst = new THREE.InstancedMesh(hydrantGeo, hydrantMat, hydrantPositions.length);
    hydrantPositions.forEach(([hx, hz], i) => {
      dummy.position.set(hx, 0.14, hz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      hydrantInst.setMatrixAt(i, dummy.matrix);

      props.push({
        x: hx,
        z: hz,
        radius: 0.25,
        kind: 'hydrant',
      });
    });
    hydrantInst.instanceMatrix.needsUpdate = true;
    hydrantInst.computeBoundingSphere();
    scene.add(hydrantInst);
  }

  if (benchSpots.length > 0) {
    const { woodGeo, frameGeo } = buildParkBenchGeometry();
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.78 });
    const woodInst = new THREE.InstancedMesh(woodGeo, woodMat, benchSpots.length);
    const frameInst = new THREE.InstancedMesh(frameGeo, poleMat, benchSpots.length);
    benchSpots.forEach((spot, i) => {
      dummy.position.set(spot.x, spot.y, spot.z);
      dummy.rotation.set(0, spot.heading, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      woodInst.setMatrixAt(i, dummy.matrix);
      frameInst.setMatrixAt(i, dummy.matrix);

      // Two overlapping circles along the 1.7m bench width
      const tx = Math.cos(spot.heading) * 0.45;
      const tz = -Math.sin(spot.heading) * 0.45;
      props.push(
        { x: spot.x - tx, z: spot.z - tz, radius: 0.44, kind: 'bench', benchId: spot.id },
        { x: spot.x + tx, z: spot.z + tz, radius: 0.44, kind: 'bench', benchId: spot.id }
      );
    });
    woodInst.instanceMatrix.needsUpdate = true;
    frameInst.instanceMatrix.needsUpdate = true;
    woodInst.computeBoundingSphere();
    frameInst.computeBoundingSphere();
    scene.add(woodInst, frameInst);
    proceduralBenchMeshes.push(woodInst, frameInst);
  }

  busStopPositions.forEach(([sx, sz, rot]) => {
    const shelter = new THREE.Group();
    shelter.position.set(sx, 0.14, sz);
    shelter.rotation.y = rot;

    const frameA = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.35, 6), poleMat);
    frameA.position.set(-1.15, 1.175, -0.35);
    const frameB = frameA.clone();
    frameB.position.set(1.15, 1.175, -0.35);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 1.15), poleMat);
    roof.position.set(0, 2.35, 0.05);
    const backGlass = new THREE.Mesh(new THREE.BoxGeometry(2.25, 1.85, 0.05), balconyGlassMat);
    backGlass.position.set(0, 1.25, -0.35);
    const seatBench = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.08, 0.36), poleMat);
    seatBench.position.set(0, 0.48, -0.1);
    shelter.add(frameA, frameB, roof, backGlass, seatBench);
    scene.add(shelter);

    // Solid AABB collider for bus stop shelter (rot is Math.PI / 2)
    const halfW = Math.abs(Math.cos(rot)) * 1.3 + Math.abs(Math.sin(rot)) * 0.58;
    const halfD = Math.abs(Math.sin(rot)) * 1.3 + Math.abs(Math.cos(rot)) * 0.58;
    buildings.push({
      minX: sx - halfW,
      maxX: sx + halfW,
      minZ: sz - halfD,
      maxZ: sz + halfD,
      height: 2.4,
      color: '#475569',
    });
  });

  // 8. Stunt Ramps placed on key boulevards
  const rampDefs: RampCollider[] = [
    { x: 0, z: -60, width: 5.2, length: 8.0, height: 2.3, rotationY: 0 },
    { x: 40, z: 60, width: 5.2, length: 8.0, height: 2.5, rotationY: Math.PI },
    { x: -80, z: 0, width: 5.2, length: 8.0, height: 2.4, rotationY: Math.PI / 2 },
    { x: 80, z: -40, width: 5.2, length: 8.0, height: 2.6, rotationY: -Math.PI / 2 },
  ];

  const rampMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.45,
    metalness: 0.25,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.6,
  });

  rampDefs.forEach((r) => {
    const shape = new THREE.Shape();
    shape.moveTo(-r.length / 2, 0);
    shape.lineTo(r.length / 2, 0);
    shape.lineTo(r.length / 2, r.height);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: r.width,
      bevelEnabled: false,
    });
    geo.translate(0, 0, -r.width / 2);
    geo.rotateY(-Math.PI / 2);

    const mesh = new THREE.Mesh(geo, rampMat);
    mesh.position.set(r.x, 0, r.z);
    mesh.rotation.y = r.rotationY;
    mesh.castShadow = !isMobile;
    mesh.receiveShadow = true;

    const railL = new THREE.Mesh(new THREE.BoxGeometry(0.18, r.height * 0.4, r.length * 0.9), stripeMat);
    railL.position.set(-r.width * 0.48, r.height * 0.22, 0);
    const railR = railL.clone();
    railR.position.x = r.width * 0.48;
    mesh.add(railL, railR);

    scene.add(mesh);
    ramps.push(r);
  });

  // 9. Mission Beacon Marker
  const missionBeacon = new THREE.Group();
  const beaconRing = new THREE.Mesh(
    new THREE.RingGeometry(2.3, 2.8, 32),
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    })
  );
  beaconRing.rotation.x = -Math.PI / 2;
  beaconRing.position.y = 0.08;

  const beaconBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.1, 2.2, 26, 20, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  beaconBeam.position.y = 13;
  missionBeacon.add(beaconRing, beaconBeam);
  missionBeacon.visible = false;
  scene.add(missionBeacon);

  const getDistrictName = (x: number, z: number): string => {
    const dist = Math.hypot(x, z);
    if (Math.abs(x) > 130 || Math.abs(z) > 130) return 'الكورنيش البحري · Corniche';
    if (dist < 42) return 'وسط المدينة · Downtown';
    if (x > 30 && z > 30) return 'حي الميناء · Harbor District';
    if (x < -30 && z < -30) return 'حي النخيل · Palm Heights';
    return 'جادة الميدان · Midan Boulevard';
  };

  let worldDisposed = false;
  const externalCity = upgradeCityWithExternalAssets(
    {
      scene,
      asphaltMat,
      sidewalkMat,
      curbMat,
      seawallMat,
      grassMat,
      plazaWalkMat,
      buildingSlots,
      plazaSlots,
      venueSlots,
      benchSpots,
      proceduralBenchMeshes,
      shadeTreePositions,
      proceduralShadeMeshes,
      podiumWallMat,
      nightGlowMaterials,
      nightclubGlowMaterials,
    },
    maxAnisotropy,
    () => worldDisposed,
    {
      isMobile,
      loadGroundPbrMaps,
      onProgress: options?.onExternalAssetProgress,
    }
  );

  return {
    buildings,
    props,
    ramps,
    benches: benchSpots,
    venues,
    fountainCenters,
    roadCoords,
    cityBounds: islandHalf - 2.5,
    missionBeacon,
    oceanUniforms,
    skyDomeMat,
    asphaltMat,
    sidewalkMat,
    shopWindowMat,
    bulbMat,
    nightGlowMaterials,
    nightclubGlowMaterials,
    signMaterials,
    assetsReadyPromise: externalCity.readyPromise,
    updateTrafficLights,
    getDistrictName,
    dispose: () => {
      worldDisposed = true;
      externalCity.dispose();
    },
  };
}
