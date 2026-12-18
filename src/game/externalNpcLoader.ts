import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { RpmWardrobeOptions, applyRpmWardrobe } from './rpmWardrobe';

THREE.Cache.enabled = true;

export type NpcBaseRig = 'masculine' | 'feminine';
export type NpcRole =
  | 'hero'
  | 'man'
  | 'woman'
  | 'police_man'
  | 'police_woman'
  | 'kid_boy'
  | 'kid_girl'
  | 'elder_man'
  | 'elder_woman'
  | 'doctor'
  | 'nurse'
  | 'chef'
  | 'barista'
  | 'cashier'
  | 'dj';

export type NpcAnimState = 'idle' | 'walk' | 'run' | 'drive' | 'sit' | 'fight';

export interface ExternalNpcInstance {
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Record<NpcAnimState, THREE.AnimationAction>;
  currentState: NpcAnimState;
  walkSpeed: number;
  dispose: () => void;
}

interface NpcTemplate {
  rig: NpcBaseRig;
  model: THREE.Object3D;
  targetHeight: number;
  clips: {
    idle: THREE.AnimationClip;
    walk: THREE.AnimationClip;
    run: THREE.AnimationClip;
    drive: THREE.AnimationClip;
    sit: THREE.AnimationClip;
    fight: THREE.AnimationClip;
  };
}

const RPM_M_CDN =
  'https://cdn.jsdelivr.net/gh/readyplayerme/animation-library@master/masculine/glb';
const RPM_M_RAW =
  'https://raw.githubusercontent.com/readyplayerme/animation-library/master/masculine/glb';
const RPM_F_CDN =
  'https://cdn.jsdelivr.net/gh/readyplayerme/animation-library@master/feminine/glb';
const RPM_F_RAW =
  'https://raw.githubusercontent.com/readyplayerme/animation-library/master/feminine/glb';

const templatePromises = new Map<NpcBaseRig, Promise<NpcTemplate>>();

function loadGlbPair(loader: GLTFLoader, primary: string, fallback: string) {
  return loader.loadAsync(primary).catch(() => loader.loadAsync(fallback));
}

function sanitizeInPlaceClip(
  source: THREE.AnimationClip,
  name: string
): THREE.AnimationClip {
  const clip = source.clone();
  clip.name = name;

  for (const track of clip.tracks) {
    if (track.name === 'Hips.position') {
      const vals = track.values;
      for (let i = 0; i < vals.length; i += 3) {
        vals[i] = 0;
        vals[i + 2] = 0;
      }
    }
  }
  return clip;
}

/**
 * Solves a seated driving posture (bent hips/knees + hands forward on wheel)
 * in character world space on top of the model's idle frame-0 pose.
 */
