import * as THREE from 'three';

export function createRoadTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Realistic weathered urban asphalt
  ctx.fillStyle = '#252a34';
  ctx.fillRect(0, 0, size, size);

  // Subtle darker tire-wear lane sheen
  const wear = ctx.createLinearGradient(0, 0, size, 0);
  wear.addColorStop(0, 'rgba(0,0,0,0.06)');
  wear.addColorStop(0.25, 'rgba(0,0,0,0.16)');
  wear.addColorStop(0.5, 'rgba(255,255,255,0.02)');
  wear.addColorStop(0.75, 'rgba(0,0,0,0.16)');
  wear.addColorStop(1, 'rgba(0,0,0,0.06)');
  ctx.fillStyle = wear;
  ctx.fillRect(0, 0, size, size);

  // Fine stone aggregate grain
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 28 + Math.floor(Math.random() * 28);
    ctx.fillStyle = `rgb(${v},${v + 3},${v + 8})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle asphalt tar crack seams
  ctx.strokeStyle = 'rgba(12,14,18,0.42)';
  ctx.lineWidth = 1.4;
  for (let c = 0; c < 4; c++) {
    let cx = Math.random() * size;
    let cy = Math.random() * size;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 6; s++) {
      cx += (Math.random() - 0.5) * 44;
      cy += (Math.random() - 0.5) * 44;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(34, 34);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createSidewalkTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#b4b9c2';
  ctx.fillRect(0, 0, size, size);

  // Clean concrete slab paving grid with subtle bevel highlight
  const step = 64;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const shade = 172 + Math.floor(Math.random() * 14);
      ctx.fillStyle = `rgb(${shade},${shade + 3},${shade + 7})`;
      ctx.fillRect(x + 2, y + 2, step - 3, step - 3);
    }
  }

  ctx.strokeStyle = '#7e8694';
  ctx.lineWidth = 2;
  for (let i = 0; i <= size; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Fine sandstone/concrete speckle
  for (let i = 0; i < 1600; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 148 + Math.floor(Math.random() * 34);
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 4},0.38)`;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createBuildingFacadeTexture(
  baseColor: string,
  windowGlow: string,
  style: 'glass' | 'condo' | 'modern' | 'warm',
  maxAnisotropy: number
): THREE.CanvasTexture {
  const w = 512;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical architectural concrete/stone grain
  for (let i = 0; i < 2400; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.04)';
    ctx.fillRect(Math.random() * w, Math.random() * h, 3, 6);
  }

  const cols = style === 'glass' ? 8 : style === 'condo' ? 4 : 5;
  const rows = style === 'glass' ? 20 : style === 'condo' ? 14 : 14;
  const padX = w / cols;
  const padY = h / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * padY;

    // Horizontal architectural spandrel band / floor slab
    ctx.fillStyle = style === 'glass' ? '#1e2d40' : 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, y0, w, style === 'glass' ? 10 : 7);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(0, y0 + (style === 'glass' ? 10 : 7), w, 2);

    for (let c = 0; c < cols; c++) {
      const margin = style === 'glass' ? 5 : style === 'condo' ? 10 : 12;
      const wx = c * padX + margin;
      const wy = y0 + (style === 'glass' ? 12 : 13);
      const ww = padX - margin * 2;
      const wh = padY - (style === 'glass' ? 16 : 20);

      // Mullion / recessed window frame
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);

      const lit = Math.random() > 0.58;
      if (style === 'glass') {
        const grad = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
        if (lit) {
          grad.addColorStop(0, windowGlow);
          grad.addColorStop(0.55, '#64a6d8');
          grad.addColorStop(1, '#294c70');
        } else {
          grad.addColorStop(0, '#4f85b4');
          grad.addColorStop(0.45, '#2b4d70');
          grad.addColorStop(1, '#152538');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(wx, wy, ww, wh);

        // Coastal sky diagonal reflection streak across glass curtain wall
        ctx.fillStyle = 'rgba(224,242,254,0.18)';
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + ww * 0.55, wy);
        ctx.lineTo(wx + ww * 0.18, wy + wh);
        ctx.lineTo(wx, wy + wh);
        ctx.closePath();
        ctx.fill();
      } else if (style === 'condo') {
        // Coastal stucco condo sliding glass + balcony shadow
        const grad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
        grad.addColorStop(0, lit ? windowGlow : '#385d7c');
        grad.addColorStop(1, lit ? '#5b829e' : '#1b2c3d');
        ctx.fillStyle = grad;
        ctx.fillRect(wx, wy, ww, wh);

        // Sliding door center mullion & horizontal glass railing line
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(wx + ww * 0.49, wy, 3, wh);
        ctx.fillStyle = 'rgba(255,255,255,0.38)';
        ctx.fillRect(wx - 4, wy + wh * 0.62, ww + 8, 3);
        ctx.fillStyle = 'rgba(186,230,253,0.22)';
        ctx.fillRect(wx - 4, wy + wh * 0.65, ww + 8, wh * 0.35);
      } else {
        // Commercial modern / warm brick windows with interior blinds
        ctx.fillStyle = lit ? windowGlow : '#1c2635';
        ctx.fillRect(wx, wy, ww, wh);

        if (!lit) {
          ctx.fillStyle = 'rgba(148,163,184,0.16)';
          ctx.fillRect(wx + 2, wy + 2, ww - 4, wh * 0.32);
        }
        // Center cross frame
        ctx.fillStyle = '#141a24';
        ctx.fillRect(wx + ww * 0.48, wy, 3, wh);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(wx - 3, wy + wh + 2, ww + 6, 4);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createPalmBarkTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#73573f';
  ctx.fillRect(0, 0, w, h);

  // Horizontal palm trunk growth rings
  for (let y = 0; y < h; y += 14) {
    ctx.fillStyle = 'rgba(42,28,18,0.55)';
    ctx.fillRect(0, y, w, 4);
    ctx.fillStyle = 'rgba(166,134,102,0.32)';
    ctx.fillRect(0, y + 4, w, 3);
  }
  for (let i = 0; i < 450; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(30,20,12,0.22)' : 'rgba(200,175,145,0.12)';
    ctx.fillRect(Math.random() * w, Math.random() * h, 4, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  return tex;
}

export function createPalmFrondTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);

  // Central stem rachis (runs along y from base 256 to tip 8)
  ctx.strokeStyle = '#6b8e23';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(w / 2, h);
  ctx.lineTo(w / 2, 10);
  ctx.stroke();

  // Feathered palm leaflets on both sides
  const pairs = 22;
  for (let i = 1; i < pairs; i++) {
    const t = i / pairs;
    const y = h * (1 - t * 0.94);
    const span = Math.sin(t * Math.PI * 0.88) * 114 + 14;
    const droop = 18 * (1 - t * 0.35);

    [-1, 1].forEach((side) => {
      const grad = ctx.createLinearGradient(w / 2, y, w / 2 + side * span, y - droop);
      grad.addColorStop(0, '#2e7d32');
      grad.addColorStop(0.55, '#3fa34d');
      grad.addColorStop(1, '#65b84f');
      ctx.fillStyle = grad;

      ctx.beginPath();
      ctx.moveTo(w / 2, y + 3);
      ctx.quadraticCurveTo(w / 2 + side * span * 0.55, y - droop * 0.7 - 5, w / 2 + side * span, y - droop);
      ctx.quadraticCurveTo(w / 2 + side * span * 0.5, y - droop * 0.3 + 4, w / 2, y - 3);
      ctx.closePath();
      ctx.fill();
    });
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createStorefrontSignTexture(
  title: string,
  bgHex: string,
  fgHex: string
): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = fgHex;
  ctx.lineWidth = 5;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  ctx.fillStyle = fgHex;
  ctx.font = 'bold 48px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, w / 2, h / 2 + 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createAwningStripeTexture(colorA: string, colorB: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const stripes = 8;
  const sw = size / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? colorA : colorB;
    ctx.fillRect(i * sw, 0, sw, size);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

export function createBillboardTexture(
  headline: string,
  subline: string,
  bgA: string,
  bgB: string,
  accent: string
): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, bgA);
  grad.addColorStop(1, bgB);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = accent;
  ctx.fillRect(0, h - 18, w, 18);
  ctx.fillRect(24, 34, 10, 160);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 54px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(headline, 54, 96);

  ctx.fillStyle = accent;
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText(subline, 56, 158);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSkyDomeTexture(): THREE.CanvasTexture {
  const w = 32;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#1e6ec7');   // Deep coastal zenith blue
  grad.addColorStop(0.32, '#4ea3ec');  // Mid sky azure
  grad.addColorStop(0.49, '#a7daf9');  // Warm bright horizon mist
  grad.addColorStop(0.55, '#cce8fa');  // Sea-level haze
  grad.addColorStop(1.0, '#0c4a6e');   // Below horizon ocean reflection

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0,0,0,0.62)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
