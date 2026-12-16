import * as THREE from 'three';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

/**
 * Shared non-linear frontal-weighted UV mapping for the sculpted head so
 * the front face occupies ~55% of horizontal pixels (maximum clarity for eyes,
 * nose, lips, scar, and tapered 3-day beard stubble) with seam safely at -Z back.
 */
export function headSphereCoordsToUV(
  xSphere: number,
  zSphere: number,
  worldY: number
): [number, number] {
  const theta = Math.atan2(xSphere, zSphere); // 0 = +Z front, +-PI = -Z back
  const a = theta / Math.PI; // [-1 .. 1]
  const u = 0.5 + 0.5 * Math.sign(a) * Math.pow(Math.abs(a), 0.62);
  const v = THREE.MathUtils.clamp((worldY - 1.56) / (1.85 - 1.56), 0, 1);
  return [u, v];
}

function buildNormalAndRoughnessFromHeight(
  height: Float32Array,
  roughBase: Float32Array,
  w: number,
  h: number,
  strength: number,
  wrap = true
): { normalMap: THREE.DataTexture; roughnessMap: THREE.DataTexture } {
  const normalData = new Uint8Array(w * h * 4);
  const roughData = new Uint8Array(w * h * 4);

  const sample = (x: number, y: number) => {
    const cx = wrap ? ((x % w) + w) % w : Math.max(0, Math.min(w - 1, x));
    const cy = wrap ? ((y % h) + h) % h : Math.max(0, Math.min(h - 1, y));
    return height[cy * w + cx];
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;

      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      const p = idx * 4;
      normalData[p] = Math.round((nx * 0.5 + 0.5) * 255);
      normalData[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normalData[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normalData[p + 3] = 255;

      const rVal = Math.max(18, Math.min(255, Math.round(roughBase[idx] * 255)));
      roughData[p] = rVal;
      roughData[p + 1] = rVal;
      roughData[p + 2] = rVal;
      roughData[p + 3] = 255;
    }
  }

  const normalMap = new THREE.DataTexture(normalData, w, h, THREE.RGBAFormat);
  normalMap.wrapS = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  normalMap.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughData, w, h, THREE.RGBAFormat);
  roughnessMap.wrapS = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  roughnessMap.needsUpdate = true;

  return { normalMap, roughnessMap };
}

/**
 * Generates a high-definition 1024x1024 human face texture aligned exactly to
 * buildSculptedHeadGeometry() via headSphereCoordsToUV().
 * Features rich subsurface skin tones, deep eye-socket/nose/nasolabial ambient occlusion,
 * natural male lip tone, visible tapered 3-day stubble beard & mustache, and left-cheek scar.
 */
