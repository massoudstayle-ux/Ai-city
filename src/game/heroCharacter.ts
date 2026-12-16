import * as THREE from 'three';
import {
  ExternalAnimKey,
  LoadedExternalHero,
  loadExternalHumanHero,
} from './externalHeroLoader';
import {
  createCottonTeePbrTextures,
  createHairPbrTextures,
  createLeatherPbrTextures,
  createMotoDenimPbrTextures,
  createRealisticEyeTexture,
  createRealisticFaceTextures,
} from './heroTextures';

export type HeroAnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'crouch'
  | 'crouchWalk'
  | 'sit'
  | 'combat';

interface LoftRing {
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
  weights: Array<[number, number]>;
}

const BONE_INDEX = {
  Hips: 0,
  Spine: 1,
  Chest: 2,
  Neck: 3,
  Head: 4,
  LeftArm: 5,
  LeftForeArm: 6,
  LeftHand: 7,
  RightArm: 8,
  RightForeArm: 9,
  RightHand: 10,
  LeftUpLeg: 11,
  LeftLeg: 12,
  LeftFoot: 13,
  RightUpLeg: 14,
  RightLeg: 15,
  RightFoot: 16,
} as const;

function attachRigidSkin(
  geo: THREE.BufferGeometry,
  boneA: number,
  weightA = 1,
  boneB = 0
): THREE.BufferGeometry {
  const count = geo.attributes.position.count;
  const si = new Uint16Array(count * 4);
  const sw = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    si[i * 4] = boneA;
    sw[i * 4] = weightA;
    if (weightA < 1) {
      si[i * 4 + 1] = boneB;
      sw[i * 4 + 1] = 1 - weightA;
    }
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  if (geo.index && geo.attributes.uv && geo.attributes.normal) {
    geo.computeTangents();
  }
  return geo;
}

/**
 * Builds a smooth-shaded organic lofted SkinnedMesh geometry from cross-section rings.
 * Supports partial angular wraps (thetaStart, thetaLength) for tailored open garments.
 */
function buildSkinnedLoftGeometry(
  rings: LoftRing[],
  radialSegments = 28,
  capBottom = true,
  capTop = true,
  thetaStart = 0,
  thetaLength = Math.PI * 2
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  const indices: number[] = [];

  const ringCount = rings.length;
  const cols = radialSegments + 1;

  for (let r = 0; r < ringCount; r++) {
    const ring = rings[r];
    const v = r / Math.max(1, ringCount - 1);

    const wPairs = ring.weights.slice(0, 4);
    let wSum = wPairs.reduce((acc, p) => acc + p[1], 0);
    if (wSum <= 0) wSum = 1;

    const si = [0, 0, 0, 0];
    const sw = [0, 0, 0, 0];
    for (let k = 0; k < wPairs.length; k++) {
      si[k] = wPairs[k][0];
      sw[k] = wPairs[k][1] / wSum;
    }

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
      skinIndices.push(si[0], si[1], si[2], si[3]);
      skinWeights.push(sw[0], sw[1], sw[2], sw[3]);
    }
  }

  for (let r = 0; r < ringCount - 1; r++) {
    for (let c = 0; c < radialSegments; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      indices.push(a, b, d);
      indices.push(b, e, d);
    }
  }

  if (capBottom && ringCount > 0 && thetaLength >= Math.PI * 1.99) {
    const r0 = rings[0];
    const centerIdx = positions.length / 3;
    positions.push(r0.center[0], r0.center[1], r0.center[2]);
    uvs.push(0.5, 0);
    const si = [0, 0, 0, 0];
    const sw = [0, 0, 0, 0];
    const wSum = r0.weights.slice(0, 4).reduce((a, p) => a + p[1], 0) || 1;
    r0.weights.slice(0, 4).forEach((p, k) => {
      si[k] = p[0];
      sw[k] = p[1] / wSum;
    });
    skinIndices.push(si[0], si[1], si[2], si[3]);
    skinWeights.push(sw[0], sw[1], sw[2], sw[3]);

    for (let c = 0; c < radialSegments; c++) {
      indices.push(centerIdx, c + 1, c);
    }
  }

  if (capTop && ringCount > 0 && thetaLength >= Math.PI * 1.99) {
    const rLast = rings[ringCount - 1];
    const baseRow = (ringCount - 1) * cols;
    const centerIdx = positions.length / 3;
    positions.push(rLast.center[0], rLast.center[1], rLast.center[2]);
    uvs.push(0.5, 1);
    const si = [0, 0, 0, 0];
    const sw = [0, 0, 0, 0];
    const wSum = rLast.weights.slice(0, 4).reduce((a, p) => a + p[1], 0) || 1;
    rLast.weights.slice(0, 4).forEach((p, k) => {
      si[k] = p[0];
      sw[k] = p[1] / wSum;
    });
    skinIndices.push(si[0], si[1], si[2], si[3]);
    skinWeights.push(sw[0], sw[1], sw[2], sw[3]);

    for (let c = 0; c < radialSegments; c++) {
      indices.push(centerIdx, baseRow + c, baseRow + c + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeTangents();
  return geo;
}

/**
 * Builds an anatomically sculpted male human head with deep eye sockets,
 * supraorbital brow ridge, prominent 3D nose + nostrils, cheekbones, hollow cheeks,
 * cupid's bow lips, square jawline, and frontal-weighted UV mapping.
 */
function buildSculptedHeadGeometry(): THREE.BufferGeometry {
  const latSegs = 46;
  const lonSegs = 54;
  const baseRadius = 0.105;
  const geo = new THREE.SphereGeometry(baseRadius, lonSegs, latSegs);
  // Rotate so UV seam sits cleanly at back (-Z) and u=0.5 faces +Z straight forward
  geo.rotateY(-Math.PI / 2);

  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const vCount = pos.count;
  const skinIndices = new Uint16Array(vCount * 4);
  const skinWeights = new Float32Array(vCount * 4);

  const headCenterY = 1.726;
  const headCenterZ = 0.008;

  for (let i = 0; i < vCount; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const nx = x / baseRadius;
    const ny = y / baseRadius;
    const nz = z / baseRadius;

    // 1. Lean realistic adult male cranium proportions
    x *= 0.81;
    y *= 1.13;
    z *= 1.0;

    if (ny > 0.06 && ny < 0.56 && Math.abs(nx) > 0.6 && nz > -0.1) {
      x *= 0.93;
    }

    if (nz < -0.25 && ny < -0.35) {
      z += 0.014 * (-ny - 0.35);
    }

    // 2. Clean Jawline, Gonion Angle, and Defined Chin
    if (ny < 0.06) {
      const jawT = Math.min(1, (0.06 - ny) / 1.06);
      x *= 1 - jawT * 0.33;
      if (Math.abs(nx) > 0.45 && ny > -0.58 && ny < -0.12 && nz > -0.22 && nz < 0.46) {
        x += Math.sign(nx) * 0.006;
      }
      if (nz > 0.25 && ny < -0.45) {
        const chinCenter = Math.exp(-nx * nx * 6.5);
        z += chinCenter * 0.0145 * Math.sin(Math.min(1, (-ny - 0.45) / 0.55) * Math.PI);
      }
    }

    // 3. Front Facial Landmarks
    if (nz > 0.05) {
      if (ny < 0.35 && ny > -0.65 && Math.abs(nx) < 0.65) {
        z -= 0.005 * (1 - Math.abs(nx) / 0.65);
      }

      // Supraorbital Brow Ridge & Glabella
      const browY = Math.exp(-Math.pow(ny - 0.22, 2) * 46);
      const browSpan = Math.max(0, 1 - Math.pow(nx / 0.62, 2));
      z += browY * browSpan * 0.0105;

      // Recessed Orbital Eye Sockets
      const sockL = Math.exp(-Math.pow(nx - 0.325, 2) * 26 - Math.pow(ny - 0.06, 2) * 42);
      const sockR = Math.exp(-Math.pow(nx + 0.325, 2) * 26 - Math.pow(ny - 0.06, 2) * 42);
      z -= Math.max(sockL, sockR) * 0.0175;

      // Zygomatic Cheekbones
      const cheekL = Math.exp(-Math.pow(nx - 0.47, 2) * 19 - Math.pow(ny + 0.13, 2) * 25);
      const cheekR = Math.exp(-Math.pow(nx + 0.47, 2) * 19 - Math.pow(ny + 0.13, 2) * 25);
      z += (cheekL + cheekR) * 0.009;

      // Sub-malar cheek hollow
      const hollowL = Math.exp(-Math.pow(nx - 0.42, 2) * 22 - Math.pow(ny + 0.38, 2) * 24);
      const hollowR = Math.exp(-Math.pow(nx + 0.42, 2) * 22 - Math.pow(ny + 0.38, 2) * 24);
      z -= (hollowL + hollowR) * 0.0065;

      // Refined 3D Nose: bridge -> dorsal ridge -> tip -> alar wings -> nostrils
      const bridgeProfile =
        Math.exp(-nx * nx * 68) *
        THREE.MathUtils.smoothstep(ny, -0.35, -0.17) *
        (1 - THREE.MathUtils.smoothstep(ny, 0.12, 0.32));
      const noseSlope = Math.max(0, (0.24 - ny) / 0.46);
      z += bridgeProfile * (0.011 + noseSlope * 0.0175);

      const alarL = Math.exp(-Math.pow(nx - 0.125, 2) * 120 - Math.pow(ny + 0.28, 2) * 95);
      const alarR = Math.exp(-Math.pow(nx + 0.125, 2) * 120 - Math.pow(ny + 0.28, 2) * 95);
      z += (alarL + alarR) * 0.009;

      const nosL = Math.exp(-Math.pow(nx - 0.08, 2) * 190 - Math.pow(ny + 0.35, 2) * 155);
      const nosR = Math.exp(-Math.pow(nx + 0.08, 2) * 190 - Math.pow(ny + 0.35, 2) * 155);
      z -= (nosL + nosR) * 0.0065;

      // Philtrum dimple
      const philtrum = Math.exp(-nx * nx * 165) * Math.exp(-Math.pow(ny + 0.45, 2) * 125);
      z -= philtrum * 0.0035;

      // Soft Natural Upper & Lower Lips
      const lipWidthMask = Math.exp(-Math.pow(nx / 0.23, 2) * 2.3);
      const upperLip = Math.exp(-Math.pow(ny + 0.535, 2) * 215);
      const mouthCrease = Math.exp(-Math.pow(ny + 0.585, 2) * 440);
      const lowerLip = Math.exp(-Math.pow(ny + 0.635, 2) * 195);
      const chinFold = Math.exp(-Math.pow(ny + 0.725, 2) * 145);

      z += lipWidthMask * upperLip * 0.0085;
      z -= lipWidthMask * mouthCrease * 0.006;
      z += lipWidthMask * lowerLip * 0.0095;
      z -= lipWidthMask * chinFold * 0.0052;
    }

    const worldY = headCenterY + y;
    const worldZ = headCenterZ + z;
    pos.setXYZ(i, x, worldY, worldZ);

    const uOrig = uv.getX(i);
    const a = (uOrig - 0.5) * 2;
    const uFront = 0.5 + 0.5 * Math.sign(a) * Math.pow(Math.abs(a), 0.62);
    const vCalibrated = THREE.MathUtils.clamp((worldY - 1.56) / (1.85 - 1.56), 0, 1);
    uv.setXY(i, uFront, vCalibrated);

    const headW = THREE.MathUtils.smoothstep(worldY, 1.58, 1.655);
    skinIndices[i * 4] = BONE_INDEX.Head;
    skinIndices[i * 4 + 1] = BONE_INDEX.Neck;
    skinWeights[i * 4] = headW;
    skinWeights[i * 4 + 1] = 1 - headW;
  }

  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  geo.computeVertexNormals();
  geo.computeTangents();
  return geo;
}

/**
 * Builds a single organic sculpted 3D human ear (helix ridge + concha bowl + tapered lobe)
 * flush against the side of the skull without protruding tube seams.
 */
function buildSculptedEarGeometry(isLeft: boolean): THREE.BufferGeometry {
  const sign = isLeft ? 1 : -1;
  const earX = sign * 0.0815;
  const earY = 1.718;
  const earZ = -0.008;

  const ear = new THREE.SphereGeometry(0.021, 18, 16);
  const pos = ear.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const nx = x / 0.021;
    const ny = y / 0.021;
    const nz = z / 0.021;

    x *= 0.34;
    y *= 1.42;
    z *= 0.82;
    // Narrow lower earlobe cleanly
    if (ny < 0) z *= 1 - (-ny) * 0.3;

    // Inner concha bowl recess + raised outer helix fold
    const radialFromCenter = Math.hypot(ny * 0.85, nz + 0.08);
    if (nx * sign > 0.12 && radialFromCenter < 0.65) {
      x -= sign * 0.0042 * (1 - radialFromCenter / 0.65);
    } else if (nx * sign > 0.05 && radialFromCenter >= 0.65 && nz < 0.55) {
      x += sign * 0.0022;
    }

    pos.setXYZ(
      i,
      earX + x + (nz < 0 ? sign * 0.003 : 0),
      earY + y,
      earZ + z - ny * 0.005
    );
  }
  ear.computeVertexNormals();
  return attachRigidSkin(ear, BONE_INDEX.Head);
}

/**
 * Builds a subtle natural almond upper eyelid shell hugging the top of the eyeball
 * so eyes look focused and human instead of round protruding spheres or thick clay worms.
 */
function buildUpperEyelidHoodGeometry(
  eyeX: number,
  eyeY: number,
  eyeZ: number
): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.0144, 18, 10, 0, Math.PI, 0, Math.PI * 0.42);
  geo.rotateX(0.14);
  geo.scale(1.1, 0.94, 1.0);
  geo.translate(eyeX, eyeY + 0.0008, eyeZ);
  return attachRigidSkin(geo, BONE_INDEX.Head);
}

