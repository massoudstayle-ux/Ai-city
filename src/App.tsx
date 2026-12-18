import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Pause,
  Play,
  Star,
  Volume2,
  VolumeX,
  Trophy,
  Navigation,
  Bone,
  User,
  Sun,
  Moon,
  Sunset,
  CloudRain,
  CloudFog,
  CloudLightning,
  Zap,
  DoorOpen,
} from 'lucide-react';
import { GameEngine } from './game/GameEngine';
import { GameHudState } from './game/types';
import { TouchJoystick } from './components/TouchJoystick';
import { ActionButtons } from './components/ActionButtons';
import { Minimap } from './components/Minimap';
import { NpcChatMessage, NpcChatModal } from './components/NpcChatModal';
import { VenueShopModal } from './components/VenueShopModal';
import { PWAInstallButton } from './components/PWAInstallButton';

const INITIAL_HUD: GameHudState = {
  assetsReady: false,
  loadingProgress: 0,
  loadingLabel: 'جاري تهيئة عالم المدينة...',
  started: false,
  paused: false,
  inVehicle: false,
  canEnterVehicle: false,
  nearbyVehicleLabel: '',
  currentVehicleLabel: '',
  canEnterBuilding: false,
  nearbyBuildingLabel: '',
  inInterior: false,
  activeInteriorId: null,
  activeInteriorLabel: '',
  canExitBuilding: false,
  canUseCounter: false,
  counterPromptLabel: '',
  shopMenu: null,
  speedBoostActive: false,
  canSitBench: false,
  isSitting: false,
  nearbyNpc: null,
  activeNpcChat: null,
  followersNames: [],
  passengersNames: [],
  health: 100,
  maxHealth: 100,
  cash: 500,
  wantedLevel: 0,
  speedKmh: 0,
  nitro: 100,
  stuntsCompleted: 0,
  missionsCompleted: 0,
  districtName: 'وسط المدينة · Downtown',
  toastMessage: null,
  playerX: 0,
  playerZ: 18,
  playerHeading: Math.PI,
  cameraYaw: Math.PI,
  minimapEntities: [],
  mission: null,
  wasted: false,
  muted: false,
  cameraMode: 'chase',
  timePreset: 'auto',
  weatherPreset: 'auto',
  effectivePhase: 'day',
  effectiveWeather: 'clear',
  showRig: false,
  crouching: false,
  titleZoomFace: false,
  previewAnim: 'idle',
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const camDragRef = useRef<{ pointerId: number | null; lastX: number; lastY: number }>({
    pointerId: null,
    lastX: 0,
    lastY: 0,
  });

  const [hud, setHud] = useState<GameHudState>(INITIAL_HUD);
  const [npcHistories, setNpcHistories] = useState<Record<string, NpcChatMessage[]>>({});
  const [allowSkipLoading, setAllowSkipLoading] = useState(false);

  useEffect(() => {
    if (hud.assetsReady) {
      setAllowSkipLoading(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setAllowSkipLoading(true);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [hud.assetsReady]);

  useEffect(() => {
    const active = hud.activeNpcChat;
    if (!active) return;
    setNpcHistories((prev) => {
      if (prev[active.id]) return prev;
      return {
        ...prev,
        [active.id]: [
          {
            id: `greet-${active.id}`,
            sender: 'npc',
            text: active.greeting,
          },
        ],
      };
    });
  }, [hud.activeNpcChat]);

  const handleAppendNpcMessage = (npcId: string, msg: NpcChatMessage) => {
    setNpcHistories((prev) => ({
      ...prev,
      [npcId]: [...(prev[npcId] ?? []), msg],
    }));
  };

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const engine = new GameEngine(mount, (nextState) => {
      setHud(nextState);
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (hud.paused) return;
    if (camDragRef.current.pointerId !== null) return;
    camDragRef.current.pointerId = e.pointerId;
    camDragRef.current.lastX = e.clientX;
    camDragRef.current.lastY = e.clientY;
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (camDragRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - camDragRef.current.lastX;
    const dy = e.clientY - camDragRef.current.lastY;
    camDragRef.current.lastX = e.clientX;
    camDragRef.current.lastY = e.clientY;

    if (engineRef.current) {
      engineRef.current.input.cameraDeltaX += dx * 0.0055;
      engineRef.current.input.cameraDeltaY += dy * 0.004;
    }
  };

  const handleViewportPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (camDragRef.current.pointerId === e.pointerId) {
      camDragRef.current.pointerId = null;
    }
  };

  const missionDist = hud.mission
    ? Math.round(
        Math.hypot(hud.mission.targetX - hud.playerX, hud.mission.targetZ - hud.playerZ)
      )
    : 0;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0b101b] select-none">
      {/* Isolated WebGL Canvas Mount */}
      <div
        ref={canvasMountRef}
        className="absolute inset-0 h-full w-full"
        aria-label="عالم اللعبة ثلاثي الأبعاد"
      />

      {/* Camera Orbit Touch Layer (spans open viewport behind HUD controls) */}
      <div
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handleViewportPointerMove}
        onPointerUp={handleViewportPointerUp}
        onPointerCancel={handleViewportPointerUp}
        className="touch-none-strict absolute inset-0 z-10"
      />

      {/* Active Gameplay HUD */}
      {hud.started && (
        <div className="hud-safe-pad pointer-events-none absolute inset-0 z-20 flex flex-col justify-between sm:p-4">
          {/* Top Bar: Minimap (Left) & Stats + Controls (Right) */}
          <div className="flex items-start justify-between gap-2">
            {/* Top-Left: Minimap + Mission Info (sits beside minimap in short landscape) */}
            <div className="landscape-top-left flex flex-col items-start gap-1.5">
              <Minimap
                playerX={hud.playerX}
                playerZ={hud.playerZ}
                playerHeading={hud.playerHeading}
                entities={hud.minimapEntities}
                wantedLevel={hud.wantedLevel}
              />
              <div className="flex flex-col items-start gap-1">
                <div className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0c121e]/85 px-2 py-0.5 text-[10px] sm:text-[11px] font-semibold text-slate-200 shadow">
                  {hud.inInterior && <DoorOpen className="h-3 w-3 shrink-0 text-amber-300" />}
                  <span>
                    {hud.inInterior && hud.activeInteriorLabel
                      ? `داخل: ${hud.activeInteriorLabel}`
                      : hud.districtName}
                  </span>
                </div>
                {hud.speedBoostActive && (
                  <div
                    dir="rtl"
                    className="flex items-center gap-1 rounded-lg border border-amber-400/40 bg-[#0c121e]/90 px-2 py-0.5 text-[10px] sm:text-[11px] font-bold text-amber-300 shadow"
                  >
                    <Zap className="h-3 w-3 shrink-0 text-amber-300" />
                    <span>نشاط إضافي · سرعة أعلى</span>
                  </div>
                )}
                {hud.followersNames.length > 0 && (
                  <div
                    dir="rtl"
                    className="rounded-lg border border-emerald-400/35 bg-[#0c121e]/88 px-2 py-0.5 text-[10px] sm:text-[11px] font-bold text-emerald-300 shadow"
                  >
                    {hud.passengersNames.length > 0
                      ? `معك في السيارة: ${hud.passengersNames.join(' · ')}`
                      : `مرافقون: ${hud.followersNames.join(' · ')}`}
                  </div>
                )}
                {hud.mission && (
                  <div
                    dir="rtl"
                    className="max-w-[185px] sm:max-w-[210px] rounded-xl border border-amber-400/35 bg-[#0c121e]/88 px-2.5 py-1.5 text-right shadow-lg"
                  >
                    <div className="flex items-center gap-1 text-[11px] sm:text-xs font-bold text-amber-300">
                      <Navigation className="h-3 w-3 shrink-0" />
                      <span className="truncate">{hud.mission.title}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10px] sm:text-[11px] text-slate-300 font-display-num">
                      <span>{missionDist}m</span>
                      <span aria-hidden="true">·</span>
                      <span>{Math.max(0, Math.ceil(hud.mission.timeLeft))}s</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-emerald-400">+${hud.mission.reward}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Top-Right: Cash, Health, Wanted Stars & Utility Buttons */}
            <div className="flex flex-col items-end gap-1.5">
              <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5">
                <button
                  type="button"
                  onClick={() => engineRef.current?.cycleTimePreset()}
                  aria-label="تبديل الوقت (نهار / غروب / ليل)"
                  title="الوقت"
                  className="landscape-util-btn flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl border border-white/15 bg-[#0c121e]/85 text-amber-300 hover:bg-[#172033] active:scale-95 transition-transform"
                >
                  {hud.effectivePhase === 'night' ? (
                    <Moon className="h-4 w-4 sm:h-5 sm:w-5 text-sky-300" />
                  ) : hud.effectivePhase === 'sunset' ? (
                    <Sunset className="h-4 w-4 sm:h-5 sm:w-5 text-orange-400" />
                  ) : (
                    <Sun className="h-4 w-4 sm:h-5 sm:w-5 text-amber-300" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.cycleWeatherPreset()}
                  aria-label="تبديل الطقس (صافي / ضباب / مطر / عاصفة)"
                  title="الطقس"
                  className="landscape-util-btn flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl border border-white/15 bg-[#0c121e]/85 text-sky-200 hover:bg-[#172033] active:scale-95 transition-transform"
                >
                  {hud.effectiveWeather === 'storm' ? (
                    <CloudLightning className="h-4 w-4 sm:h-5 sm:w-5 text-amber-300" />
                  ) : hud.effectiveWeather === 'rain' ? (
                    <CloudRain className="h-4 w-4 sm:h-5 sm:w-5 text-sky-400" />
                  ) : hud.effectiveWeather === 'fog' ? (
                    <CloudFog className="h-4 w-4 sm:h-5 sm:w-5 text-slate-300" />
                  ) : (
                    <Sun className="h-4 w-4 sm:h-5 sm:w-5 text-emerald-300" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.cycleCameraMode()}
                  aria-label="تبديل الكاميرا"
                  className="landscape-util-btn flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl border border-white/15 bg-[#0c121e]/85 text-slate-100 hover:bg-[#172033] active:scale-95 transition-transform"
                >
                  <Camera className="h-4 w-4 sm:h-5 sm:w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.toggleMute()}
                  aria-label={hud.muted ? 'تشغيل الصوت' : 'كتم الصوت'}
                  className="landscape-util-btn flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl border border-white/15 bg-[#0c121e]/85 text-slate-100 hover:bg-[#172033] active:scale-95 transition-transform"
                >
                  {hud.muted ? <VolumeX className="h-4 w-4 sm:h-5 sm:w-5 text-rose-400" /> : <Volume2 className="h-4 w-4 sm:h-5 sm:w-5" />}
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.togglePause()}
                  aria-label="إيقاف مؤقت"
                  className="landscape-util-btn flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl border border-white/15 bg-[#0c121e]/85 text-slate-100 hover:bg-[#172033] active:scale-95 transition-transform"
                >
                  <Pause className="h-4 w-4 sm:h-5 sm:w-5" />
                </button>
              </div>

              {/* Cash, Health, Stars & Speedometer */}
              <div className="flex items-center gap-1.5">
                {hud.inVehicle && (
                  <div className="flex items-baseline gap-1.5 rounded-xl border border-amber-400/30 bg-[#0c121e]/88 px-2.5 py-1 shadow-lg">
                    <span className="font-display-num text-base sm:text-xl font-bold text-amber-300">
                      {hud.speedKmh}
                    </span>
                    <span className="text-[10px] font-bold text-slate-300">KM/H</span>
                  </div>
                )}

                <div className="flex flex-col items-end gap-1 rounded-xl border border-white/15 bg-[#0c121e]/85 px-2.5 py-1.5 shadow-lg">
                  <div className="flex items-center gap-2">
                    <span className="font-display-num text-base sm:text-xl font-bold tracking-tight text-emerald-400">
                      ${hud.cash.toLocaleString()}
                    </span>
                    <span className="font-display-num text-[10px] font-bold text-slate-300">
                      {hud.maxHealth > 100 ? `${hud.health}/${hud.maxHealth}` : `${hud.health}%`}
                    </span>
                  </div>

                  {/* Health Bar */}
                  <div className="h-1.5 w-24 sm:w-28 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full transition-all duration-150 ${
                        hud.health > 40 ? 'bg-emerald-400' : 'bg-rose-500'
                      }`}
                      style={{
                        width: `${Math.max(
                          0,
                          Math.min(100, (hud.health / Math.max(100, hud.maxHealth)) * 100)
                        )}%`,
                      }}
                    />
                  </div>

                  {/* Wanted Stars */}
                  {hud.wantedLevel > 0 && (
                    <div className="flex items-center gap-0.5" aria-label={`مستوى المطاردة ${hud.wantedLevel}`}>
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Star
                          key={star}
                          className={`h-3.5 w-3.5 ${
                            star <= hud.wantedLevel
                              ? 'fill-amber-400 text-amber-400'
                              : 'text-slate-600'
                          }`}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Center-Top Non-Intrusive Toast Banner */}
          {hud.toastMessage && (
            <div className="pointer-events-none absolute left-1/2 top-2 sm:top-4 -translate-x-1/2">
              <div
                dir="rtl"
                className="rounded-xl border border-amber-400/40 bg-[#0c121e]/92 px-3 py-1.5 text-center text-[11px] sm:text-sm font-bold text-amber-200 shadow-xl whitespace-nowrap"
              >
                {hud.toastMessage}
              </div>
            </div>
          )}

          {/* Bottom Controls: Left Virtual Joystick + Right Action Buttons */}
          {!hud.activeNpcChat && !hud.shopMenu && (
            <div className="flex items-end justify-between pb-0.5 sm:pb-2">
              <div className="pointer-events-auto">
                <TouchJoystick
                  inVehicle={hud.inVehicle}
                  onChange={(x, y) => {
                    if (engineRef.current) {
                      engineRef.current.input.moveX = x;
                      engineRef.current.input.moveY = y;
                    }
                  }}
                />
              </div>

              <div className="pointer-events-auto">
                <ActionButtons
                  inVehicle={hud.inVehicle}
                  canEnterVehicle={hud.canEnterVehicle}
                  nearbyVehicleLabel={hud.nearbyVehicleLabel}
                  canEnterBuilding={hud.canEnterBuilding}
                  nearbyBuildingLabel={hud.nearbyBuildingLabel}
                  canExitBuilding={hud.canExitBuilding}
                  canUseCounter={hud.canUseCounter}
                  counterPromptLabel={hud.counterPromptLabel}
                  canSitBench={hud.canSitBench}
                  isSitting={hud.isSitting}
                  nearbyNpcName={hud.nearbyNpc?.name ?? ''}
                  nitro={hud.nitro}
                  crouching={hud.crouching}
                  onSprintChange={(pressed) => {
                    if (engineRef.current) engineRef.current.input.sprint = pressed;
                  }}
                  onToggleCrouch={() => engineRef.current?.toggleCrouch()}
                  onJump={() => engineRef.current?.triggerJumpOrHandbrake()}
                  onAttack={() => engineRef.current?.triggerAttack()}
                  onEnterExit={() => engineRef.current?.requestEnterExit()}
                  onEnterExitBuilding={() => engineRef.current?.requestEnterOrExitBuilding()}
                  onOpenCounter={() => engineRef.current?.openCounterShop()}
                  onSitBench={() => engineRef.current?.requestSitOrStand()}
                  onTalkNpc={() => engineRef.current?.startNpcChat()}
                  onGasChange={(pressed) => {
                    if (engineRef.current) engineRef.current.input.gas = pressed;
                  }}
                  onBrakeChange={(pressed) => {
                    if (engineRef.current) engineRef.current.input.brake = pressed;
                  }}
                  onNitroChange={(pressed) => {
                    if (engineRef.current) engineRef.current.input.nitro = pressed;
                  }}
                  onHornChange={(pressed) => {
                    if (engineRef.current) engineRef.current.input.horn = pressed;
                  }}
                />
              </div>
            </div>
          )}

          {/* Venue Shop / Service Menu Modal */}
          {hud.shopMenu && !hud.paused && (
            <VenueShopModal
              menu={hud.shopMenu}
              cash={hud.cash}
              health={hud.health}
              maxHealth={hud.maxHealth}
              wantedLevel={hud.wantedLevel}
              onBuy={(itemId) => engineRef.current?.buyVenueItem(itemId)}
              onClose={() => engineRef.current?.closeCounterShop()}
            />
          )}

          {/* Interactive Gemini AI NPC Dialogue Drawer */}
          {hud.activeNpcChat && !hud.paused && (
            <NpcChatModal
              npc={hud.activeNpcChat}
              messages={npcHistories[hud.activeNpcChat.id] ?? []}
              districtName={hud.districtName}
              timePhase={hud.effectivePhase}
              weather={hud.effectiveWeather}
              wantedLevel={hud.wantedLevel}
              cash={hud.cash}
              stuntsCompleted={hud.stuntsCompleted}
              missionsCompleted={hud.missionsCompleted}
              muted={hud.muted}
              onAppendMessage={handleAppendNpcMessage}
              onApplyNpcAction={(payload) => engineRef.current?.applyNpcAiAction(payload)}
              onClose={() => engineRef.current?.endNpcChat()}
            />
          )}
        </div>
      )}

      {/* Startup 3D Assets Loading Screen */}
      {!hud.assetsReady && (
        <div
          dir="rtl"
          className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#090e1a] px-6 text-center"
        >
          <div className="w-full max-w-md rounded-2xl border border-amber-400/25 bg-[#0e1628] p-6 shadow-2xl">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-amber-400/35 bg-amber-500/15">
              <Navigation className="h-6 w-6 text-amber-400" />
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-white">
              ميدان 3D · Midan City
            </h1>
            <p className="mt-1.5 text-xs text-slate-300">
              جاري تحميل المباني والسيارات والشخصيات ثلاثية الأبعاد
            </p>

            <div className="mt-5">
              <div className="mb-2 flex items-center justify-between text-xs font-bold">
                <span className="text-amber-300">{hud.loadingLabel}</span>
                <span className="font-display-num text-emerald-400">
                  {Math.max(0, Math.min(100, Math.round(hud.loadingProgress)))}%
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-800/90 p-0.5">
                <div
                  className="h-full rounded-full bg-gradient-to-l from-amber-400 to-emerald-400 transition-all duration-200"
                  style={{
                    width: `${Math.max(4, Math.min(100, Math.round(hud.loadingProgress)))}%`,
                  }}
                />
              </div>
            </div>

            {allowSkipLoading && (
              <button
                type="button"
                onClick={() => engineRef.current?.skipLoadingScreen()}
                className="mt-5 inline-flex h-10 items-center justify-center rounded-xl border border-white/15 bg-slate-800 px-4 text-xs font-bold text-slate-200 hover:bg-slate-700 active:scale-95 transition-transform"
              >
                تخطي الانتظار والدخول الآن
              </button>
            )}
          </div>
        </div>
      )}

      {/* Title / Launch Screen — Bottom Docked so 3D Hero is 100% Unobstructed */}
      {hud.assetsReady && !hud.started && (
        <div
          dir="rtl"
          className="hud-safe-pad pointer-events-none absolute inset-0 z-30 flex flex-col justify-between gap-2 sm:p-5"
        >
          {/* Top-Right Compact Title Badge */}
          <div className="flex items-start justify-between gap-2">
            <div className="rounded-xl border border-white/15 bg-[#0d1424]/85 px-3 py-1.5 shadow-lg">
              <h1 className="text-base sm:text-xl font-extrabold text-white">
                ميدان 3D · Midan City
              </h1>
              <div className="mt-0.5 flex items-center gap-2 text-[10px] sm:text-[11px] text-slate-300">
                <span>المهام: {hud.missionsCompleted}</span>
                <span aria-hidden="true">·</span>
                <span className="font-display-num text-emerald-400 font-bold">
                  ${hud.cash.toLocaleString()}
                </span>
                <span aria-hidden="true">·</span>
                <span>القفزات: {hud.stuntsCompleted}</span>
              </div>
            </div>

            <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
              <PWAInstallButton />
              <button
                type="button"
                onClick={() => engineRef.current?.toggleTitleZoomFace()}
                className={`flex h-9 sm:h-11 items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 text-[11px] sm:text-xs font-bold shadow-lg active:scale-95 transition-transform ${
                  hud.titleZoomFace
                    ? 'border-sky-400 bg-sky-500 text-slate-950'
                    : 'border-white/20 bg-[#0d1424]/88 text-slate-100 hover:bg-[#172033]'
                }`}
              >
                <User className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                <span>{hud.titleZoomFace ? 'الجسم كامل' : 'تقريب للوجه'}</span>
              </button>

              <button
                type="button"
                onClick={() => engineRef.current?.toggleShowRig()}
                className={`flex h-9 sm:h-11 items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 text-[11px] sm:text-xs font-bold shadow-lg active:scale-95 transition-transform ${
                  hud.showRig
                    ? 'border-amber-400 bg-amber-500 text-slate-950'
                    : 'border-white/20 bg-[#0d1424]/88 text-slate-100 hover:bg-[#172033]'
                }`}
              >
                <Bone className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                <span>{hud.showRig ? 'إخفاء Rig' : 'عرض Rig'}</span>
              </button>
            </div>
          </div>

          {/* Bottom Dock: Animation Preview Strip + Play CTA */}
          <div className="pointer-events-auto mx-auto w-full max-w-lg rounded-2xl border border-white/15 bg-[#0d1424]/92 p-2.5 sm:p-4 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-[11px] sm:text-xs font-bold text-amber-300">معاينة حركات الشخصية (Rig)</span>
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    ['idle', 'وقوف'],
                    ['walk', 'مشي'],
                    ['run', 'جري'],
                    ['jump', 'قفز'],
                    ['crouch', 'انحناء'],
                    ['combat', 'قتال'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => engineRef.current?.setPreviewAnim(key)}
                    className={`rounded-lg px-2 py-1 text-[11px] sm:text-xs font-bold transition-colors ${
                      hud.previewAnim === key
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-800/90 text-slate-200 hover:bg-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-2 sm:mt-3 flex flex-row items-center gap-2.5">
              <button
                type="button"
                onClick={() => engineRef.current?.startGame()}
                className="flex h-10 sm:h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 text-sm sm:text-base font-extrabold text-slate-950 shadow-lg hover:bg-amber-400 active:scale-[0.98] transition-all"
              >
                <Play className="h-4 w-4 sm:h-5 sm:w-5 fill-slate-950" />
                <span>ابدأ اللعب</span>
              </button>
              <div className="hidden sm:flex items-center justify-center gap-1.5 text-[11px] text-slate-300">
                <Trophy className="h-4 w-4 shrink-0 text-amber-400" />
                <span>جويستيك باليسار · أزرار باليمين</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Pause Overlay */}
      {hud.started && hud.paused && (
        <div
          dir="rtl"
          className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 p-3"
        >
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[#0d1424] p-4 sm:p-6 text-center shadow-2xl">
            <h2 className="text-xl sm:text-2xl font-extrabold text-white">إيقاف مؤقت</h2>
            <p className="mt-0.5 text-xs text-slate-400">{hud.districtName}</p>
            <div className="landscape-pause-grid mt-4 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => engineRef.current?.togglePause()}
                className="flex h-11 items-center justify-center gap-2 rounded-xl bg-amber-500 text-sm font-extrabold text-slate-950 active:scale-[0.98]"
              >
                <Play className="h-4 w-4 fill-slate-950" />
                <span>متابعة اللعب</span>
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.cycleTimePreset()}
                className="flex h-11 items-center justify-center gap-2 rounded-xl border border-white/15 bg-slate-800/80 text-xs sm:text-sm font-bold text-slate-100 active:scale-[0.98]"
              >
                <Sun className="h-4 w-4 text-amber-300" />
                <span>
                  الوقت:{' '}
                  {hud.timePreset === 'auto'
                    ? 'تلقائي'
                    : hud.timePreset === 'day'
                    ? 'نهار'
                    : hud.timePreset === 'sunset'
                    ? 'غروب'
                    : 'ليل'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.cycleWeatherPreset()}
                className="flex h-11 items-center justify-center gap-2 rounded-xl border border-white/15 bg-slate-800/80 text-xs sm:text-sm font-bold text-slate-100 active:scale-[0.98]"
              >
                <CloudRain className="h-4 w-4 text-sky-400" />
                <span>
                  الطقس:{' '}
                  {hud.weatherPreset === 'auto'
                    ? 'تلقائي'
                    : hud.weatherPreset === 'clear'
                    ? 'صافي'
                    : hud.weatherPreset === 'fog'
                    ? 'ضباب'
                    : hud.weatherPreset === 'rain'
                    ? 'مطر'
                    : 'عاصفة'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.toggleShowRig()}
                className="flex h-11 items-center justify-center gap-2 rounded-xl border border-white/15 bg-slate-800/80 text-xs sm:text-sm font-bold text-slate-100 active:scale-[0.98]"
              >
                <Bone className="h-4 w-4" />
                <span>{hud.showRig ? 'إخفاء Rig' : 'عرض Rig'}</span>
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.toggleMute()}
                className="flex h-11 items-center justify-center gap-2 rounded-xl border border-white/15 bg-slate-800/80 text-xs sm:text-sm font-bold text-slate-100 active:scale-[0.98]"
              >
                {hud.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                <span>{hud.muted ? 'تشغيل الصوت' : 'كتم الصوت'}</span>
              </button>
              <PWAInstallButton />
            </div>
          </div>
        </div>
      )}

      {/* Wasted Overlay */}
      {hud.wasted && (
        <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-rose-950/60">
          <div className="text-center">
            <div className="font-display-num text-4xl sm:text-5xl font-extrabold tracking-widest text-rose-400">
              WASTED
            </div>
            <p className="mt-2 text-sm font-bold text-white">جاري نقلك إلى المستشفى...</p>
          </div>
        </div>
      )}
    </div>
  );
}
