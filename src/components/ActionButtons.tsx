import React from 'react';
import {
  CarFront,
  DoorOpen,
  Flame,
  Footprints,
  Hand,
  LogOut,
  Megaphone,
  MessageCircle,
  ArrowUp,
  ArrowDown,
  Gauge,
  OctagonX,
  Armchair,
  ShoppingBag,
} from 'lucide-react';

interface ActionButtonsProps {
  inVehicle: boolean;
  canEnterVehicle: boolean;
  nearbyVehicleLabel: string;
  canEnterBuilding: boolean;
  nearbyBuildingLabel: string;
  canExitBuilding: boolean;
  canUseCounter: boolean;
  counterPromptLabel: string;
  canSitBench: boolean;
  isSitting: boolean;
  nearbyNpcName: string;
  nitro: number;
  crouching: boolean;
  onSprintChange: (pressed: boolean) => void;
  onToggleCrouch: () => void;
  onJump: () => void;
  onAttack: () => void;
  onEnterExit: () => void;
  onEnterExitBuilding: () => void;
  onOpenCounter: () => void;
  onSitBench: () => void;
  onTalkNpc: () => void;
  onGasChange: (pressed: boolean) => void;
  onBrakeChange: (pressed: boolean) => void;
  onNitroChange: (pressed: boolean) => void;
  onHornChange: (pressed: boolean) => void;
}

