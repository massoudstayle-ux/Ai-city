import * as THREE from 'three';
import { VehicleKind } from './types';
import {
  getFabricBumpTexture,
  getGrilleTexture,
  getLicensePlateTexture,
  getNpcEyeTexture,
  getNpcFaceTexture,
  getPoliceDoorTexture,
  getTaxiCheckerTexture,
  getTaxiRoofTexture,
  getTireTreadTexture,
} from './npcAndVehicleTextures';

export interface CharacterRig {
  group: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
}

export interface VehicleRig {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  frontWheelPivots: THREE.Group[];
  headlights: THREE.Mesh[];
  taillights: THREE.Mesh[];
  sirenRed?: THREE.Mesh;
  sirenBlue?: THREE.Mesh;
  nitroFlames: THREE.Mesh[];
  driverSeatPos: THREE.Vector3;
  cabinHeadroom: number;
  width: number;
  length: number;
  height: number;
}

// -----------------------------------------------------------------------------
// Shared Geometry Helpers for Organic Human NPCs
// -----------------------------------------------------------------------------

interface StaticLoftRing {
  center: [number, number, number];
  rx: number;
  rz: number;
  contour?: (theta: number) => {
    scaleX?: number;
    scaleZ?: number;
    offsetX?: number;
    offsetY?: number;
    offsetZ?: number;
  };
}

/**
 * Builds a smooth-shaded organic lofted BufferGeometry from cross-section rings.
 * With thetaStart = -PI/2 and thetaLength = 2*PI, u = 0.5 corresponds to +Z (front).
 */
