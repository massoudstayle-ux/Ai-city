import * as THREE from 'three';

const npcFaceCache = new Map<string, THREE.CanvasTexture>();
let fabricBumpCache: THREE.CanvasTexture | null = null;
let grilleTexCache: THREE.CanvasTexture | null = null;
let tireTreadCache: THREE.CanvasTexture | null = null;
let taxiCheckerCache: THREE.CanvasTexture | null = null;
let taxiRoofCache: THREE.CanvasTexture | null = null;
let policeDoorCache: THREE.CanvasTexture | null = null;
let plateTexCache: THREE.CanvasTexture | null = null;

const npcEyeCache = new Map<number, THREE.CanvasTexture>();

function colorToRgb(hex: number): [number, number, number] {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

function rgbStr(r: number, g: number, b: number, a = 1): string {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  return a < 1 ? `rgba(${cr},${cg},${cb},${a})` : `rgb(${cr},${cg},${cb})`;
}

/**
 * Shared frontal-weighted spherical UV mapping for sculpted NPC human heads.
 */
export function npcHeadSphereCoordsToUV(
  xSphere: number,
  zSphere: number,
  localY: number
): [number, number] {
  const theta = Math.atan2(xSphere, zSphere);
  const a = theta / Math.PI;
  const u = 0.5 + 0.5 * Math.sign(a) * Math.pow(Math.abs(a), 0.62);
  const v = THREE.MathUtils.clamp((localY - 0.015) / (0.265 - 0.015), 0, 1);
  return [u, v];
}

/**
 * Generates a realistic 512x512 anatomical human face texture aligned to buildSculptedNpcHeadGeometry().
 * Includes multi-stroke eyebrows, orbital socket & lid-crease shading, nostrils, blended lips,
 * facial pores, and stubble/goatee diversity.
 */
export function getNpcFaceTexture(skinColor: number, variant: number): THREE.CanvasTexture {
  const key = `${skinColor}_${variant}`;
  const cached = npcFaceCache.get(key);
  if (cached) return cached;

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const toPx = (worldX: number, localY: number, localZ = 0.095) => {
    const [u, v] = npcHeadSphereCoordsToUV(worldX / 0.8, (localZ - 0.004) / 1.0, localY);
    return { x: u * size, y: (1 - v) * size };
  };

  const [r, g, b] = colorToRgb(skinColor);
  const cx = size * 0.5;

  // Base vertical skin tone gradient (slightly warmer cheeks/forehead, subtle jaw shadow)
  const baseGrad = ctx.createLinearGradient(0, 0, 0, size);
  baseGrad.addColorStop(0, rgbStr(r - 12, g - 12, b - 10));
  baseGrad.addColorStop(0.28, rgbStr(r + 6, g + 4, b + 3));
  baseGrad.addColorStop(0.62, rgbStr(r, g, b));
  baseGrad.addColorStop(1, rgbStr(r - 18, g - 18, b - 16));
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle side-of-head volume shading
  const sideL = ctx.createLinearGradient(0, 0, cx * 0.55, 0);
  sideL.addColorStop(0, rgbStr(r - 36, g - 34, b - 30, 0.25));
  sideL.addColorStop(1, rgbStr(r, g, b, 0));
  ctx.fillStyle = sideL;
  ctx.fillRect(0, 0, cx * 0.55, size);

  const sideR = ctx.createLinearGradient(size, 0, size - cx * 0.55, 0);
  sideR.addColorStop(0, rgbStr(r - 36, g - 34, b - 30, 0.25));
  sideR.addColorStop(1, rgbStr(r, g, b, 0));
  ctx.fillStyle = sideR;
  ctx.fillRect(size - cx * 0.55, 0, cx * 0.55, size);

  // Forehead highlight
  const fhPt = toPx(0, 0.188, 0.096);
  const fhGrad = ctx.createRadialGradient(fhPt.x, fhPt.y, 4, fhPt.x, fhPt.y, 56);
  fhGrad.addColorStop(0, rgbStr(r + 18, g + 14, b + 12, 0.26));
  fhGrad.addColorStop(1, rgbStr(r, g, b, 0));
  ctx.fillStyle = fhGrad;
  ctx.fillRect(fhPt.x - 60, fhPt.y - 45, 120, 90);

  // Cheek warmth
  for (const side of [-1, 1]) {
    const ch = toPx(side * 0.039, 0.125, 0.088);
    const chGrad = ctx.createRadialGradient(ch.x, ch.y, 3, ch.x, ch.y, 36);
    chGrad.addColorStop(0, rgbStr(r + 16, g - 6, b - 8, 0.22));
    chGrad.addColorStop(1, rgbStr(r, g, b, 0));
    ctx.fillStyle = chGrad;
    ctx.fillRect(ch.x - 38, ch.y - 38, 76, 76);
  }

  // Eye sockets, eyelid creases, under-eye hollow & multi-stroke eyebrows
  const browColor = variant % 3 === 1 ? 'rgba(56,36,22,0.88)' : 'rgba(24,18,15,0.88)';
  for (const side of [-1, 1]) {
    const ep = toPx(side * 0.0275, 0.152, 0.088);
    const sock = ctx.createRadialGradient(ep.x, ep.y, 6, ep.x, ep.y, 28);
    sock.addColorStop(0, rgbStr(r - 42, g - 38, b - 34, 0.56));
    sock.addColorStop(0.6, rgbStr(r - 24, g - 22, b - 18, 0.26));
    sock.addColorStop(1, rgbStr(r, g, b, 0));
    ctx.fillStyle = sock;
    ctx.fillRect(ep.x - 30, ep.y - 26, 60, 52);

    // Upper eyelid crease
    ctx.strokeStyle = rgbStr(r - 48, g - 44, b - 38, 0.45);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(ep.x - side * 12, ep.y - 3);
    ctx.quadraticCurveTo(ep.x, ep.y - 10, ep.x + side * 13, ep.y - 2);
    ctx.stroke();

    // Multi-stroke textured eyebrow
    const inner = toPx(side * 0.011, 0.168, 0.098);
    const arch = toPx(side * 0.03, 0.173, 0.095);
    const outer = toPx(side * 0.048, 0.167, 0.084);
    ctx.strokeStyle = 'rgba(32,20,14,0.28)';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(inner.x, inner.y);
    ctx.quadraticCurveTo(arch.x, arch.y, outer.x, outer.y);
    ctx.stroke();

    ctx.strokeStyle = browColor;
    ctx.lineWidth = 1.25;
    for (let hIdx = 0; hIdx < 34; hIdx++) {
      const t = hIdx / 33;
      const omt = 1 - t;
      const bx = omt * omt * inner.x + 2 * omt * t * arch.x + t * t * outer.x;
      const by = omt * omt * inner.y + 2 * omt * t * arch.y + t * t * outer.y + (Math.random() - 0.5) * 2.4;
      ctx.beginPath();
      ctx.moveTo(bx, by + 1.5);
      ctx.lineTo(bx + side * 4.5, by - 2.5);
      ctx.stroke();
    }
  }

  // Nose bridge highlight & distinct nostril pits
  const bridgeTop = toPx(0, 0.155, 0.104);
  const bridgeTip = toPx(0, 0.114, 0.115);
  const noseHi = ctx.createLinearGradient(cx - 7, 0, cx + 7, 0);
  noseHi.addColorStop(0, rgbStr(r - 22, g - 20, b - 18, 0.16));
  noseHi.addColorStop(0.5, rgbStr(r + 22, g + 16, b + 12, 0.25));
  noseHi.addColorStop(1, rgbStr(r - 22, g - 20, b - 18, 0.16));
  ctx.fillStyle = noseHi;
  ctx.fillRect(cx - 8, bridgeTop.y, 16, bridgeTip.y - bridgeTop.y + 18);

  for (const side of [-1, 1]) {
    const nos = toPx(side * 0.0082, 0.1045, 0.105);
    ctx.fillStyle = rgbStr(r - 58, g - 56, b - 52, 0.78);
    ctx.beginPath();
    ctx.ellipse(nos.x, nos.y, 4.2, 2.7, side * -0.22, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft natural lips aligned to sculpted lip mesh
  const lipL = toPx(-0.02, 0.0776, 0.092);
  const lipR = toPx(0.02, 0.0776, 0.092);
  const lipMid = toPx(0, 0.0776, 0.1);
  const lipGrad = ctx.createLinearGradient(0, lipMid.y - 8, 0, lipMid.y + 9);
  lipGrad.addColorStop(0, rgbStr(r - 18, g - 34, b - 34, 0.55));
  lipGrad.addColorStop(0.48, rgbStr(r - 40, g - 54, b - 52, 0.82));
  lipGrad.addColorStop(1, rgbStr(r - 14, g - 30, b - 30, 0.6));
  ctx.fillStyle = lipGrad;
  ctx.beginPath();
  ctx.moveTo(lipL.x, lipL.y);
  ctx.quadraticCurveTo(cx - 6, lipMid.y - 6, cx, lipMid.y - 4);
  ctx.quadraticCurveTo(cx + 6, lipMid.y - 6, lipR.x, lipR.y);
  ctx.quadraticCurveTo(cx, lipMid.y + 9, lipL.x, lipL.y);
  ctx.fill();

  ctx.strokeStyle = rgbStr(r - 68, g - 72, b - 68, 0.75);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(lipL.x - 1, lipL.y + 0.5);
  ctx.quadraticCurveTo(cx, lipMid.y + 1.5, lipR.x + 1, lipR.y + 0.5);
  ctx.stroke();

  // Facial hair variants (0: full stubble, 2: mustache + goatee stubble, 1/3: clean-shaven)
  if (variant === 0 || variant === 2) {
    const jawPt = toPx(0, 0.056, 0.088);
    const beardGrad = ctx.createRadialGradient(jawPt.x, jawPt.y, 12, jawPt.x, jawPt.y - 8, 96);
    beardGrad.addColorStop(0, 'rgba(26,20,17,0.34)');
    beardGrad.addColorStop(0.65, 'rgba(26,20,17,0.18)');
    beardGrad.addColorStop(1, 'rgba(26,20,17,0)');
    ctx.fillStyle = beardGrad;
    ctx.fillRect(cx - 105, lipMid.y - 24, 210, 130);

    const follicleCount = variant === 0 ? 4200 : 1800;
    for (let i = 0; i < follicleCount; i++) {
      const angSpan = variant === 0 ? 2.15 : 0.85;
      const ang = (Math.random() - 0.5) * angSpan;
      const localY = 0.024 + Math.random() * 0.085;
      if (variant === 2 && localY > 0.095) continue;
      const wx = Math.sin(ang) * 0.076;
      const wz = Math.cos(ang) * 0.09 + 0.004;
      const pt = toPx(wx, localY, wz);
      if (Math.abs(pt.x - cx) < 28 && pt.y > lipMid.y - 5 && pt.y < lipMid.y + 9) continue;
      ctx.fillStyle = `rgba(20,14,11,${(0.24 + Math.random() * 0.2).toFixed(2)})`;
      ctx.fillRect(pt.x, pt.y, 1.1, 1.5);
    }
  }

  // Subtle skin pore variation
  for (let i = 0; i < 2400; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const d = (Math.random() - 0.5) * 14;
    ctx.fillStyle = rgbStr(r + d, g + d * 0.9, b + d * 0.85, 0.18);
    ctx.fillRect(px, py, 1.5, 1.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  npcFaceCache.set(key, tex);
  return tex;
}

/**
 * Generates a natural adult sclera + iris + pupil + catchlight eye texture for NPCs.
 */
export function getNpcEyeTexture(irisHex: number): THREE.CanvasTexture {
  const cached = npcEyeCache.get(irisHex);
  if (cached) return cached;

  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const cx = w * 0.5;
  const cy = h * 0.5;

  const scleraGrad = ctx.createRadialGradient(cx, cy, 20, cx, cy, 120);
  scleraGrad.addColorStop(0, '#f3efec');
  scleraGrad.addColorStop(0.6, '#e6dcd6');
  scleraGrad.addColorStop(1, '#c5a59c');
  ctx.fillStyle = scleraGrad;
  ctx.fillRect(0, 0, w, h);

  const [ir, ig, ib] = colorToRgb(irisHex);
  const irisR = 24;
  const irisGrad = ctx.createRadialGradient(cx, cy, 6, cx, cy, irisR);
  irisGrad.addColorStop(0, '#120a06');
  irisGrad.addColorStop(0.4, rgbStr(ir, ig, ib));
  irisGrad.addColorStop(0.88, rgbStr(ir * 0.55, ig * 0.55, ib * 0.55));
  irisGrad.addColorStop(1, '#0e0806');
  ctx.fillStyle = irisGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, irisR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#050507';
  ctx.beginPath();
  ctx.arc(cx, cy, 9.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.arc(cx + 5.5, cy - 5.5, 3, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  npcEyeCache.set(irisHex, tex);
  return tex;
}

export function getFabricBumpTexture(): THREE.CanvasTexture {
  if (fabricBumpCache) return fabricBumpCache;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)';
    ctx.fillRect(0, y, size, 1);
  }
  for (let x = 0; x < size; x += 2) {
    ctx.fillStyle = x % 4 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.09)';
    ctx.fillRect(x, 0, 1, size);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  fabricBumpCache = tex;
  return tex;
}

export function getGrilleTexture(): THREE.CanvasTexture {
  if (grilleTexCache) return grilleTexCache;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#2b3240';
  ctx.lineWidth = 2;
  const step = 12;
  for (let y = -size; y < size * 2; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y + size * 0.45);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, y + size * 0.45);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1.5);
  grilleTexCache = tex;
  return tex;
}

export function getTireTreadTexture(): THREE.CanvasTexture {
  if (tireTreadCache) return tireTreadCache;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#181a20';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#0c0d11';
  for (let y = 0; y < size; y += 10) {
    ctx.fillRect(10, y, 28, 4);
    ctx.fillRect(50, y + 5, 28, 4);
    ctx.fillRect(90, y, 28, 4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 5);
  tireTreadCache = tex;
  return tex;
}

export function getTaxiCheckerTexture(): THREE.CanvasTexture {
  if (taxiCheckerCache) return taxiCheckerCache;
  const w = 256;
  const h = 32;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, w, h);

  const sq = 16;
  for (let x = 0; x < w; x += sq) {
    for (let row = 0; row < 2; row++) {
      if ((Math.floor(x / sq) + row) % 2 === 0) {
        ctx.fillStyle = '#111827';
        ctx.fillRect(x, row * sq, sq, sq);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  taxiCheckerCache = tex;
  return tex;
}

export function getTaxiRoofTexture(): THREE.CanvasTexture {
  if (taxiRoofCache) return taxiRoofCache;
  const w = 256;
  const h = 96;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#fde047';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, w - 12, h - 12);

  ctx.fillStyle = '#111827';
  ctx.font = 'bold 54px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TAXI', w / 2, h / 2 + 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  taxiRoofCache = tex;
  return tex;
}

export function getPoliceDoorTexture(): THREE.CanvasTexture {
  if (policeDoorCache) return policeDoorCache;
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, w, h);

  // Dark navy/gold stripe
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 12, w, 12);
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 26, w, 5);

  // Gold police shield badge on left
  ctx.fillStyle = '#eab308';
  ctx.beginPath();
  ctx.moveTo(46, 46);
  ctx.lineTo(66, 54);
  ctx.lineTo(62, 84);
  ctx.lineTo(46, 98);
  ctx.lineTo(30, 84);
  ctx.lineTo(26, 54);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 3;
  ctx.stroke();

  // POLICE text
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('POLICE', 82, 66);

  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('INTERCEPTOR  •  911', 82, 96);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  policeDoorCache = tex;
  return tex;
}

export function getLicensePlateTexture(): THREE.CanvasTexture {
  if (plateTexCache) return plateTexCache;
  const w = 256;
  const h = 96;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 0, w, 24);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('MIDAN CITY', w / 2, 16);

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 42px monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText('6SA-492', w / 2, 58);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  plateTexCache = tex;
  return tex;
}