function buildSeatedDrivingClip(
  model: THREE.Object3D,
  idleClip: THREE.AnimationClip
): THREE.AnimationClip {
  const boneNames = [
    'Hips',
    'Spine',
    'Spine1',
    'Spine2',
    'Head',
    'LeftArm',
    'LeftForeArm',
    'RightArm',
    'RightForeArm',
    'LeftUpLeg',
    'LeftLeg',
    'RightUpLeg',
    'RightLeg',
  ];

  const boneMap = new Map<string, THREE.Object3D>();
  model.traverse((obj) => {
    if (boneNames.includes(obj.name)) {
      boneMap.set(obj.name, obj);
    }
  });

  const savedQuats = new Map<string, THREE.Quaternion>();
  for (const name of boneNames) {
    const bone = boneMap.get(name);
    if (!bone) continue;
    savedQuats.set(name, bone.quaternion.clone());

    const track = idleClip.tracks.find((t) => t.name === `${name}.quaternion`);
    if (track && track.values.length >= 4) {
      bone.quaternion.set(
        track.values[0],
        track.values[1],
        track.values[2],
        track.values[3]
      );
    }
  }
  model.updateMatrixWorld(true);

  const applyWorldDelta = (name: string, euler: [number, number, number]) => {
    const bone = boneMap.get(name);
    if (!bone || !bone.parent) return;
    model.updateMatrixWorld(true);
    const parentWorldQ = new THREE.Quaternion();
    bone.parent.getWorldQuaternion(parentWorldQ);
    const boneWorldQ = new THREE.Quaternion();
    bone.getWorldQuaternion(boneWorldQ);
    const deltaQ = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(euler[0], euler[1], euler[2], 'XYZ')
    );
    const targetWorldQ = deltaQ.multiply(boneWorldQ);
    bone.quaternion.copy(parentWorldQ).invert().multiply(targetWorldQ);
    model.updateMatrixWorld(true);
  };

  applyWorldDelta('Spine', [-0.14, 0, 0]);
  applyWorldDelta('Head', [0.14, 0, 0]);
  applyWorldDelta('LeftUpLeg', [-1.42, 0.08, 0]);
  applyWorldDelta('LeftLeg', [1.4, 0, 0]);
  applyWorldDelta('RightUpLeg', [-1.42, -0.08, 0]);
  applyWorldDelta('RightLeg', [1.4, 0, 0]);
  applyWorldDelta('LeftArm', [-1.05, -0.18, 0]);
  applyWorldDelta('LeftForeArm', [-0.52, 0, 0]);
  applyWorldDelta('RightArm', [-1.05, 0.18, 0]);
  applyWorldDelta('RightForeArm', [-0.52, 0, 0]);

  const tracks: THREE.KeyframeTrack[] = [];
  for (const name of boneNames) {
    const bone = boneMap.get(name);
    if (!bone) continue;
    const q = bone.quaternion;
    tracks.push(
      new THREE.QuaternionKeyframeTrack(
        `${name}.quaternion`,
        [0, 1],
        [q.x, q.y, q.z, q.w, q.x, q.y, q.z, q.w]
      )
    );
  }

  for (const [name, q] of savedQuats.entries()) {
    const bone = boneMap.get(name);
    if (bone) bone.quaternion.copy(q);
  }
  model.updateMatrixWorld(true);

  return new THREE.AnimationClip('drive', 1.0, tracks);
}

/**
 * Solves a relaxed seated cafe/dining chair posture (bent hips/knees + hands near lap/table).
 */
function buildSeatedChairClip(
  model: THREE.Object3D,
  idleClip: THREE.AnimationClip
): THREE.AnimationClip {
  const boneNames = [
    'Hips',
    'Spine',
    'Spine1',
    'Spine2',
    'Head',
    'LeftArm',
    'LeftForeArm',
    'RightArm',
    'RightForeArm',
    'LeftUpLeg',
    'LeftLeg',
    'RightUpLeg',
    'RightLeg',
  ];

  const boneMap = new Map<string, THREE.Object3D>();
  model.traverse((obj) => {
    if (boneNames.includes(obj.name)) {
      boneMap.set(obj.name, obj);
    }
  });

  const savedQuats = new Map<string, THREE.Quaternion>();
  for (const name of boneNames) {
    const bone = boneMap.get(name);
    if (!bone) continue;
    savedQuats.set(name, bone.quaternion.clone());

    const track = idleClip.tracks.find((t) => t.name === `${name}.quaternion`);
    if (track && track.values.length >= 4) {
      bone.quaternion.set(
        track.values[0],
        track.values[1],
        track.values[2],
        track.values[3]
      );
    }
  }
  model.updateMatrixWorld(true);

  const applyWorldDelta = (name: string, euler: [number, number, number]) => {
    const bone = boneMap.get(name);
    if (!bone || !bone.parent) return;
    model.updateMatrixWorld(true);
    const parentWorldQ = new THREE.Quaternion();
    bone.parent.getWorldQuaternion(parentWorldQ);
    const boneWorldQ = new THREE.Quaternion();
    bone.getWorldQuaternion(boneWorldQ);
    const deltaQ = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(euler[0], euler[1], euler[2], 'XYZ')
    );
    const targetWorldQ = deltaQ.multiply(boneWorldQ);
    bone.quaternion.copy(parentWorldQ).invert().multiply(targetWorldQ);
    model.updateMatrixWorld(true);
  };

  applyWorldDelta('Spine', [-0.08, 0, 0]);
  applyWorldDelta('Head', [0.06, 0, 0]);
  applyWorldDelta('LeftUpLeg', [-1.48, 0.08, 0]);
  applyWorldDelta('LeftLeg', [1.46, 0, 0]);
  applyWorldDelta('RightUpLeg', [-1.48, -0.08, 0]);
  applyWorldDelta('RightLeg', [1.46, 0, 0]);
  applyWorldDelta('LeftArm', [-0.38, 0.14, 0.12]);
  applyWorldDelta('LeftForeArm', [-0.62, 0.08, 0]);
  applyWorldDelta('RightArm', [-0.38, -0.14, -0.12]);
  applyWorldDelta('RightForeArm', [-0.62, -0.08, 0]);

  const tracks: THREE.KeyframeTrack[] = [];
  const hipsTrack = idleClip.tracks.find((t) => t.name === 'Hips.position');
  const standHipY = hipsTrack && hipsTrack.values.length >= 2 ? hipsTrack.values[1] : 0.96;
  const sitHipY = Math.max(0.47, standHipY * 0.505);
  tracks.push(
    new THREE.VectorKeyframeTrack(
      'Hips.position',
      [0, 1],
      [0, sitHipY, -0.02, 0, sitHipY, -0.02]
    )
  );

  for (const name of boneNames) {
    const bone = boneMap.get(name);
    if (!bone) continue;
    const q = bone.quaternion;
    tracks.push(
      new THREE.QuaternionKeyframeTrack(
        `${name}.quaternion`,
        [0, 1],
        [q.x, q.y, q.z, q.w, q.x, q.y, q.z, q.w]
      )
    );
  }

  for (const [name, q] of savedQuats.entries()) {
    const bone = boneMap.get(name);
    if (bone) bone.quaternion.copy(q);
  }
  model.updateMatrixWorld(true);

  return new THREE.AnimationClip('sit', 1.0, tracks);
}