function buildStaticLoftGeometry(
  rings: StaticLoftRing[],
  radialSegments = 20,
  capBottom = true,
  capTop = true,
  thetaStart = -Math.PI / 2,
  thetaLength = Math.PI * 2
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const ringCount = rings.length;
  const cols = radialSegments + 1;

  for (let r = 0; r < ringCount; r++) {
    const ring = rings[r];
    const v = r / Math.max(1, ringCount - 1);

    for (let c = 0; c <= radialSegments; c++) {
      const u = c / radialSegments;
      const theta = thetaStart + u * thetaLength;
      let sx = 1;
      let sz = 1;
      let ox = 0;
      let oy = 0;
      let oz = 0;

      if (ring.contour) {
        const adj = ring.contour(theta);
        if (adj.scaleX !== undefined) sx = adj.scaleX;
        if (adj.scaleZ !== undefined) sz = adj.scaleZ;
        if (adj.offsetX !== undefined) ox = adj.offsetX;
        if (adj.offsetY !== undefined) oy = adj.offsetY;
        if (adj.offsetZ !== undefined) oz = adj.offsetZ;
      }

      const x = ring.center[0] + Math.cos(theta) * ring.rx * sx + ox;
      const y = ring.center[1] + oy;
      const z = ring.center[2] + Math.sin(theta) * ring.rz * sz + oz;

      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  for (let r = 0; r < ringCount - 1; r++) {
    for (let c = 0; c < radialSegments; c++) {
      const a = r * cols + c;
      const b = (r + 1) * cols + c;
      const d = (r + 1) * cols + (c + 1);
      const e = r * cols + (c + 1);
      indices.push(a, b, e);
      indices.push(b, d, e);
    }
  }

  if (capBottom && ringCount > 0) {
    const bc = positions.length / 3;
    const r0 = rings[0];
    positions.push(r0.center[0], r0.center[1], r0.center[2]);
    uvs.push(0.5, 0);
    for (let c = 0; c < radialSegments; c++) {
      indices.push(bc, c, c + 1);
    }
  }

  if (capTop && ringCount > 0) {
    const tc = positions.length / 3;
    const rl = rings[ringCount - 1];
    const base = (ringCount - 1) * cols;
    positions.push(rl.center[0], rl.center[1], rl.center[2]);
    uvs.push(0.5, 1);
    for (let c = 0; c < radialSegments; c++) {
      indices.push(tc, base + c + 1, base + c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

interface NpcSharedGeos {
  headGeo: THREE.BufferGeometry;
  neckGeo: THREE.BufferGeometry;
  earLeftGeo: THREE.BufferGeometry;
  earRightGeo: THREE.BufferGeometry;
  eyeBallGeo: THREE.BufferGeometry;
  eyeLidGeo: THREE.BufferGeometry;
  sunglassLensGeo: THREE.BufferGeometry;
  sunglassBridgeGeo: THREE.BufferGeometry;
  pelvisGeo: THREE.BufferGeometry;
  shirtGeo: THREE.BufferGeometry;
  jacketGeo: THREE.BufferGeometry;
  hoodieGeo: THREE.BufferGeometry;
  hoodDrapeGeo: THREE.BufferGeometry;
  collarGeo: THREE.BufferGeometry;
  beltGeo: THREE.BufferGeometry;
  armSleeveGeo: THREE.BufferGeometry;
  shortSleeveGeo: THREE.BufferGeometry;
  bareForeArmGeo: THREE.BufferGeometry;
  watchGeo: THREE.BufferGeometry;
  backpackGeo: THREE.BufferGeometry;
  shoulderCapGeo: THREE.BufferGeometry;
  handGeo: THREE.BufferGeometry;
  legPantsGeo: THREE.BufferGeometry;
  hipCapGeo: THREE.BufferGeometry;
  sneakerUpperGeo: THREE.BufferGeometry;
  sneakerSoleGeo: THREE.BufferGeometry;
  hairCaps: THREE.BufferGeometry[];
  capCrownGeo: THREE.BufferGeometry;
  capBrimGeo: THREE.BufferGeometry;
}

let npcGeosCache: NpcSharedGeos | null = null;

/**
 * Builds a shared sculpted human NPC head (headCenterY = 0.145 in head group)
 * with recessed orbital eye sockets, brow ridge, integrated 3D nose bridge + nostrils,
 * cheekbones, sculpted lips, chin, and defined jawline.
 */
function buildSculptedNpcHeadGeometry(): THREE.BufferGeometry {
  const latSegs = 34;
  const lonSegs = 40;
  const baseRadius = 0.102;
  const geo = new THREE.SphereGeometry(baseRadius, lonSegs, latSegs);
  geo.rotateY(-Math.PI / 2);

  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const headCenterY = 0.145;
  const headCenterZ = 0.004;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const nx = x / baseRadius;
    const ny = y / baseRadius;
    const nz = z / baseRadius;

    x *= 0.8;
    y *= 1.13;
    z *= 1.0;

    if (ny > 0.06 && ny < 0.56 && Math.abs(nx) > 0.6 && nz > -0.1) {
      x *= 0.93;
    }

    if (nz < -0.25 && ny < -0.35) {
      z += 0.013 * (-ny - 0.35);
    }

    if (ny < 0.06) {
      const jawT = Math.min(1, (0.06 - ny) / 1.06);
      x *= 1 - jawT * 0.33;
      if (Math.abs(nx) > 0.45 && ny > -0.58 && ny < -0.12 && nz > -0.22 && nz < 0.46) {
        x += Math.sign(nx) * 0.0055;
      }
      if (nz > 0.25 && ny < -0.45) {
        const chinCenter = Math.exp(-nx * nx * 6.5);
        z += chinCenter * 0.0135 * Math.sin(Math.min(1, (-ny - 0.45) / 0.55) * Math.PI);
      }
    }

    if (nz > 0.05) {
      if (ny < 0.35 && ny > -0.65 && Math.abs(nx) < 0.65) {
        z -= 0.0045 * (1 - Math.abs(nx) / 0.65);
      }

      // Supraorbital brow ridge
      const browY = Math.exp(-Math.pow(ny - 0.22, 2) * 46);
      const browSpan = Math.max(0, 1 - Math.pow(nx / 0.62, 2));
      z += browY * browSpan * 0.01;

      // Orbital eye sockets
      const sockL = Math.exp(-Math.pow(nx - 0.325, 2) * 26 - Math.pow(ny - 0.06, 2) * 42);
      const sockR = Math.exp(-Math.pow(nx + 0.325, 2) * 26 - Math.pow(ny - 0.06, 2) * 42);
      z -= Math.max(sockL, sockR) * 0.0165;

      // Zygomatic cheekbones & sub-malar hollow
      const cheekL = Math.exp(-Math.pow(nx - 0.47, 2) * 19 - Math.pow(ny + 0.13, 2) * 25);
      const cheekR = Math.exp(-Math.pow(nx + 0.47, 2) * 19 - Math.pow(ny + 0.13, 2) * 25);
      z += (cheekL + cheekR) * 0.0085;

      const hollowL = Math.exp(-Math.pow(nx - 0.42, 2) * 22 - Math.pow(ny + 0.38, 2) * 24);
      const hollowR = Math.exp(-Math.pow(nx + 0.42, 2) * 22 - Math.pow(ny + 0.38, 2) * 24);
      z -= (hollowL + hollowR) * 0.006;

      // Integrated sculpted 3D nose + alar wings + nostrils
      const bridgeProfile =
        Math.exp(-nx * nx * 68) *
        THREE.MathUtils.smoothstep(ny, -0.35, -0.17) *
        (1 - THREE.MathUtils.smoothstep(ny, 0.12, 0.32));
      const noseSlope = Math.max(0, (0.24 - ny) / 0.46);
      z += bridgeProfile * (0.0105 + noseSlope * 0.0165);

      const alarL = Math.exp(-Math.pow(nx - 0.125, 2) * 120 - Math.pow(ny + 0.28, 2) * 95);
      const alarR = Math.exp(-Math.pow(nx + 0.125, 2) * 120 - Math.pow(ny + 0.28, 2) * 95);
      z += (alarL + alarR) * 0.0085;

      const nosL = Math.exp(-Math.pow(nx - 0.08, 2) * 190 - Math.pow(ny + 0.35, 2) * 155);
      const nosR = Math.exp(-Math.pow(nx + 0.08, 2) * 190 - Math.pow(ny + 0.35, 2) * 155);
      z -= (nosL + nosR) * 0.006;

      // Philtrum & natural lips
      const philtrum = Math.exp(-nx * nx * 165) * Math.exp(-Math.pow(ny + 0.45, 2) * 125);
      z -= philtrum * 0.0032;

      const lipWidthMask = Math.exp(-Math.pow(nx / 0.23, 2) * 2.3);
      const upperLip = Math.exp(-Math.pow(ny + 0.535, 2) * 215);
      const mouthCrease = Math.exp(-Math.pow(ny + 0.585, 2) * 440);
      const lowerLip = Math.exp(-Math.pow(ny + 0.635, 2) * 195);
      const chinFold = Math.exp(-Math.pow(ny + 0.725, 2) * 145);

      z += lipWidthMask * upperLip * 0.008;
      z -= lipWidthMask * mouthCrease * 0.0055;
      z += lipWidthMask * lowerLip * 0.009;
      z -= lipWidthMask * chinFold * 0.005;
    }

    const localY = headCenterY + y;
    const localZ = headCenterZ + z;
    pos.setXYZ(i, x, localY, localZ);

    const uOrig = uv.getX(i);
    const a = (uOrig - 0.5) * 2;
    const uFront = 0.5 + 0.5 * Math.sign(a) * Math.pow(Math.abs(a), 0.62);
    const vCalibrated = THREE.MathUtils.clamp((localY - 0.015) / (0.265 - 0.015), 0, 1);
    uv.setXY(i, uFront, vCalibrated);
  }

  geo.computeVertexNormals();
  return geo;
}

function buildSculptedNpcEarGeo(isLeft: boolean): THREE.BufferGeometry {
  const sign = isLeft ? 1 : -1;
  const ear = new THREE.SphereGeometry(0.02, 14, 12);
  const pos = ear.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const nx = x / 0.02;
    const ny = y / 0.02;
    const nz = z / 0.02;

    x *= 0.34;
    y *= 1.38;
    z *= 0.8;
    if (ny < 0) z *= 1 - (-ny) * 0.3;

    const radial = Math.hypot(ny * 0.85, nz + 0.08);
    if (nx * sign > 0.12 && radial < 0.65) {
      x -= sign * 0.004 * (1 - radial / 0.65);
    } else if (nx * sign > 0.05 && radial >= 0.65 && nz < 0.55) {
      x += sign * 0.002;
    }

    pos.setXYZ(i, x + (nz < 0 ? sign * 0.0028 : 0), y, z - ny * 0.004);
  }
  ear.computeVertexNormals();
  ear.translate(sign * 0.079, 0.136, -0.008);
  return ear;
}

function buildNpcHairCap(style: 'swept' | 'fade' | 'parted'): THREE.BufferGeometry {
  const radius = style === 'fade' ? 0.105 : 0.1065;
  const cap = new THREE.SphereGeometry(radius, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.56);
  cap.rotateY(-Math.PI / 2);

  const pos = cap.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i) * 0.81;
    let y = pos.getY(i) * 1.13;
    let z = pos.getZ(i) * 1.01;
    const nx = pos.getX(i) / radius;
    const ny = pos.getY(i) / radius;
    const nz = pos.getZ(i) / radius;

    if (nz > 0.25 && ny < 0.72) {
      y += 0.028 * (nz - 0.25);
      z -= 0.004 * (nz - 0.25);
    }
    if (Math.abs(nx) > 0.64 && ny < 0.45) {
      x *= 0.96;
    }

    if (style === 'swept' && ny > 0.32) {
      const wave = Math.sin(nx * 6 + nz * 4) * 0.003 + (nz > 0.1 ? 0.008 * nz : 0.003);
      y += wave;
    } else if (style === 'parted' && ny > 0.28) {
      const sideLift = nx > -0.15 ? 0.007 * (nx + 0.15) : -0.002;
      y += sideLift + Math.cos(nx * 5) * 0.002;
    }

    pos.setXYZ(i, x, 0.15 + y, 0.002 + z);
  }
  cap.computeVertexNormals();
  return cap;
}

function getNpcSharedGeos(): NpcSharedGeos {
  if (npcGeosCache) return npcGeosCache;

  // 1. Sculpted anatomical human head & neck
  const headGeo = buildSculptedNpcHeadGeometry();

  const neckGeo = buildStaticLoftGeometry(
    [
      { center: [0, -0.055, -0.004], rx: 0.058, rz: 0.056 },
      { center: [0, 0.015, 0.0], rx: 0.049, rz: 0.05 },
      { center: [0, 0.085, 0.004], rx: 0.047, rz: 0.048 },
    ],
    18,
    true,
    true
  );

  // 2. Sculpted ears & almond-hooded 3D eyes
  const earLeftGeo = buildSculptedNpcEarGeo(true);
  const earRightGeo = buildSculptedNpcEarGeo(false);

  const eyeBallGeo = new THREE.SphereGeometry(0.013, 14, 12);
  eyeBallGeo.rotateY(-Math.PI / 2);

  const eyeLidGeo = new THREE.SphereGeometry(0.0136, 14, 8, 0, Math.PI, 0, Math.PI * 0.42);
  eyeLidGeo.rotateX(0.14);
  eyeLidGeo.scale(1.1, 0.94, 1.0);

  const sunglassLensGeo = new THREE.CylinderGeometry(0.022, 0.019, 0.008, 12);
  sunglassLensGeo.rotateX(Math.PI / 2);
  sunglassLensGeo.scale(1.34, 0.84, 1);

  const sunglassBridgeGeo = new THREE.TorusGeometry(0.016, 0.003, 6, 10, Math.PI);

  // 3. Natural cranial hair styles (no mushroom caps!)
  const hairV0 = buildNpcHairCap('swept');
  const hairV1 = buildNpcHairCap('fade');
  const hairV2 = buildNpcHairCap('parted');

  const capCrownGeo = new THREE.SphereGeometry(0.092, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
  capCrownGeo.scale(0.88, 1.0, 1.08);

  const brimShape = new THREE.Shape();
  brimShape.moveTo(-0.076, 0);
  brimShape.quadraticCurveTo(0, 0.09, 0.076, 0);
  brimShape.quadraticCurveTo(0, 0.02, -0.076, 0);
  const capBrimGeo = new THREE.ExtrudeGeometry(brimShape, {
    depth: 0.007,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.0025,
    bevelSegments: 2,
  });
  capBrimGeo.rotateX(Math.PI * 0.54);

  // 4. Lean Human Proportions — Pelvis + Torso + Jacket / Hoodie
  const pelvisGeo = buildStaticLoftGeometry(
    [
      { center: [0, -0.055, 0], rx: 0.114, rz: 0.088 },
      { center: [0, 0.0, 0], rx: 0.132, rz: 0.098 },
      { center: [0, 0.065, 0], rx: 0.134, rz: 0.1 },
    ],
    20,
    true,
    true
  );

  const shirtGeo = buildStaticLoftGeometry(
    [
      { center: [0, 0.02, 0.002], rx: 0.128, rz: 0.092 },
      { center: [0, 0.18, 0.006], rx: 0.124, rz: 0.09 },
      {
        center: [0, 0.36, 0.006],
        rx: 0.148,
        rz: 0.104,
        contour: (th) => ({
          offsetZ: Math.sin(th) > 0.2 ? 0.011 * Math.sin(th) : 0,
        }),
      },
      { center: [0, 0.505, 0.002], rx: 0.14, rz: 0.09 },
      { center: [0, 0.575, -0.002], rx: 0.066, rz: 0.062 },
    ],
    22,
    true,
    true
  );

  // Open front tailored jacket wrapping around back and sides
  const jacketGeo = buildStaticLoftGeometry(
    [
      { center: [0, 0.015, 0], rx: 0.14, rz: 0.102 },
      { center: [0, 0.19, 0.004], rx: 0.136, rz: 0.1 },
      {
        center: [0, 0.39, 0.004],
        rx: 0.162,
        rz: 0.112,
        contour: (th) => ({
          offsetZ: Math.sin(th) < -0.3 ? -0.006 : 0,
        }),
      },
      { center: [0, 0.525, 0], rx: 0.164, rz: 0.104 },
      { center: [0, 0.575, -0.005], rx: 0.088, rz: 0.078 },
    ],
    24,
    false,
    false,
    Math.PI * 0.62,
    Math.PI * 1.76
  );

  const collarGeo = new THREE.TorusGeometry(0.078, 0.02, 10, 18, Math.PI * 1.66);
  collarGeo.rotateX(Math.PI / 2);
  collarGeo.rotateZ(Math.PI * 0.67);

  const beltGeo = buildStaticLoftGeometry(
    [
      { center: [0, 0.0, 0], rx: 0.138, rz: 0.102 },
      { center: [0, 0.042, 0], rx: 0.138, rz: 0.102 },
    ],
    20,
    false,
    false
  );

  // 5. Realistic Tapered Human Arms + Hands
  const shoulderCapGeo = new THREE.SphereGeometry(0.054, 14, 12);
  shoulderCapGeo.scale(0.94, 1.04, 0.96);

  const armSleeveGeo = buildStaticLoftGeometry(
    [
      { center: [0, -0.455, 0.02], rx: 0.031, rz: 0.032 },
      { center: [0, -0.36, 0.013], rx: 0.038, rz: 0.039 },
      { center: [0, -0.24, 0.004], rx: 0.044, rz: 0.045 },
      { center: [0, -0.1, 0], rx: 0.049, rz: 0.05 },
      { center: [0, 0.0, 0], rx: 0.052, rz: 0.053 },
    ],
    16,
    true,
    true
  );

  const handGeo = buildStaticLoftGeometry(
    [
      { center: [0, -0.595, 0.026], rx: 0.014, rz: 0.023 },
      { center: [0, -0.55, 0.025], rx: 0.018, rz: 0.031 },
      { center: [0, -0.495, 0.022], rx: 0.02, rz: 0.03 },
      { center: [0, -0.45, 0.02], rx: 0.022, rz: 0.025 },
    ],
    14,
    true,
    true
  );

  // 6. Lean Human Leg + Sculpted Sneaker (hip y=0 down to -0.88)
  const hipCapGeo = new THREE.SphereGeometry(0.078, 14, 12);
  hipCapGeo.scale(0.95, 1.05, 1.05);

  const legPantsGeo = buildStaticLoftGeometry(
    [
      { center: [0, -0.77, -0.002], rx: 0.046, rz: 0.049 },
      { center: [0, -0.62, -0.004], rx: 0.056, rz: 0.06 },
      { center: [0, -0.44, 0.004], rx: 0.06, rz: 0.064 },
      { center: [0, -0.22, 0.004], rx: 0.072, rz: 0.077 },
      { center: [0, 0.0, 0], rx: 0.079, rz: 0.084 },
    ],
    18,
    true,
    true
  );

  const shoeShape = new THREE.Shape();
  shoeShape.moveTo(-0.074, 0.02);
  shoeShape.lineTo(0.142, 0.02);
  shoeShape.quadraticCurveTo(0.172, 0.024, 0.168, 0.048);
  shoeShape.quadraticCurveTo(0.132, 0.08, 0.045, 0.095);
  shoeShape.lineTo(-0.028, 0.114);
  shoeShape.quadraticCurveTo(-0.072, 0.118, -0.078, 0.066);
  shoeShape.closePath();

  const sneakerUpperGeo = new THREE.ExtrudeGeometry(shoeShape, {
    depth: 0.076,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 3,
  });
  sneakerUpperGeo.translate(0, 0, -0.038);
  sneakerUpperGeo.rotateY(-Math.PI / 2);
  sneakerUpperGeo.translate(0, -0.88, 0);

  const soleShape = new THREE.Shape();
  soleShape.moveTo(-0.078, 0);
  soleShape.lineTo(0.166, 0);
  soleShape.quadraticCurveTo(0.18, 0.014, 0.172, 0.028);
  soleShape.lineTo(-0.078, 0.028);
  soleShape.closePath();

  const sneakerSoleGeo = new THREE.ExtrudeGeometry(soleShape, {
    depth: 0.084,
    bevelEnabled: true,
    bevelThickness: 0.009,
    bevelSize: 0.007,
    bevelSegments: 2,
  });
  sneakerSoleGeo.translate(0, 0, -0.042);
  sneakerSoleGeo.rotateY(-Math.PI / 2);
  sneakerSoleGeo.translate(0, -0.88, 0);

  const shortSleeveGeo = buildStaticLoftGeometry(
    [
      { center: [0, -0.17, 0.002], rx: 0.048, rz: 0.05 },
      { center: [0, -0.09, 0], rx: 0.05, rz: 0.052 },
      { center: [0, 0.0, 0], rx: 0.053, rz: 0.054 },
    ],
    14,
    true,
    true
  );

  const bareForeArmGeo = buildStaticLoftGeometry(
    [
      { center: [0, -0.455, 0.02], rx: 0.026, rz: 0.028 },
      { center: [0, -0.35, 0.012], rx: 0.034, rz: 0.035 },
      { center: [0, -0.23, 0.003], rx: 0.04, rz: 0.042 },
      { center: [0, -0.14, 0.001], rx: 0.042, rz: 0.044 },
    ],
    14,
    true,
    true
  );

  const watchGeo = new THREE.CylinderGeometry(0.031, 0.031, 0.018, 12);

  const hoodieGeo = buildStaticLoftGeometry(
    [
      { center: [0, 0.015, 0.002], rx: 0.14, rz: 0.102 },
      {
        center: [0, 0.17, 0.006],
        rx: 0.138,
        rz: 0.102,
        contour: (th) => ({
          offsetZ: Math.sin(th) > 0.35 ? 0.011 * Math.sin(th) : 0,
        }),
      },
      {
        center: [0, 0.38, 0.006],
        rx: 0.16,
        rz: 0.11,
        contour: (th) => ({
          offsetZ: Math.sin(th) > 0.25 ? 0.01 : 0,
        }),
      },
      { center: [0, 0.525, 0], rx: 0.162, rz: 0.102 },
      { center: [0, 0.575, -0.005], rx: 0.084, rz: 0.076 },
    ],
    22,
    true,
    true
  );

  const hoodDrapeGeo = new THREE.TorusGeometry(0.082, 0.031, 8, 14, Math.PI * 1.15);
  hoodDrapeGeo.rotateX(Math.PI * 0.62);
  hoodDrapeGeo.rotateZ(Math.PI * 0.92);

  const packShape = new THREE.Shape();
  packShape.moveTo(-0.11, -0.15);
  packShape.lineTo(0.11, -0.15);
  packShape.quadraticCurveTo(0.13, 0.07, 0.085, 0.16);
  packShape.lineTo(-0.085, 0.16);
  packShape.quadraticCurveTo(-0.13, 0.07, -0.11, -0.15);
  const backpackGeo = new THREE.ExtrudeGeometry(packShape, {
    depth: 0.088,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.018,
    bevelSegments: 2,
  });
  backpackGeo.translate(0, 0, -0.044);

  npcGeosCache = {
    headGeo,
    neckGeo,
    earLeftGeo,
    earRightGeo,
    eyeBallGeo,
    eyeLidGeo,
    sunglassLensGeo,
    sunglassBridgeGeo,
    pelvisGeo,
    shirtGeo,
    jacketGeo,
    hoodieGeo,
    hoodDrapeGeo,
    collarGeo,
    beltGeo,
    armSleeveGeo,
    shortSleeveGeo,
    bareForeArmGeo,
    watchGeo,
    backpackGeo,
    shoulderCapGeo,
    handGeo,
    legPantsGeo,
    hipCapGeo,
    sneakerUpperGeo,
    sneakerSoleGeo,
    hairCaps: [hairV0, hairV1, hairV2],
    capCrownGeo,
    capBrimGeo,
  };
  return npcGeosCache;
}

export function createCharacterModel(
  jacketColor: number,
  pantsColor: number,
  skinColor: number,
  hasSunglasses: boolean,
  shadowTex: THREE.Texture
): CharacterRig {
  const geos = getNpcSharedGeos();
  const group = new THREE.Group();

  const styleHash = Math.abs((jacketColor ^ (pantsColor << 3) ^ skinColor) % 12);
  const faceVariant = styleHash % 4;
  const hairStyle = styleHash % 4;

  const hairColors = [0x171412, 0x2c1d14, 0x101114, 0x452d1d];
  const shirtColors = [0xf1f5f9, 0x1e293b, 0xd6d3d1, 0x334155];
  const irisColors = [0x4c2d18, 0x2c4a38, 0x241710, 0x3b4d63];
  const hairHex = hairColors[styleHash % hairColors.length];
  const shirtHex = shirtColors[(styleHash >> 1) % shirtColors.length];
  const irisHex = irisColors[faceVariant % irisColors.length];
  const fabricBump = getFabricBumpTexture();

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.05, 1.05),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.52,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  group.add(shadow);

  const jacketMat = new THREE.MeshStandardMaterial({
    color: jacketColor,
    roughness: 0.72,
    metalness: 0.06,
    bumpMap: fabricBump,
    bumpScale: 0.008,
  });
  const innerShirtMat = new THREE.MeshStandardMaterial({
    color: shirtHex,
    roughness: 0.88,
    bumpMap: fabricBump,
    bumpScale: 0.005,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: pantsColor,
    roughness: 0.84,
    metalness: 0.03,
    bumpMap: fabricBump,
    bumpScale: 0.008,
  });
  const faceTex = getNpcFaceTexture(skinColor, faceVariant);
  const faceMat = new THREE.MeshStandardMaterial({
    map: faceTex,
    roughness: 0.56,
    metalness: 0.02,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: skinColor,
    roughness: 0.58,
    metalness: 0.02,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    color: 0x151821,
    roughness: 0.55,
    metalness: 0.08,
  });
  const soleMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.68,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: hairHex,
    roughness: 0.84,
    metalness: 0.04,
  });

  // Legs (pivot at hip y = 0.88)
  const makeLeg = (offsetX: number): THREE.Group => {
    const legPivot = new THREE.Group();
    legPivot.position.set(offsetX, 0.88, 0);

    const hipCap = new THREE.Mesh(geos.hipCapGeo, pantsMat);
    hipCap.castShadow = true;
    legPivot.add(hipCap);

    const legMesh = new THREE.Mesh(geos.legPantsGeo, pantsMat);
    legMesh.castShadow = true;
    legPivot.add(legMesh);

    const shoe = new THREE.Mesh(geos.sneakerUpperGeo, shoeMat);
    shoe.castShadow = true;
    legPivot.add(shoe);

    const sole = new THREE.Mesh(geos.sneakerSoleGeo, soleMat);
    legPivot.add(sole);

    return legPivot;
  };

  const leftLeg = makeLeg(-0.088);
  const rightLeg = makeLeg(0.088);
  group.add(leftLeg, rightLeg);

  const outfitType = styleHash % 4;

  // Torso (pivot at waist/hip y = 0.88)
  const torso = new THREE.Group();
  torso.position.y = 0.88;
  group.add(torso);

  const pelvis = new THREE.Mesh(geos.pelvisGeo, pantsMat);
  pelvis.castShadow = true;
  torso.add(pelvis);

  const belt = new THREE.Mesh(
    geos.beltGeo,
    new THREE.MeshStandardMaterial({ color: 0x141418, roughness: 0.45, metalness: 0.2 })
  );
  torso.add(belt);

  if (outfitType === 0) {
    const hoodie = new THREE.Mesh(geos.hoodieGeo, jacketMat);
    hoodie.castShadow = true;
    torso.add(hoodie);

    const hoodDrape = new THREE.Mesh(geos.hoodDrapeGeo, jacketMat);
    hoodDrape.position.set(0, 0.565, -0.05);
    torso.add(hoodDrape);
  } else if (outfitType === 1) {
    const tee = new THREE.Mesh(geos.shirtGeo, jacketMat);
    tee.castShadow = true;
    torso.add(tee);
  } else {
    const shirt = new THREE.Mesh(geos.shirtGeo, innerShirtMat);
    shirt.castShadow = true;
    torso.add(shirt);

    const jacket = new THREE.Mesh(geos.jacketGeo, jacketMat);
    jacket.castShadow = true;
    torso.add(jacket);

    const collar = new THREE.Mesh(geos.collarGeo, jacketMat);
    collar.position.set(0, 0.565, 0.002);
    torso.add(collar);
  }

  if (styleHash >= 8 && outfitType !== 2) {
    const packMat = new THREE.MeshStandardMaterial({
      color: styleHash % 2 === 0 ? 0x1e293b : 0x3f3f46,
      roughness: 0.82,
      bumpMap: fabricBump,
      bumpScale: 0.006,
    });
    const backpack = new THREE.Mesh(geos.backpackGeo, packMat);
    backpack.position.set(0, 0.34, -0.14);
    backpack.castShadow = true;
    torso.add(backpack);
  }

  // Head (pivot at base of neck y = 0.61 in torso -> 1.49m world)
  const head = new THREE.Group();
  head.position.set(0, 0.61, 0);
  torso.add(head);

  const neckMesh = new THREE.Mesh(geos.neckGeo, skinMat);
  neckMesh.castShadow = true;
  head.add(neckMesh);

  const headMesh = new THREE.Mesh(geos.headGeo, faceMat);
  headMesh.castShadow = true;
  head.add(headMesh);

  head.add(new THREE.Mesh(geos.earLeftGeo, skinMat));
  head.add(new THREE.Mesh(geos.earRightGeo, skinMat));

  if (hasSunglasses) {
    const lensMat = new THREE.MeshPhysicalMaterial({
      color: 0x090b10,
      roughness: 0.1,
      metalness: 0.78,
      clearcoat: 0.9,
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.28,
      metalness: 0.85,
    });
    [-1, 1].forEach((side) => {
      const lens = new THREE.Mesh(geos.sunglassLensGeo, lensMat);
      lens.position.set(side * 0.029, 0.153, 0.095);
      lens.rotation.y = side * 0.14;
      head.add(lens);
    });
    const bridge = new THREE.Mesh(geos.sunglassBridgeGeo, frameMat);
    bridge.position.set(0, 0.154, 0.101);
    head.add(bridge);
  } else {
    const eyeTex = getNpcEyeTexture(irisHex);
    const eyeMat = new THREE.MeshPhysicalMaterial({
      map: eyeTex,
      roughness: 0.08,
      metalness: 0.0,
      clearcoat: 0.9,
    });
    [-1, 1].forEach((side) => {
      const ex = side * 0.0275;
      const ey = 0.152;
      const ez = 0.0815;

      const eyeball = new THREE.Mesh(geos.eyeBallGeo, eyeMat);
      eyeball.position.set(ex, ey, ez);
      head.add(eyeball);

      const eyelid = new THREE.Mesh(geos.eyeLidGeo, skinMat);
      eyelid.position.set(ex, ey + 0.0006, ez);
      head.add(eyelid);
    });
  }

  // Cranial Hair or Cap
  if (hairStyle === 3) {
    const baseHair = new THREE.Mesh(geos.hairCaps[1], hairMat);
    head.add(baseHair);

    const capMat = new THREE.MeshStandardMaterial({
      color: styleHash % 2 === 0 ? 0x111827 : jacketColor,
      roughness: 0.82,
    });
    const capCrown = new THREE.Mesh(geos.capCrownGeo, capMat);
    capCrown.position.set(0, 0.165, -0.008);
    head.add(capCrown);

    const capBrim = new THREE.Mesh(geos.capBrimGeo, capMat);
    capBrim.position.set(0, 0.184, 0.072);
    head.add(capBrim);
  } else {
    const hairMesh = new THREE.Mesh(geos.hairCaps[hairStyle], hairMat);
    hairMesh.castShadow = true;
    head.add(hairMesh);
  }

  // Arms (pivot inside anatomical shoulder socket ~0.44m outer span)
  const sleeveMat = outfitType === 3 ? innerShirtMat : jacketMat;
  const watchMat = new THREE.MeshStandardMaterial({
    color: 0xdbe2ea,
    roughness: 0.22,
    metalness: 0.88,
  });

  const makeArm = (offsetX: number, isLeft: boolean): THREE.Group => {
    const armPivot = new THREE.Group();
    armPivot.position.set(offsetX, 0.515, 0);

    const shoulderCap = new THREE.Mesh(geos.shoulderCapGeo, sleeveMat);
    shoulderCap.castShadow = true;
    armPivot.add(shoulderCap);

    if (outfitType === 1) {
      const shortSleeve = new THREE.Mesh(geos.shortSleeveGeo, jacketMat);
      shortSleeve.castShadow = true;
      armPivot.add(shortSleeve);

      const bareArm = new THREE.Mesh(geos.bareForeArmGeo, skinMat);
      bareArm.castShadow = true;
      armPivot.add(bareArm);

      if (isLeft) {
        const watch = new THREE.Mesh(geos.watchGeo, watchMat);
        watch.position.set(0, -0.43, 0.018);
        watch.rotation.x = 0.08;
        armPivot.add(watch);
      }
    } else {
      const sleeve = new THREE.Mesh(geos.armSleeveGeo, sleeveMat);
      sleeve.castShadow = true;
      armPivot.add(sleeve);
    }

    const hand = new THREE.Mesh(geos.handGeo, skinMat);
    hand.castShadow = true;
    armPivot.add(hand);

    return armPivot;
  };

  const leftArm = makeArm(-0.168, false);
  const rightArm = makeArm(0.168, true);
  torso.add(leftArm, rightArm);

  return { group, torso, head, leftArm, rightArm, leftLeg, rightLeg };
}

