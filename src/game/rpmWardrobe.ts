import * as THREE from 'three';

export interface RpmWardrobeOptions {
  isFeminine?: boolean;
  shirtColor?: number;
  shirtStrength?: number;
  pantsColor?: number;
  pantsStrength?: number;
  shoeColor?: number;
  shoeStrength?: number;
  hairColor?: number;
  hairStrength?: number;
  headScale?: number;
  accessory?: 'hero' | 'police' | 'kid' | 'elder' | 'sunglasses' | 'none';
  accessoryColor?: number;
}

/**
 * Classifies every vertex of a Ready Player Me (Wolf3D_Avatar) SkinnedMesh into
 * anatomical/clothing regions (0=skin/face, 1=upper outfit, 2=pants, 3=shoes, 4=hair)
 * using skeleton skin weights + local height, then applies a cached PBR shader extension
 * that preserves fabric folds & shading while keeping faces and bare skin untouched.
 */
export function applyRpmWardrobe(
  model: THREE.Object3D,
  opts: RpmWardrobeOptions
): THREE.Material[] {
  const createdMaterials: THREE.Material[] = [];
  const isFem = Boolean(opts.isFeminine);

  model.traverse((child) => {
    const sm = child as THREE.SkinnedMesh;
    if (!sm.isSkinnedMesh || !sm.geometry || !sm.skeleton) return;

    const geo = sm.geometry.clone();
    const pos = geo.attributes.position;
    const si = geo.attributes.skinIndex;
    const sw = geo.attributes.skinWeight;
    const bones = sm.skeleton.bones;

    if (pos && si && sw && bones.length > 0) {
      const regions = new Float32Array(pos.count);
      const hairMinY = isFem ? 1.65 : 1.72;
      const backHairMinY = isFem ? 1.56 : 1.63;
      const collarMinY = isFem ? 1.46 : 1.53;
      const hipSplitY = isFem ? 1.0 : 0.98;

      for (let i = 0; i < pos.count; i++) {
        let bestJoint = 0;
        let bestWeight = -1;
        for (let k = 0; k < 4; k++) {
          const w = sw.array[i * 4 + k];
          if (w > bestWeight) {
            bestWeight = w;
            bestJoint = si.array[i * 4 + k];
          }
        }
        const bName = bones[bestJoint]?.name || '';
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);

        let region = 0;
        if (bName === 'Head') {
          if (y > hairMinY || (z < -0.024 && y > backHairMinY)) {
            region = 4; // hair
          } else {
            region = 0; // face skin/eyes
          }
        } else if (
          bName === 'Neck' ||
          bName.includes('Eye') ||
          bName.includes('Hand')
        ) {
          region = 0;
        } else if (bName.includes('Foot') || bName.includes('Toe') || y < 0.145) {
          region = 3; // shoes
        } else if (bName.includes('Leg') || (bName === 'Hips' && y < hipSplitY)) {
          region = 2; // trousers
        } else if (bName === 'Spine2' && y > collarMinY && Math.abs(x) < 0.068) {
          region = 0; // open neck skin
        } else if (
          bName === 'Hips' ||
          bName.includes('Spine') ||
          bName.includes('Shoulder') ||
          bName.includes('Arm')
        ) {
          region = 1; // shirt / jacket / sleeves
        }

        regions[i] = region;
      }

      geo.setAttribute('aClothingRegion', new THREE.BufferAttribute(regions, 1));
      sm.geometry = geo;
    }

    const baseMats = Array.isArray(sm.material) ? sm.material : [sm.material];
    const clonedMats = baseMats.map((m) => {
      const mat = (m as THREE.MeshStandardMaterial).clone();
      createdMaterials.push(mat);

      const uShirtColor = new THREE.Color(opts.shirtColor ?? 0xffffff);
      const uPantsColor = new THREE.Color(opts.pantsColor ?? 0xffffff);
      const uShoeColor = new THREE.Color(opts.shoeColor ?? 0xffffff);
      const uHairColor = new THREE.Color(opts.hairColor ?? 0xd4d4d8);

      const uShirtStrength = opts.shirtColor !== undefined ? (opts.shirtStrength ?? 0.92) : 0;
      const uPantsStrength = opts.pantsColor !== undefined ? (opts.pantsStrength ?? 0.92) : 0;
      const uShoeStrength = opts.shoeColor !== undefined ? (opts.shoeStrength ?? 0.85) : 0;
      const uHairStrength = opts.hairColor !== undefined ? (opts.hairStrength ?? 0.85) : 0;

      mat.customProgramCacheKey = () => 'rpm-wardrobe-v1';
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uShirtColor = { value: uShirtColor };
        shader.uniforms.uPantsColor = { value: uPantsColor };
        shader.uniforms.uShoeColor = { value: uShoeColor };
        shader.uniforms.uHairColor = { value: uHairColor };
        shader.uniforms.uShirtStrength = { value: uShirtStrength };
        shader.uniforms.uPantsStrength = { value: uPantsStrength };
        shader.uniforms.uShoeStrength = { value: uShoeStrength };
        shader.uniforms.uHairStrength = { value: uHairStrength };

        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
            attribute float aClothingRegion;
            varying float vClothingRegion;`
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            vClothingRegion = aClothingRegion;`
          );

        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform vec3 uShirtColor;
            uniform vec3 uPantsColor;
            uniform vec3 uShoeColor;
            uniform vec3 uHairColor;
            uniform float uShirtStrength;
            uniform float uPantsStrength;
            uniform float uShoeStrength;
            uniform float uHairStrength;
            varying float vClothingRegion;`
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
            bool isSkinTone = (diffuseColor.r > diffuseColor.b * 1.24 && diffuseColor.r > 0.28 && diffuseColor.g > 0.16);
            if (vClothingRegion > 0.5 && vClothingRegion < 1.5 && uShirtStrength > 0.01 && !isSkinTone) {
              vec3 dyed = uShirtColor * (0.44 + luma * 1.15);
              diffuseColor.rgb = mix(diffuseColor.rgb, dyed, uShirtStrength);
            } else if (vClothingRegion > 1.5 && vClothingRegion < 2.5 && uPantsStrength > 0.01 && !isSkinTone) {
              vec3 dyed = uPantsColor * (0.42 + luma * 1.18);
              diffuseColor.rgb = mix(diffuseColor.rgb, dyed, uPantsStrength);
            } else if (vClothingRegion > 2.5 && vClothingRegion < 3.5 && uShoeStrength > 0.01) {
              vec3 dyed = uShoeColor * (0.48 + luma * 1.05);
              diffuseColor.rgb = mix(diffuseColor.rgb, dyed, uShoeStrength);
            } else if (vClothingRegion > 3.5 && uHairStrength > 0.01 && !isSkinTone && luma < 0.35) {
              vec3 dyed = uHairColor * (0.62 + luma * 1.1);
              diffuseColor.rgb = mix(diffuseColor.rgb, dyed, uHairStrength);
            }`
          );
      };
      mat.needsUpdate = true;
      return mat;
    });

    sm.material = Array.isArray(sm.material) ? clonedMats : clonedMats[0];
  });

  // Optional child/teen head proportion adjustment
  if (opts.headScale && opts.headScale !== 1) {
    const headBone = model.getObjectByName('Head');
    if (headBone) {
      headBone.scale.setScalar(opts.headScale);
    }
  }

  // Bone-attached realistic 3D accessories (Police Cap+Badge, Hero Aviators+Chain+Watch, Kid Backpack, Elder Glasses)
  if (opts.accessory && opts.accessory !== 'none') {
    attachBoneAccessories(model, opts, isFem);
  }

  return createdMaterials;
}