/**
 * Solves an alternating left/right street-fight jab/guard loop in character world space.
 */
function buildFightClip(
  model: THREE.Object3D,
  idleClip: THREE.AnimationClip
): THREE.AnimationClip {
  const boneNames = [
    'Hips',
    'Spine',
    'Spine1',
    'Head',
    'LeftArm',
    'LeftForeArm',
    'RightArm',
    'RightForeArm',
    'LeftUpLeg',
    'LeftLeg',
    'RightUpLeg',
    'RightLeg',
  ];

  const boneMap = new Map<string, THREE.Object3D>();
  model.traverse((obj) => {
    if (boneNames.includes(obj.name)) {
      boneMap.set(obj.name, obj);
    }
  });

  const baseIdleQuats = new Map<string, THREE.Quaternion>();
  for (const name of boneNames) {
    const bone = boneMap.get(name);
    if (!bone) continue;
    const track = idleClip.tracks.find((t) => t.name === `${name}.quaternion`);
    if (track && track.values.length >= 4) {
      baseIdleQuats.set(
        name,
        new THREE.Quaternion(track.values[0], track.values[1], track.values[2], track.values[3])
      );
    } else {
      baseIdleQuats.set(name, bone.quaternion.clone());
    }
  }

  const savedQuats = new Map<string, THREE.Quaternion>();
  for (const name of boneNames) {
    const bone = boneMap.get(name);
    if (bone) savedQuats.set(name, bone.quaternion.clone());
  }

  const poseBuffers = new Map<string, number[]>();
  for (const name of boneNames) {
    if (boneMap.has(name)) poseBuffers.set(name, []);
  }

  const applyWorldDelta = (name: string, euler: [number, number, number]) => {
    const bone = boneMap.get(name);
    if (!bone || !bone.parent) return;
    model.updateMatrixWorld(true);
    const parentWorldQ = new THREE.Quaternion();
    bone.parent.getWorldQuaternion(parentWorldQ);
    const boneWorldQ = new THREE.Quaternion();
    bone.getWorldQuaternion(boneWorldQ);
    const deltaQ = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(euler[0], euler[1], euler[2], 'XYZ')
    );
    const targetWorldQ = deltaQ.multiply(boneWorldQ);
    bone.quaternion.copy(parentWorldQ).invert().multiply(targetWorldQ);
    model.updateMatrixWorld(true);
  };

  const sampleKeyframe = (deltas: Record<string, [number, number, number]>) => {
    for (const name of boneNames) {
      const bone = boneMap.get(name);
      const base = baseIdleQuats.get(name);
      if (bone && base) bone.quaternion.copy(base);
    }
    model.updateMatrixWorld(true);
    for (const name of boneNames) {
      const d = deltas[name];
      if (d) applyWorldDelta(name, d);
    }
    for (const name of boneNames) {
      const bone = boneMap.get(name);
      const buf = poseBuffers.get(name);
      if (bone && buf) {
        const q = bone.quaternion;
        buf.push(q.x, q.y, q.z, q.w);
      }
    }
  };

  const guardBase: Record<string, [number, number, number]> = {
    Hips: [0, 0.16, 0],
    Spine: [0.1, -0.08, 0],
    Head: [-0.06, -0.06, 0],
    LeftUpLeg: [-0.22, 0.12, 0.08],
    LeftLeg: [0.28, 0, 0],
    RightUpLeg: [0.14, -0.1, -0.08],
    RightLeg: [0.22, 0, 0],
    LeftArm: [-0.95, 0.25, 0.22],
    LeftForeArm: [-1.15, 0.15, 0],
    RightArm: [-0.9, -0.25, -0.22],
    RightForeArm: [-1.15, -0.15, 0],
  };

  const leftPunch: Record<string, [number, number, number]> = {
    ...guardBase,
    Spine: [0.14, -0.34, 0],
    LeftArm: [-1.45, -0.1, 0.05],
    LeftForeArm: [-0.15, 0, 0],
    RightArm: [-0.95, -0.32, -0.25],
    RightForeArm: [-1.25, -0.2, 0],
  };

  const rightPunch: Record<string, [number, number, number]> = {
    ...guardBase,
    Spine: [0.14, 0.34, 0],
    RightArm: [-1.48, 0.1, -0.05],
    RightForeArm: [-0.12, 0, 0],
    LeftArm: [-0.95, 0.32, 0.25],
    LeftForeArm: [-1.25, 0.2, 0],
  };

  sampleKeyframe(guardBase);
  sampleKeyframe(leftPunch);
  sampleKeyframe(guardBase);
  sampleKeyframe(rightPunch);
  sampleKeyframe(guardBase);

  const times = [0, 0.18, 0.36, 0.56, 0.76];
  const tracks: THREE.KeyframeTrack[] = [];
  for (const name of boneNames) {
    const buf = poseBuffers.get(name);
    if (buf && buf.length === times.length * 4) {
      tracks.push(new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, times, buf));
    }
  }

  for (const [name, q] of savedQuats.entries()) {
    const bone = boneMap.get(name);
    if (bone) bone.quaternion.copy(q);
  }
  model.updateMatrixWorld(true);

  return new THREE.AnimationClip('fight', 0.76, tracks);
}

