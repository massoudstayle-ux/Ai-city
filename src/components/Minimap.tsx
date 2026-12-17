import React, { useEffect, useRef } from 'react';
import { MinimapEntity } from '../game/types';

interface MinimapProps {
  playerX: number;
  playerZ: number;
  playerHeading: number;
  entities: MinimapEntity[];
  wantedLevel: number;
}

const ROAD_COORDS = [-120, -80, -40, 0, 40, 80, 120];

export const Minimap: React.FC<MinimapProps> = ({
  playerX,
  playerZ,
  playerHeading,
  entities,
  wantedLevel,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    const half = size / 2;
    const scale = 0.78; // pixels per world meter

    ctx.clearRect(0, 0, size, size);

    // Clip circle
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.clip();

    // Water / Base background
    ctx.fillStyle = '#0c2742';
    ctx.fillRect(0, 0, size, size);

    // Island ground
    const worldToMapX = (wx: number) => half + (wx - playerX) * scale;
    const worldToMapY = (wz: number) => half + (wz - playerZ) * scale;

    const ix = worldToMapX(-148);
    const iy = worldToMapY(-148);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(ix, iy, 296 * scale, 296 * scale);

    // Roads
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 10 * scale;
    for (const rc of ROAD_COORDS) {
      const mx = worldToMapX(rc);
      ctx.beginPath();
      ctx.moveTo(mx, worldToMapY(-146));
      ctx.lineTo(mx, worldToMapY(146));
      ctx.stroke();

      const my = worldToMapY(rc);
      ctx.beginPath();
      ctx.moveTo(worldToMapX(-146), my);
      ctx.lineTo(worldToMapX(146), my);
      ctx.stroke();
    }

    // Entities
    for (const ent of entities) {
      const ex = worldToMapX(ent.x);
      const ey = worldToMapY(ent.z);

      if (ent.type === 'mission') {
        const dx = ex - half;
        const dy = ey - half;
        const dist = Math.hypot(dx, dy);
        const maxR = half - 10;
        if (dist > maxR) {
          // Edge pointer for off-map mission target
          const angle = Math.atan2(dy, dx);
          const px = half + Math.cos(angle) * maxR;
          const py = half + Math.sin(angle) * maxR;
          ctx.fillStyle = '#f59e0b';
          ctx.beginPath();
          ctx.arc(px, py, 5.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        } else {
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(ex, ey, 6, 0, Math.PI * 2);
          ctx.stroke();
        }
        continue;
      }

      if (ent.type === 'cash') {
        ctx.fillStyle = '#10b981';
        ctx.fillRect(ex - 2.5, ey - 2.5, 5, 5);
      } else if (ent.type === 'ramp') {
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(ex - 3, ey - 2, 6, 4);
      } else if (ent.type === 'hospital') {
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(ex - 5, ey - 5, 10, 10);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(ex - 3, ey - 1, 6, 2);
        ctx.fillRect(ex - 1, ey - 3, 2, 6);
      } else if (ent.type === 'police_hq') {
        ctx.fillStyle = '#2563eb';
        ctx.fillRect(ex - 5, ey - 5, 10, 10);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 7px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('P', ex, ey + 0.5);
      } else if (ent.type === 'restaurant') {
        ctx.fillStyle = '#f97316';
        ctx.fillRect(ex - 4, ey - 4, 8, 8);
        ctx.strokeStyle = '#fff7ed';
        ctx.lineWidth = 1;
        ctx.strokeRect(ex - 4, ey - 4, 8, 8);
      } else if (ent.type === 'cafe') {
        ctx.fillStyle = '#d97706';
        ctx.beginPath();
        ctx.arc(ex, ey, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fef3c7';
        ctx.lineWidth = 1;
        ctx.stroke();
      } else if (ent.type === 'nightclub') {
        ctx.fillStyle = '#d946ef';
        ctx.beginPath();
        ctx.moveTo(ex, ey - 5);
        ctx.lineTo(ex + 5, ey);
        ctx.lineTo(ex, ey + 5);
        ctx.lineTo(ex - 5, ey);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#fdf4ff';
        ctx.lineWidth = 1;
        ctx.stroke();
      } else if (ent.type === 'police') {
        ctx.fillStyle = wantedLevel > 0 ? '#ef4444' : '#60a5fa';
        ctx.beginPath();
        ctx.arc(ex, ey, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.arc(ex, ey, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Player Arrow at center
    ctx.save();
    ctx.translate(half, half);
    // In Three.js: +X right, +Z down on top-down map; heading=0 faces +Z (down)
    ctx.rotate(-playerHeading + Math.PI);
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5.5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5.5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // Outer border ring
    ctx.strokeStyle = wantedLevel > 0 ? '#ef4444' : 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.stroke();
  }, [playerX, playerZ, playerHeading, entities, wantedLevel]);

  return (
    <div className="landscape-minimap pointer-events-none relative h-[104px] w-[104px] sm:h-[124px] sm:w-[124px] shrink-0 rounded-full bg-[#0b1220]/90 shadow-lg">
      <canvas
        ref={canvasRef}
        width={128}
        height={128}
        className="h-full w-full rounded-full"
      />
      <span className="pointer-events-none absolute -bottom-1 left-1/2 -translate-x-1/2 rounded bg-[#0f172a] px-1.5 py-0.5 text-[10px] font-bold text-slate-300 border border-white/15">
        N
      </span>
    </div>
  );
};