export function createRealisticFaceTextures(maxAnisotropy: number): PbrTextureSet {
  const w = 1024;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const toPx = (worldX: number, worldY: number, worldZ = 0.1) => {
    const [u, v] = headSphereCoordsToUV(worldX / 0.81, (worldZ - 0.008) / 1.0, worldY);
    return { x: u * w, y: (1 - v) * h };
  };

  const center = toPx(0, 1.72, 0.11);
  const cx = center.x;

  // Base warm natural Mediterranean/Latino male complexion
  const baseGrad = ctx.createLinearGradient(0, toPx(0, 1.85).y, 0, toPx(0, 1.56).y);
  baseGrad.addColorStop(0, '#c08463');
  baseGrad.addColorStop(0.24, '#d69977');
  baseGrad.addColorStop(0.56, '#d0916f');
  baseGrad.addColorStop(0.84, '#bd7e5e');
  baseGrad.addColorStop(1, '#aa6f51');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle temple & side-of-head shadow for natural 3D volume
  const sideShadowL = ctx.createLinearGradient(0, 0, cx * 0.56, 0);
  sideShadowL.addColorStop(0, 'rgba(66, 36, 24, 0.28)');
  sideShadowL.addColorStop(1, 'rgba(66, 36, 24, 0)');
  ctx.fillStyle = sideShadowL;
  ctx.fillRect(0, 0, cx * 0.56, h);

  const sideShadowR = ctx.createLinearGradient(w, 0, w - cx * 0.56, 0);
  sideShadowR.addColorStop(0, 'rgba(66, 36, 24, 0.28)');
  sideShadowR.addColorStop(1, 'rgba(66, 36, 24, 0)');
  ctx.fillStyle = sideShadowR;
  ctx.fillRect(w - cx * 0.56, 0, cx * 0.56, h);

  // Feathered hairline & sideburn transition at top/temples
  const hairlineGrad = ctx.createLinearGradient(0, toPx(0, 1.835).y, 0, toPx(0, 1.778).y);
  hairlineGrad.addColorStop(0, 'rgba(34, 22, 16, 0.78)');
  hairlineGrad.addColorStop(0.55, 'rgba(42, 28, 20, 0.28)');
  hairlineGrad.addColorStop(1, 'rgba(42, 28, 20, 0)');
  ctx.fillStyle = hairlineGrad;
  ctx.fillRect(0, 0, w, toPx(0, 1.778).y);

  // Subtle forehead, cheekbone & chin highlights for realistic skin subsurface feel
  const foreheadPt = toPx(0, 1.766, 0.104);
  const foreheadHi = ctx.createRadialGradient(foreheadPt.x, foreheadPt.y, 10, foreheadPt.x, foreheadPt.y, 115);
  foreheadHi.addColorStop(0, 'rgba(244, 198, 170, 0.22)');
  foreheadHi.addColorStop(1, 'rgba(244, 198, 170, 0)');
  ctx.fillStyle = foreheadHi;
  ctx.fillRect(foreheadPt.x - 120, foreheadPt.y - 80, 240, 140);

  // Warm blood-flow flush on cheekbones & nose tip
  const cheekL = toPx(0.042, 1.703, 0.092);
  const cheekR = toPx(-0.042, 1.703, 0.092);
  for (const ch of [cheekL, cheekR]) {
    const blush = ctx.createRadialGradient(ch.x, ch.y, 6, ch.x, ch.y, 72);
    blush.addColorStop(0, 'rgba(196, 90, 68, 0.18)');
    blush.addColorStop(1, 'rgba(196, 90, 68, 0)');
    ctx.fillStyle = blush;
    ctx.fillRect(ch.x - 75, ch.y - 75, 150, 150);
  }

  const noseTip = toPx(0, 1.69, 0.12);
  const noseGlow = ctx.createRadialGradient(noseTip.x, noseTip.y, 4, noseTip.x, noseTip.y, 46);
  noseGlow.addColorStop(0, 'rgba(220, 130, 102, 0.2)');
  noseGlow.addColorStop(1, 'rgba(220, 130, 102, 0)');
  ctx.fillStyle = noseGlow;
  ctx.fillRect(noseTip.x - 50, noseTip.y - 50, 100, 100);

  // Deep orbital eye-socket, under-eye hollow & upper-lid crease AO
  const eyeL = toPx(0.0285, 1.733, 0.092);
  const eyeR = toPx(-0.0285, 1.733, 0.092);
  for (const [idx, ep] of [eyeL, eyeR].entries()) {
    const s = idx === 0 ? 1 : -1;
    const sock = ctx.createRadialGradient(ep.x, ep.y, 12, ep.x, ep.y, 52);
    sock.addColorStop(0, 'rgba(54, 24, 15, 0.6)');
    sock.addColorStop(0.55, 'rgba(86, 44, 30, 0.28)');
    sock.addColorStop(1, 'rgba(86, 44, 30, 0)');
    ctx.fillStyle = sock;
    ctx.fillRect(ep.x - 56, ep.y - 46, 112, 92);

    // Subtle upper eyelid crease fold shadow
    ctx.strokeStyle = 'rgba(62, 30, 20, 0.45)';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ep.x - s * 22, ep.y - 6);
    ctx.quadraticCurveTo(ep.x, ep.y - 18, ep.x + s * 24, ep.y - 5);
    ctx.stroke();

    // Subtle under-eye tear trough
    ctx.strokeStyle = 'rgba(90, 48, 34, 0.22)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(ep.x - s * 18, ep.y + 16);
    ctx.quadraticCurveTo(ep.x, ep.y + 23, ep.x + s * 21, ep.y + 15);
    ctx.stroke();
  }

  // Lifelike Multi-Stroke Male Eyebrows (no clay worm tubes!)
  for (const side of [-1, 1]) {
    const inner = toPx(side * 0.011, 1.747, 0.104);
    const arch = toPx(side * 0.032, 1.753, 0.101);
    const outer = toPx(side * 0.052, 1.746, 0.088);

    // Soft brow shadow bed
    ctx.strokeStyle = 'rgba(34, 21, 15, 0.34)';
    ctx.lineWidth = 11;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(inner.x, inner.y);
    ctx.quadraticCurveTo(arch.x, arch.y, outer.x, outer.y);
    ctx.stroke();

    // Individual angled eyebrow hairs along the arch
    const hairCount = 68;
    for (let hIdx = 0; hIdx < hairCount; hIdx++) {
      const t = hIdx / (hairCount - 1);
      const omt = 1 - t;
      const bx = omt * omt * inner.x + 2 * omt * t * arch.x + t * t * outer.x;
      const by = omt * omt * inner.y + 2 * omt * t * arch.y + t * t * outer.y + (Math.random() - 0.5) * 5.5;
      const thickness = t < 0.7 ? 1.8 : 1.25;
      const len = 7 + (1 - Math.abs(t - 0.35)) * 5;
      const dx = side * (t < 0.2 ? 3.5 : 8.5);
      const dy = -len * (0.72 - t * 0.48);

      ctx.strokeStyle = hIdx % 3 === 0 ? 'rgba(20, 12, 8, 0.88)' : 'rgba(38, 24, 17, 0.82)';
      ctx.lineWidth = thickness;
      ctx.beginPath();
      ctx.moveTo(bx, by + 3.2);
      ctx.lineTo(bx + dx, by + 3.2 + dy);
      ctx.stroke();
    }
  }

  // Nose bridge highlight + lateral nose shading + dark nostril openings
  const bridgeTop = toPx(0, 1.734, 0.11);
  const bridgeMid = toPx(0, 1.706, 0.12);
  const noseHi = ctx.createLinearGradient(cx - 12, 0, cx + 12, 0);
  noseHi.addColorStop(0, 'rgba(92, 46, 30, 0.16)');
  noseHi.addColorStop(0.5, 'rgba(246, 206, 178, 0.24)');
  noseHi.addColorStop(1, 'rgba(92, 46, 30, 0.16)');
  ctx.fillStyle = noseHi;
  ctx.fillRect(cx - 15, bridgeTop.y, 30, bridgeMid.y - bridgeTop.y + 34);

  // Distinct dark nostril pits & subtle alar crease
  const nosL = toPx(0.0088, 1.682, 0.11);
  const nosR = toPx(-0.0088, 1.682, 0.11);
  ctx.fillStyle = 'rgba(42, 16, 10, 0.82)';
  ctx.beginPath();
  ctx.ellipse(nosL.x, nosL.y, 7.2, 4.6, -0.22, 0, Math.PI * 2);
  ctx.ellipse(nosR.x, nosR.y, 7.2, 4.6, 0.22, 0, Math.PI * 2);
  ctx.fill();

  // Nasolabial fold shading
  ctx.strokeStyle = 'rgba(96, 48, 32, 0.24)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(toPx(-0.017, 1.692, 0.105).x, toPx(-0.017, 1.692, 0.105).y);
  ctx.quadraticCurveTo(
    toPx(-0.031, 1.665, 0.098).x,
    toPx(-0.031, 1.665, 0.098).y,
    toPx(-0.025, 1.638, 0.095).x,
    toPx(-0.025, 1.638, 0.095).y
  );
  ctx.moveTo(toPx(0.017, 1.692, 0.105).x, toPx(0.017, 1.692, 0.105).y);
  ctx.quadraticCurveTo(
    toPx(0.031, 1.665, 0.098).x,
    toPx(0.031, 1.665, 0.098).y,
    toPx(0.025, 1.638, 0.095).x,
    toPx(0.025, 1.638, 0.095).y
  );
  ctx.stroke();

  // Soft Natural Male Lips (blended organically into skin, no lipstick border)
  const lipL = toPx(-0.022, 1.646, 0.098);
  const lipR = toPx(0.022, 1.646, 0.098);
  const lipMid = toPx(0, 1.646, 0.107);
  const lipGrad = ctx.createLinearGradient(0, lipMid.y - 14, 0, lipMid.y + 15);
  lipGrad.addColorStop(0, 'rgba(166, 94, 78, 0.45)');
  lipGrad.addColorStop(0.45, 'rgba(124, 58, 48, 0.8)');
  lipGrad.addColorStop(1, 'rgba(178, 106, 88, 0.55)');
  ctx.fillStyle = lipGrad;
  ctx.beginPath();
  ctx.moveTo(lipL.x, lipL.y);
  ctx.quadraticCurveTo(cx - 12, lipMid.y - 11, cx, lipMid.y - 7);
  ctx.quadraticCurveTo(cx + 12, lipMid.y - 11, lipR.x, lipR.y);
  ctx.quadraticCurveTo(cx, lipMid.y + 16, lipL.x, lipL.y);
  ctx.fill();

  ctx.strokeStyle = 'rgba(54, 20, 14, 0.78)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(lipL.x - 2, lipL.y + 1);
  ctx.quadraticCurveTo(cx, lipMid.y + 2.5, lipR.x + 2, lipR.y + 1);
  ctx.stroke();

  // Rich Tapered 3-Day Beard Stubble + Mustache + Jawline Shadow (GTA 6 Rugged Look)
  const jawShadeCenter = toPx(0, 1.622, 0.09);
  const beardTint = ctx.createRadialGradient(
    jawShadeCenter.x,
    jawShadeCenter.y,
    28,
    jawShadeCenter.x,
    jawShadeCenter.y - 18,
    210
  );
  beardTint.addColorStop(0, 'rgba(34, 23, 18, 0.34)');
  beardTint.addColorStop(0.65, 'rgba(38, 26, 20, 0.22)');
  beardTint.addColorStop(1, 'rgba(38, 26, 20, 0)');
  ctx.fillStyle = beardTint;
  ctx.fillRect(0, toPx(0, 1.695).y, w, h - toPx(0, 1.695).y);

  // Dense individual stubble follicles across jaw, chin, sideburns & mustache
  for (let i = 0; i < 12000; i++) {
    const ang = (Math.random() - 0.5) * 2.35;
    const worldY = 1.575 + Math.random() * 0.115;
    const cheekFade = THREE.MathUtils.smoothstep(worldY, 1.69, 1.645);
    if (Math.random() > cheekFade * 0.92 + 0.08) continue;

    const wx = Math.sin(ang) * 0.08;
    const wz = Math.cos(ang) * 0.094 + 0.008;
    const pt = toPx(wx, worldY, wz);

    if (Math.abs(pt.x - cx) < 54 && pt.y > lipMid.y - 10 && pt.y < lipMid.y + 17) continue;

    const isMustache = Math.abs(wx) < 0.03 && worldY > 1.653 && worldY < 1.675;
    const alpha = isMustache ? 0.4 : 0.26 + Math.random() * 0.2;
    ctx.fillStyle = `rgba(24, 16, 12, ${alpha.toFixed(2)})`;
    ctx.fillRect(pt.x, pt.y, 1.6, 2.3);
  }

  const stacheCenter = toPx(0, 1.664, 0.104);
  const stacheGrad = ctx.createRadialGradient(stacheCenter.x, stacheCenter.y, 6, stacheCenter.x, stacheCenter.y, 58);
  stacheGrad.addColorStop(0, 'rgba(32, 20, 15, 0.26)');
  stacheGrad.addColorStop(1, 'rgba(32, 20, 15, 0)');
  ctx.fillStyle = stacheGrad;
  ctx.fillRect(stacheCenter.x - 62, stacheCenter.y - 24, 124, 48);

  // Subtle skin pore micro-variation
  for (let i = 0; i < 9500; i++) {
    const px = Math.random() * w;
    const py = Math.random() * h;
    ctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(255, 224, 202, 0.045)' : 'rgba(92, 42, 24, 0.045)';
    ctx.fillRect(px, py, 2, 2);
  }

  // Subtle Diagonal Cheek Scar under Character's Left Eye (+X side)
  const scar1 = toPx(0.021, 1.714, 0.097);
  const scar2 = toPx(0.052, 1.692, 0.083);
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(136, 56, 42, 0.72)';
  ctx.lineWidth = 4.8;
  ctx.beginPath();
  ctx.moveTo(scar1.x, scar1.y);
  ctx.lineTo(scar2.x, scar2.y);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(242, 198, 178, 0.65)';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(scar1.x + 1.2, scar1.y + 2.8);
  ctx.lineTo(scar2.x + 1.2, scar2.y + 2.8);
  ctx.stroke();

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = maxAnisotropy;

  // Height & roughness fields (pores + eyebrow relief + scar groove + matte stubble)
  const height = new Float32Array(w * h);
  const roughBase = new Float32Array(w * h);
  const scarDx = scar2.x - scar1.x;
  const scarDy = scar2.y - scar1.y;
  const scarLenSq = scarDx * scarDx + scarDy * scarDy || 1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const pore =
        Math.sin(x * 0.55) * Math.cos(y * 0.55) * 0.12 + (Math.random() - 0.5) * 0.14;
      let hVal = 0.5 + pore;

      const t = Math.max(
        0,
        Math.min(1, ((x - scar1.x) * scarDx + (y - scar1.y) * scarDy) / scarLenSq)
      );
      const projX = scar1.x + t * scarDx;
      const projY = scar1.y + t * scarDy;
      const dScar = Math.hypot(x - projX, y - projY);
      if (dScar < 6) {
        hVal -= (1 - dScar / 6) * 0.45;
      }

      height[idx] = hVal;
      const distCenter = Math.abs(x - cx) / 210;
      roughBase[idx] = Math.min(0.76, 0.44 + distCenter * 0.18 + (Math.random() - 0.5) * 0.04);
    }
  }
  const { normalMap, roughnessMap } = buildNormalAndRoughnessFromHeight(
    height,
    roughBase,
    w,
    h,
    1.6,
    false
  );

  return { map, normalMap, roughnessMap };
}