async function buildTemplate(
  rig: NpcBaseRig,
  maxAnisotropy: number
): Promise<NpcTemplate> {
  const loader = new GLTFLoader();
  loader.setCrossOrigin('anonymous');

  const isFem = rig === 'feminine';
  const cdn = isFem ? RPM_F_CDN : RPM_M_CDN;
  const raw = isFem ? RPM_F_RAW : RPM_M_RAW;

  const [avatar, idleG, walkG, runG] = await Promise.all([
    loadGlbPair(
      loader,
      `${cdn}/${isFem ? 'Feminine_TPose.glb' : 'Masculine_TPose.glb'}`,
      `${raw}/${isFem ? 'Feminine_TPose.glb' : 'Masculine_TPose.glb'}`
    ),
    loadGlbPair(
      loader,
      `${cdn}/idle/${isFem ? 'F_Standing_Idle_001.glb' : 'M_Standing_Idle_001.glb'}`,
      `${raw}/idle/${isFem ? 'F_Standing_Idle_001.glb' : 'M_Standing_Idle_001.glb'}`
    ),
    loadGlbPair(
      loader,
      `${cdn}/locomotion/${isFem ? 'F_Walk_002.glb' : 'M_Walk_001.glb'}`,
      `${raw}/locomotion/${isFem ? 'F_Walk_002.glb' : 'M_Walk_001.glb'}`
    ),
    loadGlbPair(
      loader,
      `${cdn}/locomotion/${isFem ? 'F_Run_001.glb' : 'M_Run_001.glb'}`,
      `${raw}/locomotion/${isFem ? 'F_Run_001.glb' : 'M_Run_001.glb'}`
    ),
  ]);

  const model = avatar.scene;
  model.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (!mat) continue;
        const stdMat = mat as THREE.MeshStandardMaterial;
        if (stdMat.map) {
          stdMat.map.colorSpace = THREE.SRGBColorSpace;
          stdMat.map.anisotropy = maxAnisotropy;
          stdMat.map.needsUpdate = true;
        }
        if (typeof stdMat.envMapIntensity === 'number') {
          stdMat.envMapIntensity = 0.8;
        }
        stdMat.needsUpdate = true;
      }
    }
  });

  const idleClip = sanitizeInPlaceClip(idleG.animations[0], 'idle');
  const walkClip = sanitizeInPlaceClip(walkG.animations[0], 'walk');
  const runClip = sanitizeInPlaceClip(runG.animations[0], 'run');
  const driveClip = buildSeatedDrivingClip(model, idleClip);
  const sitClip = buildSeatedChairClip(model, idleClip);
  const fightClip = buildFightClip(model, idleClip);

  return {
    rig,
    model,
    targetHeight: isFem ? 1.72 : 1.81,
    clips: {
      idle: idleClip,
      walk: walkClip,
      run: runClip,
      drive: driveClip,
      sit: sitClip,
      fight: fightClip,
    },
  };
}