// -----------------------------------------------------------------------------
// Realistic Multi-Part GTA Automotive Models
// -----------------------------------------------------------------------------

interface VehicleSpec {
  w: number;
  l: number;
  h: number;
  wheelR: number;
  frontAxle: number;
  rearAxle: number;
  groundClearance: number;
  noseY: number;
  beltY: number;
  trunkY: number;
  cowlZ: number;
  windshieldTopZ: number;
  rearHeaderZ: number;
  rearDeckZ: number;
  roofY: number;
  roofHalfW: number;
  beltHalfW: number;
  spoiler: 'gt' | 'ducktail' | 'none';
  hoodScoop: boolean;
  roofRails: boolean;
  pushBar: boolean;
  fenderFlares: boolean;
}

const VEHICLE_SPECS: Record<VehicleKind, VehicleSpec> = {
  sports: {
    w: 2.04,
    l: 4.56,
    h: 1.24,
    wheelR: 0.36,
    frontAxle: 1.38,
    rearAxle: -1.42,
    groundClearance: 0.14,
    noseY: 0.56,
    beltY: 0.78,
    trunkY: 0.84,
    cowlZ: 0.68,
    windshieldTopZ: 0.08,
    rearHeaderZ: -0.78,
    rearDeckZ: -1.58,
    roofY: 1.21,
    roofHalfW: 0.72,
    beltHalfW: 0.92,
    spoiler: 'gt',
    hoodScoop: false,
    roofRails: false,
    pushBar: false,
    fenderFlares: true,
  },
  muscle: {
    w: 2.08,
    l: 4.72,
    h: 1.33,
    wheelR: 0.38,
    frontAxle: 1.42,
    rearAxle: -1.42,
    groundClearance: 0.16,
    noseY: 0.68,
    beltY: 0.86,
    trunkY: 0.89,
    cowlZ: 0.52,
    windshieldTopZ: -0.02,
    rearHeaderZ: -0.84,
    rearDeckZ: -1.62,
    roofY: 1.31,
    roofHalfW: 0.74,
    beltHalfW: 0.94,
    spoiler: 'ducktail',
    hoodScoop: true,
    roofRails: false,
    pushBar: false,
    fenderFlares: true,
  },
  taxi: {
    w: 1.98,
    l: 4.52,
    h: 1.44,
    wheelR: 0.35,
    frontAxle: 1.35,
    rearAxle: -1.36,
    groundClearance: 0.17,
    noseY: 0.66,
    beltY: 0.88,
    trunkY: 0.88,
    cowlZ: 0.72,
    windshieldTopZ: 0.18,
    rearHeaderZ: -0.92,
    rearDeckZ: -1.52,
    roofY: 1.41,
    roofHalfW: 0.74,
    beltHalfW: 0.9,
    spoiler: 'none',
    hoodScoop: false,
    roofRails: false,
    pushBar: false,
    fenderFlares: false,
  },
  police: {
    w: 2.04,
    l: 4.66,
    h: 1.45,
    wheelR: 0.36,
    frontAxle: 1.4,
    rearAxle: -1.4,
    groundClearance: 0.17,
    noseY: 0.68,
    beltY: 0.89,
    trunkY: 0.9,
    cowlZ: 0.74,
    windshieldTopZ: 0.18,
    rearHeaderZ: -0.95,
    rearDeckZ: -1.56,
    roofY: 1.42,
    roofHalfW: 0.76,
    beltHalfW: 0.92,
    spoiler: 'none',
    hoodScoop: false,
    roofRails: false,
    pushBar: true,
    fenderFlares: false,
  },
  suv: {
    w: 2.16,
    l: 4.8,
    h: 1.74,
    wheelR: 0.43,
    frontAxle: 1.44,
    rearAxle: -1.44,
    groundClearance: 0.25,
    noseY: 0.94,
    beltY: 1.12,
    trunkY: 1.12,
    cowlZ: 0.88,
    windshieldTopZ: 0.32,
    rearHeaderZ: -1.78,
    rearDeckZ: -2.18,
    roofY: 1.7,
    roofHalfW: 0.82,
    beltHalfW: 0.98,
    spoiler: 'none',
    hoodScoop: false,
    roofRails: true,
    pushBar: false,
    fenderFlares: true,
  },
};