function makeEyewear(
  style: 'aviator' | 'reading',
  eyeZ: number,
  eyeY: number,
  usePhysical = true
): THREE.Group {
  const grp = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({
    color: style === 'aviator' ? 0xd4af37 : 0x334155,
    metalness: 0.85,
    roughness: 0.25,
  });
  const lensMat = usePhysical
    ? new THREE.MeshPhysicalMaterial({
        color: style === 'aviator' ? 0x111827 : 0xe2e8f0,
        metalness: style === 'aviator' ? 0.35 : 0.05,
        roughness: 0.08,
        transparent: true,
        opacity: style === 'aviator' ? 0.72 : 0.32,
        clearcoat: 1.0,
      })
    : new THREE.MeshStandardMaterial({
        color: style === 'aviator' ? 0x111827 : 0xe2e8f0,
        metalness: style === 'aviator' ? 0.35 : 0.05,
        roughness: 0.14,
        transparent: true,
        opacity: style === 'aviator' ? 0.72 : 0.32,
      });

  const lensGeo = new THREE.CylinderGeometry(
    style === 'aviator' ? 0.021 : 0.017,
    style === 'aviator' ? 0.018 : 0.016,
    0.004,
    14
  );
  lensGeo.rotateX(Math.PI / 2);
  lensGeo.scale(1.22, 0.9, 1);

  for (const sx of [-0.031, 0.031]) {
    const lens = new THREE.Mesh(lensGeo, lensMat);
    lens.position.set(sx, eyeY, eyeZ);
    grp.add(lens);

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(style === 'aviator' ? 0.02 : 0.017, 0.0022, 6, 16),
      frameMat
    );
    rim.scale.set(1.22, 0.9, 1);
    rim.position.set(sx, eyeY, eyeZ + 0.001);
    grp.add(rim);

    const temple = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.003, 0.085), frameMat);
    temple.position.set(sx + Math.sign(sx) * 0.023, eyeY + 0.003, eyeZ - 0.042);
    grp.add(temple);
  }

  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.003, 0.004), frameMat);
  bridge.position.set(0, eyeY + 0.005, eyeZ + 0.002);
  grp.add(bridge);

  return grp;
}