function getBaseTemplate(
  rig: NpcBaseRig,
  maxAnisotropy: number
): Promise<NpcTemplate> {
  const existing = templatePromises.get(rig);
  if (existing) return existing;

  const promise = buildTemplate(rig, maxAnisotropy).catch((err) => {
    templatePromises.delete(rig);
    throw err;
  });
  templatePromises.set(rig, promise);
  return promise;
}

const ADULT_MALE_SHIRTS = [0x334155, 0x0f766e, 0x7c2d12, 0x1d4ed8, 0x4b5563];
const ADULT_FEMALE_SHIRTS = [0xe11d48, 0x0284c7, 0x059669, 0x9333ea, 0xd97706];
const KID_SHIRTS = [0x0ea5e9, 0xf59e0b, 0x10b981, 0xf43f5e, 0x8b5cf6];
const ELDER_COATS = [0x78716c, 0x92400e, 0x475569, 0x57534e];
const CASUAL_PANTS = [0x1e293b, 0x334155, 0x3f3f46, 0x475569];

function getRoleConfig(
  role: NpcRole,
  variant: number
): {
  baseRig: NpcBaseRig;
  heightFactor: number;
  timeScale: number;
  walkSpeed: number;
  wardrobe: RpmWardrobeOptions;
} {
  switch (role) {
    case 'hero':
      return {
        baseRig: 'masculine',
        heightFactor: 1.01,
        timeScale: 1.05,
        walkSpeed: 2.1,
        wardrobe: {
          isFeminine: false,
          shirtColor: 0xb91c1c,
          shirtStrength: 0.94,
          pantsColor: 0x1e293b,
          pantsStrength: 0.9,
          shoeColor: 0xe2e8f0,
          shoeStrength: 0.85,
          accessory: 'hero',
        },
      };

    case 'police_man':
    case 'police_woman': {
      const isFem = role === 'police_woman';
      return {
        baseRig: isFem ? 'feminine' : 'masculine',
        heightFactor: 1.0,
        timeScale: 1.04,
        walkSpeed: 2.15,
        wardrobe: {
          isFeminine: isFem,
          shirtColor: 0x1e3a8a,
          shirtStrength: 0.95,
          pantsColor: 0x0f172a,
          pantsStrength: 0.94,
          shoeColor: 0x111827,
          shoeStrength: 0.9,
          accessory: 'police',
        },
      };
    }

    case 'kid_boy':
    case 'kid_girl': {
      const isFem = role === 'kid_girl';
      const shirt = KID_SHIRTS[variant % KID_SHIRTS.length];
      return {
        baseRig: isFem ? 'feminine' : 'masculine',
        heightFactor: 0.74 + (variant % 3) * 0.025,
        timeScale: 1.24,
        walkSpeed: 2.3,
        wardrobe: {
          isFeminine: isFem,
          shirtColor: shirt,
          shirtStrength: 0.92,
          pantsColor: 0x1d4ed8,
          pantsStrength: 0.84,
          shoeColor: 0xf8fafc,
          shoeStrength: 0.85,
          headScale: 1.16,
          accessory: 'kid',
          accessoryColor: shirt,
        },
      };
    }

    case 'elder_man':
    case 'elder_woman': {
      const isFem = role === 'elder_woman';
      return {
        baseRig: isFem ? 'feminine' : 'masculine',
        heightFactor: 0.95,
        timeScale: 0.8,
        walkSpeed: 1.48,
        wardrobe: {
          isFeminine: isFem,
          shirtColor: ELDER_COATS[variant % ELDER_COATS.length],
          shirtStrength: 0.9,
          pantsColor: 0x334155,
          pantsStrength: 0.9,
          shoeColor: 0x292524,
          shoeStrength: 0.85,
          hairColor: 0xcbd5e1,
          hairStrength: 0.9,
          accessory: 'elder',
        },
      };
    }

    case 'doctor':
      return {
        baseRig: variant % 2 === 1 ? 'feminine' : 'masculine',
        heightFactor: 1.0,
        timeScale: 1.0,
        walkSpeed: 2.08,
        wardrobe: {
          isFeminine: variant % 2 === 1,
          shirtColor: 0xf8fafc,
          shirtStrength: 0.94,
          pantsColor: 0x0f766e,
          pantsStrength: 0.9,
          shoeColor: 0xe2e8f0,
          shoeStrength: 0.85,
          accessory: 'elder',
        },
      };

    case 'nurse':
      return {
        baseRig: 'feminine',
        heightFactor: 0.98,
        timeScale: 1.02,
        walkSpeed: 2.05,
        wardrobe: {
          isFeminine: true,
          shirtColor: 0x0ea5e9,
          shirtStrength: 0.93,
          pantsColor: 0x0369a1,
          pantsStrength: 0.9,
          shoeColor: 0xf8fafc,
          shoeStrength: 0.88,
          accessory: 'none',
        },
      };

    case 'chef':
      return {
        baseRig: variant % 2 === 1 ? 'feminine' : 'masculine',
        heightFactor: 0.99,
        timeScale: 1.02,
        walkSpeed: 2.02,
        wardrobe: {
          isFeminine: variant % 2 === 1,
          shirtColor: 0xfef3c7,
          shirtStrength: 0.92,
          pantsColor: 0x1e293b,
          pantsStrength: 0.9,
          shoeColor: 0x111827,
          shoeStrength: 0.88,
          accessory: 'none',
        },
      };

    case 'barista':
      return {
        baseRig: variant % 2 === 1 ? 'feminine' : 'masculine',
        heightFactor: 0.98,
        timeScale: 1.04,
        walkSpeed: 2.04,
        wardrobe: {
          isFeminine: variant % 2 === 1,
          shirtColor: 0x78350f,
          shirtStrength: 0.92,
          pantsColor: 0x1c1917,
          pantsStrength: 0.9,
          shoeColor: 0x292524,
          shoeStrength: 0.86,
          accessory: 'none',
        },
      };

    case 'cashier':
      return {
        baseRig: variant % 2 === 1 ? 'feminine' : 'masculine',
        heightFactor: 0.99,
        timeScale: 1.0,
        walkSpeed: 2.0,
        wardrobe: {
          isFeminine: variant % 2 === 1,
          shirtColor: 0xc2410c,
          shirtStrength: 0.92,
          pantsColor: 0x1e293b,
          pantsStrength: 0.9,
          shoeColor: 0x111827,
          shoeStrength: 0.86,
          accessory: 'none',
        },
      };

    case 'dj':
      return {
        baseRig: 'masculine',
        heightFactor: 1.01,
        timeScale: 1.08,
        walkSpeed: 2.15,
        wardrobe: {
          isFeminine: false,
          shirtColor: 0x9333ea,
          shirtStrength: 0.94,
          pantsColor: 0x0f172a,
          pantsStrength: 0.92,
          shoeColor: 0xfacc15,
          shoeStrength: 0.86,
          accessory: 'sunglasses',
        },
      };

    case 'woman':
      return {
        baseRig: 'feminine',
        heightFactor: 0.98 + (variant % 3) * 0.02,
        timeScale: 1.02 + (variant % 4) * 0.04,
        walkSpeed: 2.0,
        wardrobe: {
          isFeminine: true,
          shirtColor: ADULT_FEMALE_SHIRTS[variant % ADULT_FEMALE_SHIRTS.length],
          shirtStrength: 0.9,
          pantsColor: CASUAL_PANTS[variant % CASUAL_PANTS.length],
          pantsStrength: 0.88,
          shoeColor: 0x1e293b,
          shoeStrength: 0.8,
          accessory: variant % 3 === 0 ? 'sunglasses' : 'none',
        },
      };

    case 'man':
    default:
      return {
        baseRig: 'masculine',
        heightFactor: 0.99 + (variant % 3) * 0.02,
        timeScale: 0.98 + (variant % 4) * 0.04,
        walkSpeed: 2.05,
        wardrobe: {
          isFeminine: false,
          shirtColor: ADULT_MALE_SHIRTS[variant % ADULT_MALE_SHIRTS.length],
          shirtStrength: 0.9,
          pantsColor: CASUAL_PANTS[(variant + 1) % CASUAL_PANTS.length],
          pantsStrength: 0.88,
          shoeColor: 0x334155,
          shoeStrength: 0.8,
          accessory: variant % 2 === 0 ? 'sunglasses' : 'none',
        },
      };
  }
}