/**
 * Generates crisp, lifelike human eye cornea/iris/sclera texture sized so the iris
 * fills a realistic ~52% of the visible eye aperture (no shrinking to a tiny pinprick!).
 */
export function createRealisticEyeTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const cx = w * 0.5;
  const cy = h * 0.5;

  // Natural warm sclera with slight corner AO
  const scleraGrad = ctx.createRadialGradient(cx, cy, 42, cx, cy, 240);
  scleraGrad.addColorStop(0, '#f4f0ed');
  scleraGrad.addColorStop(0.55, '#eae0da');
  scleraGrad.addColorStop(1, '#c5a59b');
  ctx.fillStyle = scleraGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle scleral capillary tint at outer edges
  ctx.strokeStyle = 'rgba(182, 74, 68, 0.18)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2 + 0.15;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * 70, cy + Math.sin(ang) * 70);
    ctx.quadraticCurveTo(
      cx + Math.cos(ang + 0.1) * 115,
      cy + Math.sin(ang + 0.1) * 115,
      cx + Math.cos(ang - 0.08) * 165,
      cy + Math.sin(ang - 0.08) * 165
    );
    ctx.stroke();
  }

  // Lifelike Hazel-Brown Iris (adult human iris ~44% of exposed aperture)
  const irisR = 46;
  const irisGrad = ctx.createRadialGradient(cx, cy, 12, cx, cy, irisR);
  irisGrad.addColorStop(0, '#160b06');
  irisGrad.addColorStop(0.28, '#6e4123');
  irisGrad.addColorStop(0.76, '#462614');
  irisGrad.addColorStop(0.92, '#231109');
  irisGrad.addColorStop(1, '#120804');
  ctx.fillStyle = irisGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, irisR, 0, Math.PI * 2);
  ctx.fill();

  // Radial iris muscle fibers
  for (let i = 0; i < 84; i++) {
    const ang = (i / 84) * Math.PI * 2;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(168, 112, 66, 0.34)' : 'rgba(28, 14, 7, 0.42)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * 18, cy + Math.sin(ang) * 18);
    ctx.lineTo(cx + Math.cos(ang) * (irisR - 3), cy + Math.sin(ang) * (irisR - 3));
    ctx.stroke();
  }

  // Crisp deep pupil
  ctx.fillStyle = '#050507';
  ctx.beginPath();
  ctx.arc(cx, cy, 17, 0, Math.PI * 2);
  ctx.fill();

  // Sharp corneal specular catchlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.beginPath();
  ctx.arc(cx + 11, cy - 11, 5.5, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createCottonTeePbrTextures(maxAnisotropy: number): PbrTextureSet {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const height = new Float32Array(w * h);
  const roughBase = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const knit = Math.sin(x * 1.45) * 0.18 + Math.cos(y * 1.95) * 0.14;
      const drape = Math.sin(x * 0.08 + y * 0.05) * 0.24;
      height[idx] = 0.5 + knit + drape + (Math.random() - 0.5) * 0.08;
      roughBase[idx] = 0.88 + (Math.random() - 0.5) * 0.05;

      const shade = Math.round(98 + knit * 6 + drape * 12);
      ctx.fillStyle = `rgb(${shade},${shade + 4},${shade + 9})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const { normalMap, roughnessMap } = buildNormalAndRoughnessFromHeight(height, roughBase, w, h, 2.0);
  return { map, normalMap, roughnessMap };
}

export function createLeatherPbrTextures(maxAnisotropy: number): PbrTextureSet {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1f2228';
  ctx.fillRect(0, 0, w, h);

  const height = new Float32Array(w * h);
  const roughBase = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const cell = Math.sin(x * 0.45 + Math.sin(y * 0.35)) * Math.cos(y * 0.48 + Math.cos(x * 0.31));
      const crease = Math.sin(y * 0.11 + Math.sin(x * 0.07) * 1.8) * 0.28;
      const grain = cell * 0.32 + crease + (Math.random() - 0.5) * 0.1;
      height[idx] = 0.5 + grain;
      roughBase[idx] = 0.43 + (1 - Math.abs(cell)) * 0.22;

      const shade = Math.round(30 + grain * 15);
      ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }

  ctx.strokeStyle = 'rgba(175, 182, 195, 0.16)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 24; i++) {
    const sx = Math.random() * w;
    const sy = Math.random() * h;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + 12 + Math.random() * 18, sy - 6 + Math.random() * 12);
    ctx.stroke();
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const { normalMap, roughnessMap } = buildNormalAndRoughnessFromHeight(height, roughBase, w, h, 3.2);
  return { map, normalMap, roughnessMap };
}

export function createMotoDenimPbrTextures(maxAnisotropy: number): PbrTextureSet {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const height = new Float32Array(w * h);
  const roughBase = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const twill = Math.sin((x + y) * 1.18) * 0.26;
      const whisk = Math.sin(y * 0.12) * 0.14;
      const hVal = 0.5 + twill + whisk + (Math.random() - 0.5) * 0.08;

      height[idx] = hVal;
      roughBase[idx] = 0.82;

      const col = Math.max(16, Math.min(72, Math.round(33 + twill * 12 + whisk * 9)));
      ctx.fillStyle = `rgb(${col},${col + 3},${col + 8})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const { normalMap, roughnessMap } = buildNormalAndRoughnessFromHeight(height, roughBase, w, h, 3.2);
  return { map, normalMap, roughnessMap };
}

export function createHairPbrTextures(maxAnisotropy: number): PbrTextureSet {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#2b1c14';
  ctx.fillRect(0, 0, w, h);

  const height = new Float32Array(w * h);
  const roughBase = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      // Fine hair strands running along V (y) and rippling gently across U (x)
      const fine = Math.sin(x * 1.55 + Math.sin(y * 0.06) * 2.0) * 0.35;
      const macro = Math.sin(x * 0.42 + y * 0.05) * 0.3;
      const strand = fine + macro;
      height[idx] = 0.5 + strand;
      roughBase[idx] = 0.36 + (1 - (strand * 0.4 + 0.5)) * 0.32;

      const r = Math.round(45 + strand * 22);
      const g = Math.round(29 + strand * 15);
      const b = Math.round(20 + strand * 10);
      ctx.fillStyle = `rgb(${Math.max(15, r)},${Math.max(10, g)},${Math.max(7, b)})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const { normalMap, roughnessMap } = buildNormalAndRoughnessFromHeight(height, roughBase, w, h, 3.4);
  return { map, normalMap, roughnessMap };
}