/**
 * Builds a cambered flat-ribbon wavy hair strand lock (wide flat cross-section,
 * natural central ridge, tapered root and sharp wispy tip) — completely eliminates
 * clay-tube worms!
 */
function buildHairRibbonGeometry(
  points: Array<[number, number, number]>,
  maxWidth: number,
  thickness: number,
  rollRad = 0
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const lengthSegs = 20;
  const profilePts = 6; // cambered ribbon cross-section across width
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const tangent = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const pt = new THREE.Vector3();
  const headCenter = new THREE.Vector3(0, 1.732, 0.004);

  for (let i = 0; i <= lengthSegs; i++) {
    const t = i / lengthSegs;
    curve.getPointAt(t, pt);
    curve.getTangentAt(t, tangent).normalize();

    // Outward normal from cranium center keeps ribbon lying organically over scalp
    normal.copy(pt).sub(headCenter).normalize();
    if (normal.lengthSq() < 0.01) normal.copy(up);

    side.crossVectors(tangent, normal).normalize();
    normal.crossVectors(side, tangent).normalize();

    // Apply subtle twist roll along lock
    const rAngle = rollRad * (t - 0.5);
    const cosR = Math.cos(rAngle);
    const sinR = Math.sin(rAngle);
    const rx = side.clone().multiplyScalar(cosR).addScaledVector(normal, sinR);
    const rn = normal.clone().multiplyScalar(cosR).addScaledVector(side, -sinR);

    // Taper smoothly at root & sharp wispy tip
    const widthEnvelope = Math.sin(Math.pow(t, 0.72) * Math.PI) * 0.88 + 0.16 * (1 - t);
    const halfW = maxWidth * widthEnvelope * 0.5;
    const thickEnv = thickness * (0.35 + 0.65 * Math.sin(t * Math.PI));

    for (let j = 0; j <= profilePts; j++) {
      const s = j / profilePts; // 0..1 across strand width
      const wCoord = (s - 0.5) * 2; // -1..1
      // Cambered V-arched ribbon (raised spine in center, crisp tapered edges)
      const camber = (1 - wCoord * wCoord) * thickEnv;
      const vx = pt.x + rx.x * (wCoord * halfW) + rn.x * camber;
      const vy = pt.y + rx.y * (wCoord * halfW) + rn.y * camber;
      const vz = pt.z + rx.z * (wCoord * halfW) + rn.z * camber;

      positions.push(vx, vy, vz);
      uvs.push(s, t);
    }
  }

  const cols = profilePts + 1;
  for (let i = 0; i < lengthSegs; i++) {
    for (let j = 0; j < profilePts; j++) {
      const a = i * cols + j;
      const b = a + 1;
      const d = (i + 1) * cols + j;
      const e = d + 1;
      indices.push(a, b, d);
      indices.push(b, e, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return attachRigidSkin(geo, BONE_INDEX.Head);
}

/**
 * Builds snug tapered side-fade scalp + 16 overlapping flat-ribbon wavy locks
 * matching the thick swept wavy hairstyle from the reference image.
 */
function buildLayeredHairGeometries(): THREE.BufferGeometry[] {
  const geos: THREE.BufferGeometry[] = [];

  // 1. Snug Tapered Side/Back Fade Cap (hugs 0.81 x 1.13 skull cleanly above ears & forehead)
  const scalp = new THREE.SphereGeometry(0.107, 34, 24, 0, Math.PI * 2, 0, Math.PI * 0.56);
  scalp.rotateY(-Math.PI / 2);
  const pos = scalp.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i) * 0.82;
    let y = pos.getY(i) * 1.13;
    let z = pos.getZ(i) * 1.01;
    const nx = pos.getX(i) / 0.107;
    const ny = pos.getY(i) / 0.107;
    const nz = pos.getZ(i) / 0.107;

    if (nz > 0.28 && ny < 0.72) {
      y += 0.028 * (nz - 0.28);
      z -= 0.004 * (nz - 0.28);
    }
    if (Math.abs(nx) > 0.64 && ny < 0.45) {
      x *= 0.96;
    }
    if (ny > 0.45) {
      y += Math.sin(nx * 5 + nz * 4) * 0.002 + 0.003;
    }
    pos.setXYZ(i, x, 1.732 + y, 0.005 + z);
  }
  scalp.computeVertexNormals();
  geos.push(attachRigidSkin(scalp, BONE_INDEX.Head));

  // 2. Swept Front Quiff & Side-Parted Wavy Hair Ribbons (sleeker, finely tapered locks)
  const ribbons: Array<{
    pts: Array<[number, number, number]>;
    w: number;
    t: number;
    roll: number;
  }> = [
    { pts: [[-0.044, 1.798, 0.07], [-0.016, 1.832, 0.088], [0.02, 1.829, 0.086], [0.058, 1.802, 0.056]], w: 0.052, t: 0.0085, roll: 0.35 },
    { pts: [[-0.052, 1.79, 0.06], [-0.024, 1.822, 0.085], [0.015, 1.819, 0.088], [0.048, 1.792, 0.066]], w: 0.042, t: 0.0075, roll: 0.25 },
    { pts: [[-0.03, 1.803, 0.079], [-0.004, 1.836, 0.09], [0.032, 1.827, 0.08], [0.066, 1.794, 0.045]], w: 0.046, t: 0.008, roll: 0.4 },
    { pts: [[-0.058, 1.806, 0.04], [-0.022, 1.842, 0.065], [0.022, 1.838, 0.062], [0.065, 1.804, 0.03]], w: 0.054, t: 0.0085, roll: 0.2 },
    { pts: [[-0.05, 1.823, 0.018], [-0.008, 1.85, 0.032], [0.035, 1.845, 0.025], [0.072, 1.808, -0.004]], w: 0.056, t: 0.0085, roll: -0.2 },
    { pts: [[-0.042, 1.833, -0.012], [0.002, 1.852, -0.004], [0.044, 1.839, -0.016], [0.074, 1.795, -0.032]], w: 0.052, t: 0.008, roll: -0.15 },
    { pts: [[-0.013, 1.819, 0.084], [0.015, 1.81, 0.089], [0.045, 1.793, 0.072]], w: 0.03, t: 0.006, roll: 0.3 },
    { pts: [[-0.042, 1.812, 0.072], [-0.014, 1.824, 0.088], [0.024, 1.812, 0.084]], w: 0.032, t: 0.0065, roll: 0.2 },
    { pts: [[-0.048, 1.81, 0.04], [-0.071, 1.794, 0.026], [-0.079, 1.765, 0.008], [-0.078, 1.74, -0.008]], w: 0.038, t: 0.006, roll: -0.35 },
    { pts: [[-0.058, 1.819, 0.008], [-0.078, 1.794, -0.008], [-0.081, 1.76, -0.024], [-0.076, 1.732, -0.036]], w: 0.042, t: 0.0065, roll: -0.2 },
    { pts: [[0.034, 1.828, 0.046], [0.065, 1.811, 0.03], [0.079, 1.777, 0.012], [0.078, 1.744, -0.004]], w: 0.044, t: 0.0075, roll: 0.3 },
    { pts: [[0.045, 1.821, 0.012], [0.073, 1.798, -0.004], [0.08, 1.763, -0.021], [0.076, 1.734, -0.034]], w: 0.044, t: 0.007, roll: 0.2 },
    { pts: [[-0.045, 1.832, -0.036], [0.0, 1.845, -0.051], [0.044, 1.83, -0.046], [0.064, 1.788, -0.064]], w: 0.056, t: 0.008, roll: 0.1 },
    { pts: [[-0.062, 1.802, -0.052], [-0.018, 1.813, -0.08], [0.024, 1.81, -0.078], [0.062, 1.786, -0.059]], w: 0.052, t: 0.0075, roll: 0 },
    { pts: [[-0.058, 1.775, -0.067], [-0.018, 1.763, -0.09], [0.02, 1.762, -0.089], [0.056, 1.773, -0.065]], w: 0.046, t: 0.0065, roll: 0 },
    { pts: [[-0.044, 1.751, -0.079], [-0.008, 1.738, -0.09], [0.03, 1.741, -0.084]], w: 0.04, t: 0.0055, roll: 0 },
  ];

  for (const r of ribbons) {
    geos.push(buildHairRibbonGeometry(r.pts, r.w, r.t, r.roll));
  }

  return geos;
}

function quatTrack(
  boneName: string,
  times: number[],
  eulers: Array<[number, number, number]>
): THREE.QuaternionKeyframeTrack {
  const values: number[] = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (const [rx, ry, rz] of eulers) {
    e.set(rx, ry, rz, 'XYZ');
    q.setFromEuler(e);
    values.push(q.x, q.y, q.z, q.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, values);
}

export class HeroCharacter {
  public readonly group: THREE.Group;
  public readonly skeleton: THREE.Skeleton;
  public skeletonHelper: THREE.SkeletonHelper;
  public mixer: THREE.AnimationMixer;
  public readonly bones: THREE.Bone[];

  private proceduralGroup: THREE.Group;
  private externalHero: LoadedExternalHero | null = null;
  private showRig = false;
  private disposed = false;
  public readonly readyPromise: Promise<void>;

  private actions: Record<ExternalAnimKey, THREE.AnimationAction>;
  private currentBaseState: 'idle' | 'walk' | 'run' | 'jump' | 'crouch' | 'crouchWalk' | 'sit' = 'idle';
  private combatTimer = 0;
  private activeCombatAction: THREE.AnimationAction | null = null;
  private comboStep = 0;

  constructor(
    shadowTex: THREE.Texture,
    maxAnisotropy: number,
    usePhysicalMaterials = true
  ) {
    this.group = new THREE.Group();
    this.proceduralGroup = new THREE.Group();
    this.group.add(this.proceduralGroup);

    // Soft Ground Contact Shadow
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.05, 1.05),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.62,
      })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    this.group.add(shadow);

    // ------------------------------------------------------------------
    // 1. Hierarchical 17-Bone Skeleton (Human 1.82m Proportions)
    // ------------------------------------------------------------------
    const hips = new THREE.Bone();
    hips.name = 'Hips';
    hips.position.set(0, 0.94, 0);

    const spine = new THREE.Bone();
    spine.name = 'Spine';
    spine.position.set(0, 0.14, 0);
    hips.add(spine);

    const chest = new THREE.Bone();
    chest.name = 'Chest';
    chest.position.set(0, 0.24, 0);
    spine.add(chest);

    const neck = new THREE.Bone();
    neck.name = 'Neck';
    neck.position.set(0, 0.24, 0);
    chest.add(neck);

    const head = new THREE.Bone();
    head.name = 'Head';
    head.position.set(0, 0.09, 0);
    neck.add(head);

    // Left Arm (+X)
    const leftArm = new THREE.Bone();
    leftArm.name = 'LeftArm';
    leftArm.position.set(0.174, 0.165, -0.006);
    chest.add(leftArm);

    const leftForeArm = new THREE.Bone();
    leftForeArm.name = 'LeftForeArm';
    leftForeArm.position.set(0, -0.26, 0);
    leftArm.add(leftForeArm);

    const leftHand = new THREE.Bone();
    leftHand.name = 'LeftHand';
    leftHand.position.set(0, -0.25, 0);
    leftForeArm.add(leftHand);

    // Right Arm (-X)
    const rightArm = new THREE.Bone();
    rightArm.name = 'RightArm';
    rightArm.position.set(-0.174, 0.165, -0.006);
    chest.add(rightArm);

    const rightForeArm = new THREE.Bone();
    rightForeArm.name = 'RightForeArm';
    rightForeArm.position.set(0, -0.26, 0);
    rightArm.add(rightForeArm);

    const rightHand = new THREE.Bone();
    rightHand.name = 'RightHand';
    rightHand.position.set(0, -0.25, 0);
    rightForeArm.add(rightHand);

    // Left Leg (+X)
    const leftUpLeg = new THREE.Bone();
    leftUpLeg.name = 'LeftUpLeg';
    leftUpLeg.position.set(0.092, -0.02, 0);
    hips.add(leftUpLeg);

    const leftLeg = new THREE.Bone();
    leftLeg.name = 'LeftLeg';
    leftLeg.position.set(0, -0.42, 0);
    leftUpLeg.add(leftLeg);

    const leftFoot = new THREE.Bone();
    leftFoot.name = 'LeftFoot';
    leftFoot.position.set(0, -0.41, 0);
    leftLeg.add(leftFoot);

    // Right Leg (-X)
    const rightUpLeg = new THREE.Bone();
    rightUpLeg.name = 'RightUpLeg';
    rightUpLeg.position.set(-0.092, -0.02, 0);
    hips.add(rightUpLeg);

    const rightLeg = new THREE.Bone();
    rightLeg.name = 'RightLeg';
    rightLeg.position.set(0, -0.42, 0);
    rightUpLeg.add(rightLeg);

    const rightFoot = new THREE.Bone();
    rightFoot.name = 'RightFoot';
    rightFoot.position.set(0, -0.41, 0);
    rightLeg.add(rightFoot);

    this.bones = [
      hips,
      spine,
      chest,
      neck,
      head,
      leftArm,
      leftForeArm,
      leftHand,
      rightArm,
      rightForeArm,
      rightHand,
      leftUpLeg,
      leftLeg,
      leftFoot,
      rightUpLeg,
      rightLeg,
      rightFoot,
    ];

    this.proceduralGroup.add(hips);
    this.proceduralGroup.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(this.bones);

    // ------------------------------------------------------------------
    // 2. PBR Materials (Skin, Cornea, Hair, Cotton, Leather, Denim, Rubber)
    // ------------------------------------------------------------------
    const faceTex = createRealisticFaceTextures(maxAnisotropy);
    const eyeTex = createRealisticEyeTexture(maxAnisotropy);
    const teeTex = createCottonTeePbrTextures(maxAnisotropy);
    const leatherTex = createLeatherPbrTextures(maxAnisotropy);
    const denimTex = createMotoDenimPbrTextures(maxAnisotropy);
    const hairTex = createHairPbrTextures(maxAnisotropy);

    const faceMat = usePhysicalMaterials
      ? new THREE.MeshPhysicalMaterial({
          map: faceTex.map,
          normalMap: faceTex.normalMap,
          normalScale: new THREE.Vector2(0.45, 0.45),
          roughnessMap: faceTex.roughnessMap,
          roughness: 1.0,
          metalness: 0.0,
          sheen: 0.28,
          sheenColor: new THREE.Color(0xffbfa3),
          sheenRoughness: 0.65,
        })
      : new THREE.MeshStandardMaterial({
          map: faceTex.map,
          normalMap: faceTex.normalMap,
          normalScale: new THREE.Vector2(0.4, 0.4),
          roughnessMap: faceTex.roughnessMap,
          roughness: 1.0,
          metalness: 0.0,
        });

    const skinMat = usePhysicalMaterials
      ? new THREE.MeshPhysicalMaterial({
          color: 0xcc8b68,
          normalMap: faceTex.normalMap,
          normalScale: new THREE.Vector2(0.18, 0.18),
          roughness: 0.62,
          metalness: 0.0,
          sheen: 0.24,
          sheenColor: new THREE.Color(0xffbfa3),
          sheenRoughness: 0.65,
        })
      : new THREE.MeshStandardMaterial({
          color: 0xcc8b68,
          roughness: 0.64,
          metalness: 0.0,
        });

    const eyeMat = usePhysicalMaterials
      ? new THREE.MeshPhysicalMaterial({
          map: eyeTex,
          roughness: 0.06,
          metalness: 0.0,
          clearcoat: 1.0,
          clearcoatRoughness: 0.03,
        })
      : new THREE.MeshStandardMaterial({
          map: eyeTex,
          roughness: 0.12,
          metalness: 0.0,
        });

    const hairMat = new THREE.MeshStandardMaterial({
      map: hairTex.map,
      normalMap: hairTex.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: hairTex.roughnessMap,
      roughness: 0.85,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });

    const lashMat = new THREE.MeshStandardMaterial({
      color: 0x1a100c,
      roughness: 0.9,
    });

    const leatherMat = usePhysicalMaterials
      ? new THREE.MeshPhysicalMaterial({
          map: leatherTex.map,
          normalMap: leatherTex.normalMap,
          normalScale: new THREE.Vector2(0.95, 0.95),
          roughnessMap: leatherTex.roughnessMap,
          roughness: 1.0,
          metalness: 0.12,
          clearcoat: 0.22,
          clearcoatRoughness: 0.46,
          side: THREE.DoubleSide,
        })
      : new THREE.MeshStandardMaterial({
          map: leatherTex.map,
          normalMap: leatherTex.normalMap,
          normalScale: new THREE.Vector2(0.85, 0.85),
          roughnessMap: leatherTex.roughnessMap,
          roughness: 0.88,
          metalness: 0.12,
          side: THREE.DoubleSide,
        });

    const teeMat = new THREE.MeshStandardMaterial({
      map: teeTex.map,
      normalMap: teeTex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: teeTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.0,
    });

    const gaiterMat = new THREE.MeshStandardMaterial({
      color: 0x1d2026,
      normalMap: teeTex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.88,
      metalness: 0.0,
    });

    const denimMat = new THREE.MeshStandardMaterial({
      map: denimTex.map,
      normalMap: denimTex.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: denimTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
    });

    const bootMat = new THREE.MeshStandardMaterial({
      color: 0x1c1f25,
      normalMap: leatherTex.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.56,
      metalness: 0.1,
    });

    const soleMat = new THREE.MeshStandardMaterial({
      color: 0x101216,
      roughness: 0.92,
      metalness: 0.02,
    });

    const gloveMat = new THREE.MeshStandardMaterial({
      color: 0x14161b,
      normalMap: leatherTex.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.5,
      metalness: 0.14,
    });

    const silverMat = new THREE.MeshStandardMaterial({
      color: 0xdbe3ed,
      roughness: 0.18,
      metalness: 0.94,
    });

    const addSkinned = (geo: THREE.BufferGeometry, mat: THREE.Material): THREE.SkinnedMesh => {
      const sm = new THREE.SkinnedMesh(geo, mat);
      sm.castShadow = true;
      sm.receiveShadow = true;
      sm.frustumCulled = false;
      sm.bind(this.skeleton);
      this.proceduralGroup.add(sm);
      return sm;
    };

    // ------------------------------------------------------------------
    // 3. Realistic Human Head, 3D Eyes, Almond Eyelid Hoods, Ears & Hair
    // ------------------------------------------------------------------
    addSkinned(buildSculptedHeadGeometry(), faceMat);

    addSkinned(buildSculptedEarGeometry(true), skinMat);
    addSkinned(buildSculptedEarGeometry(false), skinMat);

    // 3D Eyeballs seated naturally inside sculpted orbital sockets with almond upper eyelid hoods
    for (const side of [-1, 1]) {
      const eyeX = side * 0.0285;
      const eyeY = 1.733;
      const eyeZ = 0.0875;

      const eyeballGeo = new THREE.SphereGeometry(0.0138, 22, 18);
      eyeballGeo.rotateY(-Math.PI / 2);
      eyeballGeo.translate(eyeX, eyeY, eyeZ);
      addSkinned(attachRigidSkin(eyeballGeo, BONE_INDEX.Head), eyeMat);

      // Thin upper eyelid hood matching skin tone (no thick protruding clay tubes!)
      addSkinned(buildUpperEyelidHoodGeometry(eyeX, eyeY, eyeZ), skinMat);

      // Hairline-thin upper lash shadow edge
      const lashCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(eyeX - side * 0.012, eyeY - 0.0005, eyeZ + 0.006),
        new THREE.Vector3(eyeX, eyeY + 0.0052, eyeZ + 0.0144),
        new THREE.Vector3(eyeX + side * 0.012, eyeY - 0.0005, eyeZ + 0.005),
      ]);
      const lashGeo = new THREE.TubeGeometry(lashCurve, 10, 0.0008, 5, false);
      addSkinned(attachRigidSkin(lashGeo, BONE_INDEX.Head), lashMat);
    }

    // Layered Flat-Ribbon Swept Wavy Hair
    for (const hairGeo of buildLayeredHairGeometries()) {
      addSkinned(hairGeo, hairMat);
    }

    // ------------------------------------------------------------------
    // 4. Anatomical Neck, Sleek Gaiter, Athletic S-Curve Torso & Chain
    // ------------------------------------------------------------------
    const neckSkinGeo = buildSkinnedLoftGeometry(
      [
        { center: [0, 1.52, -0.004], rx: 0.066, rz: 0.064, weights: [[BONE_INDEX.Chest, 0.45], [BONE_INDEX.Neck, 0.55]] },
        { center: [0, 1.59, 0.004], rx: 0.052, rz: 0.054, weights: [[BONE_INDEX.Neck, 0.72], [BONE_INDEX.Head, 0.28]] },
        { center: [0, 1.665, 0.008], rx: 0.05, rz: 0.052, weights: [[BONE_INDEX.Neck, 0.25], [BONE_INDEX.Head, 0.75]] },
      ],
      22
    );
    addSkinned(neckSkinGeo, skinMat);

    // Fitted Dark Neck Gaiter (sleek around lower neck, not a bulky doughnut)
    const gaiterGeo = buildSkinnedLoftGeometry(
      [
        { center: [0, 1.505, 0.004], rx: 0.074, rz: 0.072, weights: [[BONE_INDEX.Chest, 0.6], [BONE_INDEX.Neck, 0.4]] },
        { center: [0, 1.535, 0.006], rx: 0.068, rz: 0.067, weights: [[BONE_INDEX.Chest, 0.3], [BONE_INDEX.Neck, 0.7]] },
        { center: [0, 1.56, 0.008], rx: 0.063, rz: 0.064, weights: [[BONE_INDEX.Neck, 0.85], [BONE_INDEX.Head, 0.15]] },
        { center: [0, 1.586, 0.009], rx: 0.066, rz: 0.066, weights: [[BONE_INDEX.Neck, 0.85], [BONE_INDEX.Head, 0.15]] },
      ],
      24,
      false,
      false
    );
    addSkinned(gaiterGeo, gaiterMat);

    const buildAnatomicalTorsoContour = (
      pectoralStrength: number,
      waistFoldStrength: number
    ) => (theta: number) => {
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      let scaleZ = 1.0;
      let scaleX = 1.0;
      let oz = 0;

      if (sinT > 0.05 && pectoralStrength > 0) {
        const pecLobes = Math.pow(Math.sin(Math.abs(cosT) * Math.PI * 0.92), 1.4);
        const sternumDip = Math.exp(-cosT * cosT * 28) * 0.0075 * pectoralStrength;
        oz += sinT * pecLobes * 0.014 * pectoralStrength - sinT * sternumDip;
      }

      if (sinT < -0.1) {
        const spineGroove = Math.exp(-cosT * cosT * 24) * 0.007;
        oz -= sinT * spineGroove;
      }

      if (waistFoldStrength > 0) {
        oz += Math.sin(theta * 5) * 0.0024 * waistFoldStrength;
        scaleX += Math.cos(theta * 3) * 0.01 * waistFoldStrength;
      }

      return { scaleX, scaleZ, offsetZ: oz };
    };

    const teeRings: LoftRing[] = [
      { center: [0, 0.92, 0.0], rx: 0.136, rz: 0.098, contour: buildAnatomicalTorsoContour(0, 0.9), weights: [[BONE_INDEX.Hips, 1]] },
      { center: [0, 0.98, 0.005], rx: 0.133, rz: 0.096, contour: buildAnatomicalTorsoContour(0, 1.0), weights: [[BONE_INDEX.Hips, 0.72], [BONE_INDEX.Spine, 0.28]] },
      { center: [0, 1.05, 0.008], rx: 0.131, rz: 0.095, contour: buildAnatomicalTorsoContour(0, 0.8), weights: [[BONE_INDEX.Hips, 0.32], [BONE_INDEX.Spine, 0.68]] },
      { center: [0, 1.12, 0.007], rx: 0.136, rz: 0.1, contour: buildAnatomicalTorsoContour(0.15, 0.55), weights: [[BONE_INDEX.Spine, 0.82], [BONE_INDEX.Chest, 0.18]] },
      { center: [0, 1.19, 0.004], rx: 0.145, rz: 0.106, contour: buildAnatomicalTorsoContour(0.45, 0.35), weights: [[BONE_INDEX.Spine, 0.45], [BONE_INDEX.Chest, 0.55]] },
      { center: [0, 1.26, 0.0], rx: 0.154, rz: 0.111, contour: buildAnatomicalTorsoContour(0.8, 0.2), weights: [[BONE_INDEX.Spine, 0.15], [BONE_INDEX.Chest, 0.85]] },
      { center: [0, 1.33, -0.004], rx: 0.163, rz: 0.113, contour: buildAnatomicalTorsoContour(1.0, 0.15), weights: [[BONE_INDEX.Chest, 1]] },
      { center: [0, 1.40, -0.006], rx: 0.166, rz: 0.11, contour: buildAnatomicalTorsoContour(0.9, 0.1), weights: [[BONE_INDEX.Chest, 1]] },
      { center: [0, 1.455, -0.007], rx: 0.154, rz: 0.101, contour: buildAnatomicalTorsoContour(0.55, 0), weights: [[BONE_INDEX.Chest, 0.95], [BONE_INDEX.Neck, 0.05]] },
      { center: [0, 1.495, -0.005], rx: 0.116, rz: 0.088, weights: [[BONE_INDEX.Chest, 0.78], [BONE_INDEX.Neck, 0.22]] },
      { center: [0, 1.535, 0.0], rx: 0.078, rz: 0.074, weights: [[BONE_INDEX.Chest, 0.55], [BONE_INDEX.Neck, 0.45]] },
    ];
    addSkinned(buildSkinnedLoftGeometry(teeRings, 36), teeMat);

    // Silver Chain Necklace following collarbone & upper pectoral curve
    const chainCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.06, 1.515, 0.04),
      new THREE.Vector3(-0.044, 1.472, 0.088),
      new THREE.Vector3(0, 1.438, 0.112),
      new THREE.Vector3(0.044, 1.472, 0.088),
      new THREE.Vector3(0.06, 1.515, 0.04),
    ]);
    addSkinned(
      attachRigidSkin(new THREE.TubeGeometry(chainCurve, 22, 0.0036, 7, false), BONE_INDEX.Chest),
      silverMat
    );

    // ------------------------------------------------------------------
    // 5. Tailored Athletic Leather Biker Jacket (Slim Natural Silhouette)
    // ------------------------------------------------------------------
    const jacketContour = (foldAmp: number) => (theta: number) => {
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      let oz = 0;
      let ox = 0;
      if (sinT < -0.15) {
        oz -= sinT * Math.exp(-cosT * cosT * 20) * 0.006;
      }
      oz += Math.sin(theta * 6 + foldAmp * 2.5) * 0.0024 * foldAmp;
      ox += Math.cos(theta * 4 + foldAmp) * 0.0016 * foldAmp;
      return { offsetX: ox, offsetZ: oz };
    };

    const jacketRings: LoftRing[] = [
      { center: [0, 0.96, -0.002], rx: 0.148, rz: 0.112, contour: jacketContour(0.9), weights: [[BONE_INDEX.Hips, 0.82], [BONE_INDEX.Spine, 0.18]] },
      { center: [0, 1.03, 0.003], rx: 0.145, rz: 0.109, contour: jacketContour(1.1), weights: [[BONE_INDEX.Hips, 0.4], [BONE_INDEX.Spine, 0.6]] },
      { center: [0, 1.11, 0.003], rx: 0.148, rz: 0.111, contour: jacketContour(0.8), weights: [[BONE_INDEX.Spine, 0.78], [BONE_INDEX.Chest, 0.22]] },
      { center: [0, 1.20, 0.001], rx: 0.158, rz: 0.117, contour: jacketContour(0.6), weights: [[BONE_INDEX.Spine, 0.38], [BONE_INDEX.Chest, 0.62]] },
      { center: [0, 1.29, -0.002], rx: 0.168, rz: 0.123, contour: jacketContour(0.45), weights: [[BONE_INDEX.Spine, 0.1], [BONE_INDEX.Chest, 0.9]] },
      { center: [0, 1.38, -0.006], rx: 0.178, rz: 0.124, contour: jacketContour(0.35), weights: [[BONE_INDEX.Chest, 1]] },
      { center: [0, 1.455, -0.008], rx: 0.174, rz: 0.117, contour: jacketContour(0.2), weights: [[BONE_INDEX.Chest, 1]] },
      { center: [0, 1.505, -0.007], rx: 0.14, rz: 0.103, weights: [[BONE_INDEX.Chest, 0.85], [BONE_INDEX.Neck, 0.15]] },
      { center: [0, 1.545, -0.003], rx: 0.098, rz: 0.088, weights: [[BONE_INDEX.Chest, 0.65], [BONE_INDEX.Neck, 0.35]] },
    ];
    addSkinned(
      buildSkinnedLoftGeometry(jacketRings, 32, false, false, Math.PI * 0.66, Math.PI * 1.68),
      leatherMat
    );

    const collarRings: LoftRing[] = [
      { center: [0, 1.538, -0.003], rx: 0.098, rz: 0.088, weights: [[BONE_INDEX.Chest, 0.65], [BONE_INDEX.Neck, 0.35]] },
      { center: [0, 1.578, -0.001], rx: 0.09, rz: 0.082, weights: [[BONE_INDEX.Chest, 0.3], [BONE_INDEX.Neck, 0.7]] },
    ];
    addSkinned(
      buildSkinnedLoftGeometry(collarRings, 22, false, false, Math.PI * 0.68, Math.PI * 1.64),
      leatherMat
    );

    // Flush Tailored Lapels & Metallic Zipper Tracks
    for (const side of [-1, 1]) {
      const edgeAng = side > 0 ? Math.PI * 0.66 : Math.PI * 2.34;
      const cosE = Math.cos(edgeAng);
      const sinE = Math.sin(edgeAng);

      const edgePts = [
        new THREE.Vector3(cosE * 0.148, 0.965, sinE * 0.112 - 0.002),
        new THREE.Vector3(cosE * 0.148, 1.11, sinE * 0.111 + 0.003),
        new THREE.Vector3(cosE * 0.168, 1.29, sinE * 0.123 - 0.002),
        new THREE.Vector3(cosE * 0.178, 1.38, sinE * 0.124 - 0.006),
        new THREE.Vector3(cosE * 0.098, 1.54, sinE * 0.088 - 0.003),
      ];
      addSkinned(
        attachRigidSkin(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edgePts), 16, 0.0065, 7, false),
          BONE_INDEX.Chest,
          0.78,
          BONE_INDEX.Spine
        ),
        leatherMat
      );

      // Flush folded lapel flap hugging chest
      const lapelGeo = buildSkinnedLoftGeometry(
        [
          { center: [cosE * 0.17, 1.32, sinE * 0.121], rx: 0.01, rz: 0.005, weights: [[BONE_INDEX.Chest, 1]] },
          { center: [cosE * 0.178 + side * 0.011, 1.40, sinE * 0.122 + 0.006], rx: 0.019, rz: 0.006, weights: [[BONE_INDEX.Chest, 1]] },
          { center: [cosE * 0.138 + side * 0.013, 1.49, sinE * 0.104 + 0.007], rx: 0.018, rz: 0.005, weights: [[BONE_INDEX.Chest, 0.9], [BONE_INDEX.Neck, 0.1]] },
          { center: [cosE * 0.097, 1.54, sinE * 0.087], rx: 0.008, rz: 0.004, weights: [[BONE_INDEX.Chest, 0.7], [BONE_INDEX.Neck, 0.3]] },
        ],
        10
      );
      addSkinned(lapelGeo, leatherMat);

      const zipPts = edgePts.map((p) => new THREE.Vector3(p.x * 0.985, p.y, p.z + 0.006));
      addSkinned(
        attachRigidSkin(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(zipPts), 16, 0.0024, 6, false),
          BONE_INDEX.Chest,
          0.78,
          BONE_INDEX.Spine
        ),
        silverMat
      );
    }

    // Chest pocket silver zipper detail (left chest)
    const pocketZip = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.084, 1.375, 0.11),
        new THREE.Vector3(0.128, 1.38, 0.095),
      ]),
      6,
      0.0022,
      6,
      false
    );
    addSkinned(attachRigidSkin(pocketZip, BONE_INDEX.Chest), silverMat);

    // ------------------------------------------------------------------
    // 6. Athletic Anatomical Arms & 5-Fingered Hands
    // ------------------------------------------------------------------
    const buildArmSkinned = (isRight: boolean) => {
      const sign = isRight ? -1 : 1;
      const sx = sign * 0.174;
      const bArm = isRight ? BONE_INDEX.RightArm : BONE_INDEX.LeftArm;
      const bFore = isRight ? BONE_INDEX.RightForeArm : BONE_INDEX.LeftForeArm;
      const bHand = isRight ? BONE_INDEX.RightHand : BONE_INDEX.LeftHand;

      const sleeveRings: LoftRing[] = [
        { center: [sx * 0.85, 1.49, -0.006], rx: 0.058, rz: 0.06, weights: [[BONE_INDEX.Chest, 0.65], [bArm, 0.35]] },
        { center: [sx * 0.97, 1.462, -0.006], rx: 0.06, rz: 0.061, weights: [[BONE_INDEX.Chest, 0.35], [bArm, 0.65]] },
        { center: [sx * 1.02, 1.442, -0.006], rx: 0.056, rz: 0.057, weights: [[BONE_INDEX.Chest, 0.2], [bArm, 0.8]] },
        { center: [sx * 1.05, 1.422, -0.006], rx: 0.06, rz: 0.06, weights: [[BONE_INDEX.Chest, 0.12], [bArm, 0.88]] },
        { center: [sx * 1.06, 1.40, -0.006], rx: 0.055, rz: 0.056, weights: [[bArm, 0.95], [BONE_INDEX.Chest, 0.05]] },
        { center: [sx * 1.07, 1.375, -0.006], rx: 0.057, rz: 0.058, weights: [[bArm, 0.98], [bFore, 0.02]] },
        { center: [sx * 1.07, 1.31, -0.004], rx: 0.052, rz: 0.053, weights: [[bArm, 0.92], [bFore, 0.08]] },
        { center: [sx * 1.07, 1.24, -0.002], rx: 0.045, rz: 0.046, weights: [[bArm, 0.55], [bFore, 0.45]] },
        { center: [sx * 1.07, 1.18, 0.001], rx: 0.047, rz: 0.048, weights: [[bArm, 0.2], [bFore, 0.8]] },
        { center: [sx * 1.07, 1.10, 0.006], rx: 0.043, rz: 0.044, weights: [[bFore, 0.95], [bHand, 0.05]] },
        { center: [sx * 1.07, 1.005, 0.008], rx: 0.036, rz: 0.037, weights: [[bFore, 0.85], [bHand, 0.15]] },
      ];
      addSkinned(buildSkinnedLoftGeometry(sleeveRings, 20), leatherMat);

      const wristGeo = buildSkinnedLoftGeometry(
        [
          { center: [sx * 1.07, 1.005, 0.008], rx: 0.026, rz: 0.026, weights: [[bFore, 0.5], [bHand, 0.5]] },
          { center: [sx * 1.07, 0.974, 0.009], rx: 0.025, rz: 0.026, weights: [[bFore, 0.15], [bHand, 0.85]] },
        ],
        14
      );
      addSkinned(wristGeo, skinMat);

      if (!isRight) {
        const strapGeo = buildSkinnedLoftGeometry(
          [
            { center: [sx * 1.07, 0.996, 0.009], rx: 0.029, rz: 0.03, weights: [[bFore, 0.5], [bHand, 0.5]] },
            { center: [sx * 1.07, 0.975, 0.009], rx: 0.029, rz: 0.03, weights: [[bFore, 0.45], [bHand, 0.55]] },
          ],
          14
        );
        addSkinned(strapGeo, gloveMat);

        const watchBezel = new THREE.CylinderGeometry(0.014, 0.014, 0.007, 16);
        watchBezel.rotateZ(Math.PI / 2);
        watchBezel.translate(sx * 1.07 + 0.028, 0.986, 0.012);
        addSkinned(attachRigidSkin(watchBezel, bHand, 0.55, bFore), silverMat);
      }

      const palmGeo = buildSkinnedLoftGeometry(
        [
          { center: [sx * 1.07, 0.974, 0.009], rx: 0.02, rz: 0.028, weights: [[bHand, 1]] },
          { center: [sx * 1.07, 0.934, 0.012], rx: 0.016, rz: 0.034, weights: [[bHand, 1]] },
          { center: [sx * 1.07, 0.902, 0.014], rx: 0.015, rz: 0.033, weights: [[bHand, 1]] },
        ],
        14
      );
      addSkinned(palmGeo, isRight ? gloveMat : skinMat);

      const fingerOffsetsZ = [0.033, 0.018, 0.003, -0.012];
      const fingerLengths = [0.062, 0.068, 0.062, 0.05];
      const fingerRadii = [0.0066, 0.007, 0.0066, 0.0058];

      for (let f = 0; f < 4; f++) {
        const fz = fingerOffsetsZ[f];
        const fl = fingerLengths[f];
        const fr = fingerRadii[f];
        const fx = sx * 1.07;
        const fingerCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(fx, 0.903, fz),
          new THREE.Vector3(fx - sign * 0.003, 0.903 - fl * 0.45, fz),
          new THREE.Vector3(fx - sign * 0.01, 0.903 - fl, fz),
        ]);
        addSkinned(
          attachRigidSkin(new THREE.TubeGeometry(fingerCurve, 6, fr, 7, false), bHand),
          skinMat
        );
      }

      const thumbCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx * 1.07 - sign * 0.007, 0.955, 0.032),
        new THREE.Vector3(sx * 1.07 - sign * 0.014, 0.928, 0.049),
        new THREE.Vector3(sx * 1.07 - sign * 0.016, 0.902, 0.054),
      ]);
      addSkinned(
        attachRigidSkin(new THREE.TubeGeometry(thumbCurve, 6, 0.0078, 7, false), bHand),
        skinMat
      );
    };
    buildArmSkinned(false);
    buildArmSkinned(true);

    // ------------------------------------------------------------------
    // 7. Curved Belt, Anatomical Moto-Denim Legs & Multi-Part Tactical Boots
    // ------------------------------------------------------------------
    const pelvisGeo = buildSkinnedLoftGeometry(
      [
        { center: [0, 0.875, 0], rx: 0.14, rz: 0.104, weights: [[BONE_INDEX.Hips, 0.85], [BONE_INDEX.LeftUpLeg, 0.075], [BONE_INDEX.RightUpLeg, 0.075]] },
        { center: [0, 0.952, 0], rx: 0.146, rz: 0.106, weights: [[BONE_INDEX.Hips, 1]] },
      ],
      24
    );
    addSkinned(pelvisGeo, denimMat);

    const beltGeo = buildSkinnedLoftGeometry(
      [
        { center: [0, 0.926, 0.002], rx: 0.149, rz: 0.111, weights: [[BONE_INDEX.Hips, 1]] },
        { center: [0, 0.955, 0.002], rx: 0.149, rz: 0.111, weights: [[BONE_INDEX.Hips, 1]] },
      ],
      24,
      false,
      false
    );
    addSkinned(beltGeo, gloveMat);

    const buckleGeo = new THREE.TorusGeometry(0.016, 0.005, 8, 16);
    buckleGeo.scale(1.25, 0.9, 1);
    buckleGeo.translate(0, 0.941, 0.115);
    addSkinned(attachRigidSkin(buckleGeo, BONE_INDEX.Hips), silverMat);

    const buildLegSkinned = (isRight: boolean) => {
      const sign = isRight ? -1 : 1;
      const lx = sign * 0.092;
      const bUp = isRight ? BONE_INDEX.RightUpLeg : BONE_INDEX.LeftUpLeg;
      const bLow = isRight ? BONE_INDEX.RightLeg : BONE_INDEX.LeftLeg;
      const bFoot = isRight ? BONE_INDEX.RightFoot : BONE_INDEX.LeftFoot;

      const kneeRibContour = (ribAmp: number) => (theta: number) => {
        const s = Math.sin(theta);
        return s > 0.25 ? { offsetZ: s * ribAmp } : {};
      };

      const legRings: LoftRing[] = [
        { center: [lx * 0.86, 0.94, 0], rx: 0.088, rz: 0.094, weights: [[BONE_INDEX.Hips, 0.72], [bUp, 0.28]] },
        { center: [lx, 0.81, 0.004], rx: 0.083, rz: 0.089, weights: [[BONE_INDEX.Hips, 0.15], [bUp, 0.85]] },
        { center: [lx, 0.67, 0.006], rx: 0.07, rz: 0.075, weights: [[bUp, 0.95], [bLow, 0.05]] },
        { center: [lx, 0.565, 0.009], rx: 0.062, rz: 0.065, contour: kneeRibContour(0.007), weights: [[bUp, 0.7], [bLow, 0.3]] },
        { center: [lx, 0.542, 0.009], rx: 0.061, rz: 0.063, contour: kneeRibContour(0.002), weights: [[bUp, 0.58], [bLow, 0.42]] },
        { center: [lx, 0.518, 0.009], rx: 0.062, rz: 0.065, contour: kneeRibContour(0.007), weights: [[bUp, 0.48], [bLow, 0.52]] },
        { center: [lx, 0.494, 0.009], rx: 0.061, rz: 0.063, contour: kneeRibContour(0.002), weights: [[bUp, 0.38], [bLow, 0.62]] },
        { center: [lx, 0.47, 0.007], rx: 0.062, rz: 0.065, contour: kneeRibContour(0.006), weights: [[bUp, 0.25], [bLow, 0.75]] },
        { center: [lx, 0.39, -0.004], rx: 0.061, rz: 0.066, weights: [[bUp, 0.08], [bLow, 0.92]] },
        { center: [lx, 0.29, -0.007], rx: 0.054, rz: 0.059, weights: [[bLow, 1]] },
        { center: [lx, 0.17, 0], rx: 0.047, rz: 0.05, weights: [[bLow, 0.85], [bFoot, 0.15]] },
      ];
      addSkinned(buildSkinnedLoftGeometry(legRings, 22), denimMat);

      const bootUpperGeo = buildSkinnedLoftGeometry(
        [
          { center: [lx, 0.195, 0], rx: 0.052, rz: 0.056, weights: [[bLow, 0.8], [bFoot, 0.2]] },
          { center: [lx, 0.11, 0.008], rx: 0.049, rz: 0.062, weights: [[bLow, 0.25], [bFoot, 0.75]] },
          {
            center: [lx, 0.062, 0.04],
            rx: 0.049,
            rz: 0.104,
            contour: (theta) => (Math.sin(theta) > 0 ? { scaleZ: 1.08 } : { scaleZ: 0.8 }),
            weights: [[bFoot, 1]],
          },
          {
            center: [lx, 0.028, 0.042],
            rx: 0.051,
            rz: 0.108,
            contour: (theta) => (Math.sin(theta) > 0 ? { scaleZ: 1.08 } : { scaleZ: 0.82 }),
            weights: [[bFoot, 1]],
          },
        ],
        20
      );
      addSkinned(bootUpperGeo, bootMat);

      const bootSoleGeo = buildSkinnedLoftGeometry(
        [
          {
            center: [lx, 0.03, 0.042],
            rx: 0.054,
            rz: 0.114,
            contour: (theta) => (Math.sin(theta) > 0 ? { scaleZ: 1.08 } : { scaleZ: 0.84 }),
            weights: [[bFoot, 1]],
          },
          {
            center: [lx, 0.003, 0.042],
            rx: 0.056,
            rz: 0.116,
            contour: (theta) => (Math.sin(theta) > 0 ? { scaleZ: 1.08 } : { scaleZ: 0.84 }),
            weights: [[bFoot, 1]],
          },
        ],
        20
      );
      addSkinned(bootSoleGeo, soleMat);

      for (let l = 0; l < 3; l++) {
        const ly = 0.098 + l * 0.026;
        const lz = 0.068 - l * 0.005;
        const laceCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(lx - 0.019, ly, lz - 0.005),
          new THREE.Vector3(lx, ly + 0.003, lz + 0.005),
          new THREE.Vector3(lx + 0.019, ly, lz - 0.005),
        ]);
        addSkinned(
          attachRigidSkin(new THREE.TubeGeometry(laceCurve, 6, 0.003, 6, false), bFoot, 0.7, bLow),
          soleMat
        );
      }
    };
    buildLegSkinned(false);
    buildLegSkinned(true);

    // Optional SkeletonHelper for Rig inspection
    this.skeletonHelper = new THREE.SkeletonHelper(hips);
    this.skeletonHelper.visible = false;
    this.proceduralGroup.add(this.skeletonHelper);

    // ------------------------------------------------------------------
    // 8. AnimationMixer & 6-State Keyframe Animation Suite
    // ------------------------------------------------------------------
    this.mixer = new THREE.AnimationMixer(this.proceduralGroup);

    // IDLE
    const idleClip = new THREE.AnimationClip('idle', 2.6, [
      new THREE.VectorKeyframeTrack('Hips.position', [0, 1.3, 2.6], [0, 0.94, 0, 0, 0.954, 0, 0, 0.94, 0]),
      quatTrack('Chest', [0, 1.3, 2.6], [[0.02, 0, 0], [-0.02, 0.03, 0], [0.02, 0, 0]]),
      quatTrack('Head', [0, 1.3, 2.6], [[0.01, -0.04, 0], [-0.02, 0.05, 0], [0.01, -0.04, 0]]),
      quatTrack('LeftArm', [0, 1.3, 2.6], [[0.03, 0, 0.09], [-0.02, 0, 0.11], [0.03, 0, 0.09]]),
      quatTrack('RightArm', [0, 1.3, 2.6], [[-0.02, 0, -0.09], [0.03, 0, -0.11], [-0.02, 0, -0.09]]),
      quatTrack('LeftForeArm', [0, 1.3, 2.6], [[-0.18, 0, 0], [-0.22, 0, 0], [-0.18, 0, 0]]),
      quatTrack('RightForeArm', [0, 1.3, 2.6], [[-0.18, 0, 0], [-0.22, 0, 0], [-0.18, 0, 0]]),
      quatTrack('LeftUpLeg', [0, 2.6], [[0, 0, 0.02], [0, 0, 0.02]]),
      quatTrack('RightUpLeg', [0, 2.6], [[0, 0, -0.02], [0, 0, -0.02]]),
      quatTrack('LeftLeg', [0, 2.6], [[0.04, 0, 0], [0.04, 0, 0]]),
      quatTrack('RightLeg', [0, 2.6], [[0.04, 0, 0], [0.04, 0, 0]]),
      quatTrack('LeftFoot', [0, 2.6], [[0, 0, 0], [0, 0, 0]]),
      quatTrack('RightFoot', [0, 2.6], [[0, 0, 0], [0, 0, 0]]),
    ]);

    // WALK
    const wT = [0, 0.225, 0.45, 0.675, 0.9];
    const walkClip = new THREE.AnimationClip('walk', 0.9, [
      new THREE.VectorKeyframeTrack('Hips.position', wT, [0, 0.93, 0, 0, 0.96, 0, 0, 0.93, 0, 0, 0.96, 0, 0, 0.93, 0]),
      quatTrack('Hips', wT, [[0, 0.06, 0], [0, 0, 0.02], [0, -0.06, 0], [0, 0, -0.02], [0, 0.06, 0]]),
      quatTrack('Spine', wT, [[0.04, -0.04, 0], [0.04, 0, 0], [0.04, 0.04, 0], [0.04, 0, 0], [0.04, -0.04, 0]]),
      quatTrack('Chest', wT, [[0.04, -0.07, 0], [0.04, 0, 0], [0.04, 0.07, 0], [0.04, 0, 0], [0.04, -0.07, 0]]),
      quatTrack('LeftUpLeg', wT, [[-0.48, 0, 0], [0.04, 0, 0], [0.42, 0, 0], [0.1, 0, 0], [-0.48, 0, 0]]),
      quatTrack('LeftLeg', wT, [[0.14, 0, 0], [0.08, 0, 0], [0.38, 0, 0], [0.8, 0, 0], [0.14, 0, 0]]),
      quatTrack('LeftFoot', wT, [[0.18, 0, 0], [0, 0, 0], [-0.15, 0, 0], [0.12, 0, 0], [0.18, 0, 0]]),
      quatTrack('RightUpLeg', wT, [[0.42, 0, 0], [0.1, 0, 0], [-0.48, 0, 0], [0.04, 0, 0], [0.42, 0, 0]]),
      quatTrack('RightLeg', wT, [[0.38, 0, 0], [0.8, 0, 0], [0.14, 0, 0], [0.08, 0, 0], [0.38, 0, 0]]),
      quatTrack('RightFoot', wT, [[-0.15, 0, 0], [0.12, 0, 0], [0.18, 0, 0], [0, 0, 0], [-0.15, 0, 0]]),
      quatTrack('LeftArm', wT, [[0.38, 0, 0.08], [0, 0, 0.08], [-0.42, 0, 0.08], [0, 0, 0.08], [0.38, 0, 0.08]]),
      quatTrack('LeftForeArm', wT, [[-0.28, 0, 0], [-0.36, 0, 0], [-0.52, 0, 0], [-0.32, 0, 0], [-0.28, 0, 0]]),
      quatTrack('RightArm', wT, [[-0.42, 0, -0.08], [0, 0, -0.08], [0.38, 0, -0.08], [0, 0, -0.08], [-0.42, 0, -0.08]]),
      quatTrack('RightForeArm', wT, [[-0.52, 0, 0], [-0.32, 0, 0], [-0.28, 0, 0], [-0.36, 0, 0], [-0.52, 0, 0]]),
    ]);

    // RUN
    const rT = [0, 0.15, 0.3, 0.45, 0.6];
    const runClip = new THREE.AnimationClip('run', 0.6, [
      new THREE.VectorKeyframeTrack('Hips.position', rT, [0, 0.9, 0, 0, 0.98, 0, 0, 0.9, 0, 0, 0.98, 0, 0, 0.9, 0]),
      quatTrack('Hips', rT, [[0.16, 0.1, 0], [0.16, 0, 0.03], [0.16, -0.1, 0], [0.16, 0, -0.03], [0.16, 0.1, 0]]),
      quatTrack('Chest', rT, [[0.18, -0.14, 0], [0.16, 0, 0], [0.18, 0.14, 0], [0.16, 0, 0], [0.18, -0.14, 0]]),
      quatTrack('LeftUpLeg', rT, [[-0.86, 0, 0], [-0.08, 0, 0], [0.76, 0, 0], [0.12, 0, 0], [-0.86, 0, 0]]),
      quatTrack('LeftLeg', rT, [[0.35, 0, 0], [0.16, 0, 0], [0.65, 0, 0], [1.24, 0, 0], [0.35, 0, 0]]),
      quatTrack('RightUpLeg', rT, [[0.76, 0, 0], [0.12, 0, 0], [-0.86, 0, 0], [-0.08, 0, 0], [0.76, 0, 0]]),
      quatTrack('RightLeg', rT, [[0.65, 0, 0], [1.24, 0, 0], [0.35, 0, 0], [0.16, 0, 0], [0.65, 0, 0]]),
      quatTrack('LeftArm', rT, [[0.78, 0, 0.12], [0, 0, 0.12], [-0.85, 0, 0.12], [0, 0, 0.12], [0.78, 0, 0.12]]),
      quatTrack('LeftForeArm', rT, [[-1.15, 0, 0], [-1.05, 0, 0], [-1.35, 0, 0], [-1.1, 0, 0], [-1.15, 0, 0]]),
      quatTrack('RightArm', rT, [[-0.85, 0, -0.12], [0, 0, -0.12], [0.78, 0, -0.12], [0, 0, -0.12], [-0.85, 0, -0.12]]),
      quatTrack('RightForeArm', rT, [[-1.35, 0, 0], [-1.1, 0, 0], [-1.15, 0, 0], [-1.05, 0, 0], [-1.35, 0, 0]]),
    ]);

    // JUMP
    const jT = [0, 0.25, 0.7];
    const jumpClip = new THREE.AnimationClip('jump', 0.7, [
      new THREE.VectorKeyframeTrack('Hips.position', jT, [0, 0.94, 0, 0, 0.98, 0, 0, 0.94, 0]),
      quatTrack('Chest', jT, [[0.08, 0, 0], [0.14, 0, 0], [0.06, 0, 0]]),
      quatTrack('LeftUpLeg', jT, [[-0.45, 0, 0], [-0.74, 0, 0.08], [-0.35, 0, 0]]),
      quatTrack('LeftLeg', jT, [[0.75, 0, 0], [1.12, 0, 0], [0.6, 0, 0]]),
      quatTrack('RightUpLeg', jT, [[-0.25, 0, 0], [-0.46, 0, -0.08], [-0.2, 0, 0]]),
      quatTrack('RightLeg', jT, [[0.55, 0, 0], [0.85, 0, 0], [0.4, 0, 0]]),
      quatTrack('LeftArm', jT, [[-0.85, 0, 0.45], [-1.25, 0, 0.55], [-0.7, 0, 0.3]]),
      quatTrack('RightArm', jT, [[-0.85, 0, -0.45], [-1.25, 0, -0.55], [-0.7, 0, -0.3]]),
    ]);

    // CROUCH IDLE
    const crouchClip = new THREE.AnimationClip('crouch', 2.0, [
      new THREE.VectorKeyframeTrack('Hips.position', [0, 1.0, 2.0], [0, 0.64, -0.04, 0, 0.655, -0.04, 0, 0.64, -0.04]),
      quatTrack('Spine', [0, 2.0], [[0.22, 0, 0], [0.22, 0, 0]]),
      quatTrack('Chest', [0, 1.0, 2.0], [[0.14, 0.05, 0], [0.11, 0.05, 0], [0.14, 0.05, 0]]),
      quatTrack('Head', [0, 2.0], [[-0.26, 0, 0], [-0.26, 0, 0]]),
      quatTrack('LeftUpLeg', [0, 2.0], [[-0.95, 0, 0.08], [-0.95, 0, 0.08]]),
      quatTrack('LeftLeg', [0, 2.0], [[1.38, 0, 0], [1.38, 0, 0]]),
      quatTrack('LeftFoot', [0, 2.0], [[-0.43, 0, 0], [-0.43, 0, 0]]),
      quatTrack('RightUpLeg', [0, 2.0], [[-0.85, 0, -0.08], [-0.85, 0, -0.08]]),
      quatTrack('RightLeg', [0, 2.0], [[1.25, 0, 0], [1.25, 0, 0]]),
      quatTrack('RightFoot', [0, 2.0], [[-0.4, 0, 0], [-0.4, 0, 0]]),
      quatTrack('LeftArm', [0, 2.0], [[-0.22, 0, 0.14], [-0.22, 0, 0.14]]),
      quatTrack('LeftForeArm', [0, 2.0], [[-0.85, 0, 0], [-0.85, 0, 0]]),
      quatTrack('RightArm', [0, 2.0], [[-0.28, 0, -0.14], [-0.28, 0, -0.14]]),
      quatTrack('RightForeArm', [0, 2.0], [[-0.88, 0, 0], [-0.88, 0, 0]]),
    ]);

    // CROUCH WALK
    const cwT = [0, 0.25, 0.5, 0.75, 1.0];
    const crouchWalkClip = new THREE.AnimationClip('crouchWalk', 1.0, [
      new THREE.VectorKeyframeTrack('Hips.position', cwT, [0, 0.63, -0.03, 0, 0.66, -0.03, 0, 0.63, -0.03, 0, 0.66, -0.03, 0, 0.63, -0.03]),
      quatTrack('Spine', cwT, [[0.24, 0, 0], [0.24, 0, 0], [0.24, 0, 0], [0.24, 0, 0], [0.24, 0, 0]]),
      quatTrack('Chest', cwT, [[0.14, -0.08, 0], [0.14, 0, 0], [0.14, 0.08, 0], [0.14, 0, 0], [0.14, -0.08, 0]]),
      quatTrack('Head', cwT, [[-0.28, 0, 0], [-0.28, 0, 0], [-0.28, 0, 0], [-0.28, 0, 0], [-0.28, 0, 0]]),
      quatTrack('LeftUpLeg', cwT, [[-1.18, 0, 0.06], [-0.82, 0, 0.06], [-0.58, 0, 0.06], [-0.95, 0, 0.06], [-1.18, 0, 0.06]]),
      quatTrack('LeftLeg', cwT, [[1.15, 0, 0], [1.35, 0, 0], [1.05, 0, 0], [1.45, 0, 0], [1.15, 0, 0]]),
      quatTrack('RightUpLeg', cwT, [[-0.58, 0, -0.06], [-0.95, 0, -0.06], [-1.18, 0, -0.06], [-0.82, 0, -0.06], [-0.58, 0, -0.06]]),
      quatTrack('RightLeg', cwT, [[1.05, 0, 0], [1.45, 0, 0], [1.15, 0, 0], [1.35, 0, 0], [1.05, 0, 0]]),
      quatTrack('LeftArm', cwT, [[0.12, 0, 0.14], [-0.22, 0, 0.14], [-0.45, 0, 0.14], [-0.22, 0, 0.14], [0.12, 0, 0.14]]),
      quatTrack('LeftForeArm', cwT, [[-0.82, 0, 0], [-0.82, 0, 0], [-0.95, 0, 0], [-0.82, 0, 0], [-0.82, 0, 0]]),
      quatTrack('RightArm', cwT, [[-0.45, 0, -0.14], [-0.22, 0, -0.14], [0.12, 0, -0.14], [-0.22, 0, -0.14], [-0.45, 0, -0.14]]),
      quatTrack('RightForeArm', cwT, [[-0.95, 0, 0], [-0.82, 0, 0], [-0.82, 0, 0], [-0.82, 0, 0], [-0.95, 0, 0]]),
    ]);

    // COMBAT HIT 1 (Right Cross Jab)
    const p1T = [0, 0.09, 0.21, 0.36];
    const punch1Clip = new THREE.AnimationClip('punch1', 0.36, [
      quatTrack('Spine', p1T, [[0.06, 0.12, 0], [0.1, -0.25, 0], [0.08, -0.15, 0], [0.02, 0, 0]]),
      quatTrack('Chest', p1T, [[0.04, 0.25, 0], [0.1, -0.45, 0], [0.06, -0.28, 0], [0, 0, 0]]),
      quatTrack('RightArm', p1T, [[0.2, 0, -0.22], [-1.52, -0.15, -0.05], [-1.3, -0.1, -0.08], [0, 0, -0.09]]),
      quatTrack('RightForeArm', p1T, [[-1.35, 0, 0], [-0.14, 0, 0], [-0.4, 0, 0], [-0.18, 0, 0]]),
      quatTrack('LeftArm', p1T, [[-0.55, 0, 0.24], [0.18, 0, 0.25], [-0.32, 0, 0.18], [0, 0, 0.09]]),
      quatTrack('LeftForeArm', p1T, [[-1.25, 0, 0], [-1.25, 0, 0], [-0.9, 0, 0], [-0.18, 0, 0]]),
    ]);

    // COMBAT HIT 2 (Left Hook)
    const p2T = [0, 0.1, 0.23, 0.38];
    const punch2Clip = new THREE.AnimationClip('punch2', 0.38, [
      quatTrack('Spine', p2T, [[0.06, -0.15, 0], [0.12, 0.28, 0], [0.08, 0.18, 0], [0.02, 0, 0]]),
      quatTrack('Chest', p2T, [[0.04, -0.25, 0], [0.12, 0.48, 0], [0.08, 0.3, 0], [0, 0, 0]]),
      quatTrack('LeftArm', p2T, [[-0.25, 0, 0.35], [-1.42, 0.55, 0.15], [-1.15, 0.35, 0.12], [0, 0, 0.09]]),
      quatTrack('LeftForeArm', p2T, [[-1.1, 0, 0], [-0.75, 0, 0], [-0.55, 0, 0], [-0.18, 0, 0]]),
      quatTrack('RightArm', p2T, [[-0.55, 0, -0.24], [0.15, 0, -0.22], [-0.3, 0, -0.16], [0, 0, -0.09]]),
      quatTrack('RightForeArm', p2T, [[-1.25, 0, 0], [-1.15, 0, 0], [-0.85, 0, 0], [-0.18, 0, 0]]),
    ]);

    // SIT ON BENCH
    const sitClip = new THREE.AnimationClip('sit', 2.4, [
      new THREE.VectorKeyframeTrack('Hips.position', [0, 1.2, 2.4], [0, 0.48, -0.02, 0, 0.49, -0.02, 0, 0.48, -0.02]),
      quatTrack('Spine', [0, 2.4], [[-0.08, 0, 0], [-0.08, 0, 0]]),
      quatTrack('Chest', [0, 1.2, 2.4], [[-0.06, 0.02, 0], [-0.09, 0.02, 0], [-0.06, 0.02, 0]]),
      quatTrack('Head', [0, 1.2, 2.4], [[0.08, -0.04, 0], [0.06, 0.06, 0], [0.08, -0.04, 0]]),
      quatTrack('LeftUpLeg', [0, 2.4], [[-1.44, 0, 0.06], [-1.44, 0, 0.06]]),
      quatTrack('LeftLeg', [0, 2.4], [[1.48, 0, 0], [1.48, 0, 0]]),
      quatTrack('LeftFoot', [0, 2.4], [[-0.04, 0, 0], [-0.04, 0, 0]]),
      quatTrack('RightUpLeg', [0, 2.4], [[-1.44, 0, -0.06], [-1.44, 0, -0.06]]),
      quatTrack('RightLeg', [0, 2.4], [[1.48, 0, 0], [1.48, 0, 0]]),
      quatTrack('RightFoot', [0, 2.4], [[-0.04, 0, 0], [-0.04, 0, 0]]),
      quatTrack('LeftArm', [0, 2.4], [[-0.28, 0, 0.12], [-0.28, 0, 0.12]]),
      quatTrack('LeftForeArm', [0, 2.4], [[-0.64, 0, 0], [-0.64, 0, 0]]),
      quatTrack('RightArm', [0, 2.4], [[-0.28, 0, -0.12], [-0.28, 0, -0.12]]),
      quatTrack('RightForeArm', [0, 2.4], [[-0.64, 0, 0], [-0.64, 0, 0]]),
    ]);

    this.actions = {
      idle: this.mixer.clipAction(idleClip),
      walk: this.mixer.clipAction(walkClip),
      run: this.mixer.clipAction(runClip),
      jump: this.mixer.clipAction(jumpClip),
      crouch: this.mixer.clipAction(crouchClip),
      crouchWalk: this.mixer.clipAction(crouchWalkClip),
      sit: this.mixer.clipAction(sitClip),
      punch1: this.mixer.clipAction(punch1Clip),
      punch2: this.mixer.clipAction(punch2Clip),
    };

    this.actions.punch1.setLoop(THREE.LoopOnce, 1);
    this.actions.punch1.clampWhenFinished = false;
    this.actions.punch2.setLoop(THREE.LoopOnce, 1);
    this.actions.punch2.clampWhenFinished = false;
    this.actions.jump.setLoop(THREE.LoopOnce, 1);
    this.actions.jump.clampWhenFinished = true;

    this.actions.idle.play();

    // Load real 3D human GLB + motion-captured movement animations from the internet
    this.readyPromise = loadExternalHumanHero(maxAnisotropy)
      .then((loaded) => {
        if (this.disposed) {
          loaded.mixer.stopAllAction();
          return;
        }
        this.externalHero = loaded;
        this.skeletonHelper.visible = false;
        loaded.skeletonHelper.visible = this.showRig;
        this.group.add(loaded.root);
        this.proceduralGroup.visible = false;

        this.activeCombatAction = null;
        this.combatTimer = 0;
        this.skeletonHelper = loaded.skeletonHelper;
        this.mixer = loaded.mixer;
        this.actions = loaded.actions;

        this.actions[this.currentBaseState].reset().play();
      })
      .catch((err) => {
        console.warn('External hero model unavailable, keeping fallback rig:', err);
      });
  }

  public setShowRig(show: boolean): void {
    this.showRig = show;
    this.skeletonHelper.visible = show;
  }

  public dispose(): void {
    this.disposed = true;
    this.mixer.stopAllAction();
    this.externalHero?.mixer.stopAllAction();
  }

  public triggerCombatCombo(): void {
    const nextAction = this.comboStep % 2 === 0 ? this.actions.punch1 : this.actions.punch2;
    this.comboStep += 1;

    const fromAction = this.activeCombatAction ?? this.actions[this.currentBaseState];
    this.activeCombatAction = nextAction;
    this.combatTimer = 0.36;

    nextAction.reset();
    nextAction.play();
    fromAction.crossFadeTo(nextAction, 0.06, false);
  }

  public setMotionState(state: HeroAnimState, dt: number): void {
    if (state === 'combat') {
      this.mixer.update(dt);
      return;
    }

    if (this.activeCombatAction) {
      this.combatTimer -= dt;
      if (this.combatTimer <= 0) {
        const prevCombat = this.activeCombatAction;
        this.activeCombatAction = null;
        const targetAct = this.actions[state];
        targetAct.reset();
        targetAct.play();
        prevCombat.crossFadeTo(targetAct, 0.12, true);
        this.currentBaseState = state;
      }
      this.mixer.update(dt);
      return;
    }

    if (state !== this.currentBaseState) {
      const prevAct = this.actions[this.currentBaseState];
      const nextAct = this.actions[state];
      nextAct.reset();
      nextAct.play();
      prevAct.crossFadeTo(nextAct, 0.14, true);
      this.currentBaseState = state;
    }

    this.mixer.update(dt);
  }
}