function buildLowerBodyGeometry(spec: VehicleSpec): THREE.BufferGeometry {
  const halfL = spec.l * 0.5;
  const archR = spec.wheelR + 0.085;
  const archCenterY = spec.wheelR * 0.96;
  const gc = spec.groundClearance;

  const shape = new THREE.Shape();
  shape.moveTo(-halfL + 0.08, gc + 0.08);
  shape.lineTo(spec.rearAxle - archR, gc + 0.02);
  shape.absarc(spec.rearAxle, archCenterY, archR, Math.PI, 0, true);
  shape.lineTo(spec.frontAxle - archR, gc);
  shape.absarc(spec.frontAxle, archCenterY, archR, Math.PI, 0, true);
  shape.lineTo(halfL - 0.1, gc + 0.02);
  shape.quadraticCurveTo(halfL + 0.02, gc + 0.06, halfL, spec.noseY * 0.65);
  shape.quadraticCurveTo(halfL - 0.02, spec.noseY, halfL - 0.24, spec.noseY + 0.06);
  shape.lineTo(spec.cowlZ, spec.beltY);
  shape.lineTo(spec.rearDeckZ, spec.beltY + 0.02);
  shape.lineTo(-halfL + 0.1, spec.trunkY);
  shape.quadraticCurveTo(-halfL - 0.02, spec.trunkY - 0.06, -halfL, spec.trunkY * 0.55);
  shape.lineTo(-halfL + 0.08, gc + 0.08);

  const depth = spec.w - 0.14;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.055,
    bevelSegments: 3,
    curveSegments: 14,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

interface CabinStation {
  z: number;
  yBottom: number;
  yTop: number;
  hwBottom: number;
  hwTop: number;
}

function buildLoftedCabinGeometry(stations: CabinStation[]): THREE.BufferGeometry {
  // 4 corner ring per station: top-left (+X), top-right (-X), bot-right (-X), bot-left (+X)
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < stations.length; i++) {
    const s = stations[i];
    const v = i / (stations.length - 1);
    const pts: Array<[number, number, number, number]> = [
      [s.hwTop, s.yTop, s.z, 0.2],
      [-s.hwTop, s.yTop, s.z, 0.8],
      [-s.hwBottom, s.yBottom, s.z, 1.0],
      [s.hwBottom, s.yBottom, s.z, 0.0],
    ];
    for (const [x, y, z, u] of pts) {
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  for (let i = 0; i < stations.length - 1; i++) {
    const a = i * 4;
    const b = (i + 1) * 4;
    for (let k = 0; k < 4; k++) {
      const kNext = (k + 1) % 4;
      indices.push(a + k, b + k, a + kNext);
      indices.push(b + k, b + kNext, a + kNext);
    }
  }

  // Front cap (station 0) and rear cap (last station)
  indices.push(0, 1, 2, 0, 2, 3);
  const last = (stations.length - 1) * 4;
  indices.push(last + 0, last + 2, last + 1, last + 0, last + 3, last + 2);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildProfiledTireGeometry(wheelR: number, tireWidth: number): THREE.BufferGeometry {
  const hw = tireWidth * 0.5;
  const rimR = wheelR * 0.62;
  const shoulderR = wheelR * 0.94;

  const pts = [
    new THREE.Vector2(rimR, -hw * 0.85),
    new THREE.Vector2(shoulderR, -hw),
    new THREE.Vector2(wheelR, -hw * 0.72),
    new THREE.Vector2(wheelR, hw * 0.72),
    new THREE.Vector2(shoulderR, hw),
    new THREE.Vector2(rimR, hw * 0.85),
    new THREE.Vector2(rimR, -hw * 0.85),
  ];

  const geo = new THREE.LatheGeometry(pts, 24);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

interface VehicleSharedKindGeos {
  lowerBody: THREE.BufferGeometry;
  glassGreenhouse: THREE.BufferGeometry;
  roofCap: THREE.BufferGeometry;
  tireGeo: THREE.BufferGeometry;
  wheelWellGeo: THREE.BufferGeometry;
}

const vehicleGeoCache = new Map<VehicleKind, VehicleSharedKindGeos>();

function getVehicleSharedGeos(kind: VehicleKind): VehicleSharedKindGeos {
  const cached = vehicleGeoCache.get(kind);
  if (cached) return cached;

  const spec = VEHICLE_SPECS[kind];
  const lowerBody = buildLowerBodyGeometry(spec);

  const midRoofZ = (spec.windshieldTopZ + spec.rearHeaderZ) * 0.5;
  const glassGreenhouse = buildLoftedCabinGeometry([
    {
      z: spec.cowlZ,
      yBottom: spec.beltY - 0.04,
      yTop: spec.beltY + 0.02,
      hwBottom: spec.beltHalfW,
      hwTop: spec.beltHalfW * 0.96,
    },
    {
      z: spec.windshieldTopZ,
      yBottom: spec.beltY - 0.04,
      yTop: spec.roofY - 0.015,
      hwBottom: spec.beltHalfW,
      hwTop: spec.roofHalfW,
    },
    {
      z: midRoofZ,
      yBottom: spec.beltY - 0.04,
      yTop: spec.roofY + 0.02,
      hwBottom: spec.beltHalfW,
      hwTop: spec.roofHalfW,
    },
    {
      z: spec.rearHeaderZ,
      yBottom: spec.beltY - 0.04,
      yTop: spec.roofY - 0.015,
      hwBottom: spec.beltHalfW,
      hwTop: spec.roofHalfW * 0.96,
    },
    {
      z: spec.rearDeckZ,
      yBottom: spec.beltY - 0.02,
      yTop: spec.beltY + 0.03,
      hwBottom: spec.beltHalfW * 0.96,
      hwTop: spec.beltHalfW * 0.92,
    },
  ]);

  const roofCap = buildLoftedCabinGeometry([
    {
      z: spec.windshieldTopZ + 0.04,
      yBottom: spec.roofY - 0.035,
      yTop: spec.roofY + 0.015,
      hwBottom: spec.roofHalfW + 0.025,
      hwTop: spec.roofHalfW - 0.02,
    },
    {
      z: midRoofZ,
      yBottom: spec.roofY - 0.02,
      yTop: spec.roofY + 0.045,
      hwBottom: spec.roofHalfW + 0.025,
      hwTop: spec.roofHalfW - 0.02,
    },
    {
      z: spec.rearHeaderZ - 0.04,
      yBottom: spec.roofY - 0.035,
      yTop: spec.roofY + 0.012,
      hwBottom: spec.roofHalfW * 0.96 + 0.025,
      hwTop: spec.roofHalfW * 0.96 - 0.02,
    },
  ]);

  const tireWidth = kind === 'sports' || kind === 'suv' ? 0.3 : 0.27;
  const tireGeo = buildProfiledTireGeometry(spec.wheelR, tireWidth);

  const wheelWellGeo = new THREE.CylinderGeometry(
    spec.wheelR + 0.08,
    spec.wheelR + 0.08,
    0.38,
    14,
    1,
    true,
    0,
    Math.PI
  );
  wheelWellGeo.rotateZ(Math.PI / 2);

  const bundle = { lowerBody, glassGreenhouse, roofCap, tireGeo, wheelWellGeo };
  vehicleGeoCache.set(kind, bundle);
  return bundle;
}

function buildAlloyWheel(
  tireGeo: THREE.BufferGeometry,
  wheelR: number,
  tireMat: THREE.Material,
  alloyMat: THREE.Material,
  darkMetalMat: THREE.Material,
  caliperMat: THREE.Material,
  sideSign: -1 | 1,
  isSoftwareGl: boolean
): { tireMesh: THREE.Mesh; caliperMesh: THREE.Mesh } {
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;

  const rimR = wheelR * 0.62;
  const faceX = sideSign * 0.115;

  // Inner dark barrel
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(rimR, rimR, 0.24, 16, 1, true),
    darkMetalMat
  );
  barrel.rotation.z = Math.PI / 2;
  tireMesh.add(barrel);

  // Outer machined rim lip ring
  const lipRing = new THREE.Mesh(new THREE.TorusGeometry(rimR * 0.96, 0.022, 8, 20), alloyMat);
  lipRing.rotation.y = Math.PI / 2;
  lipRing.position.x = faceX;
  tireMesh.add(lipRing);

  // Center hub & lug nut cap
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.26, rimR * 0.28, 0.06, 12), alloyMat);
  hub.rotation.z = Math.PI / 2;
  hub.position.x = faceX * 0.92;
  tireMesh.add(hub);

  // 5-Spoke Alloy Star
  const spokeCount = isSoftwareGl ? 5 : 5;
  const spokeGeo = new THREE.CylinderGeometry(0.022, 0.032, rimR * 0.88, 6);
  for (let i = 0; i < spokeCount; i++) {
    const angle = (i / spokeCount) * Math.PI * 2;
    const spoke = new THREE.Mesh(spokeGeo, alloyMat);
    spoke.position.set(
      faceX * 0.95,
      Math.cos(angle) * rimR * 0.48,
      Math.sin(angle) * rimR * 0.48
    );
    spoke.rotation.x = angle;
    tireMesh.add(spoke);
  }

  // Ventilated brake disc rotor
  const rotor = new THREE.Mesh(
    new THREE.CylinderGeometry(rimR * 0.72, rimR * 0.72, 0.025, 16),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.85 })
  );
  rotor.rotation.z = Math.PI / 2;
  rotor.position.x = sideSign * 0.04;
  tireMesh.add(rotor);

  // Stationary brake caliper mounted to knuckle pivot
  const caliperMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.062, 0.062, 0.075, 8),
    caliperMat
  );
  caliperMesh.rotation.z = Math.PI / 2;
  caliperMesh.position.set(sideSign * 0.055, rimR * 0.36, -rimR * 0.32);

  return { tireMesh, caliperMesh };
}

