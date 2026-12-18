import React from 'react';
import {
  Coffee,
  HeartPulse,
  ShieldCheck,
  ShoppingBag,
  Star,
  Utensils,
  X,
  Zap,
} from 'lucide-react';
import { VenueShopItem, VenueShopMenu } from '../game/types';

interface VenueShopModalProps {
  menu: VenueShopMenu;
  cash: number;
  health: number;
  maxHealth: number;
  wantedLevel: number;
  onBuy: (itemId: string) => void;
  onClose: () => void;
}

const CategoryIcon: React.FC<{ category: VenueShopItem['category'] }> = ({ category }) => {
  switch (category) {
    case 'drink':
      return <Coffee className="h-5 w-5 text-amber-300" />;
    case 'medical':
      return <HeartPulse className="h-5 w-5 text-rose-400" />;
    case 'police':
      return <ShieldCheck className="h-5 w-5 text-sky-400" />;
    default:
      return <Utensils className="h-5 w-5 text-emerald-300" />;
  }
};

const VenueHeaderIcon: React.FC<{ kind: VenueShopMenu['venueKind'] }> = ({ kind }) => {
  switch (kind) {
    case 'cafe':
      return <Coffee className="h-5 w-5 text-amber-300" />;
    case 'hospital':
      return <HeartPulse className="h-5 w-5 text-rose-400" />;
    case 'police_hq':
      return <ShieldCheck className="h-5 w-5 text-sky-400" />;
    default:
      return <Utensils className="h-5 w-5 text-emerald-300" />;
  }
};

export const VenueShopModal: React.FC<VenueShopModalProps> = ({
  menu,
  cash,
  health,
  maxHealth,
  wantedLevel,
  onBuy,
  onClose,
}) => {
  const stopProp = (e: React.PointerEvent) => e.stopPropagation();
  const healthPct = Math.max(0, Math.min(100, Math.round((health / Math.max(100, maxHealth)) * 100)));

  return (
    <div
      dir="rtl"
      onPointerDown={stopProp}
      className="pointer-events-auto absolute inset-0 z-30 flex items-end sm:items-center justify-center bg-black/60 p-2 sm:p-4"
    >
      <div className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0c121e] text-right shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/10 bg-[#11192a] px-4 py-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#192338]">
              <VenueHeaderIcon kind={menu.venueKind} />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base sm:text-lg font-extrabold text-white">
                {menu.titleAr}
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-300">{menu.subtitleAr}</p>
              <div className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-amber-400/25 bg-amber-500/10 px-2 py-0.5 text-[11px] font-bold text-amber-200">
                <span>{menu.staffName}</span>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300">{menu.staffRoleAr}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق القائمة"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#192338] text-slate-200 hover:bg-[#23314d] active:scale-95 transition-transform"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Player Status Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0e1626] px-4 py-2 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-display-num font-extrabold text-emerald-400">
              الرصيد: ${cash.toLocaleString()}
            </span>
            <div className="flex items-center gap-1.5">
              <span className="font-display-num font-bold text-slate-200">
                الصحة: {health}/{maxHealth}
              </span>
              <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full transition-all duration-150 ${
                    health > 40 ? 'bg-emerald-400' : 'bg-rose-500'
                  }`}
                  style={{ width: `${healthPct}%` }}
                />
              </div>
            </div>
          </div>

          {wantedLevel > 0 && (
            <div className="flex items-center gap-1">
              <span className="text-[11px] font-bold text-amber-300">المطلوبية:</span>
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    className={`h-3.5 w-3.5 ${
                      star <= wantedLevel ? 'fill-amber-400 text-amber-400' : 'text-slate-600'
                    }`}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Items List */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5">
          {menu.items.map((item) => {
            const cantAfford = cash < item.price;
            const noWanted = Boolean(item.clearWanted && wantedLevel === 0);
            const alreadyFullHealth =
              item.category === 'medical' &&
              !item.maxHealthBoost &&
              Boolean(item.healAmount) &&
              health >= maxHealth;
            const disabled = cantAfford || noWanted || alreadyFullHealth;

            let buttonText = 'شراء';
            if (noWanted) buttonText = 'لا توجد نجوم';
            else if (alreadyFullHealth) buttonText = 'صحة كاملة';
            else if (cantAfford) buttonText = 'رصيد غير كافٍ';

            return (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#131c2e] p-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#1a253d]">
                    <CategoryIcon category={item.category} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-extrabold text-white">{item.nameAr}</span>
                      <span className="font-display-num rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-xs font-extrabold text-emerald-300">
                        ${item.price}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-300">{item.descAr}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                      {item.healAmount ? (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
                          +{item.healAmount} صحة
                        </span>
                      ) : null}
                      {item.maxHealthBoost ? (
                        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300">
                          +{item.maxHealthBoost} حد الصحة الأقصى
                        </span>
                      ) : null}
                      {item.speedBoostSeconds ? (
                        <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                          <Zap className="h-3 w-3" />
                          <span>سرعة {item.speedBoostSeconds}ث</span>
                        </span>
                      ) : null}
                      {item.nitroAmount ? (
                        <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-cyan-300">
                          +{item.nitroAmount}% نيترو
                        </span>
                      ) : null}
                      {item.clearWanted ? (
                        <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-indigo-200">
                          إسقاط الملاحقة
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onBuy(item.id)}
                  className={`flex h-10 min-w-[82px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-extrabold transition-transform ${
                    disabled
                      ? 'cursor-not-allowed border border-white/10 bg-slate-800/80 text-slate-400'
                      : 'bg-amber-500 text-slate-950 shadow-md hover:bg-amber-400 active:scale-95'
                  }`}
                >
                  <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
                  <span>{buttonText}</span>
                </button>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-white/10 bg-[#11192a] px-4 py-2.5">
          <span className="text-[11px] text-slate-400">
            يمكنك التحدث مع الموظف أو الزبائن أو الجلوس على أي طاولة فارغة
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/15 bg-[#1b263d] px-4 py-1.5 text-xs font-bold text-slate-100 hover:bg-[#243250] active:scale-95 transition-transform"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};
