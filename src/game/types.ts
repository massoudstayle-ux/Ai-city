export type VehicleKind = 'sports' | 'muscle' | 'taxi' | 'police' | 'suv';

export type CameraMode = 'chase' | 'far' | 'cinematic';

export type TimeOfDayPreset = 'auto' | 'day' | 'sunset' | 'night';

export type WeatherPreset = 'auto' | 'clear' | 'fog' | 'rain' | 'storm';

export interface BenchSpot {
  id: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  seatY: number;
  interiorId?: string;
  seatKind?: 'bench' | 'chair';
}

export interface VenueShopItem {
  id: string;
  nameAr: string;
  descAr: string;
  price: number;
  category: 'food' | 'drink' | 'medical' | 'police';
  healAmount?: number;
  maxHealthBoost?: number;
  nitroAmount?: number;
  speedBoostSeconds?: number;
  clearWanted?: boolean;
}

export interface VenueShopMenu {
  venueId: string;
  venueKind: 'hospital' | 'police_hq' | 'restaurant' | 'cafe';
  titleAr: string;
  subtitleAr: string;
  staffName: string;
  staffRoleAr: string;
  items: VenueShopItem[];
}

export interface BuildingCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
  color: string;
}

export interface RampCollider {
  x: number;
  z: number;
  width: number;
  length: number;
  height: number;
  rotationY: number;
}

export interface CircleCollider {
  x: number;
  z: number;
  radius: number;
  kind: 'tree' | 'pole' | 'hydrant' | 'bench' | 'fountain';
  benchId?: string;
}

export type CityVenueKind =
  | 'hospital'
  | 'police_hq'
  | 'restaurant'
  | 'cafe'
  | 'nightclub'
  | 'plaza';

export interface CityVenue {
  id: string;
  kind: CityVenueKind;
  nameAr: string;
  nameEn: string;
  x: number;
  z: number;
  courtyardX: number;
  courtyardZ: number;
}

export interface MinimapEntity {
  x: number;
  z: number;
  type:
    | 'car'
    | 'police'
    | 'cash'
    | 'mission'
    | 'ramp'
    | 'hospital'
    | 'police_hq'
    | 'restaurant'
    | 'cafe'
    | 'nightclub';
  heading?: number;
}

export interface MissionInfo {
  title: string;
  description: string;
  targetX: number;
  targetZ: number;
  reward: number;
  timeLeft: number;
  active: boolean;
}

export type NpcAiAction =
  | 'talk'
  | 'follow'
  | 'flee'
  | 'stop_following'
  | 'cheer'
  | 'warn_police'
  | 'gift_cash';

export type NpcMood =
  | 'friendly'
  | 'excited'
  | 'nervous'
  | 'scared'
  | 'angry'
  | 'suspicious'
  | 'proud';

export type NpcBehaviorMode = 'patrol' | 'follow' | 'flee' | 'cheer' | 'wait';

export interface NpcActionPayload {
  npcId: string;
  action: NpcAiAction;
  mood?: NpcMood;
  trustDelta?: number;
  giftCash?: number;
  memorySummary?: string;
}

export interface NpcChatTarget {
  id: string;
  name: string;
  roleLabel: string;
  personality: string;
  backstory: string;
  speakingStyle: string;
  voice: string;
  voiceStyle: string;
  greeting: string;
  quickPrompts: string[];
  scared: boolean;
  behaviorMode: NpcBehaviorMode;
  mood: NpcMood;
  trust: number;
  memoryNote: string;
  nearbyCarSummary: string;
  followersCount: number;
  currentActivity?: string;
  currentRoutinePlace?: string;
  insideVenueLabel?: string;
  customerState?: string;
  lifeSituation?: string;
}

export interface GameHudState {
  assetsReady: boolean;
  loadingProgress: number;
  loadingLabel: string;
  started: boolean;
  paused: boolean;
  inVehicle: boolean;
  canEnterVehicle: boolean;
  nearbyVehicleLabel: string;
  currentVehicleLabel: string;
  canEnterBuilding: boolean;
  nearbyBuildingLabel: string;
  inInterior: boolean;
  activeInteriorId: string | null;
  activeInteriorLabel: string;
  canExitBuilding: boolean;
  canUseCounter: boolean;
  counterPromptLabel: string;
  shopMenu: VenueShopMenu | null;
  speedBoostActive: boolean;
  canSitBench: boolean;
  isSitting: boolean;
  nearbyNpc: NpcChatTarget | null;
  activeNpcChat: NpcChatTarget | null;
  followersNames: string[];
  passengersNames: string[];
  health: number;
  maxHealth: number;
  cash: number;
  wantedLevel: number;
  speedKmh: number;
  nitro: number;
  stuntsCompleted: number;
  missionsCompleted: number;
  districtName: string;
  toastMessage: string | null;
  playerX: number;
  playerZ: number;
  playerHeading: number;
  cameraYaw: number;
  minimapEntities: MinimapEntity[];
  mission: MissionInfo | null;
  wasted: boolean;
  muted: boolean;
  cameraMode: CameraMode;
  timePreset: TimeOfDayPreset;
  weatherPreset: WeatherPreset;
  effectivePhase: 'day' | 'sunset' | 'night';
  effectiveWeather: 'clear' | 'fog' | 'rain' | 'storm';
  showRig: boolean;
  crouching: boolean;
  titleZoomFace: boolean;
  previewAnim: 'idle' | 'walk' | 'run' | 'jump' | 'crouch' | 'combat';
}

export interface TouchInputState {
  moveX: number; // -1 to 1 (joystick horizontal)
  moveY: number; // -1 to 1 (joystick vertical: +1 forward, -1 backward)
  sprint: boolean;
  jump: boolean;
  attack: boolean;
  gas: boolean;
  brake: boolean;
  nitro: boolean;
  horn: boolean;
  enterExitRequested: boolean;
  sitRequested: boolean;
  cameraDeltaX: number;
  cameraDeltaY: number;
}

export interface SavedProgress {
  bestCash: number;
  missionsCompleted: number;
  stuntsCompleted: number;
  muted: boolean;
}
