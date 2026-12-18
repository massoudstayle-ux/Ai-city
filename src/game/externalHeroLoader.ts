import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { applyRpmWardrobe } from './rpmWardrobe';

THREE.Cache.enabled = true;

const RPM_CDN_BASE =
  'https://cdn.jsdelivr.net/gh/readyplayerme/animation-library@master/masculine/glb';
const RPM_RAW_BASE =
  'https://raw.githubusercontent.com/readyplayerme/animation-library/master/masculine/glb';

export type ExternalAnimKey =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'crouch'
  | 'crouchWalk'
  | 'sit'
  | 'punch1'
  | 'punch2';

export interface LoadedExternalHero {
  root: THREE.Group;
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  skeletonHelper: THREE.SkeletonHelper;
  actions: Record<ExternalAnimKey, THREE.AnimationAction>;
}

const ANIM_PATHS: Record<'idle' | 'walk' | 'run' | 'jump' | 'crouchWalk', string> = {
  idle: 'idle/M_Standing_Idle_001.glb',
  walk: 'locomotion/M_Walk_001.glb',
  run: 'locomotion/M_Run_001.glb',
  jump: 'locomotion/M_Run_Jump_001.glb',
  crouchWalk: 'locomotion/M_Crouch_Walk_003.glb',
};

function loadGlbWithFallback(loader: GLTFLoader, relativePath: string) {
  const primaryUrl = `${RPM_CDN_BASE}/${relativePath}`;
  const fallbackUrl = `${RPM_RAW_BASE}/${relativePath}`;
  return loader.loadAsync(primaryUrl).catch(() => loader.loadAsync(fallbackUrl));
}

/**
 * Strips horizontal XZ root motion from Mixamo/RPM Hips translation tracks
 * so the character stays synced to the game's physics capsule while keeping vertical bob.
 */
function sanitizeLocomotionClip(
  sourceClip: THREE.AnimationClip,
  name: string,
  opts?: { jumpHeightCompress?: boolean }
): THREE.AnimationClip {
  const clip = sourceClip.clone();
  clip.name = name;

  for (const track of clip.tracks) {
    if (track.name === 'Hips.position') {
      const vals = track.values;
      for (let i = 0; i < vals.length; i += 3) {
        vals[i] = 0; // X in-place
        vals[i + 2] = 0; // Z in-place
        if (opts?.jumpHeightCompress) {
          // Soften vertical hip displacement so game jump physics & pose tuck combine cleanly
          vals[i + 1] = 0.9 + (vals[i + 1] - 0.82) * 0.45;
        }
      }
    }
  }

  return clip;
}

/**
 * Extracts a stationary crouch idle clip with subtle chest breathing from frame 0 of crouchWalk.
 */
function buildCrouchIdleClip(crouchWalkClip: THREE.AnimationClip): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = [];
  const duration = 2.0;

  for (const track of crouchWalkClip.tracks) {
    if (track instanceof THREE.QuaternionKeyframeTrack) {
      const q0 = [track.values[0], track.values[1], track.values[2], track.values[3]];
      if (track.name === 'Spine1.quaternion' || track.name === 'Spine2.quaternion') {
        const baseQ = new THREE.Quaternion(q0[0], q0[1], q0[2], q0[3]);
        const breathDelta = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.028, 0, 0));
        const midQ = baseQ.clone().multiply(breathDelta);
        tracks.push(
          new THREE.QuaternionKeyframeTrack(
            track.name,
            [0, 1.0, duration],
            [
              baseQ.x, baseQ.y, baseQ.z, baseQ.w,
              midQ.x, midQ.y, midQ.z, midQ.w,
              baseQ.x, baseQ.y, baseQ.z, baseQ.w,
            ]
          )
        );
      } else {
        tracks.push(
          new THREE.QuaternionKeyframeTrack(
            track.name,
            [0, duration],
            [q0[0], q0[1], q0[2], q0[3], q0[0], q0[1], q0[2], q0[3]]
          )
        );
      }
    } else if (track instanceof THREE.VectorKeyframeTrack && track.name === 'Hips.position') {
      const y0 = track.values[1];
      tracks.push(
        new THREE.VectorKeyframeTrack(
          'Hips.position',
          [0, 1.0, duration],
          [0, y0, 0, 0, y0 + 0.014, 0, 0, y0, 0]
        )
      );
    }
  }

  return new THREE.AnimationClip('crouch', duration, tracks);
}