function attachBoneAccessories(
  model: THREE.Object3D,
  opts: RpmWardrobeOptions,
  isFem: boolean
): void {
  const head = model.getObjectByName('Head');
  const spine2 = model.getObjectByName('Spine2');
  const hips = model.getObjectByName('Hips');
  const leftForeArm = model.getObjectByName('LeftForeArm');

  const eyeY = isFem ? 0.087 : 0.088;
  const eyeZ = isFem ? 0.092 : 0.105;

  if (opts.accessory === 'hero') {
    if (head) {
      head.add(makeEyewear('aviator', eyeZ, eyeY));
    }
    if (spine2) {
      const goldMat = new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        metalness: 0.92,
        roughness: 0.2,
      });
      const chain = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.0042, 8, 22), goldMat);
      chain.rotation.x = Math.PI * 0.42;
      chain.position.set(0, isFem ? 0.12 : 0.135, 0.025);
      spine2.add(chain);
    }
    if (leftForeArm) {
      const watchMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        metalness: 0.9,
        roughness: 0.2,
      });
      const strapMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.6,
      });
      const wristBand = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.032, 0.024, 14),
        strapMat
      );
      wristBand.position.set(0, 0.24, 0);
      leftForeArm.add(wristBand);

      const dial = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.014, 0.008, 12),
        watchMat
      );
      dial.rotation.z = Math.PI / 2;
      dial.position.set(0.032, 0.24, 0.005);
      leftForeArm.add(dial);
    }
  } else if (opts.accessory === 'police') {
    if (head) {
      const capGrp = new THREE.Group();
      const capY = isFem ? 0.15 : 0.188;
      capGrp.position.set(0, capY, 0.01);
      capGrp.rotation.x = 0.06;

      const navyMat = new THREE.MeshStandardMaterial({
        color: 0x172554,
        roughness: 0.65,
        metalness: 0.08,
      });
      const visorMat = new THREE.MeshStandardMaterial({
        color: 0x090d16,
        roughness: 0.22,
        metalness: 0.25,
      });
      const badgeMat = new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        metalness: 0.9,
        roughness: 0.22,
      });

      const crown = new THREE.Mesh(
        new THREE.CylinderGeometry(0.108, 0.094, 0.062, 20),
        navyMat
      );
      crown.position.y = 0.025;
      crown.scale.set(0.92, 1, 1.06);
      crown.castShadow = true;
      capGrp.add(crown);

      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(0.097, 0.097, 0.02, 20),
        visorMat
      );
      band.position.y = -0.002;
      band.scale.set(0.92, 1, 1.06);
      capGrp.add(band);

      const visor = new THREE.Mesh(
        new THREE.CylinderGeometry(0.095, 0.098, 0.009, 16, 1, false, -Math.PI * 0.42, Math.PI * 0.84),
        visorMat
      );
      visor.position.set(0, -0.01, 0.036);
      visor.rotation.x = 0.16;
      visor.castShadow = true;
      capGrp.add(visor);

      const emblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.016, 0), badgeMat);
      emblem.scale.set(0.9, 1.15, 0.35);
      emblem.position.set(0, 0.026, 0.1);
      capGrp.add(emblem);

      head.add(capGrp);
    }

    if (spine2) {
      const badgeMat = new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        metalness: 0.92,
        roughness: 0.2,
      });
      const chestBadge = new THREE.Mesh(new THREE.OctahedronGeometry(0.019, 0), badgeMat);
      chestBadge.scale.set(0.9, 1.15, 0.35);
      chestBadge.position.set(0.082, 0.055, isFem ? 0.105 : 0.128);
      spine2.add(chestBadge);

      const radioMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 });
      const shoulderMic = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.038, 0.022), radioMat);
      shoulderMic.position.set(-0.095, 0.115, 0.068);
      spine2.add(shoulderMic);
    }

    if (hips) {
      const beltMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.42 });
      const dutyBelt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.155, 0.158, 0.042, 18),
        beltMat
      );
      dutyBelt.scale.set(1, 1, 0.78);
      dutyBelt.position.set(0, 0.015, 0.004);
      hips.add(dutyBelt);
    }
  } else if (opts.accessory === 'kid') {
    if (spine2) {
      const packMat = new THREE.MeshStandardMaterial({
        color: opts.accessoryColor ?? 0x2563eb,
        roughness: 0.78,
      });
      const accentMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.65,
      });
      const pack = new THREE.Group();
      pack.position.set(0, -0.02, -0.145);

      const body = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.12), packMat);
      body.castShadow = true;
      pack.add(body);

      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.12, 0.035), accentMat);
      pocket.position.set(0, -0.055, -0.068);
      pack.add(pocket);

      spine2.add(pack);
    }
  } else if (opts.accessory === 'elder') {
    if (head) {
      head.add(makeEyewear('reading', eyeZ, eyeY));
    }
  } else if (opts.accessory === 'sunglasses') {
    if (head) {
      head.add(makeEyewear('aviator', eyeZ, eyeY));
    }
  }
}