export const ActionButtons: React.FC<ActionButtonsProps> = ({
  inVehicle,
  canEnterVehicle,
  nearbyVehicleLabel,
  canEnterBuilding,
  nearbyBuildingLabel,
  canExitBuilding,
  canUseCounter,
  counterPromptLabel,
  canSitBench,
  isSitting,
  nearbyNpcName,
  nitro,
  crouching,
  onSprintChange,
  onToggleCrouch,
  onJump,
  onAttack,
  onEnterExit,
  onEnterExitBuilding,
  onOpenCounter,
  onSitBench,
  onTalkNpc,
  onGasChange,
  onBrakeChange,
  onNitroChange,
  onHornChange,
}) => {
  const stopProp = (e: React.PointerEvent) => e.stopPropagation();

  if (inVehicle) {
    return (
      <div
        onPointerDown={stopProp}
        className="landscape-action-stack touch-none-strict flex flex-col items-end gap-2.5"
      >
        {/* Top Row: Exit Car + Horn + Nitro */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onHornChange(true);
            }}
            onPointerUp={() => onHornChange(false)}
            onPointerCancel={() => onHornChange(false)}
            onPointerLeave={() => onHornChange(false)}
            aria-label="بوري السيارة"
            className="landscape-action-sm flex h-12 w-12 items-center justify-center rounded-full border border-white/25 bg-[#111827]/85 text-slate-100 active:scale-95 transition-transform"
          >
            <Megaphone className="h-5 w-5" />
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onEnterExit();
            }}
            aria-label="نزول من السيارة"
            className="landscape-ctx-btn flex h-11 min-w-[70px] items-center justify-center gap-1.5 rounded-full border border-amber-400/50 bg-[#141b29]/90 px-3 text-xs font-bold text-amber-300 active:scale-95 transition-transform whitespace-nowrap"
          >
            <DoorOpen className="h-4 w-4 shrink-0" />
            <span>نزول</span>
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onNitroChange(true);
            }}
            onPointerUp={() => onNitroChange(false)}
            onPointerCancel={() => onNitroChange(false)}
            onPointerLeave={() => onNitroChange(false)}
            aria-label="نيترو"
            className="landscape-action-sm relative flex h-14 w-14 flex-col items-center justify-center rounded-full border-2 border-cyan-400/70 bg-cyan-950/85 text-cyan-200 shadow-lg active:scale-95 transition-transform"
          >
            <Flame className="h-4 w-4 text-cyan-300" />
            <span className="font-display-num text-[10px] font-bold leading-none">{nitro}%</span>
          </button>
        </div>

        {/* Bottom Pedals: Brake/Reverse + Gas */}
        <div className="flex items-end gap-2.5">
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onBrakeChange(true);
            }}
            onPointerUp={() => onBrakeChange(false)}
            onPointerCancel={() => onBrakeChange(false)}
            onPointerLeave={() => onBrakeChange(false)}
            aria-label="فرامل ورجوع"
            className="landscape-pedal-sm flex h-16 w-16 sm:h-18 sm:w-18 flex-col items-center justify-center gap-0.5 rounded-2xl border-2 border-rose-400/60 bg-rose-950/85 text-rose-100 shadow-lg active:scale-95 transition-transform"
          >
            <OctagonX className="h-5 w-5 text-rose-300" />
            <span className="text-[10px] font-bold">فرامل</span>
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onGasChange(true);
            }}
            onPointerUp={() => onGasChange(false)}
            onPointerCancel={() => onGasChange(false)}
            onPointerLeave={() => onGasChange(false)}
            aria-label="بنزين"
            className="landscape-pedal-lg flex h-20 w-20 sm:h-22 sm:w-22 flex-col items-center justify-center gap-0.5 rounded-2xl border-2 border-emerald-400/75 bg-emerald-900/90 text-white shadow-xl active:scale-95 transition-transform"
          >
            <Gauge className="h-6 w-6 text-emerald-300" />
            <span className="text-[11px] font-extrabold">انطلاق</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      onPointerDown={stopProp}
      className="landscape-action-stack touch-none-strict flex flex-col items-end gap-2.5"
    >
      {/* Contextual Row: Wrapped horizontally so multiple prompts never push buttons off-screen */}
      {(canEnterVehicle ||
        canEnterBuilding ||
        canUseCounter ||
        canExitBuilding ||
        canSitBench ||
        isSitting ||
        nearbyNpcName) && (
        <div className="flex max-w-[64vw] flex-wrap items-center justify-end gap-1.5">
          {canEnterBuilding && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                onEnterExitBuilding();
              }}
              className="landscape-ctx-btn flex h-11 items-center gap-1.5 rounded-full border-2 border-emerald-400 bg-emerald-500 px-3.5 text-xs font-extrabold text-slate-950 shadow-xl active:scale-95 transition-transform whitespace-nowrap"
            >
              <DoorOpen className="h-4 w-4 shrink-0" />
              <span>دخول {nearbyBuildingLabel}</span>
            </button>
          )}

          {canUseCounter && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                onOpenCounter();
              }}
              className="landscape-ctx-btn flex h-11 items-center gap-1.5 rounded-full border-2 border-emerald-400 bg-emerald-500 px-3.5 text-xs font-extrabold text-slate-950 shadow-xl active:scale-95 transition-transform whitespace-nowrap"
            >
              <ShoppingBag className="h-4 w-4 shrink-0" />
              <span>{counterPromptLabel || 'القائمة والخدمات'}</span>
            </button>
          )}

          {canExitBuilding && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                onEnterExitBuilding();
              }}
              className="landscape-ctx-btn flex h-11 items-center gap-1.5 rounded-full border-2 border-amber-400 bg-amber-500 px-3.5 text-xs font-extrabold text-slate-950 shadow-xl active:scale-95 transition-transform whitespace-nowrap"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              <span>خروج للشارع</span>
            </button>
          )}

          {canEnterVehicle && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                onEnterExit();
              }}
              className="landscape-ctx-btn flex h-11 items-center gap-1.5 rounded-full border-2 border-amber-400 bg-amber-500 px-3.5 text-xs font-extrabold text-slate-950 shadow-xl active:scale-95 transition-transform whitespace-nowrap"
            >
              <CarFront className="h-4 w-4 shrink-0" />
              <span>ركوب {nearbyVehicleLabel}</span>
            </button>
          )}

          {(canSitBench || isSitting) && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                onSitBench();
              }}
              className={`landscape-ctx-btn flex h-11 items-center gap-1.5 rounded-full border-2 px-3.5 text-xs font-extrabold shadow-xl active:scale-95 transition-transform whitespace-nowrap ${
                isSitting
                  ? 'border-emerald-400 bg-emerald-500 text-slate-950'
                  : 'border-amber-300 bg-amber-400 text-slate-950'
              }`}
            >
              <Armchair className="h-4 w-4 shrink-0" />
              <span>{isSitting ? 'وقوف' : 'جلوس'}</span>
            </button>
          )}

          {nearbyNpcName && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                onTalkNpc();
              }}
              className="landscape-ctx-btn flex h-11 items-center gap-1.5 rounded-xl border-2 border-sky-400 bg-sky-500 px-3.5 text-xs font-extrabold text-slate-950 shadow-xl active:scale-95 transition-transform whitespace-nowrap"
            >
              <MessageCircle className="h-4 w-4 shrink-0" />
              <span>تحدث مع {nearbyNpcName}</span>
            </button>
          )}
        </div>
      )}

      {/* Action Arc: Crouch, Sprint, Attack, Jump */}
      <div className="flex items-end gap-2">
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onToggleCrouch();
          }}
          aria-label="انحناء"
          className={`landscape-crouch-btn flex h-12 min-w-[74px] items-center justify-center gap-1 rounded-full border-2 px-3 text-xs font-bold shadow-lg active:scale-95 transition-transform ${
            crouching
              ? 'border-amber-400 bg-amber-500 text-slate-950'
              : 'border-white/25 bg-[#0f172a]/85 text-slate-200'
          }`}
        >
          <ArrowDown className="h-4 w-4 shrink-0" />
          <span>انحناء</span>
        </button>

        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onSprintChange(true);
          }}
          onPointerUp={() => onSprintChange(false)}
          onPointerCancel={() => onSprintChange(false)}
          onPointerLeave={() => onSprintChange(false)}
          aria-label="جري سريع"
          className="landscape-action-sm flex h-14 w-14 flex-col items-center justify-center gap-0.5 rounded-full border-2 border-sky-400/60 bg-[#0f172a]/85 text-sky-200 shadow-lg active:scale-95 transition-transform"
        >
          <Footprints className="h-4 w-4" />
          <span className="text-[10px] font-bold">ركض</span>
        </button>

        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onAttack();
          }}
          aria-label="هجوم"
          className="landscape-action-sm flex h-14 w-14 flex-col items-center justify-center gap-0.5 rounded-full border-2 border-rose-400/60 bg-[#0f172a]/85 text-rose-200 shadow-lg active:scale-95 transition-transform"
        >
          <Hand className="h-4 w-4" />
          <span className="text-[10px] font-bold">ضرب</span>
        </button>

        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onJump();
          }}
          aria-label="قفز"
          className="landscape-action-lg flex h-18 w-18 flex-col items-center justify-center gap-0.5 rounded-full border-2 border-amber-400/75 bg-amber-500/90 text-slate-950 shadow-xl active:scale-95 transition-transform"
        >
          <ArrowUp className="h-5 w-5 stroke-[2.75]" />
          <span className="text-[11px] font-extrabold">قفز</span>
        </button>
      </div>
    </div>
  );
};