export function createVehicleModel(
  kind: VehicleKind,
  bodyColor: number,
  shadowTex: THREE.Texture,
  isSoftwareGl: boolean
): VehicleRig {
  const spec = VEHICLE_SPECS[kind];
  const geos = getVehicleSharedGeos(kind);
  const group = new THREE.Group();

  // Ground contact shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(spec.w * 1.4, spec.l * 1.24),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.64,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  group.add(shadow);

  // Materials
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: bodyColor,
    roughness: 0.22,
    metalness: 0.56,
    clearcoat: isSoftwareGl ? 0.35 : 1.0,
    clearcoatRoughness: 0.1,
  });

  const whitePoliceMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.2,
    metalness: 0.28,
    clearcoat: isSoftwareGl ? 0.3 : 0.9,
    clearcoatRoughness: 0.12,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x13161f,
    roughness: 0.68,
    metalness: 0.2,
  });

  const matteWellMat = new THREE.MeshStandardMaterial({
    color: 0x090b0f,
    roughness: 0.95,
    side: THREE.DoubleSide,
  });

  const alloyMat = new THREE.MeshStandardMaterial({
    color: kind === 'muscle' || kind === 'sports' ? 0xdbe2ea : 0xcbd5e1,
    roughness: 0.2,
    metalness: 0.9,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.14,
    metalness: 0.95,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f1f33,
    roughness: 0.06,
    metalness: 0.18,
    clearcoat: isSoftwareGl ? 0.35 : 0.95,
    clearcoatRoughness: 0.05,
    transparent: true,
    opacity: 0.54,
    depthWrite: false,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    map: getTireTreadTexture(),
    color: 0x181b22,
    roughness: 0.86,
    metalness: 0.06,
  });

  const caliperMat = new THREE.MeshStandardMaterial({
    color: kind === 'sports' ? 0xef4444 : kind === 'muscle' ? 0xf59e0b : 0x64748b,
    roughness: 0.35,
    metalness: 0.6,
  });

  // 1. Sculpted Lower Body Shell (with wheel arch cutouts & bevels)
  const lowerBody = new THREE.Mesh(geos.lowerBody, paintMat);
  lowerBody.castShadow = true;
  lowerBody.receiveShadow = true;
  group.add(lowerBody);

  // Inner dark chassis spine so wheel wells look hollowed & realistic without daylight gaps
  const innerSpine = new THREE.Mesh(
    new THREE.BoxGeometry(spec.w * 0.62, spec.beltY - spec.groundClearance - 0.14, spec.l * 0.86),
    matteWellMat
  );
  innerSpine.position.set(0, (spec.beltY + spec.groundClearance) * 0.5 - 0.04, 0);
  group.add(innerSpine);

  // Wheel arch liner tubs + subtle fender flare lips
  const flareGeo = new THREE.TorusGeometry(spec.wheelR + 0.085, 0.036, 8, 16, Math.PI);
  flareGeo.rotateY(Math.PI / 2);
  [spec.frontAxle, spec.rearAxle].forEach((az) => {
    [-1, 1].forEach((side) => {
      const liner = new THREE.Mesh(geos.wheelWellGeo, matteWellMat);
      liner.position.set(side * (spec.w * 0.41), spec.wheelR * 0.96, az);
      group.add(liner);

      if (spec.fenderFlares) {
        const flare = new THREE.Mesh(flareGeo, kind === 'suv' ? trimMat : paintMat);
        flare.position.set(side * (spec.w * 0.5 - 0.02), spec.wheelR * 0.96, az);
        group.add(flare);
      }
    });
  });

  // 2. Visible Vehicle Interior Cabin (Seats, Headrests, Dashboard, Cluster, Steering Wheel)
  const interiorMat = new THREE.MeshStandardMaterial({
    color: kind === 'sports' ? 0x1e2029 : 0x262932,
    roughness: 0.78,
    metalness: 0.08,
  });
  const seatLeatherMat = new THREE.MeshStandardMaterial({
    color: kind === 'sports' ? 0x3b1820 : kind === 'suv' ? 0x4a3728 : 0x1e222b,
    roughness: 0.62,
    metalness: 0.06,
  });

  const cabinFloorY = spec.beltY - 0.24;
  const seatCenterZ = (spec.windshieldTopZ + spec.rearHeaderZ) * 0.5 + 0.14;

  // Center console & dashboard cowl
  const consoleMesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 1.05), interiorMat);
  consoleMesh.position.set(0, cabinFloorY + 0.11, seatCenterZ + 0.16);
  group.add(consoleMesh);

  const dashMesh = new THREE.Mesh(
    new THREE.BoxGeometry(spec.beltHalfW * 1.65, 0.22, 0.36),
    interiorMat
  );
  dashMesh.position.set(0, spec.beltY - 0.03, spec.cowlZ - 0.24);
  group.add(dashMesh);

  const clusterScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.46, 0.1),
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.75,
      roughness: 0.2,
    })
  );
  clusterScreen.rotation.y = Math.PI;
  clusterScreen.position.set(0.32, spec.beltY + 0.02, spec.cowlZ - 0.425);
  group.add(clusterScreen);

  // Front bucket seats + headrests
  [-0.36, 0.36].forEach((sx) => {
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.1, 0.48), seatLeatherMat);
    cushion.position.set(sx, cabinFloorY + 0.14, seatCenterZ);
    group.add(cushion);

    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 0.11), seatLeatherMat);
    backrest.position.set(sx, cabinFloorY + 0.36, seatCenterZ - 0.2);
    backrest.rotation.x = -0.2;
    group.add(backrest);

    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.15, 0.09), seatLeatherMat);
    headrest.position.set(sx, cabinFloorY + 0.62, seatCenterZ - 0.26);
    headrest.rotation.x = -0.15;
    group.add(headrest);
  });

  // Rear bench seat for sedans & SUV
  if (kind === 'taxi' || kind === 'police' || kind === 'suv') {
    const rearBack = new THREE.Mesh(
      new THREE.BoxGeometry(spec.beltHalfW * 1.5, 0.38, 0.12),
      seatLeatherMat
    );
    rearBack.position.set(0, cabinFloorY + 0.33, spec.rearHeaderZ + 0.18);
    rearBack.rotation.x = -0.22;
    group.add(rearBack);
  }

  // Driver steering wheel (left-hand drive +X side)
  const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.02, 7, 16), trimMat);
  wheelRim.position.set(0.36, spec.beltY + 0.06, spec.cowlZ - 0.45);
  wheelRim.rotation.x = 0.38;
  group.add(wheelRim);

  const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 8), alloyMat);
  wheelHub.rotation.x = Math.PI / 2 + 0.38;
  wheelHub.position.copy(wheelRim.position);
  group.add(wheelHub);

  // Interior rearview mirror
  const interiorMirror = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.055, 0.035), trimMat);
  interiorMirror.position.set(0, spec.roofY - 0.09, spec.windshieldTopZ + 0.05);
  group.add(interiorMirror);

  // 2b. Tapered Automotive Cabin Greenhouse + Painted Roof & Pillars
  const greenhouse = new THREE.Mesh(geos.glassGreenhouse, glassMat);
  greenhouse.renderOrder = 2;
  group.add(greenhouse);

  const roofMesh = new THREE.Mesh(geos.roofCap, kind === 'police' ? whitePoliceMat : paintMat);
  roofMesh.castShadow = true;
  group.add(roofMesh);

  // Painted A-pillars, B-pillars, C-pillars framing the side windows cleanly
  const pillarLenA = Math.hypot(spec.cowlZ - spec.windshieldTopZ, spec.roofY - spec.beltY);
  const pillarAngleA = Math.atan2(spec.cowlZ - spec.windshieldTopZ, spec.roofY - spec.beltY);
  const pillarGeoA = new THREE.CylinderGeometry(0.032, 0.038, pillarLenA, 6);
  const pillarGeoB = new THREE.CylinderGeometry(0.035, 0.042, spec.roofY - spec.beltY + 0.04, 6);

  [-1, 1].forEach((side) => {
    const midX = side * ((spec.beltHalfW + spec.roofHalfW) * 0.5 + 0.012);
    const aPillar = new THREE.Mesh(pillarGeoA, kind === 'police' ? trimMat : paintMat);
    aPillar.position.set(
      midX,
      (spec.beltY + spec.roofY) * 0.5,
      (spec.cowlZ + spec.windshieldTopZ) * 0.5
    );
    aPillar.rotation.x = -pillarAngleA;
    aPillar.rotation.z = side * 0.22;
    group.add(aPillar);

    if (kind === 'taxi' || kind === 'police' || kind === 'suv') {
      const bPillar = new THREE.Mesh(pillarGeoB, trimMat);
      bPillar.position.set(midX, (spec.beltY + spec.roofY) * 0.5, (spec.windshieldTopZ + spec.rearHeaderZ) * 0.45);
      bPillar.rotation.z = side * 0.2;
      group.add(bPillar);
    }

    // Side wing mirrors
    const mirrorHousing = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), kind === 'police' ? trimMat : paintMat);
    mirrorHousing.scale.set(1.35, 0.78, 0.95);
    mirrorHousing.position.set(side * (spec.w * 0.54), spec.beltY + 0.06, spec.cowlZ - 0.14);
    group.add(mirrorHousing);

    // Door handles
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.16, 6), chromeMat);
    handle.rotation.x = Math.PI / 2;
    handle.position.set(side * (spec.w * 0.505), spec.beltY - 0.12, 0.02);
    group.add(handle);
  });

  // 3. Front Grille, Chin Splitter, Rear Diffuser, & License Plates
  const grilleMat = new THREE.MeshStandardMaterial({
    map: getGrilleTexture(),
    color: 0xffffff,
    roughness: 0.45,
    metalness: 0.55,
  });

  const halfL = spec.l * 0.5;
  const frontFaceZ = halfL + 0.058;
  const rearFaceZ = -halfL - 0.058;
  const bodySideX = spec.w * 0.5 - 0.013;

  const grilleW = spec.w * 0.54;
  const grilleH = kind === 'suv' ? 0.26 : 0.19;
  const grilleFrame = new THREE.Mesh(
    new THREE.BoxGeometry(grilleW + 0.05, grilleH + 0.04, 0.04),
    kind === 'sports' ? trimMat : chromeMat
  );
  grilleFrame.position.set(0, spec.groundClearance + 0.24, frontFaceZ - 0.005);
  group.add(grilleFrame);

  const grilleMesh = new THREE.Mesh(new THREE.PlaneGeometry(grilleW, grilleH), grilleMat);
  grilleMesh.position.set(0, spec.groundClearance + 0.24, frontFaceZ + 0.018);
  group.add(grilleMesh);

  // Lower front splitter / chin lip
  const splitter = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.12, spec.w * 0.94, 8),
    trimMat
  );
  splitter.rotation.z = Math.PI / 2;
  splitter.scale.set(0.32, 1, 1.3);
  splitter.position.set(0, spec.groundClearance + 0.02, frontFaceZ - 0.08);
  group.add(splitter);

  // Rear lower diffuser
  const diffuser = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.12, spec.w * 0.88, 8),
    trimMat
  );
  diffuser.rotation.z = Math.PI / 2;
  diffuser.scale.set(0.6, 1, 0.85);
  diffuser.position.set(0, spec.groundClearance + 0.08, rearFaceZ + 0.05);
  group.add(diffuser);

  // License plates (front & rear)
  const plateMat = new THREE.MeshStandardMaterial({
    map: getLicensePlateTexture(),
    roughness: 0.4,
    metalness: 0.15,
  });
  const plateGeo = new THREE.PlaneGeometry(0.42, 0.14);
  const rearPlate = new THREE.Mesh(plateGeo, plateMat);
  rearPlate.rotation.y = Math.PI;
  rearPlate.position.set(0, spec.groundClearance + 0.31, rearFaceZ - 0.006);
  group.add(rearPlate);

  const frontPlate = new THREE.Mesh(plateGeo, plateMat);
  frontPlate.position.set(0, spec.groundClearance + 0.1, frontFaceZ + 0.016);
  group.add(frontPlate);

  // 4. Kind-Specific Authentic Details
  // Muscle hood intake scoop
  if (spec.hoodScoop) {
    const scoop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.28, 0.88, 6),
      trimMat
    );
    scoop.rotation.x = Math.PI / 2 + 0.11;
    scoop.scale.set(1.1, 1, 0.35);
    scoop.position.set(0, spec.beltY - 0.02, spec.cowlZ + 0.58);
    group.add(scoop);

    const intake = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.065), grilleMat);
    intake.position.set(0, spec.beltY + 0.02, spec.cowlZ + 1.02);
    group.add(intake);
  }

  // SUV anodized roof rails
  if (spec.roofRails) {
    [-1, 1].forEach((side) => {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1.9, 8), alloyMat);
      rail.rotation.x = Math.PI / 2;
      rail.position.set(side * (spec.roofHalfW * 0.82), spec.roofY + 0.06, -0.72);
      group.add(rail);
    });
  }

  // Taxi livery (checkered side strips + illuminated TAXI dome)
  if (kind === 'taxi') {
    const checkerMat = new THREE.MeshStandardMaterial({
      map: getTaxiCheckerTexture(),
      roughness: 0.35,
    });
    [-1, 1].forEach((side) => {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.14), checkerMat);
      strip.rotation.y = side * (Math.PI / 2);
      strip.position.set(side * (bodySideX + 0.004), spec.beltY - 0.18, -0.1);
      group.add(strip);
    });

    const signMat = new THREE.MeshStandardMaterial({
      map: getTaxiRoofTexture(),
      emissive: 0xfacc15,
      emissiveMap: getTaxiRoofTexture(),
      emissiveIntensity: 0.75,
      roughness: 0.25,
    });
    const taxiDome = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.62, 6), signMat);
    taxiDome.rotation.z = Math.PI / 2;
    taxiDome.position.set(0, spec.roofY + 0.09, -0.18);
    group.add(taxiDome);
  }

  // Police interceptor livery (flush white doors, door shield, front push-bar, dual LED lightbar)
  let sirenRed: THREE.Mesh | undefined;
  let sirenBlue: THREE.Mesh | undefined;
  if (kind === 'police') {
    const doorBadgeMat = new THREE.MeshStandardMaterial({
      map: getPoliceDoorTexture(),
      roughness: 0.28,
    });
    [-1, 1].forEach((side) => {
      const whiteDoor = new THREE.Mesh(
        new THREE.PlaneGeometry(1.78, spec.beltY - spec.groundClearance - 0.15),
        whitePoliceMat
      );
      whiteDoor.rotation.y = side * (Math.PI / 2);
      whiteDoor.position.set(side * (bodySideX + 0.003), (spec.beltY + spec.groundClearance) * 0.5 + 0.02, -0.2);
      group.add(whiteDoor);

      const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.44), doorBadgeMat);
      decal.rotation.y = side * (Math.PI / 2);
      decal.position.set(side * (bodySideX + 0.006), spec.beltY - 0.28, -0.15);
      group.add(decal);
    });

    if (spec.pushBar) {
      [-0.36, 0.36].forEach((px) => {
        const upright = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.44, 8), trimMat);
        upright.position.set(px, spec.groundClearance + 0.24, frontFaceZ + 0.07);
        upright.rotation.x = -0.12;
        group.add(upright);
      });
      [0.18, 0.38].forEach((py) => {
        const crossBar = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.8, 8), trimMat);
        crossBar.rotation.z = Math.PI / 2;
        crossBar.position.set(0, spec.groundClearance + py, frontFaceZ + 0.09);
        group.add(crossBar);
      });
    }

    const barMount = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 1.18, 8), trimMat);
    barMount.rotation.z = Math.PI / 2;
    barMount.scale.set(0.45, 1, 1.4);
    barMount.position.set(0, spec.roofY + 0.06, -0.25);
    group.add(barMount);

    sirenRed = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.068, 0.48, 8),
      new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xef4444,
        emissiveIntensity: 1.6,
        roughness: 0.18,
      })
    );
    sirenRed.rotation.z = Math.PI / 2;
    sirenRed.position.set(-0.34, spec.roofY + 0.1, -0.25);
    group.add(sirenRed);

    sirenBlue = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.068, 0.48, 8),
      new THREE.MeshStandardMaterial({
        color: 0x3b82f6,
        emissive: 0x3b82f6,
        emissiveIntensity: 1.6,
        roughness: 0.18,
      })
    );
    sirenBlue.rotation.z = Math.PI / 2;
    sirenBlue.position.set(0.34, spec.roofY + 0.1, -0.25);
    group.add(sirenBlue);
  }

  // Spoilers (GT twin-strut wing for sports, integrated ducktail for muscle)
  if (spec.spoiler === 'gt') {
    const wingShape = new THREE.Shape();
    wingShape.moveTo(-0.16, 0.01);
    wingShape.quadraticCurveTo(0, 0.04, 0.16, -0.005);
    wingShape.lineTo(0.16, -0.025);
    wingShape.lineTo(-0.16, -0.015);
    wingShape.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: spec.w * 0.92,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 2,
    });
    wingGeo.translate(0, 0, -spec.w * 0.46);
    wingGeo.rotateY(-Math.PI / 2);

    const wing = new THREE.Mesh(wingGeo, trimMat);
    wing.position.set(0, spec.trunkY + 0.24, -halfL + 0.2);
    group.add(wing);

    [-1, 1].forEach((side) => {
      const endPlate = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.15, 0.34), paintMat);
      endPlate.position.set(side * (spec.w * 0.465), spec.trunkY + 0.23, -halfL + 0.2);
      group.add(endPlate);

      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.12), trimMat);
      strut.position.set(side * (spec.w * 0.26), spec.trunkY + 0.12, -halfL + 0.23);
      strut.rotation.x = -0.22;
      group.add(strut);
    });
  } else if (spec.spoiler === 'ducktail') {
    const duck = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, spec.w * 0.88, 6), paintMat);
    duck.rotation.z = Math.PI / 2;
    duck.position.set(0, spec.trunkY + 0.04, -halfL + 0.12);
    group.add(duck);
  }

  // 5. Recessed Multi-Element Headlights & Taillights
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfef3c7,
    emissiveIntensity: 1.5,
    roughness: 0.15,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0xef4444,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });

  const headlights: THREE.Mesh[] = [];
  const taillights: THREE.Mesh[] = [];
  [-1, 1].forEach((side) => {
    const bezelF = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.04), trimMat);
    bezelF.position.set(side * (spec.w * 0.34), spec.noseY * 0.78, frontFaceZ - 0.004);
    bezelF.rotation.y = side * 0.12;
    group.add(bezelF);

    const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.05, 12), headMat);
    hl.rotation.x = Math.PI / 2;
    hl.scale.set(2.3, 1, 0.9);
    hl.position.set(side * (spec.w * 0.34), spec.noseY * 0.78, frontFaceZ + 0.01);
    hl.rotation.y = side * 0.12;
    group.add(hl);
    headlights.push(hl);

    // Rear LED taillight pod (distinct cloned material for braking intensity updates)
    const bezelR = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.13, 0.04), trimMat);
    bezelR.position.set(side * (spec.w * 0.33), spec.trunkY - 0.15, rearFaceZ + 0.004);
    group.add(bezelR);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.09, 0.045), tailMat.clone());
    tl.position.set(side * (spec.w * 0.33), spec.trunkY - 0.15, rearFaceZ - 0.01);
    group.add(tl);
    taillights.push(tl);
  });

  // 6. Dual/Quad Chrome Exhausts & Nitro Flames
  const nitroFlames: THREE.Mesh[] = [];
  const flameGeo = new THREE.ConeGeometry(0.1, 0.65, 8);
  flameGeo.rotateX(-Math.PI / 2);
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.9,
  });

  const exhaustOffsets = kind === 'sports' ? [-0.55, -0.4, 0.4, 0.55] : [-0.46, 0.46];
  exhaustOffsets.forEach((ox) => {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.18, 10), chromeMat);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(ox, spec.groundClearance + 0.08, rearFaceZ - 0.03);
    group.add(pipe);
  });

  [-0.48, 0.48].forEach((ox) => {
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(ox, spec.groundClearance + 0.08, rearFaceZ - 0.42);
    flame.visible = false;
    group.add(flame);
    nitroFlames.push(flame);
  });

  // 7. Four Sculpted 5-Spoke Alloy Wheels + Tires + Brake Calipers
  const wheels: THREE.Mesh[] = [];
  const frontWheelPivots: THREE.Group[] = [];

  const wheelPositions: Array<[-1 | 1, number, boolean]> = [
    [-1, spec.frontAxle, true],
    [1, spec.frontAxle, true],
    [-1, spec.rearAxle, false],
    [1, spec.rearAxle, false],
  ];

  wheelPositions.forEach(([sideSign, wz, isFront]) => {
    const pivot = new THREE.Group();
    pivot.position.set(sideSign * (spec.w * 0.47), spec.wheelR, wz);

    const { tireMesh, caliperMesh } = buildAlloyWheel(
      geos.tireGeo,
      spec.wheelR,
      tireMat,
      alloyMat,
      trimMat,
      caliperMat,
      sideSign,
      isSoftwareGl
    );

    pivot.add(tireMesh, caliperMesh);
    group.add(pivot);
    wheels.push(tireMesh);
    if (isFront) frontWheelPivots.push(pivot);
  });

  return {
    group,
    wheels,
    frontWheelPivots,
    headlights,
    taillights,
    sirenRed,
    sirenBlue,
    nitroFlames,
    driverSeatPos: new THREE.Vector3(0.36, cabinFloorY + 0.19, seatCenterZ),
    cabinHeadroom: spec.roofY - (cabinFloorY + 0.19),
    width: spec.w,
    length: spec.l,
    height: spec.h,
  };
}

