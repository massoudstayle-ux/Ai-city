import React, { useRef, useState } from 'react';

interface TouchJoystickProps {
  inVehicle: boolean;
  onChange: (x: number, y: number) => void;
}

export const TouchJoystick: React.FC<TouchJoystickProps> = ({ inVehicle, onChange }) => {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [active, setActive] = useState(false);

  const updateStick = (clientX: number, clientY: number) => {
    const el = baseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxRadius = Math.max(28, Math.min(46, rect.width * 0.34));
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);

    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }

    setKnobOffset({ x: dx, y: dy });

    // Normalize -1..1 (invert Y so up = +1 forward)
    const normX = Math.abs(dx) < 5 ? 0 : dx / maxRadius;
    const normY = Math.abs(dy) < 5 ? 0 : -dy / maxRadius;
    onChange(normX, normY);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (pointerIdRef.current !== null) return;
    pointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setActive(true);
    updateStick(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    updateStick(e.clientX, e.clientY);
  };

  const releaseStick = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    pointerIdRef.current = null;
    setActive(false);
    setKnobOffset({ x: 0, y: 0 });
    onChange(0, 0);
  };

  return (
    <div
      ref={baseRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={releaseStick}
      onPointerCancel={releaseStick}
      aria-label={inVehicle ? 'عصا توجيه السيارة' : 'عصا التحكم بالحركة'}
      className="landscape-joystick touch-none-strict relative flex h-32 w-32 sm:h-36 sm:w-36 items-center justify-center rounded-full border-2 border-white/25 bg-[#0c121e]/75 shadow-xl"
    >
      {/* Subtle crosshairs */}
      <div className="pointer-events-none absolute inset-3 rounded-full border border-white/10" />
      <span className="pointer-events-none absolute top-2 text-[10px] font-bold text-white/40">
        {inVehicle ? '•' : '▲'}
      </span>
      <span className="pointer-events-none absolute bottom-2 text-[10px] font-bold text-white/40">
        {inVehicle ? '•' : '▼'}
      </span>
      <span className="pointer-events-none absolute left-2.5 text-[10px] font-bold text-white/40">
        ◀
      </span>
      <span className="pointer-events-none absolute right-2.5 text-[10px] font-bold text-white/40">
        ▶
      </span>

      {/* Thumb Knob */}
      <div
        style={{
          transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
          transition: active ? 'none' : 'transform 140ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        className={`landscape-joystick-knob pointer-events-none flex h-14 w-14 items-center justify-center rounded-full border-2 shadow-lg ${
          active
            ? 'border-amber-400 bg-amber-500/90 text-slate-950'
            : 'border-white/40 bg-slate-200/85 text-slate-900'
        }`}
      >
        <div className="h-5 w-5 rounded-full bg-slate-900/20" />
      </div>
    </div>
  );
};