export async function spawnExternalNpcInstance(
  role: NpcRole,
  maxAnisotropy: number,
  options?: {
    variantIndex?: number;
    initialState?: NpcAnimState;
    startOffset?: number;
    castShadow?: boolean;
  }
): Promise<ExternalNpcInstance> {
  const variant = options?.variantIndex ?? 0;
  const shouldCastShadow = options?.castShadow ?? true;
  const cfg = getRoleConfig(role, variant);
  const template = await getBaseTemplate(cfg.baseRig, maxAnisotropy);
  const cloned = SkeletonUtils.clone(template.model);

  const createdMaterials = applyRpmWardrobe(cloned, cfg.wardrobe);

  cloned.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = shouldCastShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
  });

  const mixer = new THREE.AnimationMixer(cloned);
  const actions: Record<NpcAnimState, THREE.AnimationAction> = {
    idle: mixer.clipAction(template.clips.idle),
    walk: mixer.clipAction(template.clips.walk),
    run: mixer.clipAction(template.clips.run),
    drive: mixer.clipAction(template.clips.drive),
    sit: mixer.clipAction(template.clips.sit),
    fight: mixer.clipAction(template.clips.fight),
  };

  // Measure height in standing idle pose so feet sit flush at y = 0
  actions.idle.play();
  mixer.update(0);

  cloned.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(cloned);
  const size = box.getSize(new THREE.Vector3());
  const desiredHeight = template.targetHeight * cfg.heightFactor;
  const uniformScale = size.y > 0.15 ? desiredHeight / size.y : 1;

  cloned.scale.multiplyScalar(uniformScale);
  cloned.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(cloned);
  cloned.position.y -= scaledBox.min.y;
  cloned.updateMatrixWorld(true);

  const root = new THREE.Group();
  root.add(cloned);

  actions.walk.timeScale = cfg.timeScale;
  actions.run.timeScale = cfg.timeScale * 1.12;

  const initial = options?.initialState ?? 'walk';
  if (initial !== 'idle') {
    actions.idle.stop();
    const startAct = actions[initial];
    startAct.reset().play();
    if (options?.startOffset) {
      startAct.time =
        options.startOffset % Math.max(0.2, startAct.getClip().duration);
    }
    mixer.update(0);
  } else if (options?.startOffset) {
    actions.idle.time =
      options.startOffset % Math.max(0.2, actions.idle.getClip().duration);
    mixer.update(0);
  }

  return {
    root,
    mixer,
    actions,
    currentState: initial,
    walkSpeed: cfg.walkSpeed,
    dispose: () => {
      mixer.stopAllAction();
      createdMaterials.forEach((m) => m.dispose());
    },
  };
}

export function setExternalNpcAnimState(
  inst: ExternalNpcInstance,
  nextState: NpcAnimState,
  dt: number
): void {
  if (inst.currentState !== nextState) {
    const prev = inst.actions[inst.currentState];
    const next = inst.actions[nextState];
    next.reset().play();
    prev.crossFadeTo(next, 0.18, true);
    inst.currentState = nextState;
  }
  inst.mixer.update(dt);
}