export function createCollectibleModel(type: 'cash' | 'health'): THREE.Group {
  const group = new THREE.Group();

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.72, 24),
    new THREE.MeshBasicMaterial({
      color: type === 'cash' ? 0x10b981 : 0xf43f5e,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.55,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  group.add(ring);

  if (type === 'cash') {
    const caseMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 0.48, 0.24),
      new THREE.MeshStandardMaterial({
        color: 0x059669,
        emissive: 0x065f46,
        emissiveIntensity: 0.65,
        roughness: 0.35,
        metalness: 0.35,
      })
    );
    caseMesh.position.y = 0.9;
    const strap = new THREE.Mesh(
      new THREE.BoxGeometry(0.72, 0.1, 0.26),
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.25, metalness: 0.85 })
    );
    strap.position.y = 0.9;
    group.add(caseMesh, strap);
  } else {
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.62, 0.32),
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: 0x991b1b,
        emissiveIntensity: 0.35,
        roughness: 0.3,
      })
    );
    box.position.y = 0.9;
    const crossH = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.12, 0.35),
      new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 0.6 })
    );
    crossH.position.y = 0.9;
    const crossV = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.38, 0.35),
      new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 0.6 })
    );
    crossV.position.y = 0.9;
    group.add(box, crossH, crossV);
  }

  return group;
}