/**
 * Builds a relaxed seated-on-bench clip from the standing idle pose using world-space deltas
 * so thighs extend forward, knees bend ~90deg downward, and torso leans comfortably back.
 */
function buildSeatedBenchClip(
  model: THREE.Object3D,
  idleClip: THREE.AnimationClip
): THREE.AnimationClip {
  const boneNames = [
    'Hips',
    'Spine',
    'Spine1',
    'Spine2',
    'Neck',
    'Head',
    'LeftShoulder',
    'LeftArm',
    'LeftForeArm',
    'RightShoulder',
    'RightArm',
    'RightForeArm',
    'LeftUpLeg',
    'LeftLeg',
    'LeftFoot',
    'RightUpLeg',
    'RightLeg',
    'RightFoot',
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

  const restoreIdlePose = () => {
    for (const [name, q] of baseIdleQuats.entries()) {
      const bone = boneMap.get(name);
      if (bone) bone.quaternion.copy(q);
    }
    model.updateMatrixWorld(true);
  };

  const applyWorldDelta = (boneName: string, euler: [number, number, number]) => {
    const bone = boneMap.get(boneName);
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

  const applyOrder = [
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
    'LeftFoot',
    'RightUpLeg',
    'RightLeg',
    'RightFoot',
  ];

  const keyframes: Array<{
    time: number;
    deltas: Partial<Record<string, [number, number, number]>>;
  }> = [
    {
      time: 0,
      deltas: {
        Spine: [-0.08, 0, 0],
        Spine1: [-0.06, 0, 0],
        Head: [0.09, -0.04, 0],
        LeftArm: [-0.34, 0.14, 0.08],
        LeftForeArm: [-0.66, 0.1, 0],
        RightArm: [-0.34, -0.14, -0.08],
        RightForeArm: [-0.66, -0.1, 0],
        LeftUpLeg: [-1.42, 0.08, 0],
        LeftLeg: [1.46, 0, 0],
        LeftFoot: [-0.04, 0, 0],
        RightUpLeg: [-1.42, -0.08, 0],
        RightLeg: [1.46, 0, 0],
        RightFoot: [-0.04, 0, 0],
      },
    },
    {
      time: 1.3,
      deltas: {
        Spine: [-0.09, 0, 0],
        Spine1: [-0.08, 0.02, 0],
        Head: [0.07, 0.06, 0],
        LeftArm: [-0.32, 0.14, 0.09],
        LeftForeArm: [-0.64, 0.1, 0],
        RightArm: [-0.32, -0.14, -0.09],
        RightForeArm: [-0.64, -0.1, 0],
        LeftUpLeg: [-1.42, 0.08, 0],
        LeftLeg: [1.46, 0, 0],
        LeftFoot: [-0.04, 0, 0],
        RightUpLeg: [-1.42, -0.08, 0],
        RightLeg: [1.46, 0, 0],
        RightFoot: [-0.04, 0, 0],
      },
    },
    {
      time: 2.6,
      deltas: {
        Spine: [-0.08, 0, 0],
        Spine1: [-0.06, 0, 0],
        Head: [0.09, -0.04, 0],
        LeftArm: [-0.34, 0.14, 0.08],
        LeftForeArm: [-0.66, 0.1, 0],
        RightArm: [-0.34, -0.14, -0.08],
        RightForeArm: [-0.66, -0.1, 0],
        LeftUpLeg: [-1.42, 0.08, 0],
        LeftLeg: [1.46, 0, 0],
        LeftFoot: [-0.04, 0, 0],
        RightUpLeg: [-1.42, -0.08, 0],
        RightLeg: [1.46, 0, 0],
        RightFoot: [-0.04, 0, 0],
      },
    },
  ];

  const trackData = new Map<string, number[]>();
  for (const b of applyOrder) trackData.set(b, []);
  const times: number[] = [];

  for (const kf of keyframes) {
    times.push(kf.time);
    restoreIdlePose();
    for (const bName of applyOrder) {
      const delta = kf.deltas[bName];
      if (delta) applyWorldDelta(bName, delta);
    }
    for (const bName of applyOrder) {
      const bone = boneMap.get(bName);
      const q = bone ? bone.quaternion : new THREE.Quaternion();
      trackData.get(bName)!.push(q.x, q.y, q.z, q.w);
    }
  }
  restoreIdlePose();

  const tracks: THREE.KeyframeTrack[] = [];
  for (const bName of applyOrder) {
    if (boneMap.has(bName)) {
      tracks.push(
        new THREE.QuaternionKeyframeTrack(`${bName}.quaternion`, times, trackData.get(bName)!)
      );
    }
  }

  const hipsTrack = idleClip.tracks.find((t) => t.name === 'Hips.position');
  const standHipY = hipsTrack && hipsTrack.values.length >= 2 ? hipsTrack.values[1] : 0.96;
  const sitHipY = Math.max(0.47, standHipY * 0.505);
  tracks.push(
    new THREE.VectorKeyframeTrack(
      'Hips.position',
      [0, 1.3, 2.6],
      [0, sitHipY, -0.02, 0, sitHipY + 0.006, -0.02, 0, sitHipY, -0.02]
    )
  );

  return new THREE.AnimationClip('sit', 2.6, tracks);
}

/**
 * Computes world-space delta animations cleanly on top of the loaded idle stance
 * so combat punches align forward (+Z) regardless of Mixamo/RPM local bone roll.
 */
function buildWorldSpacePunchClips(
  model: THREE.Object3D,
  idleClip: THREE.AnimationClip
): { punch1: THREE.AnimationClip; punch2: THREE.AnimationClip } {
  const boneNames = [
    'Hips',
    'Spine',
    'Spine1',
    'Spine2',
    'Neck',
    'Head',
    'LeftShoulder',
    'LeftArm',
    'LeftForeArm',
    'RightShoulder',
    'RightArm',
    'RightForeArm',
  ];

  const boneMap = new Map<string, THREE.Object3D>();
  model.traverse((obj) => {
    if (boneNames.includes(obj.name)) {
      boneMap.set(obj.name, obj);
    }
  });

  // Record base standing idle frame-0 pose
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

  const restoreIdlePose = () => {
    for (const [name, q] of baseIdleQuats.entries()) {
      const bone = boneMap.get(name);
      if (bone) bone.quaternion.copy(q);
    }
    model.updateMatrixWorld(true);
  };

  const applyWorldDelta = (boneName: string, euler: [number, number, number]) => {
    const bone = boneMap.get(boneName);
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

  type PoseKeyframe = {
    time: number;
    deltas: Partial<Record<string, [number, number, number]>>;
  };

  const synthesizeClip = (clipName: string, keyframes: PoseKeyframe[]): THREE.AnimationClip => {
    const animatedBones = [
      'Spine',
      'Spine1',
      'Spine2',
      'Head',
      'RightArm',
      'RightForeArm',
      'LeftArm',
      'LeftForeArm',
    ];
    const trackData = new Map<string, number[]>();
    for (const b of animatedBones) trackData.set(b, []);
    const times: number[] = [];

    // Ordered parent -> child so parent rotation propagates before child world solve
    const applyOrder = [
      'Spine',
      'Spine1',
      'Spine2',
      'Head',
      'RightArm',
      'RightForeArm',
      'LeftArm',
      'LeftForeArm',
    ];

    for (const kf of keyframes) {
      times.push(kf.time);
      restoreIdlePose();
      for (const bName of applyOrder) {
        const delta = kf.deltas[bName];
        if (delta) {
          applyWorldDelta(bName, delta);
        }
      }
      for (const bName of animatedBones) {
        const bone = boneMap.get(bName);
        const q = bone ? bone.quaternion : new THREE.Quaternion();
        trackData.get(bName)!.push(q.x, q.y, q.z, q.w);
      }
    }

    restoreIdlePose();

    const tracks: THREE.KeyframeTrack[] = [];
    for (const bName of animatedBones) {
      if (boneMap.has(bName)) {
        tracks.push(
          new THREE.QuaternionKeyframeTrack(
            `${bName}.quaternion`,
            times,
            trackData.get(bName)!
          )
        );
      }
    }

    const duration = keyframes[keyframes.length - 1]?.time ?? 0.36;
    return new THREE.AnimationClip(clipName, duration, tracks);
  };

  // Hit 1: Right Cross Jab (+Y torso twist swings Right shoulder forward, -X swings arm forward)
  const punch1 = synthesizeClip('punch1', [
    {
      time: 0,
      deltas: {
        Spine1: [0.04, -0.14, 0],
        Spine2: [0.05, -0.16, 0],
        RightArm: [0.22, -0.08, 0],
        RightForeArm: [-1.25, 0, 0],
        LeftArm: [-0.65, -0.12, 0],
        LeftForeArm: [-1.35, 0, 0],
      },
    },
    {
      time: 0.1,
      deltas: {
        Spine1: [0.08, 0.22, 0],
        Spine2: [0.1, 0.28, 0],
        Head: [0.04, -0.32, 0],
        RightArm: [-1.45, 0.18, 0],
        RightForeArm: [-0.14, 0, 0],
        LeftArm: [-0.75, -0.16, 0],
        LeftForeArm: [-1.42, 0, 0],
      },
    },
    {
      time: 0.22,
      deltas: {
        Spine1: [0.06, 0.14, 0],
        Spine2: [0.07, 0.18, 0],
        Head: [0.02, -0.2, 0],
        RightArm: [-1.18, 0.12, 0],
        RightForeArm: [-0.36, 0, 0],
        LeftArm: [-0.65, -0.12, 0],
        LeftForeArm: [-1.32, 0, 0],
      },
    },
    {
      time: 0.38,
      deltas: {},
    },
  ]);

  // Hit 2: Left Hook (-Y torso twist swings Left shoulder forward, -Y on LeftArm hooks inward)
  const punch2 = synthesizeClip('punch2', [
    {
      time: 0,
      deltas: {
        Spine1: [0.04, 0.14, 0],
        Spine2: [0.05, 0.16, 0],
        LeftArm: [0.18, 0.12, 0],
        LeftForeArm: [-1.15, 0, 0],
        RightArm: [-0.68, 0.12, 0],
        RightForeArm: [-1.35, 0, 0],
      },
    },
    {
      time: 0.11,
      deltas: {
        Spine1: [0.09, -0.24, 0],
        Spine2: [0.11, -0.3, 0],
        Head: [0.04, 0.35, 0],
        LeftArm: [-1.42, -0.46, 0],
        LeftForeArm: [-0.78, 0, 0],
        RightArm: [-0.72, 0.14, 0],
        RightForeArm: [-1.38, 0, 0],
      },
    },
    {
      time: 0.24,
      deltas: {
        Spine1: [0.06, -0.16, 0],
        Spine2: [0.08, -0.18, 0],
        Head: [0.02, 0.22, 0],
        LeftArm: [-1.12, -0.28, 0],
        LeftForeArm: [-0.68, 0, 0],
        RightArm: [-0.62, 0.1, 0],
        RightForeArm: [-1.3, 0, 0],
      },
    },
    {
      time: 0.4,
      deltas: {},
    },
  ]);

  return { punch1, punch2 };
}

export async function loadExternalHumanHero(
  maxAnisotropy: number
): Promise<LoadedExternalHero> {
  const loader = new GLTFLoader();
  loader.setCrossOrigin('anonymous');

  const [avatarGltf, idleGltf, walkGltf, runGltf, jumpGltf, crouchWalkGltf] =
    await Promise.all([
      loadGlbWithFallback(loader, 'Masculine_TPose.glb'),
      loadGlbWithFallback(loader, ANIM_PATHS.idle),
      loadGlbWithFallback(loader, ANIM_PATHS.walk),
      loadGlbWithFallback(loader, ANIM_PATHS.run),
      loadGlbWithFallback(loader, ANIM_PATHS.jump),
      loadGlbWithFallback(loader, ANIM_PATHS.crouchWalk),
    ]);

  const model = avatarGltf.scene;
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
          stdMat.envMapIntensity = 0.82;
        }
        stdMat.needsUpdate = true;
      }
    }
  });

  // Style the player protagonist distinctly (crimson biker jacket, dark denim, aviators, gold chain & watch)
  applyRpmWardrobe(model, {
    isFeminine: false,
    shirtColor: 0xb91c1c,
    shirtStrength: 0.94,
    pantsColor: 0x1e293b,
    pantsStrength: 0.9,
    shoeColor: 0xe2e8f0,
    shoeStrength: 0.85,
    accessory: 'hero',
  });

  // Normalize height to 1.82m and ground feet flush at y = 0 facing +Z
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const scale = size.y > 0.25 ? 1.82 / size.y : 1;
  model.scale.setScalar(scale);
  model.position.set(0, -box.min.y * scale, 0);
  model.updateMatrixWorld(true);

  const root = new THREE.Group();
  root.add(model);

  const skeletonHelper = new THREE.SkeletonHelper(model);
  skeletonHelper.visible = false;
  root.add(skeletonHelper);

  const idleClip = sanitizeLocomotionClip(idleGltf.animations[0], 'idle');
  const walkClip = sanitizeLocomotionClip(walkGltf.animations[0], 'walk');
  const runClip = sanitizeLocomotionClip(runGltf.animations[0], 'run');
  const jumpClip = sanitizeLocomotionClip(jumpGltf.animations[0], 'jump', {
    jumpHeightCompress: true,
  });
  const crouchWalkClip = sanitizeLocomotionClip(
    crouchWalkGltf.animations[0],
    'crouchWalk'
  );
  const crouchClip = buildCrouchIdleClip(crouchWalkClip);
  const sitClip = buildSeatedBenchClip(model, idleClip);
  const { punch1, punch2 } = buildWorldSpacePunchClips(model, idleClip);

  const mixer = new THREE.AnimationMixer(model);
  const actions: Record<ExternalAnimKey, THREE.AnimationAction> = {
    idle: mixer.clipAction(idleClip),
    walk: mixer.clipAction(walkClip),
    run: mixer.clipAction(runClip),
    jump: mixer.clipAction(jumpClip),
    crouch: mixer.clipAction(crouchClip),
    crouchWalk: mixer.clipAction(crouchWalkClip),
    sit: mixer.clipAction(sitClip),
    punch1: mixer.clipAction(punch1),
    punch2: mixer.clipAction(punch2),
  };

  actions.walk.timeScale = 1.15;
  actions.run.timeScale = 1.08;
  actions.jump.timeScale = 1.35;
  actions.crouchWalk.timeScale = 1.1;

  actions.punch1.setLoop(THREE.LoopOnce, 1);
  actions.punch1.clampWhenFinished = false;
  actions.punch2.setLoop(THREE.LoopOnce, 1);
  actions.punch2.clampWhenFinished = false;

  return {
    root,
    model,
    mixer,
    skeletonHelper,
    actions,
  };
}
