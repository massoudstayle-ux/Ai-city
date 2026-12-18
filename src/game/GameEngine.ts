import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BenchSpot,
  CameraMode,
  GameHudState,
  MinimapEntity,
  MissionInfo,
  NpcActionPayload,
  NpcBehaviorMode,
  NpcChatTarget,
  NpcMood,
  SavedProgress,
  TimeOfDayPreset,
  TouchInputState,
  VehicleKind,
  VenueShopMenu,
  WeatherPreset,
} from './types';
import {
  CharacterRig,
  VehicleRig,
  createCharacterModel,
  createCollectibleModel,
  createVehicleModel,
} from './models';
import { HeroAnimState, HeroCharacter } from './heroCharacter';
import {
  ExternalNpcInstance,
  NpcAnimState,
  NpcRole,
  setExternalNpcAnimState,
  spawnExternalNpcInstance,
} from './externalNpcLoader';
import {
  NpcPersona,
  createNpcPersona,
  getFamilyBanter,
  getNpcRelation,
  getRoutineScheduleForPhase,
} from './npcPersonas';
import { createContactShadowTexture } from './textures';
import {
  upgradeVehicleWithExternalGlb,
  clearExternalVehicleCache,
} from './externalVehicleLoader';
import { CityWorld, buildCityWorld, getTrafficSignalState } from './world';
import {
  InteriorActor,
  InteriorDoorPortal,
  InteriorRoom,
  InteriorsWorld,
  buildCityInteriors,
} from './interiors';
import { SoundEngine } from './sound';
import { DeviceRenderProfile, detectDeviceProfile } from './deviceProfile';

const STORAGE_KEY = 'midan_3d_gta_progress_v1';

const VEHICLE_LABELS: Record<VehicleKind, string> = {
  sports: 'كوبيه رياضية',
  muscle: 'سيارة كلاسيكية',
  taxi: 'تاكسي المدينة',
  police: 'دورية شرطة',
  suv: 'دفع رباعي',
};

const VEHICLE_TOP_SPEED: Record<VehicleKind, number> = {
  sports: 40,
  muscle: 36,
  taxi: 31,
  police: 37,
  suv: 32,
};

interface VehicleActor {
  id: number;
  kind: VehicleKind;
  rig: VehicleRig;
  x: number;
  y: number;
  z: number;
  vy: number;
  heading: number;
  speed: number;
  steerAngle: number;
  wheelSpin: number;
  isPolice: boolean;
  aiDriven: boolean;
  aiAxis: 'x' | 'z';
  aiDir: 1 | -1;
  aiTargetSpeed: number;
  aiTurnCooldown: number;
  stunTimer: number;
  sirenPhase: number;
  hasTransparentCabin: boolean;
  driverNpc?: ExternalNpcInstance;
  driverMount?: THREE.Group;
  driverAnimAccum: number;
}

interface PedActor {
  index: number;
  rig: CharacterRig;
  externalNpc?: ExternalNpcInstance;
  persona: NpcPersona;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  walkPhase: number;
  animAccum: number;
  axis: 'x' | 'z';
  dir: 1 | -1;
  knockTimer: number;
  scaredTimer: number;
  inConversation: boolean;
  behaviorMode: NpcBehaviorMode;
  mood: NpcMood;
  trust: number;
  memoryNote: string;
  cheerTimer: number;
  pauseTimer: number;
  nextPauseCountdown: number;
  glanceTimer: number;
  fleeAngle: number;
  routinePhase: 'day' | 'sunset' | 'night' | '';
  routineStepIndex: number;
  routineVenueId: string;
  routineVenueLabel: string;
  routineTargetX: number;
  routineTargetZ: number;
  routineStage: 'travel' | 'dwell';
  routineDwellTimer: number;
  routineActivityAr: string;
  routineActivityEn: string;
  avoidSide: 1 | -1;
  avoidTimer: number;
  stuckTimer: number;
  lastCheckX: number;
  lastCheckZ: number;
  ridingVehicle: VehicleActor | null;
  ridingState: 'none' | 'boarding' | 'seated';
  boardingTimer: number;
  seatIndex: number;
  socialState: 'none' | 'chatting' | 'arguing' | 'fighting';
  socialPartner: PedActor | null;
  socialTimer: number;
  socialCooldown: number;
  socialLineTimer: number;
  socialSwingPhase: number;
  socialBubbleSprite: THREE.Sprite;
  socialBubbleMat: THREE.SpriteMaterial;
  socialBubbleTex: THREE.CanvasTexture;
  socialBubbleCanvas: HTMLCanvasElement;
  socialBubbleText: string;
  socialBubbleTimer: number;
}

interface CollectibleActor {
  type: 'cash' | 'health';
  mesh: THREE.Group;
  x: number;
  z: number;
  value: number;
  cooldown: number;
}

// Pre-allocated math helpers (zero GC inside animation loop)
const _camDesired = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();
const _forwardVec = new THREE.Vector3();

function shortestAngleDiff(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export class GameEngine {
  private container: HTMLElement;
  private onHudUpdate: (state: GameHudState) => void;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private world: CityWorld;
  private interiors: InteriorsWorld;
  private activeInterior: InteriorRoom | null = null;
  private activePortalOutPos: { x: number; z: number; heading: number } | null = null;
  private activeShopMenu: VenueShopMenu | null = null;
  private activeChatInteriorActor: InteriorActor | null = null;
  private speedBoostTimer = 0;
  private savedFog: THREE.Fog | THREE.FogExp2 | null = null;
  private sound = new SoundEngine();
  private deviceProfile: DeviceRenderProfile;
  private isSoftwareGl: boolean;
  private assetsReady = false;
  private loadingProgress = 4;
  private loadingLabel = 'جاري تجهيز المدينة ثلاثية الأبعاد...';
  private loadingFailSafeTimer: number | null = null;

  // Atmosphere, Day/Night & Weather visuals (pre-allocated, zero GC per frame)
  private timePreset: TimeOfDayPreset = 'auto';
  private weatherPreset: WeatherPreset = 'auto';
  private dayPhase = 0.28; // 0: sunrise, 0.25: noon, 0.5: sunset, 0.75: midnight
  private weatherTimer = 0;
  private rainIntensity = 0;
  private fogDensity = 0.0032;
  private lightningFlash = 0;
  private lightningCooldown = 6.5;
  private sunDisc: THREE.Mesh;
  private moonDisc: THREE.Mesh;
  private starField: THREE.Points;
  private starMat: THREE.PointsMaterial;
  private streetLampLights: THREE.PointLight[] = [];
  private vehicleHeadlight: THREE.SpotLight;
  private rainLines: THREE.LineSegments;
  private rainPositions: Float32Array;
  private rainOffsets: Float32Array;
  private rainDropsCount = 720;
  private rainMat: THREE.LineBasicMaterial;
  private splashPoints: THREE.Points;
  private splashPositions: Float32Array;
  private splashLife: Float32Array;
  private splashMat: THREE.PointsMaterial;
  private fountainPoints: THREE.Points | null = null;
  private fountainPositions: Float32Array | null = null;
  private fountainVelocities: Float32Array | null = null;

  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;

  // Player state
  private playerHero: HeroCharacter;
  private playerDriverNpc: ExternalNpcInstance | null = null;
  private playerDriverMount = new THREE.Group();
  private heroFaceFillLight: THREE.PointLight;
  private playerX = 0;
  private playerY = 0;
  private playerZ = 18;
  private playerVy = 0;
  private playerHeading = 0;
  private punchTimer = 0;
  private punchCooldown = 0;
  private showRig = false;
  private crouching = false;
  private activeBench: BenchSpot | null = null;
  private footstepTimer = 0;
  private titleZoomFace = false;
  private previewAnim: HeroAnimState = 'idle';
  private health = 100;
  private maxHealth = 100;
  private cash = 500;
  private stuntsCompleted = 0;
  private missionsCompleted = 0;
  private wantedLevel = 0;
  private wantedCooldown = 0;
  private wasted = false;
  private wastedTimer = 0;

  // Driving & airborne stunt tracking
  private activeVehicle: VehicleActor | null = null;
  private nitro = 100;
  private airTime = 0;

  // Camera state
  private cameraMode: CameraMode = 'chase';
  private cameraYaw = Math.PI;
  private cameraPitch = 0.34;
  private currentFov = 62;
  private titleOrbitYaw = 0.28;
  private titleOrbitPitch = 0.08;
  private titleCamRadius = 2.55;
  private titleLookY = 1.02;

  // Game lifecycle
  private started = false;
  private paused = false;
  private toastMessage: string | null = null;
  private toastTimer = 0;
  private hudEmitTimer = 0;

  // World actors
  private vehicles: VehicleActor[] = [];
  private vehicleDisposables: Array<{ dispose: () => void }> = [];
  private peds: PedActor[] = [];
  private activeChatPed: PedActor | null = null;
  private collectibles: CollectibleActor[] = [];
  private mission: MissionInfo | null = null;
  private missionCooldown = 2.0;

  // Input ref populated by React UI & keyboard
  public input: TouchInputState = {
    moveX: 0,
    moveY: 0,
    sprint: false,
    jump: false,
    attack: false,
    gas: false,
    brake: false,
    nitro: false,
    horn: false,
    enterExitRequested: false,
    sitRequested: false,
    cameraDeltaX: 0,
    cameraDeltaY: 0,
  };
  private keys: Record<string, boolean> = {};
  private prevJumpKey = false;
  private prevHornState = false;
  private contextLost = false;

  constructor(container: HTMLElement, onHudUpdate: (state: GameHudState) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;

    // Load saved progress
    const saved = this.loadProgress();
    this.cash = Math.max(500, saved.bestCash);
    this.stuntsCompleted = saved.stuntsCompleted;
    this.missionsCompleted = saved.missionsCompleted;
    this.sound.setMuted(saved.muted);

    // Software WebGL & Mobile GPU profile detection
    this.deviceProfile = detectDeviceProfile();
    this.isSoftwareGl = this.deviceProfile.isSoftwareGl;

    this.renderer = new THREE.WebGLRenderer({
      antialias: this.deviceProfile.antialias,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.deviceProfile.targetPixelRatio);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = this.deviceProfile.shadowType;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // WebGL context loss safety
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
    });
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
    });

    // Scene, sky & horizon fog
    this.scene = new THREE.Scene();
    const skyColor = new THREE.Color(0x88ccf8);
    this.scene.background = skyColor;
    this.scene.fog = new THREE.FogExp2(0xa5daf9, 0.0032);
    this.savedFog = this.scene.fog;

    // Procedural Studio Environment Map (RoomEnvironment)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Camera
    const aspect = (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.25, 650);

    // Three-point outdoor golden daylight rig
    this.hemiLight = new THREE.HemisphereLight(0xc7ebff, 0x475569, 0.78);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 1.95);
    this.sunLight.position.set(45, 72, 38);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(
      this.deviceProfile.shadowMapSize,
      this.deviceProfile.shadowMapSize
    );
    const d = this.deviceProfile.shadowBounds;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 175;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.45);
    this.rimLight.position.set(-40, 28, -45);
    this.scene.add(this.rimLight);

    // Sun, Moon, Starfield
    this.sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(10, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xfff3c4, fog: false })
    );
    this.scene.add(this.sunDisc);

    this.moonDisc = new THREE.Mesh(
      new THREE.SphereGeometry(7.5, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xe2e8f0, fog: false })
    );
    this.scene.add(this.moonDisc);

    const starCount = 420;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(0.12 + Math.random() * 0.88);
      const r = 480;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.starMat = new THREE.PointsMaterial({
      color: 0xf8fafc,
      size: 2.2,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    });
    this.starField = new THREE.Points(starGeo, this.starMat);
    this.scene.add(this.starField);

    // Player-local night streetlamp light pool (zero per-lamp GPU overload)
    for (let i = 0; i < 3; i++) {
      const pl = new THREE.PointLight(0xffcf70, 0, 22, 1.5);
      pl.position.set(0, 5.4, 0);
      this.scene.add(pl);
      this.streetLampLights.push(pl);
    }

    // Active vehicle night headlight beam
    this.vehicleHeadlight = new THREE.SpotLight(0xfef9c3, 0, 42, Math.PI * 0.24, 0.55, 1.3);
    this.scene.add(this.vehicleHeadlight);
    this.scene.add(this.vehicleHeadlight.target);

    // Rain streaks system (pre-allocated buffer)
    this.rainDropsCount = this.deviceProfile.isMobile ? 260 : 640;
    this.rainPositions = new Float32Array(this.rainDropsCount * 2 * 3);
    this.rainOffsets = new Float32Array(this.rainDropsCount * 3);
    for (let i = 0; i < this.rainDropsCount; i++) {
      this.rainOffsets[i * 3] = (Math.random() - 0.5) * 38;
      this.rainOffsets[i * 3 + 1] = Math.random() * 22;
      this.rainOffsets[i * 3 + 2] = (Math.random() - 0.5) * 38;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMat = new THREE.LineBasicMaterial({
      color: 0xcbe7ff,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.scene.add(this.rainLines);

    // Ground rain splash droplets
    const splashCount = this.deviceProfile.isMobile ? 70 : 150;
    this.splashPositions = new Float32Array(splashCount * 3);
    this.splashLife = new Float32Array(splashCount);
    for (let i = 0; i < splashCount; i++) {
      this.splashLife[i] = Math.random();
    }
    const splashGeo = new THREE.BufferGeometry();
    splashGeo.setAttribute('position', new THREE.BufferAttribute(this.splashPositions, 3));
    this.splashMat = new THREE.PointsMaterial({
      color: 0xdbeafe,
      size: 0.14,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    this.splashPoints = new THREE.Points(splashGeo, this.splashMat);
    this.splashPoints.frustumCulled = false;
    this.splashPoints.visible = false;
    this.scene.add(this.splashPoints);

    // Unified startup loading progress tracker across city, hero, vehicles & NPCs
    let cityProgressRatio = 0;
    let heroLoaded = false;
    let vehiclesLoaded = 0;
    let totalVehicleLoads = 1;
    let pedsLoaded = 0;
    let totalPedLoads = 1;

    const updateLoadingState = (label?: string) => {
      if (this.disposed || this.assetsReady) return;
      if (label) {
        this.loadingLabel = label;
      }
      const vehicleRatio = vehiclesLoaded / Math.max(1, totalVehicleLoads);
      const pedRatio = pedsLoaded / Math.max(1, totalPedLoads);
      const pct = Math.round(
        6 +
          cityProgressRatio * 46 +
          (heroLoaded ? 16 : 0) +
          vehicleRatio * 18 +
          pedRatio * 14
      );
      this.loadingProgress = Math.max(this.loadingProgress, Math.min(99, pct));
      this.emitHud();
    };

    // Build City World
    const maxAnisotropy = Math.min(
      this.renderer.capabilities.getMaxAnisotropy(),
      this.deviceProfile.maxAnisotropyCap
    );
    this.world = buildCityWorld(this.scene, maxAnisotropy, {
      isMobile: this.deviceProfile.isMobile,
      usePhysicalMaterials: this.deviceProfile.usePhysicalMaterials,
      loadGroundPbrMaps: this.deviceProfile.loadGroundPbrMaps,
      onExternalAssetProgress: (done, total, label) => {
        cityProgressRatio = done / Math.max(1, total);
        updateLoadingState(label);
      },
    });

    // Plaza fountain water droplets
    if (this.world.fountainCenters.length > 0) {
      const perFountainCount = this.deviceProfile.isMobile ? 55 : 120;
      const fCount = perFountainCount * this.world.fountainCenters.length;
      this.fountainPositions = new Float32Array(fCount * 3);
      this.fountainVelocities = new Float32Array(fCount * 3);
      for (let i = 0; i < fCount; i++) {
        const fc = this.world.fountainCenters[i % this.world.fountainCenters.length];
        const ang = Math.random() * Math.PI * 2;
        const speed = 0.45 + Math.random() * 0.9;
        this.fountainPositions[i * 3] = fc.x + Math.cos(ang) * 0.25;
        this.fountainPositions[i * 3 + 1] = 1.4 + Math.random() * 1.8;
        this.fountainPositions[i * 3 + 2] = fc.z + Math.sin(ang) * 0.25;
        this.fountainVelocities[i * 3] = Math.cos(ang) * speed;
        this.fountainVelocities[i * 3 + 1] = 2.4 + Math.random() * 2.2;
        this.fountainVelocities[i * 3 + 2] = Math.sin(ang) * speed;
      }
      const fGeo = new THREE.BufferGeometry();
      fGeo.setAttribute('position', new THREE.BufferAttribute(this.fountainPositions, 3));
      const fMat = new THREE.PointsMaterial({
        color: 0xe0f2fe,
        size: 0.14,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      });
      this.fountainPoints = new THREE.Points(fGeo, fMat);
      this.fountainPoints.frustumCulled = false;
      this.scene.add(this.fountainPoints);
    }

    // Contact shadow texture shared across actors
    const shadowTex = createContactShadowTexture();

    // Enterable 3D Interiors & Front-Door Portals (Hospital, Police HQ, Restaurants, Cafes)
    this.interiors = buildCityInteriors(
      this.scene,
      this.world.venues,
      maxAnisotropy,
      shadowTex,
      this.deviceProfile.isMobile,
      this.isSoftwareGl
    );

    // Main Playable Hero Character (Skeletal Rig + AnimationMixer)
    this.playerHero = new HeroCharacter(
      shadowTex,
      maxAnisotropy,
      this.deviceProfile.usePhysicalMaterials
    );
    this.playerHero.group.position.set(this.playerX, this.playerY, this.playerZ);
    this.playerHero.group.rotation.y = this.playerHeading;
    this.scene.add(this.playerHero.group);
    const heroReadyPromise = this.playerHero.readyPromise.finally(() => {
      heroLoaded = true;
      updateLoadingState('جاري تجهيز شخصية البطل...');
    });

    // Subtle warm front key-fill for realistic facial planes & eye catchlights
    this.heroFaceFillLight = new THREE.PointLight(0xffe7d1, 0.9, 6.5, 1.4);
    this.heroFaceFillLight.position.set(this.playerX + 0.9, 2.05, this.playerZ + 1.4);
    this.scene.add(this.heroFaceFillLight);

    // Spawn Vehicles (parked hero cars + AI traffic + police with real human drivers)
    const vehiclePromises = this.spawnVehicles(shadowTex, maxAnisotropy);
    totalVehicleLoads = Math.max(1, vehiclePromises.length);
    vehiclePromises.forEach((p) => {
      void p.finally(() => {
        vehiclesLoaded += 1;
        updateLoadingState('جاري تحميل السيارات والمركبات...');
      });
    });

    // Spawn Pedestrians (real external GLB human characters)
    const pedPromises = this.spawnPedestrians(shadowTex, maxAnisotropy);

    // Spawn seated distinctive player hero driver figure for driving mode
    this.playerDriverMount.userData.keepDriverMount = true;
    const playerDriverPromise = spawnExternalNpcInstance('hero', maxAnisotropy, {
      initialState: 'drive',
      castShadow: false,
    })
      .then((inst) => {
        if (this.disposed) {
          inst.dispose();
          return;
        }
        this.playerDriverNpc = inst;
        this.playerDriverMount.add(inst.root);
      })
      .catch(() => {
        // Ignore if offline
      });

    const allPedPromises = [...pedPromises, playerDriverPromise];
    totalPedLoads = Math.max(1, allPedPromises.length);
    allPedPromises.forEach((p) => {
      void p.finally(() => {
        pedsLoaded += 1;
        updateLoadingState('جاري تجهيز شخصيات المدينة...');
      });
    });

    // Spawn Cash & Health Collectibles
    this.spawnCollectibles();

    const finishLoading = () => {
      if (this.disposed || this.assetsReady) return;
      if (this.loadingFailSafeTimer !== null) {
        window.clearTimeout(this.loadingFailSafeTimer);
        this.loadingFailSafeTimer = null;
      }
      this.assetsReady = true;
      this.loadingProgress = 100;
      this.loadingLabel = 'اكتمل تجهيز المدينة!';
      if (!this.isSoftwareGl) {
        this.renderer.compile(this.scene, this.camera);
      }
      this.emitHud();
    };

    this.loadingFailSafeTimer = window.setTimeout(() => {
      finishLoading();
    }, 15000);

    void Promise.allSettled([
      this.world.assetsReadyPromise,
      heroReadyPromise,
      ...vehiclePromises,
      ...allPedPromises,
    ]).then(() => {
      finishLoading();
    });

    // Pre-compile initial base scene shaders on hardware GPUs
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind events
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);

    this.emitHud();
    this.clock.start();
    this.tick();
  }

  private loadProgress(): SavedProgress {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SavedProgress>;
        return {
          bestCash: typeof parsed.bestCash === 'number' ? parsed.bestCash : 500,
          missionsCompleted: typeof parsed.missionsCompleted === 'number' ? parsed.missionsCompleted : 0,
          stuntsCompleted: typeof parsed.stuntsCompleted === 'number' ? parsed.stuntsCompleted : 0,
          muted: Boolean(parsed.muted),
        };
      }
    } catch {
      // Ignore storage errors
    }
    return { bestCash: 500, missionsCompleted: 0, stuntsCompleted: 0, muted: false };
  }

  private saveProgress(): void {
    try {
      const payload: SavedProgress = {
        bestCash: this.cash,
        missionsCompleted: this.missionsCompleted,
        stuntsCompleted: this.stuntsCompleted,
        muted: this.sound.isMuted(),
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage errors
    }
  }

  private spawnVehicles(
    shadowTex: THREE.Texture,
    maxAnisotropy: number
  ): Array<Promise<unknown>> {
    const promises: Array<Promise<unknown>> = [];
    const configs: Array<{
      kind: VehicleKind;
      color: number;
      x: number;
      z: number;
      heading: number;
      ai: boolean;
      axis: 'x' | 'z';
      dir: 1 | -1;
    }> = [
      // Parked right near player spawn for instant GTA action
      { kind: 'sports', color: 0xe11d48, x: -4.2, z: 12, heading: 0, ai: false, axis: 'z', dir: 1 },
      { kind: 'muscle', color: 0xf59e0b, x: 4.2, z: 24, heading: Math.PI, ai: false, axis: 'z', dir: -1 },
      { kind: 'suv', color: 0x1e293b, x: 40, z: 18, heading: 0, ai: false, axis: 'z', dir: 1 },
      { kind: 'sports', color: 0x06b6d4, x: -40, z: -26, heading: Math.PI / 2, ai: false, axis: 'x', dir: 1 },
      { kind: 'police', color: 0x111827, x: 3.5, z: -36, heading: Math.PI, ai: false, axis: 'z', dir: -1 },
      // AI Traffic Cars cruising city avenues
      { kind: 'taxi', color: 0xfacc15, x: 3.2, z: -70, heading: 0, ai: true, axis: 'z', dir: 1 },
      { kind: 'taxi', color: 0xfacc15, x: -3.2, z: 75, heading: Math.PI, ai: true, axis: 'z', dir: -1 },
      { kind: 'sports', color: 0x2563eb, x: 43.2, z: -55, heading: 0, ai: true, axis: 'z', dir: 1 },
      { kind: 'suv', color: 0x475569, x: -43.2, z: 50, heading: Math.PI, ai: true, axis: 'z', dir: -1 },
      { kind: 'muscle', color: 0xea580c, x: -65, z: 3.2, heading: Math.PI / 2, ai: true, axis: 'x', dir: 1 },
      { kind: 'taxi', color: 0xfacc15, x: 75, z: -43.2, heading: -Math.PI / 2, ai: true, axis: 'x', dir: -1 },
      { kind: 'suv', color: 0x0f766e, x: -75, z: 83.2, heading: Math.PI / 2, ai: true, axis: 'x', dir: 1 },
      { kind: 'police', color: 0x111827, x: 83.2, z: 45, heading: 0, ai: true, axis: 'z', dir: 1 },
      { kind: 'police', color: 0x111827, x: -83.2, z: -45, heading: Math.PI, ai: true, axis: 'z', dir: -1 },
    ];

    const driverRoles: NpcRole[] = ['man', 'woman', 'elder_man', 'elder_woman'];

    configs.forEach((cfg, idx) => {
      const rig = createVehicleModel(
        cfg.kind,
        cfg.color,
        shadowTex,
        this.isSoftwareGl || this.deviceProfile.isMobile
      );
      rig.group.position.set(cfg.x, 0, cfg.z);
      rig.group.rotation.y = cfg.heading;
      this.scene.add(rig.group);

      const actor: VehicleActor = {
        id: idx,
        kind: cfg.kind,
        rig,
        x: cfg.x,
        y: 0,
        z: cfg.z,
        vy: 0,
        heading: cfg.heading,
        speed: cfg.ai ? 11 + (idx % 3) * 2.5 : 0,
        steerAngle: 0,
        wheelSpin: 0,
        isPolice: cfg.kind === 'police',
        aiDriven: cfg.ai,
        aiAxis: cfg.axis,
        aiDir: cfg.dir,
        aiTargetSpeed: 12 + (idx % 3) * 2.0,
        aiTurnCooldown: 0,
        stunTimer: 0,
        sirenPhase: idx * 1.3,
        hasTransparentCabin: true,
        driverAnimAccum: 0,
      };

      // Seat a real 3D human driver inside AI traffic & active police cruisers
      if (cfg.ai) {
        const driverRole: NpcRole =
          cfg.kind === 'police'
            ? idx % 2 === 0
              ? 'police_man'
              : 'police_woman'
            : driverRoles[idx % driverRoles.length];
        const mount = new THREE.Group();
        mount.userData.keepDriverMount = true;
        this.positionDriverMount(mount, rig);
        rig.group.add(mount);
        actor.driverMount = mount;

        const driverPromise = spawnExternalNpcInstance(driverRole, maxAnisotropy, {
          initialState: 'drive',
          variantIndex: idx,
          castShadow: false,
        })
          .then((inst) => {
            if (this.disposed) {
              inst.dispose();
              return;
            }
            actor.driverNpc = inst;
            mount.add(inst.root);
            mount.visible = actor.hasTransparentCabin && this.activeVehicle !== actor;
          })
          .catch(() => {
            // Keep vehicle running cleanly if network unavailable
          });
        promises.push(driverPromise);
      }

      // Upgrade vehicle exterior asynchronously with real 3D internet GLB model
      const vehiclePromise = upgradeVehicleWithExternalGlb(
        rig,
        cfg.kind,
        cfg.color,
        this.isSoftwareGl || this.deviceProfile.isMobile,
        maxAnisotropy,
        () => this.disposed,
        (items) => {
          this.vehicleDisposables.push(...items);
        },
        this.deviceProfile.usePhysicalMaterials
      )
        .then(({ hasTransparentCabin }) => {
          if (this.disposed) return;
          actor.hasTransparentCabin = hasTransparentCabin;
          if (actor.driverMount) {
            this.positionDriverMount(actor.driverMount, rig);
            actor.driverMount.visible =
              hasTransparentCabin && this.activeVehicle !== actor;
          }
          if (this.activeVehicle === actor) {
            this.playerDriverMount.visible = hasTransparentCabin;
            if (hasTransparentCabin) {
              this.positionDriverMount(this.playerDriverMount, rig);
            }
          }
          for (const ped of this.peds) {
            if (ped.ridingVehicle === actor && ped.ridingState === 'seated') {
              this.positionPassengerMount(ped.rig.group, rig, ped.seatIndex);
              ped.rig.group.visible = hasTransparentCabin;
            }
          }
        })
        .catch(() => {
          // Keep detailed procedural vehicle fallback if offline
        });
      promises.push(vehiclePromise);

      this.vehicles.push(actor);
    });

    return promises;
  }

  private spawnPedestrians(
    shadowTex: THREE.Texture,
    maxAnisotropy: number
  ): Array<Promise<unknown>> {
    const promises: Array<Promise<unknown>> = [];
    const jackets = [0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b, 0x6366f1, 0xf43f5e, 0x0ea5e9];
    const pants = [0x1e293b, 0x334155, 0x1f2937, 0x3f3f46];
    const skins = [0xe6b89c, 0xd49a73, 0xa87050, 0xf0c9b0];

    const roles: NpcRole[] = [
      'woman',
      'police_man',
      'kid_boy',
      'elder_man',
      'man',
      'kid_girl',
      'elder_woman',
      'police_woman',
      'woman',
      'man',
      'kid_boy',
      'elder_man',
      'doctor',
      'chef',
      'dj',
    ];

    const spots: Array<[number, number, 'x' | 'z', 1 | -1]> = [
      [-7.2, 10, 'z', 1],
      [24.5, -12.2, 'x', -1],
      [-32.8, 35, 'z', 1],
      [16.8, 66.5, 'x', 1],
      [15, 7.2, 'x', 1],
      [-59.2, 27.2, 'x', -1],
      [20.4, 28.2, 'x', 1],
      [-7.2, -32.8, 'z', -1],
      [-23.8, 66.8, 'x', -1],
      [-72.8, 20, 'z', 1],
      [63.5, -12.4, 'x', -1],
      [-20.2, -12.2, 'x', 1],
      [-20.5, 27.8, 'z', 1],
      [-24.8, 67.2, 'x', 1],
      [55.2, 25.4, 'z', -1],
    ];

    const initialPhase = this.getEffectivePhase();

    spots.forEach(([x, z, axis, dir], i) => {
      const rig = createCharacterModel(
        jackets[i % jackets.length],
        pants[i % pants.length],
        skins[i % skins.length],
        i % 3 === 0,
        shadowTex
      );
      rig.group.position.set(x, 0.14, z);
      this.scene.add(rig.group);

      const bubbleCanvas = document.createElement('canvas');
      bubbleCanvas.width = 320;
      bubbleCanvas.height = 72;
      const bubbleTex = new THREE.CanvasTexture(bubbleCanvas);
      bubbleTex.colorSpace = THREE.SRGBColorSpace;
      const bubbleMat = new THREE.SpriteMaterial({
        map: bubbleTex,
        transparent: true,
        depthWrite: false,
      });
      const bubbleSprite = new THREE.Sprite(bubbleMat);
      bubbleSprite.position.set(0, 2.18, 0);
      bubbleSprite.scale.set(1.9, 0.43, 1);
      bubbleSprite.visible = false;
      rig.group.add(bubbleSprite);

      const role = roles[i % roles.length];
      const pedActor: PedActor = {
        index: i,
        rig,
        persona: createNpcPersona(role, i),
        x,
        y: 0.14,
        z,
        vx: 0,
        vz: 0,
        heading: axis === 'z' ? (dir > 0 ? 0 : Math.PI) : dir > 0 ? Math.PI / 2 : -Math.PI / 2,
        walkPhase: i * 0.9,
        animAccum: 0,
        axis,
        dir,
        knockTimer: 0,
        scaredTimer: 0,
        inConversation: false,
        behaviorMode: 'patrol',
        mood: 'friendly',
        trust: role.startsWith('police') ? 5 : 15,
        memoryNote: '',
        cheerTimer: 0,
        pauseTimer: 0,
        nextPauseCountdown: 7 + (i % 7) * 2.2,
        glanceTimer: 0,
        fleeAngle: 0,
        routinePhase: '',
        routineStepIndex: 0,
        routineVenueId: '',
        routineVenueLabel: '',
        routineTargetX: x,
        routineTargetZ: z,
        routineStage: 'travel',
        routineDwellTimer: 20,
        routineActivityAr: '',
        routineActivityEn: '',
        avoidSide: i % 2 === 0 ? 1 : -1,
        avoidTimer: 0,
        stuckTimer: 0,
        lastCheckX: x,
        lastCheckZ: z,
        ridingVehicle: null,
        ridingState: 'none',
        boardingTimer: 0,
        seatIndex: 0,
        socialState: 'none',
        socialPartner: null,
        socialTimer: 0,
        socialCooldown: 4 + (i % 5) * 2.2,
        socialLineTimer: 0,
        socialSwingPhase: 0,
        socialBubbleSprite: bubbleSprite,
        socialBubbleMat: bubbleMat,
        socialBubbleTex: bubbleTex,
        socialBubbleCanvas: bubbleCanvas,
        socialBubbleText: '',
        socialBubbleTimer: 0,
      };
      this.assignPedRoutine(pedActor, initialPhase, 0);
      this.peds.push(pedActor);

      const pedPromise = spawnExternalNpcInstance(role, maxAnisotropy, {
        variantIndex: i,
        initialState: 'walk',
        startOffset: i * 0.37,
        castShadow: !this.deviceProfile.isMobile,
      })
        .then((inst) => {
          if (this.disposed) {
            inst.dispose();
            return;
          }
          pedActor.externalNpc = inst;
          rig.torso.visible = false;
          rig.leftLeg.visible = false;
          rig.rightLeg.visible = false;
          rig.group.add(inst.root);
          if (pedActor.ridingState === 'seated') {
            setExternalNpcAnimState(inst, 'drive', 0.016);
          }
        })
        .catch(() => {
          // Keep procedural fallback NPC if offline
        });
      promises.push(pedPromise);
    });

    return promises;
  }

  private assignPedRoutine(
    ped: PedActor,
    phase: 'day' | 'sunset' | 'night',
    stepIndex = 0
  ): void {
    const schedule = getRoutineScheduleForPhase(ped.persona, phase);
    const safeIdx = ((stepIndex % schedule.length) + schedule.length) % schedule.length;
    const slot = schedule[safeIdx];

    const spreadAng = ped.index * 1.47;
    const spreadR = 0.8 + (ped.index % 3) * 0.45;
    let targetX = ped.x;
    let targetZ = ped.z;
    let venueId = slot.venueId ?? '';
    let venueLabel = 'وسط المدينة (Downtown)';

    if (slot.venueKind === 'home' || (slot.targetX !== undefined && slot.targetZ !== undefined)) {
      targetX = (slot.targetX ?? ped.persona.home.x) + Math.cos(spreadAng) * spreadR;
      targetZ = (slot.targetZ ?? ped.persona.home.z) + Math.sin(spreadAng) * 0.6;
      venueId = 'home';
      venueLabel = `${slot.placeLabelAr ?? ped.persona.home.labelAr} (${slot.placeLabelEn ?? ped.persona.home.labelEn})`;
    } else {
      const venue =
        (slot.venueId
          ? this.world.venues.find((v) => v.id === slot.venueId)
          : this.world.venues.find((v) => v.kind === slot.venueKind)) ??
        this.world.venues[0];
      if (venue) {
        targetX = venue.courtyardX + Math.cos(spreadAng) * spreadR;
        targetZ = venue.courtyardZ + Math.sin(spreadAng) * spreadR;
        venueId = venue.id;
        venueLabel = `${venue.nameAr} (${venue.nameEn})`;
      }
    }

    ped.routinePhase = phase;
    ped.routineStepIndex = safeIdx;
    ped.routineVenueId = venueId;
    ped.routineVenueLabel = venueLabel;
    ped.routineTargetX = targetX;
    ped.routineTargetZ = targetZ;
    ped.routineStage =
      Math.hypot(targetX - ped.x, targetZ - ped.z) < 2.6 ? 'dwell' : 'travel';
    ped.routineDwellTimer = slot.dwellSeconds;
    ped.routineActivityAr = slot.activityAr;
    ped.routineActivityEn = slot.activityEn;
    ped.stuckTimer = 0;
  }

  private spawnCollectibles(): void {
    const spots: Array<{ x: number; z: number; type: 'cash' | 'health'; value: number }> = [
      { x: 20, z: 26, type: 'cash', value: 250 },
      { x: -20, z: -26, type: 'cash', value: 250 },
      { x: 0, z: -72, type: 'cash', value: 350 },
      { x: 40, z: 72, type: 'cash', value: 350 },
      { x: -80, z: 12, type: 'cash', value: 300 },
      { x: 80, z: -52, type: 'cash', value: 300 },
      { x: -120, z: -120, type: 'cash', value: 500 },
      { x: 120, z: 120, type: 'cash', value: 500 },
      { x: 0, z: 40, type: 'health', value: 45 },
      { x: -20.5, z: 28.2, type: 'health', value: 65 },
      { x: 80, z: 40, type: 'health', value: 45 },
    ];

    spots.forEach((sp) => {
      const mesh = createCollectibleModel(sp.type);
      mesh.position.set(sp.x, 0, sp.z);
      this.scene.add(mesh);
      this.collectibles.push({
        type: sp.type,
        mesh,
        x: sp.x,
        z: sp.z,
        value: sp.value,
        cooldown: 0,
      });
    });
  }

  private spawnNextMission(): void {
    const missionSpots = [
      { x: 55.2, z: 32, title: 'سهرة ملهى ميراج الليلي', reward: 850 },
      { x: -24.5, z: 74, title: 'توصيل طلب مطعم الغروب', reward: 720 },
      { x: 16.5, z: 74, title: 'لقاء مقهى النخيل', reward: 700 },
      { x: -20.5, z: 34, title: 'طوارئ المستشفى العام', reward: 780 },
      { x: 25, z: -5, title: 'دعم مركز الشرطة', reward: 820 },
      { x: 80, z: 80, title: 'توصيل سريع · الميناء', reward: 750 },
      { x: -80, z: -80, title: 'سباق حي النخيل', reward: 800 },
      { x: 120, z: -40, title: 'نقطة الكورنيش الشرقية', reward: 900 },
      { x: -120, z: 40, title: 'مهمة الساحل الغربي', reward: 850 },
    ];

    // Pick a spot at least 55m away from player
    const candidates = missionSpots.filter(
      (s) => Math.hypot(s.x - this.playerX, s.z - this.playerZ) > 55
    );
    const chosen = candidates[Math.floor(Math.random() * candidates.length)] || missionSpots[0];

    this.mission = {
      title: chosen.title,
      description: 'اتجه إلى العمود الذهبي على الخريطة',
      targetX: chosen.x,
      targetZ: chosen.z,
      reward: chosen.reward,
      timeLeft: 75,
      active: true,
    };

    this.world.missionBeacon.position.set(chosen.x, 0, chosen.z);
    this.world.missionBeacon.visible = true;
    this.showToast(`مهمة جديدة: ${chosen.title} (+$${chosen.reward})`);
  }

  public skipLoadingScreen(): void {
    if (this.assetsReady) return;
    if (this.loadingFailSafeTimer !== null) {
      window.clearTimeout(this.loadingFailSafeTimer);
      this.loadingFailSafeTimer = null;
    }
    this.assetsReady = true;
    this.loadingProgress = 100;
    this.loadingLabel = 'تم الدخول إلى المدينة';
    this.emitHud();
  }

  public startGame(): void {
    this.sound.unlock();
    const ori = (screen as Screen & { orientation?: { lock?: (o: string) => Promise<void> } }).orientation;
    ori?.lock?.('landscape')?.catch(() => {});
    this.started = true;
    this.paused = false;
    this.playerHeading = Math.PI;
    this.cameraYaw = Math.PI;
    this.previewAnim = 'idle';
    if (!this.mission) {
      this.spawnNextMission();
    }
    this.emitHud();
  }

  public toggleShowRig(): void {
    this.showRig = !this.showRig;
    this.playerHero.setShowRig(this.showRig);
    this.emitHud();
  }

  public setPreviewAnim(anim: HeroAnimState): void {
    this.previewAnim = anim;
    if (anim === 'combat') {
      this.playerHero.triggerCombatCombo();
    }
    this.emitHud();
  }

  public toggleCrouch(): void {
    if (this.activeVehicle) return;
    this.crouching = !this.crouching;
    this.emitHud();
  }

  public toggleTitleZoomFace(): void {
    this.titleZoomFace = !this.titleZoomFace;
    this.emitHud();
  }

  public togglePause(): void {
    if (!this.started) return;
    this.paused = !this.paused;
    this.emitHud();
  }

  public toggleMute(): void {
    this.sound.unlock();
    const next = !this.sound.isMuted();
    this.sound.setMuted(next);
    this.saveProgress();
    this.emitHud();
  }

  public cycleCameraMode(): void {
    const order: CameraMode[] = ['chase', 'far', 'cinematic'];
    const idx = order.indexOf(this.cameraMode);
    this.cameraMode = order[(idx + 1) % order.length];
    const labels: Record<CameraMode, string> = {
      chase: 'كاميرا قريبة',
      far: 'كاميرا واسعة',
      cinematic: 'كاميرا سينمائية',
    };
    this.showToast(labels[this.cameraMode]);
    this.emitHud();
  }

  public cycleTimePreset(): void {
    const order: TimeOfDayPreset[] = ['auto', 'day', 'sunset', 'night'];
    const idx = order.indexOf(this.timePreset);
    this.timePreset = order[(idx + 1) % order.length];
    const labels: Record<TimeOfDayPreset, string> = {
      auto: 'الوقت: دورة تلقائية (نهار / ليل)',
      day: 'الوقت: نهار مشرق',
      sunset: 'الوقت: غروب ذهبي',
      night: 'الوقت: ليل مضاء',
    };
    this.showToast(labels[this.timePreset]);
    this.emitHud();
  }

  public cycleWeatherPreset(): void {
    const order: WeatherPreset[] = ['auto', 'clear', 'fog', 'rain', 'storm'];
    const idx = order.indexOf(this.weatherPreset);
    this.weatherPreset = order[(idx + 1) % order.length];
    const labels: Record<WeatherPreset, string> = {
      auto: 'الطقس: تغيّر تلقائي',
      clear: 'الطقس: سماء صافية',
      fog: 'الطقس: ضباب كثيف',
      rain: 'الطقس: أمطار خفيفة',
      storm: 'الطقس: عاصفة رعدية وأمطار',
    };
    this.showToast(labels[this.weatherPreset]);
    this.emitHud();
  }

  public requestSitOrStand(): void {
    this.sound.unlock();
    this.input.sitRequested = true;
  }

  public requestEnterExit(): void {
    this.sound.unlock();
    this.input.enterExitRequested = true;
  }

  public triggerJumpOrHandbrake(): void {
    this.sound.unlock();
    this.input.jump = true;
  }

  public triggerAttack(): void {
    this.sound.unlock();
    this.input.attack = true;
  }

  public requestEnterOrExitBuilding(): void {
    this.sound.unlock();
    if (!this.started || this.paused || this.activeVehicle || this.wasted) return;

    if (this.activeInterior) {
      const room = this.activeInterior;
      room.group.visible = false;
      this.activeInterior = null;
      this.activeShopMenu = null;
      this.activeBench = null;
      this.scene.fog = this.savedFog;

      const out = this.activePortalOutPos ?? { x: 0, z: 22, heading: 0 };
      const safeOut = this.resolveCircleCollisions(out.x, out.z, 0.45);
      this.playerX = safeOut.x;
      this.playerZ = safeOut.z;
      this.playerY = this.getGroundHeight(this.playerX, this.playerZ);
      this.playerVy = 0;
      this.playerHeading = out.heading;
      this.cameraYaw = out.heading + Math.PI;
      this.playerHero.group.position.set(this.playerX, this.playerY, this.playerZ);
      this.playerHero.group.rotation.y = this.playerHeading;

      // Bring following companions back out with the player
      this.peds.forEach((ped, idx) => {
        if (ped.behaviorMode === 'follow' && ped.ridingState === 'none') {
          const ang = out.heading + Math.PI + (idx % 2 === 0 ? -0.7 : 0.7);
          const fx = safeOut.x + Math.sin(ang) * 1.5;
          const fz = safeOut.z + Math.cos(ang) * 1.5;
          const safeF = this.resolveCircleCollisions(fx, fz, 0.36);
          ped.x = safeF.x;
          ped.z = safeF.z;
          ped.y = this.getGroundHeight(ped.x, ped.z);
          ped.rig.group.visible = true;
          ped.rig.group.position.set(ped.x, ped.y, ped.z);
        }
      });

      this.sound.playDoor();
      this.showToast(`خرجت من ${room.nameAr}`);
      this.emitHud();
      return;
    }

    const portal = this.findNearestDoorPortal(2.8);
    if (!portal) return;
    const room = this.interiors.rooms.get(portal.venueId);
    if (!room) return;

    this.activePortalOutPos = {
      x: portal.exitOutX,
      z: portal.exitOutZ,
      heading: portal.exitOutHeading,
    };
    this.activeBench = null;
    this.crouching = false;
    this.activeShopMenu = null;
    this.activeInterior = room;
    room.group.visible = true;
    this.scene.fog = null;
    this.rainLines.visible = false;
    this.splashPoints.visible = false;

    this.playerX = room.spawnX;
    this.playerY = room.floorY;
    this.playerZ = room.spawnZ;
    this.playerVy = 0;
    this.playerHeading = room.spawnHeading;
    this.cameraYaw = 0;
    this.playerHero.group.position.set(this.playerX, this.playerY, this.playerZ);
    this.playerHero.group.rotation.y = this.playerHeading;

    // Bring following companions inside with the player
    let folIdx = 0;
    for (const ped of this.peds) {
      if (ped.behaviorMode === 'follow' && ped.ridingState === 'none') {
        ped.x = room.spawnX + (folIdx % 2 === 0 ? -1.25 : 1.25);
        ped.z = room.spawnZ + 0.7;
        ped.y = room.floorY;
        ped.heading = room.spawnHeading;
        ped.rig.group.visible = true;
        ped.rig.group.position.set(ped.x, ped.y, ped.z);
        folIdx++;
      }
    }

    this.sound.playDoor();
    this.showToast(`دخلت إلى ${room.nameAr}`);
    this.emitHud();
  }

  public openCounterShop(): void {
    if (!this.activeInterior || this.activeVehicle || this.wasted) return;
    this.sound.unlock();
    this.activeShopMenu = this.activeInterior.shopMenu;
    this.input.moveX = 0;
    this.input.moveY = 0;
    this.input.sprint = false;
    this.keys = {};
    this.emitHud();
  }

  public closeCounterShop(): void {
    if (this.activeShopMenu) {
      this.activeShopMenu = null;
      this.emitHud();
    }
  }

  public buyVenueItem(itemId: string): void {
    if (!this.activeInterior) return;
    const item = this.activeInterior.shopMenu.items.find((i) => i.id === itemId);
    if (!item) return;

    if (item.clearWanted && this.wantedLevel <= 0) {
      this.showToast('ليس لديك نجوم مطاردة حالياً!');
      this.emitHud();
      return;
    }

    if (this.cash < item.price) {
      this.showToast('رصيدك غير كافٍ لإتمام الشراء!');
      this.emitHud();
      return;
    }

    this.cash -= item.price;
    if (item.maxHealthBoost) {
      this.maxHealth = Math.min(150, Math.max(this.maxHealth, 100 + item.maxHealthBoost));
    }
    if (item.healAmount) {
      this.health = Math.min(this.maxHealth, this.health + item.healAmount);
    }
    if (item.nitroAmount) {
      this.nitro = Math.min(100, this.nitro + item.nitroAmount);
    }
    if (item.speedBoostSeconds) {
      this.speedBoostTimer = Math.max(this.speedBoostTimer, item.speedBoostSeconds);
    }
    if (item.clearWanted) {
      this.wantedLevel = 0;
      this.wantedCooldown = 0;
    }

    if (item.category === 'medical') {
      this.sound.playHeal();
    } else {
      this.sound.playPurchase();
    }
    this.saveProgress();
    this.showToast(`تمت الخدمة: ${item.nameAr} (-$${item.price})`);
    this.emitHud();
  }

  public startNpcChat(): void {
    if (!this.started || this.paused || this.activeVehicle || this.wasted) return;

    // Prioritize nearby interior staff/customers when inside a venue
    if (this.activeInterior) {
      const actor = this.findNearestInteriorTalkable(4.2);
      const pedInside = this.findNearestTalkableNpc(4.2);
      const distActor = actor ? Math.hypot(actor.x - this.playerX, actor.z - this.playerZ) : Infinity;
      const distPed =
        pedInside && pedInside.behaviorMode === 'follow'
          ? Math.hypot(pedInside.x - this.playerX, pedInside.z - this.playerZ)
          : Infinity;

      if (actor && distActor <= distPed) {
        this.activeChatPed = null;
        this.activeChatInteriorActor = actor;
        this.activeShopMenu = null;
        if (actor.state !== 'sitting') {
          actor.heading = Math.atan2(this.playerX - actor.x, this.playerZ - actor.z);
          actor.mesh.rotation.y = actor.heading;
        }
        const lookAng = Math.atan2(actor.x - this.playerX, actor.z - this.playerZ);
        if (this.activeBench) {
          const delta = THREE.MathUtils.clamp(
            shortestAngleDiff(this.activeBench.heading, lookAng),
            -0.32,
            0.32
          );
          this.playerHeading = this.activeBench.heading + delta;
        } else {
          this.playerHeading = lookAng;
        }
        this.playerHero.group.rotation.y = this.playerHeading;
        this.input.moveX = 0;
        this.input.moveY = 0;
        this.input.sprint = false;
        this.keys = {};
        this.sound.unlock();
        this.emitHud();
        return;
      }
    }

    const target = this.findNearestTalkableNpc(4.5);
    if (!target) return;

    if (this.activeChatPed && this.activeChatPed !== target) {
      this.activeChatPed.inConversation = false;
    }

    this.clearPedSocial(target);
    this.activeChatInteriorActor = null;
    this.activeShopMenu = null;
    this.activeChatPed = target;
    target.inConversation = true;
    target.heading = Math.atan2(this.playerX - target.x, this.playerZ - target.z);
    target.rig.group.rotation.y = target.heading;

    const lookTargetAng = Math.atan2(target.x - this.playerX, target.z - this.playerZ);
    if (this.activeBench) {
      const delta = THREE.MathUtils.clamp(
        shortestAngleDiff(this.activeBench.heading, lookTargetAng),
        -0.32,
        0.32
      );
      this.playerHeading = this.activeBench.heading + delta;
    } else {
      this.playerHeading = lookTargetAng;
    }
    this.playerHero.group.rotation.y = this.playerHeading;

    this.input.moveX = 0;
    this.input.moveY = 0;
    this.input.sprint = false;
    this.keys = {};
    this.sound.unlock();
    this.emitHud();
  }

  public endNpcChat(): void {
    let changed = false;
    if (this.activeChatPed) {
      this.activeChatPed.inConversation = false;
      this.activeChatPed = null;
      changed = true;
    }
    if (this.activeChatInteriorActor) {
      this.activeChatInteriorActor = null;
      changed = true;
    }
    if (changed) {
      this.emitHud();
    }
  }

  public applyNpcAiAction(payload: NpcActionPayload): void {
    const interiorActor =
      this.activeChatInteriorActor &&
      this.activeChatInteriorActor.persona.id === payload.npcId
        ? this.activeChatInteriorActor
        : null;

    if (interiorActor) {
      if (payload.mood) interiorActor.mood = payload.mood;
      if (typeof payload.trustDelta === 'number' && Number.isFinite(payload.trustDelta)) {
        interiorActor.trust = Math.max(-100, Math.min(100, interiorActor.trust + Math.round(payload.trustDelta)));
      }
      if (payload.memorySummary) interiorActor.memoryNote = payload.memorySummary;

      if (payload.action === 'warn_police' || (payload.action === 'flee' && interiorActor.persona.role.startsWith('police'))) {
        this.raiseWanted(1, `${interiorActor.persona.name} أبلغ الشرطة!`);
      } else if (payload.action === 'gift_cash') {
        const gift = Math.max(10, Math.min(50, Math.round(payload.giftCash || 20)));
        this.cash += gift;
        this.sound.playCash();
        this.saveProgress();
        this.showToast(`أعطاك ${interiorActor.persona.name} +$${gift}`);
      } else if (payload.action === 'flee') {
        interiorActor.scared = true;
        interiorActor.scaredTimer = 10;
        this.showToast(`ابتعد ${interiorActor.persona.name} قلقاً!`);
      } else if (payload.action === 'cheer') {
        this.showToast(`${interiorActor.persona.name} سعيد جداً بك!`);
      }
      this.emitHud();
      return;
    }

    const ped = this.peds.find((p) => p.persona.id === payload.npcId);
    if (!ped) return;

    if (payload.mood) {
      ped.mood = payload.mood;
    }
    if (typeof payload.trustDelta === 'number' && Number.isFinite(payload.trustDelta)) {
      ped.trust = Math.max(-100, Math.min(100, ped.trust + Math.round(payload.trustDelta)));
    }
    if (payload.memorySummary) {
      ped.memoryNote = payload.memorySummary;
    }

    const isPolice =
      ped.persona.role === 'police_man' || ped.persona.role === 'police_woman';

    switch (payload.action) {
      case 'flee': {
        if (ped.ridingVehicle) {
          this.dismountCompanionFromVehicle(ped, ped.ridingVehicle);
        }
        if (isPolice) {
          ped.mood = 'angry';
          ped.behaviorMode = 'patrol';
          ped.inConversation = false;
          this.raiseWanted(1, `${ped.persona.name} يلاحقك لتهديده!`);
        } else {
          ped.behaviorMode = 'flee';
          ped.mood = 'scared';
          ped.scaredTimer = 14;
          ped.pauseTimer = 0;
          ped.inConversation = false;
          ped.fleeAngle = Math.atan2(ped.x - this.playerX, ped.z - this.playerZ);
          this.showToast(`هرب ${ped.persona.name} خوفاً!`);
        }
        break;
      }

      case 'follow': {
        if (ped.trust < -25 || (isPolice && this.wantedLevel > 0)) {
          ped.mood = 'suspicious';
          this.showToast(`رفض ${ped.persona.name} مرافقتك!`);
          break;
        }
        const currentFollowers = this.peds.filter(
          (p) => p !== ped && p.behaviorMode === 'follow'
        );
        if (currentFollowers.length >= 3) {
          const dropped = currentFollowers[0];
          dropped.behaviorMode = 'patrol';
          if (dropped.ridingVehicle) {
            this.dismountCompanionFromVehicle(dropped, dropped.ridingVehicle);
          }
        }
        ped.behaviorMode = 'follow';
        ped.scaredTimer = 0;
        ped.pauseTimer = 0;
        this.showToast(`${ped.persona.name} يرافقك الآن!`);
        break;
      }

      case 'stop_following': {
        if (ped.ridingVehicle) {
          this.dismountCompanionFromVehicle(ped, ped.ridingVehicle);
        }
        if (ped.behaviorMode === 'follow') {
          ped.behaviorMode = 'patrol';
          this.showToast(`توقف ${ped.persona.name} عن مرافقتك`);
        }
        break;
      }

      case 'cheer': {
        ped.cheerTimer = 2.8;
        ped.mood = 'excited';
        this.showToast(`${ped.persona.name} متفاعل معك بحماس!`);
        break;
      }

      case 'warn_police': {
        if (ped.ridingVehicle) {
          this.dismountCompanionFromVehicle(ped, ped.ridingVehicle);
        }
        ped.mood = 'angry';
        if (ped.behaviorMode === 'follow') {
          ped.behaviorMode = 'patrol';
        }
        this.raiseWanted(1, `${ped.persona.name} أبلغ الشرطة!`);
        break;
      }

      case 'gift_cash': {
        const gift = Math.max(10, Math.min(60, Math.round(payload.giftCash || 25)));
        this.cash += gift;
        this.sound.playCash();
        this.saveProgress();
        this.showToast(`أعطاك ${ped.persona.name} +$${gift}`);
        break;
      }

      case 'talk':
      default:
        break;
    }

    this.emitHud();
  }

  public showToast(msg: string): void {
    this.toastMessage = msg;
    this.toastTimer = 2.8;
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.deviceProfile = detectDeviceProfile();
    this.renderer.setPixelRatio(this.deviceProfile.targetPixelRatio);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') {
      if (e.code === 'Escape' && (this.activeChatPed || this.activeChatInteriorActor)) {
        this.endNpcChat();
      }
      return;
    }

    if (e.code === 'Escape') {
      if (this.activeShopMenu) {
        this.closeCounterShop();
        return;
      }
      if (this.activeChatPed || this.activeChatInteriorActor) {
        this.endNpcChat();
        return;
      }
    }

    if (this.activeChatPed || this.activeChatInteriorActor || this.activeShopMenu) return;

    this.keys[e.code] = true;
    if (e.code === 'KeyG') {
      this.requestSitOrStand();
    }
    if (e.code === 'KeyB' && this.activeInterior && this.isNearInteriorCounter(2.9)) {
      this.openCounterShop();
      return;
    }
    if (e.code === 'KeyF' || e.code === 'KeyE') {
      if (this.activeInterior) {
        if (this.isNearInteriorCounter(2.8)) {
          this.openCounterShop();
        } else if (this.isNearInteriorExit(2.4)) {
          this.requestEnterOrExitBuilding();
        } else if (this.activeBench || this.findNearestBench(2.4)) {
          this.requestSitOrStand();
        }
      } else if (!this.activeVehicle && !this.findNearestVehicle(4.4) && this.findNearestDoorPortal(2.8)) {
        this.requestEnterOrExitBuilding();
      } else if (!this.activeVehicle && !this.findNearestVehicle(4.4) && (this.activeBench || this.findNearestBench(2.4))) {
        this.requestSitOrStand();
      } else {
        this.requestEnterExit();
      }
    }
    if (e.code === 'KeyT') {
      this.startNpcChat();
    }
    if (e.code === 'KeyC') {
      this.toggleCrouch();
    }
    if (e.code === 'KeyV') {
      this.cycleCameraMode();
    }
    if (e.code === 'KeyH' && this.activeVehicle) {
      this.sound.unlock();
      this.sound.playHorn();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys[e.code] = false;
  };

  private tick = (): void => {
    if (this.disposed) return;
    const rawDt = this.clock.getDelta();
    const dt = Math.min(rawDt, 0.05);

    if (!this.contextLost) {
      this.update(dt);
      this.renderer.render(this.scene, this.camera);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private update(dt: number): void {
    // Ocean animation, traffic lights, glowing venue door portals & mission beacon spin
    this.world.oceanUniforms.uTime.value += dt;
    this.world.updateTrafficLights(this.clock.elapsedTime);
    this.interiors.updatePortals(this.clock.elapsedTime);
    if (this.world.missionBeacon.visible) {
      this.world.missionBeacon.rotation.y += dt * 1.4;
    }
    if (this.speedBoostTimer > 0) {
      this.speedBoostTimer = Math.max(0, this.speedBoostTimer - dt);
    }

    // Atmosphere, Day/Night cycle, Rain, Fog & Fountain water droplets
    this.updateAtmosphereAndWeather(dt, !this.paused && this.started);

    // Toast countdown
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastMessage = null;
      }
    }

    // If on title screen, showcase the realistic Hero Character from the front with drag-orbit & face zoom
    if (!this.started) {
      this.playerHero.group.visible = true;
      this.playerHero.group.position.set(this.playerX, this.playerY, this.playerZ);
      this.playerHero.group.rotation.y = this.playerHeading;
      this.playerHero.setMotionState(this.previewAnim === 'combat' ? 'idle' : this.previewAnim, dt);

      if (Math.abs(this.input.cameraDeltaX) > 0.0001 || Math.abs(this.input.cameraDeltaY) > 0.0001) {
        this.titleOrbitYaw -= this.input.cameraDeltaX;
        this.titleOrbitPitch = THREE.MathUtils.clamp(
          this.titleOrbitPitch + this.input.cameraDeltaY,
          -0.25,
          0.55
        );
        this.input.cameraDeltaX = 0;
        this.input.cameraDeltaY = 0;
      } else {
        // Gentle subtle idle showcase oscillation around the front (-0.45..+0.45 rad)
        this.titleOrbitYaw += Math.sin(this.clock.elapsedTime * 0.45) * dt * 0.08;
      }

      const targetRadius = this.titleZoomFace ? 0.62 : 2.35;
      const targetLookY = this.titleZoomFace ? 1.71 : 1.04;
      this.titleCamRadius = THREE.MathUtils.damp(this.titleCamRadius, targetRadius, 7, dt);
      this.titleLookY = THREE.MathUtils.damp(this.titleLookY, targetLookY, 7, dt);

      const camY =
        this.titleLookY + Math.sin(this.titleOrbitPitch) * this.titleCamRadius + (this.titleZoomFace ? 0.02 : 0.22);
      const horizR = Math.cos(this.titleOrbitPitch) * this.titleCamRadius;

      this.camera.position.set(
        this.playerX + Math.sin(this.titleOrbitYaw) * horizR,
        camY,
        this.playerZ + Math.cos(this.titleOrbitYaw) * horizR
      );
      this.camera.lookAt(this.playerX, this.titleLookY, this.playerZ);

      this.heroFaceFillLight.intensity = 0.65;
      this.heroFaceFillLight.position.set(this.playerX + 0.85, 1.98, this.playerZ + 1.25);
      return;
    }
    this.heroFaceFillLight.intensity = 0.35;
    this.heroFaceFillLight.position.set(
      this.playerX + Math.sin(this.playerHeading) * 1.1,
      this.playerY + 1.85,
      this.playerZ + Math.cos(this.playerHeading) * 1.1
    );

    if (this.paused) {
      this.sound.updateContinuous(dt, false, 0, false, 0, true);
      return;
    }

    const chatPed = this.activeChatPed;
    const chatActor = this.activeChatInteriorActor;
    const uiBlocked = Boolean(chatPed || chatActor || this.activeShopMenu);

    if (chatPed) {
      this.playerHero.group.position.set(this.playerX, this.playerY, this.playerZ);
      this.playerHero.setMotionState(this.activeBench ? 'sit' : 'idle', dt);
      if (chatPed.inConversation) {
        if (chatPed.externalNpc) {
          setExternalNpcAnimState(chatPed.externalNpc, 'idle', dt);
        }
        const targetAngle = Math.atan2(this.playerX - chatPed.x, this.playerZ - chatPed.z);
        chatPed.heading += shortestAngleDiff(chatPed.heading, targetAngle) * (1 - Math.exp(-10 * dt));
        chatPed.rig.group.rotation.y = chatPed.heading;
      }

      const playerLookAngle = Math.atan2(chatPed.x - this.playerX, chatPed.z - this.playerZ);
      const desiredHeroH = this.activeBench
        ? this.activeBench.heading +
          THREE.MathUtils.clamp(shortestAngleDiff(this.activeBench.heading, playerLookAngle), -0.32, 0.32)
        : playerLookAngle;
      this.playerHeading += shortestAngleDiff(this.playerHeading, desiredHeroH) * (1 - Math.exp(-10 * dt));
      this.playerHero.group.rotation.y = this.playerHeading;
    } else if (chatActor) {
      this.playerHero.group.position.set(this.playerX, this.playerY, this.playerZ);
      this.playerHero.setMotionState(this.activeBench ? 'sit' : 'idle', dt);
      if (chatActor.external) {
        setExternalNpcAnimState(chatActor.external, chatActor.state === 'sitting' ? 'sit' : 'idle', dt);
      }
      if (chatActor.state !== 'sitting') {
        const targetAngle = Math.atan2(this.playerX - chatActor.x, this.playerZ - chatActor.z);
        chatActor.heading += shortestAngleDiff(chatActor.heading, targetAngle) * (1 - Math.exp(-10 * dt));
        chatActor.mesh.rotation.y = chatActor.heading;
      }
      const playerLookAngle = Math.atan2(chatActor.x - this.playerX, chatActor.z - this.playerZ);
      const desiredHeroH = this.activeBench
        ? this.activeBench.heading +
          THREE.MathUtils.clamp(shortestAngleDiff(this.activeBench.heading, playerLookAngle), -0.32, 0.32)
        : playerLookAngle;
      this.playerHeading += shortestAngleDiff(this.playerHeading, desiredHeroH) * (1 - Math.exp(-10 * dt));
      this.playerHero.group.rotation.y = this.playerHeading;
    }

    // Wasted respawn handling
    if (this.wasted) {
      this.wastedTimer -= dt;
      this.sound.updateContinuous(dt, false, 0, false, 0, true);
      if (this.wastedTimer <= 0) {
        this.respawnPlayer();
      }
      this.emitHud();
      return;
    }

    // Process camera drag deltas
    if (Math.abs(this.input.cameraDeltaX) > 0.0001 || Math.abs(this.input.cameraDeltaY) > 0.0001) {
      this.cameraYaw -= this.input.cameraDeltaX;
      this.cameraPitch = THREE.MathUtils.clamp(
        this.cameraPitch + this.input.cameraDeltaY,
        0.08,
        chatPed || chatActor ? 0.85 : 1.05
      );
      this.input.cameraDeltaX = 0;
      this.input.cameraDeltaY = 0;
    }

    // Combine touch + keyboard inputs (suspended for player while chatting or shopping)
    const kbX = (this.keys['KeyD'] || this.keys['ArrowRight'] ? 1 : 0) - (this.keys['KeyA'] || this.keys['ArrowLeft'] ? 1 : 0);
    const kbY = (this.keys['KeyW'] || this.keys['ArrowUp'] ? 1 : 0) - (this.keys['KeyS'] || this.keys['ArrowDown'] ? 1 : 0);
    const joyX = uiBlocked ? 0 : Math.abs(this.input.moveX) > 0.05 ? this.input.moveX : kbX;
    const joyY = uiBlocked ? 0 : Math.abs(this.input.moveY) > 0.05 ? this.input.moveY : kbY;

    const sprint = !uiBlocked && (this.input.sprint || Boolean(this.keys['ShiftLeft'] || this.keys['ShiftRight']));
    const jumpPressed = !uiBlocked && (this.input.jump || (Boolean(this.keys['Space']) && !this.prevJumpKey));
    this.prevJumpKey = Boolean(this.keys['Space']);
    this.input.jump = false;

    const attackPressed = !uiBlocked && (this.input.attack || Boolean(this.keys['KeyJ'] || this.keys['Enter']));
    this.input.attack = false;

    const gas = !uiBlocked && (this.input.gas || Boolean(this.keys['KeyW'] || this.keys['ArrowUp']));
    const brake = !uiBlocked && (this.input.brake || Boolean(this.keys['KeyS'] || this.keys['ArrowDown']));
    const nitroPressed = !uiBlocked && (this.input.nitro || Boolean(this.keys['ShiftLeft'] || this.keys['ShiftRight']));
    const handbrake = !uiBlocked && Boolean(this.keys['Space']);

    if (this.input.horn && !this.prevHornState && this.activeVehicle) {
      this.sound.playHorn();
      for (const ped of this.peds) {
        if (ped.knockTimer > 0 || ped.inConversation) continue;
        const distH = Math.hypot(ped.x - this.playerX, ped.z - this.playerZ);
        if (distH < 13) {
          ped.glanceTimer = 1.6;
          if (distH < 5.5 && ped.behaviorMode !== 'follow') {
            ped.scaredTimer = Math.max(ped.scaredTimer, 2.4);
            ped.fleeAngle = Math.atan2(ped.x - this.playerX, ped.z - this.playerZ);
          }
        }
      }
    }
    this.prevHornState = this.input.horn;

    // Handle sit / stand bench or chair request
    if (this.input.sitRequested) {
      this.input.sitRequested = false;
      if (!this.activeVehicle && !uiBlocked) {
        this.handleSitOrStand();
      }
    }

    // Handle enter / exit vehicle request
    if (this.input.enterExitRequested) {
      this.input.enterExitRequested = false;
      if (!uiBlocked) {
        this.handleEnterOrExitVehicle();
      }
    }

    // Update Player (On Foot vs Driving)
    let isNitroActive = false;
    if (!uiBlocked) {
      if (this.activeVehicle) {
        isNitroActive = this.updatePlayerDriving(dt, this.activeVehicle, joyX, gas, brake, nitroPressed, handbrake);
      } else {
        this.updatePlayerOnFoot(dt, joyX, joyY, sprint, jumpPressed, attackPressed);
      }
    }

    // Update City Traffic & Pedestrians outdoors, plus active Interior Staff & Customers indoors
    this.updateOtherVehicles(dt);
    this.updatePedestrians(dt);
    if (this.activeInterior) {
      this.updateInteriorActors(this.activeInterior, dt);
    }

    // Update Collectibles
    if (!this.activeInterior) {
      this.updateCollectibles(dt);
    }

    // Update Mission
    if (!uiBlocked && !this.activeInterior) {
      this.updateMission(dt);
    }

    // Update Wanted level cooldown
    if (this.wantedLevel > 0) {
      this.wantedCooldown -= dt;
      if (this.wantedCooldown <= 0) {
        this.wantedLevel = Math.max(0, this.wantedLevel - 1);
        this.wantedCooldown = 14;
        if (this.wantedLevel === 0) {
          this.showToast('تم الهروب من الشرطة!');
        }
      }
    }

    // Update Camera (Two-shot conversation framing vs normal/interior third-person)
    if (chatPed || chatActor) {
      const tx = chatActor ? chatActor.x : chatPed!.x;
      const tz = chatActor ? chatActor.z : chatPed!.z;
      const midX = (this.playerX + tx) * 0.5;
      const midZ = (this.playerZ + tz) * 0.5;
      const chatDist = this.activeInterior ? 3.1 : 4.1;
      const chatPitch = THREE.MathUtils.clamp(this.cameraPitch, 0.12, 0.48);
      const lookY = this.playerY + 1.05;

      _camDesired.set(
        midX + Math.sin(this.cameraYaw) * Math.cos(chatPitch) * chatDist,
        Math.max(1.1, lookY + Math.sin(chatPitch) * chatDist + 0.28),
        midZ + Math.cos(this.cameraYaw) * Math.cos(chatPitch) * chatDist
      );
      if (this.activeInterior) {
        const rm = this.activeInterior;
        _camDesired.x = THREE.MathUtils.clamp(_camDesired.x, rm.cx - rm.halfW + 0.45, rm.cx + rm.halfW - 0.45);
        _camDesired.z = THREE.MathUtils.clamp(_camDesired.z, rm.cz - rm.halfD + 0.45, rm.cz + rm.halfD - 0.45);
        _camDesired.y = THREE.MathUtils.clamp(_camDesired.y, 1.0, rm.height - 0.4);
      }
      this.camera.position.lerp(_camDesired, 1 - Math.exp(-9 * dt));
      _camLookTarget.set(midX, lookY, midZ);
      this.camera.lookAt(_camLookTarget);
    } else {
      this.updateCamera(dt, isNitroActive);
    }

    // Update Continuous Web Audio (Engine, Siren, Rain, Plaza Fountain)
    const speedRatio =
      this.activeVehicle && !uiBlocked
        ? Math.abs(this.activeVehicle.speed) / VEHICLE_TOP_SPEED[this.activeVehicle.kind]
        : 0;
    let fountainProx = 0;
    if (!this.activeInterior) {
      for (const fc of this.world.fountainCenters) {
        const distF = Math.hypot(fc.x - this.playerX, fc.z - this.playerZ);
        fountainProx = Math.max(fountainProx, Math.max(0, 1 - distF / 22));
      }
    }
    this.sound.updateContinuous(
      dt,
      Boolean(this.activeVehicle) && !uiBlocked,
      speedRatio,
      isNitroActive,
      this.wantedLevel,
      false,
      this.activeInterior ? 0 : this.rainIntensity,
      fountainProx
    );

    // Throttle React HUD state emits to avoid UI bridge overhead
    this.hudEmitTimer += dt;
    const hudInterval = this.deviceProfile.isMobile ? 0.115 : 0.08;
    if (this.hudEmitTimer >= hudInterval) {
      this.hudEmitTimer = 0;
      this.emitHud();
    }
  }

  private findNearestVehicle(maxDist = 4.2): VehicleActor | null {
    let best: VehicleActor | null = null;
    let bestDist = maxDist;
    for (const v of this.vehicles) {
      if (v === this.activeVehicle) continue;
      const d = Math.hypot(v.x - this.playerX, v.z - this.playerZ);
      if (d < bestDist) {
        bestDist = d;
        best = v;
      }
    }
    return best;
  }

  private findNearestDoorPortal(maxDist = 2.8): InteriorDoorPortal | null {
    if (this.activeVehicle || this.activeInterior || this.wasted) return null;
    let best: InteriorDoorPortal | null = null;
    let bestDist = maxDist;
    for (const p of this.interiors.portals) {
      const d = Math.hypot(p.doorX - this.playerX, p.doorZ - this.playerZ);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  }

  private isNearInteriorExit(maxDist = 2.3): boolean {
    if (!this.activeInterior || this.activeVehicle || this.wasted) return false;
    return (
      Math.hypot(this.activeInterior.exitX - this.playerX, this.activeInterior.exitZ - this.playerZ) <
      maxDist
    );
  }

  private isNearInteriorCounter(maxDist = 2.8): boolean {
    if (!this.activeInterior || this.activeVehicle || this.wasted) return false;
    return (
      Math.hypot(
        this.activeInterior.counterX - this.playerX,
        this.activeInterior.counterZ - this.playerZ
      ) < maxDist
    );
  }

  private findNearestBench(maxDist = 2.4): BenchSpot | null {
    if (this.activeVehicle || this.wasted) return null;
    const pool = this.activeInterior ? this.activeInterior.seats : this.world.benches;
    let best: BenchSpot | null = null;
    let bestDist = maxDist;
    for (const b of pool) {
      if (this.activeInterior && this.activeInterior.seatOccupiedBy.has(b.id)) {
        continue;
      }
      const d = Math.hypot(b.x - this.playerX, b.z - this.playerZ);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    return best;
  }

  private handleSitOrStand(): void {
    if (this.activeBench) {
      const b = this.activeBench;
      const isDiningChair = b.id.includes('-seat-');
      if (isDiningChair) {
        // Dining chairs face directly into tables, so step sideways beside the chair
        const sideX = b.x + Math.cos(b.heading) * 0.72;
        const sideZ = b.z - Math.sin(b.heading) * 0.72;
        const trySide = this.resolveCircleCollisions(sideX, sideZ, 0.42);
        if (!trySide.hit) {
          this.playerX = trySide.x;
          this.playerZ = trySide.z;
        } else {
          const alt = this.resolveCircleCollisions(
            b.x - Math.cos(b.heading) * 0.72,
            b.z + Math.sin(b.heading) * 0.72,
            0.42
          );
          this.playerX = alt.x;
          this.playerZ = alt.z;
        }
      } else {
        this.playerX = b.x + Math.sin(b.heading) * 0.7;
        this.playerZ = b.z + Math.cos(b.heading) * 0.7;
        const resolved = this.resolveCircleCollisions(this.playerX, this.playerZ, 0.42);
        this.playerX = resolved.x;
        this.playerZ = resolved.z;
      }
      this.playerY = this.getGroundHeight(this.playerX, this.playerZ);
      this.playerVy = 0;
      this.activeBench = null;
      this.sound.playSit();
      this.emitHud();
      return;
    }

    const nearest = this.findNearestBench(2.4);
    if (nearest) {
      this.crouching = false;
      this.activeBench = nearest;
      this.playerX = nearest.x + Math.sin(nearest.heading) * 0.04;
      this.playerZ = nearest.z + Math.cos(nearest.heading) * 0.04;
      this.playerY = nearest.y;
      this.playerVy = 0;
      this.playerHeading = nearest.heading;
      this.sound.playSit();
      this.showToast(
        nearest.seatKind === 'chair'
          ? 'جلست على الطاولة — تحرّك أو اضغط وقوف للنهوض'
          : 'جلست على المقعد — تحرّك أو اضغط وقوف للنهوض'
      );
      this.emitHud();
    }
  }

  private findNearestInteriorTalkable(maxDist = 4.2): InteriorActor | null {
    if (!this.activeInterior || this.activeVehicle || this.wasted) return null;
    let best: InteriorActor | null = null;
    let bestDist = maxDist;
    for (const actor of this.activeInterior.actors) {
      const d = Math.hypot(actor.x - this.playerX, actor.z - this.playerZ);
      if (d < bestDist) {
        bestDist = d;
        best = actor;
      }
    }
    return best;
  }

  private findNearestTalkableNpc(maxDist = 4.5): PedActor | null {
    if (this.activeVehicle || this.wasted) return null;
    let best: PedActor | null = null;
    let bestDist = maxDist;
    for (const ped of this.peds) {
      if (ped.knockTimer > 0) continue;
      if (this.activeInterior && ped.behaviorMode !== 'follow') continue;
      const d = Math.hypot(ped.x - this.playerX, ped.z - this.playerZ);
      if (d < bestDist) {
        bestDist = d;
        best = ped;
      }
    }
    return best;
  }

  private interiorActorToChatTarget(actor: InteriorActor): NpcChatTarget {
    const room = this.activeInterior;
    const stateDesc =
      actor.kind === 'staff'
        ? 'موظف يعمل خلف الكاونتر'
        : actor.state === 'sitting'
        ? 'زبون يجلس على الطاولة'
        : actor.state === 'buying'
        ? 'زبون يشتري من الكاونتر'
        : 'زبون يتجول في المكان';

    return {
      id: actor.persona.id,
      name: actor.persona.name,
      roleLabel: actor.persona.roleLabel,
      personality: actor.persona.personality,
      backstory: actor.persona.backstory,
      speakingStyle: actor.persona.speakingStyle,
      voice: actor.persona.voice,
      voiceStyle: actor.persona.voiceStyle,
      greeting: actor.persona.greeting,
      quickPrompts: actor.persona.quickPrompts,
      scared: actor.scared,
      behaviorMode: actor.behaviorMode,
      mood: actor.mood,
      trust: actor.trust,
      memoryNote: actor.memoryNote,
      nearbyCarSummary: '',
      followersCount: this.peds.filter((p) => p.behaviorMode === 'follow').length,
      currentActivity: actor.persona.activityEn,
      currentRoutinePlace: room ? `${room.nameAr} (${room.nameEn})` : '',
      insideVenueLabel: room ? `${room.nameAr} (${room.nameEn})` : '',
      customerState: stateDesc,
      lifeSituation: actor.persona.personality,
    };
  }

  private toNpcChatTarget(ped: PedActor | null): NpcChatTarget | null {
    if (!ped) return null;
    let nearestCarSummary = '';
    let bestCarDist = 20;
    for (const v of this.vehicles) {
      if (v === this.activeVehicle) continue;
      const d = Math.hypot(v.x - ped.x, v.z - ped.z);
      if (d < bestCarDist) {
        bestCarDist = d;
        const status = Math.abs(v.speed) > 1.2 ? 'cruising' : 'parked';
        nearestCarSummary = `${v.kind} vehicle ${status} ${Math.round(d)}m away`;
      }
    }
    const followersCount = this.peds.filter((p) => p.behaviorMode === 'follow').length;

    return {
      id: ped.persona.id,
      name: ped.persona.name,
      roleLabel: ped.persona.roleLabel,
      personality: ped.persona.personality,
      backstory: ped.persona.backstory,
      speakingStyle: ped.persona.speakingStyle,
      voice: ped.persona.voice,
      voiceStyle: ped.persona.voiceStyle,
      greeting: ped.persona.greeting,
      quickPrompts: ped.persona.quickPrompts,
      scared: ped.scaredTimer > 0,
      behaviorMode: ped.behaviorMode,
      mood: ped.mood,
      trust: ped.trust,
      memoryNote: ped.memoryNote,
      nearbyCarSummary: nearestCarSummary,
      followersCount,
      currentActivity: ped.routineActivityEn || ped.routineActivityAr,
      currentRoutinePlace: ped.routineVenueLabel,
      insideVenueLabel: this.activeInterior
        ? `${this.activeInterior.nameAr} (${this.activeInterior.nameEn})`
        : undefined,
      lifeSituation: ped.persona.lifeSituation,
    };
  }

  private getPassengerDoorWorldPos(v: VehicleActor, seatIndex: number): { x: number; z: number } {
    const localX = seatIndex === 2 ? 1.75 : -1.75;
    const localZ = seatIndex === 0 ? 0.15 : -0.55;
    const cos = Math.cos(v.heading);
    const sin = Math.sin(v.heading);
    return {
      x: v.x + localX * cos + localZ * sin,
      z: v.z - localX * sin + localZ * cos,
    };
  }

  private setPedGroundShadowVisible(ped: PedActor, visible: boolean): void {
    const first = ped.rig.group.children[0];
    if (first && (first as THREE.Mesh).isMesh) {
      first.visible = visible;
    }
  }

  private positionPassengerMount(
    pedGroup: THREE.Group,
    rig: VehicleRig,
    seatIndex: number
  ): void {
    const roofY = rig.driverSeatPos.y + rig.cabinHeadroom;
    const seatScale = THREE.MathUtils.clamp((roofY - 0.23) / 1.54, 0.56, 0.74);
    const maxHeadTopY = roofY - 0.23;
    const mountY = maxHeadTopY - 1.82 * seatScale;

    let seatX = -rig.driverSeatPos.x;
    let seatZ = rig.driverSeatPos.z - 0.04;
    if (seatIndex === 1) {
      seatX = -rig.driverSeatPos.x * 0.92;
      seatZ = rig.driverSeatPos.z - 0.68;
    } else if (seatIndex === 2) {
      seatX = rig.driverSeatPos.x * 0.92;
      seatZ = rig.driverSeatPos.z - 0.68;
    }

    pedGroup.position.set(seatX, mountY, seatZ);
    pedGroup.rotation.set(0, 0, 0);
    pedGroup.scale.setScalar(seatScale);
  }

  private seatCompanionInVehicle(ped: PedActor, v: VehicleActor): void {
    ped.ridingVehicle = v;
    ped.ridingState = 'seated';
    ped.boardingTimer = 0;
    ped.inConversation = false;
    ped.pauseTimer = 0;
    ped.rig.group.userData.keepDriverMount = true;
    this.setPedGroundShadowVisible(ped, false);

    if (ped.rig.group.parent !== v.rig.group) {
      ped.rig.group.parent?.remove(ped.rig.group);
      v.rig.group.add(ped.rig.group);
    }
    this.positionPassengerMount(ped.rig.group, v.rig, ped.seatIndex);
    ped.rig.group.visible = v.hasTransparentCabin;

    if (ped.externalNpc) {
      setExternalNpcAnimState(ped.externalNpc, 'drive', 0.016);
    } else {
      ped.rig.leftLeg.rotation.x = -Math.PI * 0.46;
      ped.rig.rightLeg.rotation.x = -Math.PI * 0.46;
      ped.rig.leftArm.rotation.x = -0.52;
      ped.rig.rightArm.rotation.x = -0.52;
    }

    ped.x = v.x;
    ped.y = v.y;
    ped.z = v.z;
    ped.heading = v.heading;
  }

  private dismountCompanionFromVehicle(ped: PedActor, v: VehicleActor): void {
    const localSideX = ped.seatIndex === 2 ? 2.25 : -2.25;
    const localSideZ = ped.seatIndex === 0 ? 0.1 : -0.65;
    const cos = Math.cos(v.heading);
    const sin = Math.sin(v.heading);
    const rawX = v.x + localSideX * cos + localSideZ * sin;
    const rawZ = v.z - localSideX * sin + localSideZ * cos;
    const safePos = this.resolveCircleCollisions(rawX, rawZ, 0.36);

    ped.ridingVehicle = null;
    ped.ridingState = 'none';
    ped.boardingTimer = 0;
    delete ped.rig.group.userData.keepDriverMount;

    if (ped.rig.group.parent !== this.scene) {
      ped.rig.group.parent?.remove(ped.rig.group);
      this.scene.add(ped.rig.group);
    }

    ped.x = safePos.x;
    ped.z = safePos.z;
    ped.y = this.getGroundHeight(ped.x, ped.z);
    ped.heading = v.heading;
    ped.rig.group.scale.setScalar(1);
    ped.rig.group.rotation.set(0, ped.heading, 0);
    ped.rig.group.position.set(ped.x, ped.y, ped.z);
    this.setPedGroundShadowVisible(ped, true);
    ped.rig.group.visible = true;

    ped.rig.leftLeg.rotation.x = 0;
    ped.rig.rightLeg.rotation.x = 0;
    ped.rig.leftArm.rotation.x = 0;
    ped.rig.rightArm.rotation.x = 0;
    if (ped.externalNpc) {
      setExternalNpcAnimState(ped.externalNpc, 'idle', 0.016);
    }
  }

  private handleEnterOrExitVehicle(): void {
    if (this.activeVehicle) {
      // Exit vehicle beside left door + dismount any riding companions cleanly
      const v = this.activeVehicle;
      for (const ped of this.peds) {
        if (ped.ridingVehicle === v) {
          this.dismountCompanionFromVehicle(ped, v);
        }
      }

      const sideX = Math.cos(v.heading) * -2.2;
      const sideZ = -Math.sin(v.heading) * -2.2;
      const exitPos = this.resolveCircleCollisions(v.x + sideX, v.z + sideZ, 0.45);
      this.playerX = exitPos.x;
      this.playerZ = exitPos.z;
      this.playerY = this.getGroundHeight(this.playerX, this.playerZ);
      this.playerVy = 0;
      this.playerHeading = v.heading;
      this.playerHero.group.visible = true;
      this.playerHero.group.position.set(this.playerX, this.playerY, this.playerZ);

      v.rig.nitroFlames.forEach((f) => (f.visible = false));
      if (this.playerDriverMount.parent === v.rig.group) {
        v.rig.group.remove(this.playerDriverMount);
      }
      this.activeVehicle = null;
      this.airTime = 0;
      this.sound.playDoor();
      this.emitHud();
      return;
    }

    const nearest = this.findNearestVehicle(4.4);
    if (nearest) {
      this.activeBench = null;
      this.activeVehicle = nearest;
      nearest.aiDriven = false;
      if (nearest.driverMount) {
        nearest.driverMount.visible = false;
      }
      this.positionDriverMount(this.playerDriverMount, nearest.rig);
      this.playerDriverMount.visible = nearest.hasTransparentCabin;
      nearest.rig.group.add(this.playerDriverMount);

      this.playerHero.group.visible = false;
      this.sound.playDoor();

      // Call accompanying followers to sprint over and board the vehicle!
      const companions = this.peds.filter(
        (p) =>
          p.behaviorMode === 'follow' &&
          p.knockTimer <= 0 &&
          !p.inConversation &&
          Math.hypot(p.x - nearest.x, p.z - nearest.z) < 42
      );
      companions.slice(0, 3).forEach((comp, seatIdx) => {
        comp.ridingVehicle = nearest;
        comp.ridingState = 'boarding';
        comp.boardingTimer = 0;
        comp.seatIndex = seatIdx;
      });

      if (nearest.isPolice) {
        this.raiseWanted(1, 'استوليت على سيارة شرطة!');
      } else if (companions.length > 0) {
        this.showToast(`ركبت ${VEHICLE_LABELS[nearest.kind]} — ${companions[0].persona.name} يركب معك!`);
      } else {
        this.showToast(`ركبت ${VEHICLE_LABELS[nearest.kind]}`);
      }
      this.emitHud();
    }
  }

  private positionDriverMount(mount: THREE.Group, rig: VehicleRig): void {
    const roofY = rig.driverSeatPos.y + rig.cabinHeadroom;
    const driverScale = THREE.MathUtils.clamp((roofY - 0.23) / 1.54, 0.56, 0.74);
    const maxHeadTopY = roofY - 0.23;
    const mountY = maxHeadTopY - 1.82 * driverScale;
    mount.position.set(
      rig.driverSeatPos.x,
      mountY,
      rig.driverSeatPos.z - 0.04
    );
    mount.scale.setScalar(driverScale);
  }

  private updatePlayerOnFoot(
    dt: number,
    joyX: number,
    joyY: number,
    sprint: boolean,
    jumpPressed: boolean,
    attackPressed: boolean
  ): void {
    const mag = Math.min(1, Math.hypot(joyX, joyY));

    // Camera-relative movement direction
    // Camera looks from (sin(yaw), cos(yaw)) toward target, so camera forward in XZ is (-sin(yaw), -cos(yaw))
    const camFwdX = -Math.sin(this.cameraYaw);
    const camFwdZ = -Math.cos(this.cameraYaw);
    const camRightX = Math.cos(this.cameraYaw);
    const camRightZ = -Math.sin(this.cameraYaw);

    let moveWorldX = camRightX * joyX + camFwdX * joyY;
    let moveWorldZ = camRightZ * joyX + camFwdZ * joyY;
    const moveLen = Math.hypot(moveWorldX, moveWorldZ);

    // Handle seated state on park bench
    if (this.activeBench) {
      if (moveLen > 0.25 || jumpPressed || attackPressed) {
        this.handleSitOrStand();
      } else {
        this.playerHero.group.position.set(this.playerX, this.playerY, this.playerZ);
        this.playerHero.group.rotation.y = this.playerHeading;
        this.playerHero.setMotionState('sit', dt);
        return;
      }
    }

    const isSprinting = sprint && moveLen > 0.08;
    if (isSprinting || jumpPressed) {
      this.crouching = false;
    }

    const boostMult = this.speedBoostTimer > 0 ? 1.32 : 1.0;
    const maxSpeed = (isSprinting ? 11.5 : this.crouching ? 3.5 : 6.8) * boostMult;
    if (moveLen > 0.08) {
      moveWorldX /= moveLen;
      moveWorldZ /= moveLen;
      const stepSpeed = maxSpeed * mag;
      this.playerX += moveWorldX * stepSpeed * dt;
      this.playerZ += moveWorldZ * stepSpeed * dt;

      const targetHeading = Math.atan2(moveWorldX, moveWorldZ);
      const diff = shortestAngleDiff(this.playerHeading, targetHeading);
      this.playerHeading += diff * (1 - Math.exp(-14 * dt));
    }

    // Building, prop & perimeter collision
    let resolved = this.resolveCircleCollisions(this.playerX, this.playerZ, 0.45);
    this.playerX = resolved.x;
    this.playerZ = resolved.z;

    if (this.activeInterior) {
      // Solid separation against indoor staff & customers
      for (const actor of this.activeInterior.actors) {
        if (actor.state === 'sitting') continue;
        const dx = this.playerX - actor.x;
        const dz = this.playerZ - actor.z;
        const distSq = dx * dx + dz * dz;
        const minDist = 0.72;
        if (distSq < minDist * minDist && distSq > 0.0001) {
          const dist = Math.sqrt(distSq);
          const overlap = minDist - dist;
          this.playerX += (dx / dist) * overlap;
          this.playerZ += (dz / dist) * overlap;
        }
      }
    } else {
      // Player-on-foot vs all Vehicles (outdoors only)
      for (const v of this.vehicles) {
        const hitV = this.resolvePointAgainstVehicle(this.playerX, this.playerZ, 0.45, v);
        if (hitV.hit) {
          this.playerX = hitV.x;
          this.playerZ = hitV.z;
          const speedAbs = Math.abs(v.speed);
          if (speedAbs > 4.5 && v.stunTimer <= 0) {
            v.stunTimer = 0.75;
            this.playerX += hitV.nx * 0.9;
            this.playerZ += hitV.nz * 0.9;
            this.playerVy = Math.max(this.playerVy, 3.4);
            this.damagePlayer(Math.min(24, Math.round(speedAbs * 0.9)));
          }
        }
      }
    }

    // Player-on-foot vs Pedestrians (skip outdoor peds when indoors unless following!)
    for (const ped of this.peds) {
      if (ped.knockTimer > 0) continue;
      if (this.activeInterior && ped.behaviorMode !== 'follow') continue;
      const dx = this.playerX - ped.x;
      const dz = this.playerZ - ped.z;
      const distSq = dx * dx + dz * dz;
      const minDist = 0.78;
      if (distSq < minDist * minDist && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const overlap = minDist - dist;
        const nx = dx / dist;
        const nz = dz / dist;
        this.playerX += nx * overlap * 0.6;
        this.playerZ += nz * overlap * 0.6;
        if (!ped.inConversation) {
          ped.x -= nx * overlap * 0.4;
          ped.z -= nz * overlap * 0.4;
        }
      }
    }

    // Re-clamp against walls/props after entity push-out
    resolved = this.resolveCircleCollisions(this.playerX, this.playerZ, 0.45);
    this.playerX = resolved.x;
    this.playerZ = resolved.z;

    // Ground & Jump gravity
    const groundY = this.getGroundHeight(this.playerX, this.playerZ);
    if (jumpPressed && this.playerY <= groundY + 0.06) {
      this.playerVy = 8.4;
      this.sound.playJump();
    }
    this.playerVy -= 22 * dt;
    this.playerY += this.playerVy * dt;
    if (this.playerY <= groundY) {
      this.playerY = groundY;
      this.playerVy = 0;
    }

    // Footstep sound cadence
    const airborne = this.playerY > groundY + 0.14;
    if (!airborne && moveLen > 0.12) {
      this.footstepTimer -= dt;
      if (this.footstepTimer <= 0) {
        this.sound.playFootstep(this.rainIntensity > 0.2);
        this.footstepTimer = sprint ? 0.3 : this.crouching ? 0.52 : 0.43;
      }
    } else {
      this.footstepTimer = 0.08;
    }

    // Punch / Combat Combo
    if (this.punchCooldown > 0) this.punchCooldown -= dt;
    if (attackPressed && this.punchCooldown <= 0) {
      this.punchTimer = 0.24;
      this.punchCooldown = 0.34;
      this.sound.playPunch();
      this.playerHero.triggerCombatCombo();

      // Check hits & nearby panic on pedestrians
      for (const ped of this.peds) {
        const dist = Math.hypot(ped.x - this.playerX, ped.z - this.playerZ);
        if (dist < 10) {
          ped.scaredTimer = 6.0;
        }
        if (dist < 1.9 && ped.knockTimer <= 0) {
          ped.knockTimer = 2.4;
          const nx = (ped.x - this.playerX) / (dist || 1);
          const nz = (ped.z - this.playerZ) / (dist || 1);
          ped.vx = nx * 8.5;
          ped.vz = nz * 8.5;
          this.cash += 35;
          this.raiseWanted(1, 'مشاجرة في الشارع!');
          this.sound.playImpact(0.7);
          this.saveProgress();
        }
      }
    }
    if (this.punchTimer > 0) this.punchTimer -= dt;

    // Update Hero Transform & Skeletal AnimationMixer state
    this.playerHero.group.position.set(this.playerX, this.playerY, this.playerZ);
    this.playerHero.group.rotation.y = this.playerHeading;

    let motionState: HeroAnimState = this.crouching ? 'crouch' : 'idle';
    if (airborne) {
      motionState = 'jump';
    } else if (moveLen > 0.08) {
      if (this.crouching) {
        motionState = 'crouchWalk';
      } else {
        motionState = sprint ? 'run' : 'walk';
      }
    }
    this.playerHero.setMotionState(motionState, dt);
  }

  private updatePlayerDriving(
    dt: number,
    v: VehicleActor,
    steerInput: number,
    gas: boolean,
    brake: boolean,
    nitroPressed: boolean,
    handbrake: boolean
  ): boolean {
    const topSpeed = VEHICLE_TOP_SPEED[v.kind];
    const isNitro = nitroPressed && this.nitro > 4 && (gas || v.speed > 5);

    if (isNitro) {
      this.nitro = Math.max(0, this.nitro - 28 * dt);
    } else {
      this.nitro = Math.min(100, this.nitro + 10 * dt);
    }

    const effectiveMax = isNitro ? topSpeed * 1.42 : topSpeed;
    const accel = (v.kind === 'sports' ? 28 : 22) * (isNitro ? 1.55 : 1);

    if (gas) {
      v.speed += accel * dt;
    } else if (brake) {
      if (v.speed > 1.5) {
        v.speed -= 34 * dt; // Strong braking
      } else {
        v.speed -= 16 * dt; // Reverse
      }
    } else {
      // Natural rolling resistance
      v.speed *= Math.exp(-1.9 * dt);
      if (Math.abs(v.speed) < 0.1) v.speed = 0;
    }

    if (handbrake) {
      v.speed *= Math.exp(-4.5 * dt);
    }

    v.speed = THREE.MathUtils.clamp(v.speed, -13, effectiveMax);

    // Steering response
    const targetSteer = -steerInput * 0.55;
    v.steerAngle += (targetSteer - v.steerAngle) * (1 - Math.exp(-14 * dt));

    if (Math.abs(v.speed) > 0.4) {
      const turnRate = (handbrake ? 2.8 : 2.15) * (v.speed >= 0 ? 1 : -1);
      const speedFactor = Math.min(1, Math.abs(v.speed) / 8);
      v.heading += v.steerAngle * turnRate * speedFactor * dt * 2.1;
    }

    // Move along vehicle forward (+Z in local vehicle frame -> sin(heading), cos(heading))
    const fwdX = Math.sin(v.heading);
    const fwdZ = Math.cos(v.heading);
    v.x += fwdX * v.speed * dt;
    v.z += fwdZ * v.speed * dt;

    // Full car-body collision (front & rear bumper circles vs buildings, trees, poles, hydrants, benches, fountains)
    const bodyRes = this.resolveVehicleWorldCollisions(v);
    if (bodyRes.hit) {
      const impact = Math.abs(v.speed);
      if (impact > 7) {
        this.sound.playImpact(Math.min(1, impact / 32));
      }
      v.speed = impact > 10 ? -v.speed * 0.24 : v.speed * 0.35;
    }

    // Ramp & gravity physics
    const groundY = this.getGroundHeight(v.x, v.z);
    const rampSlope = this.getRampSlopePitch(v.x, v.z, v.heading);

    if (v.y <= groundY + 0.08 && v.vy <= 0) {
      // Check if airborne previously -> Stunt landing!
      if (this.airTime > 0.55) {
        const bonus = Math.round(this.airTime * 220);
        this.cash += bonus;
        this.stuntsCompleted += 1;
        this.sound.playCash();
        this.showToast(`قفزة بهلوانية مذهلة! +$${bonus}`);
        this.saveProgress();
        for (const ped of this.peds) {
          if (ped.knockTimer > 0 || ped.scaredTimer > 0) continue;
          if (Math.hypot(ped.x - this.playerX, ped.z - this.playerZ) < 26) {
            ped.cheerTimer = 2.6;
            ped.mood = 'excited';
            ped.memoryNote = 'Saw player land an awesome car stunt jump!';
          }
        }
      }
      this.airTime = 0;
      v.y = groundY;
      // Launch upward if speeding up a ramp
      if (rampSlope > 0.05 && v.speed > 14) {
        v.vy = v.speed * 0.36;
      } else {
        v.vy = 0;
      }
    } else {
      this.airTime += dt;
      v.vy -= 21 * dt;
      v.y += v.vy * dt;
      if (v.y <= groundY) {
        v.y = groundY;
      }
    }

    // Sync player position to vehicle
    this.playerX = v.x;
    this.playerY = v.y;
    this.playerZ = v.z;
    this.playerHeading = v.heading;

    // Update Vehicle 3D transform & wheels
    v.rig.group.position.set(v.x, v.y, v.z);
    v.rig.group.rotation.y = v.heading;
    v.rig.group.rotation.x = v.y > groundY + 0.25 ? THREE.MathUtils.clamp(-v.vy * 0.035, -0.32, 0.32) : -rampSlope;

    v.wheelSpin += (v.speed / 0.38) * dt;
    v.rig.wheels.forEach((w) => {
      w.rotation.x = v.wheelSpin;
    });
    v.rig.frontWheelPivots.forEach((p) => {
      p.rotation.y = v.steerAngle * 0.7;
    });

    // Brake light glow & nitro flame visibility
    v.rig.taillights.forEach((tl) => {
      const mat = tl.material as THREE.MeshStandardMaterial;
      mat.emissiveIntensity = brake || handbrake ? 2.8 : 0.9;
    });
    v.rig.nitroFlames.forEach((fl) => {
      fl.visible = isNitro;
      if (isNitro) {
        fl.scale.set(1, 1, 0.8 + Math.random() * 0.6);
      }
    });

    // Police lightbar strobe if driving a police car
    if (v.isPolice && v.rig.sirenRed && v.rig.sirenBlue) {
      v.sirenPhase += dt * 12;
      const rMat = v.rig.sirenRed.material as THREE.MeshStandardMaterial;
      const bMat = v.rig.sirenBlue.material as THREE.MeshStandardMaterial;
      const flash = Math.sin(v.sirenPhase) > 0;
      rMat.emissiveIntensity = flash ? 2.8 : 0.3;
      bMat.emissiveIntensity = flash ? 0.3 : 2.8;
    }

    if (this.playerDriverNpc && this.activeVehicle) {
      this.playerDriverNpc.mixer.update(dt);
    }

    return isNitro;
  }

  private updateOtherVehicles(dt: number): void {
    for (const v of this.vehicles) {
      if (v === this.activeVehicle) continue;

      const distToPlayer = Math.hypot(v.x - this.playerX, v.z - this.playerZ);
      if (v.driverNpc && v.driverMount?.visible) {
        if (distToPlayer <= 18) {
          v.driverNpc.mixer.update(dt + v.driverAnimAccum);
          v.driverAnimAccum = 0;
        } else if (distToPlayer <= 36) {
          v.driverAnimAccum += dt;
          if (v.driverAnimAccum >= 0.06) {
            v.driverNpc.mixer.update(v.driverAnimAccum);
            v.driverAnimAccum = 0;
          }
        }
      }

      if (v.aiTurnCooldown > 0) {
        v.aiTurnCooldown = Math.max(0, v.aiTurnCooldown - dt);
      }

      let isBraking = false;

      if (v.stunTimer > 0) {
        v.stunTimer -= dt;
        v.speed *= Math.exp(-3 * dt);
        isBraking = true;
      } else if (v.isPolice && this.wantedLevel > 0) {
        // Police actively chases player!
        const dx = this.playerX - v.x;
        const dz = this.playerZ - v.z;
        const dist = Math.hypot(dx, dz);

        if (dist > 4.5) {
          const desiredHeading = Math.atan2(dx, dz);
          const diff = shortestAngleDiff(v.heading, desiredHeading);
          v.heading += THREE.MathUtils.clamp(diff, -2.2 * dt, 2.2 * dt);
          v.speed = THREE.MathUtils.lerp(v.speed, 22 + this.wantedLevel * 2.8, dt * 2);
        } else {
          v.speed *= 0.9;
          isBraking = true;
        }

        // Strobe police lights
        if (v.rig.sirenRed && v.rig.sirenBlue) {
          v.sirenPhase += dt * 14;
          const flash = Math.sin(v.sirenPhase) > 0;
          (v.rig.sirenRed.material as THREE.MeshStandardMaterial).emissiveIntensity = flash ? 3.2 : 0.2;
          (v.rig.sirenBlue.material as THREE.MeshStandardMaterial).emissiveIntensity = flash ? 0.2 : 3.2;
        }
      } else if (v.aiDriven) {
        // Urban Traffic AI: stay in proper lane, obey red/amber traffic lights, and brake smoothly for vehicles & pedestrians ahead
        const signals = getTrafficSignalState(this.clock.elapsedTime);
        const absSin = Math.abs(Math.sin(v.heading));
        const absCos = Math.abs(Math.cos(v.heading));
        const alongZ = absCos >= absSin;
        const dirSign: 1 | -1 = alongZ
          ? Math.cos(v.heading) >= 0
            ? 1
            : -1
          : Math.sin(v.heading) >= 0
            ? 1
            : -1;
        v.aiAxis = alongZ ? 'z' : 'x';
        v.aiDir = dirSign;

        const cardinalHeading = alongZ
          ? dirSign > 0
            ? 0
            : Math.PI
          : dirSign > 0
            ? Math.PI / 2
            : -Math.PI / 2;

        // Keep right-hand lane alignment (matching spawn convention: +3.2 for +dir, -3.2 for -dir)
        const lateralCoord = alongZ ? v.x : v.z;
        const nearestRoad = Math.round(lateralCoord / 40) * 40;
        const targetLane = nearestRoad + dirSign * 3.2;
        const laneErr = targetLane - lateralCoord;
        const steerAdjust = THREE.MathUtils.clamp(laneErr * 0.14, -0.25, 0.25) * (alongZ ? dirSign : -dirSign);
        const desiredHeading = cardinalHeading + steerAdjust;
        v.heading += shortestAngleDiff(v.heading, desiredHeading) * (1 - Math.exp(-6 * dt));

        let desiredSpeed = v.aiTargetSpeed;

        // 1) Perimeter turnaround at outer ring road (-120 / +120)
        if (Math.abs(v.x) > 121.5 || Math.abs(v.z) > 121.5) {
          v.x = THREE.MathUtils.clamp(v.x, -121, 121);
          v.z = THREE.MathUtils.clamp(v.z, -121, 121);
          const turnSign = Math.random() > 0.5 ? 1 : -1;
          v.heading = cardinalHeading + turnSign * (Math.PI / 2);
          v.aiTurnCooldown = 2.8;
          desiredSpeed = Math.min(desiredSpeed, 7.5);
        }

        // 2) Traffic Light Stop Line Enforcement (signalized avenues: -80, -40, 0, 40, 80)
        const travelCoord = alongZ ? v.z : v.x;
        const axisSignal = alongZ ? signals.ns : signals.ew;
        const nextInterCoord = Math.round((travelCoord + dirSign * 20) / 40) * 40;
        if (Math.abs(nextInterCoord) <= 80) {
          const distToCenter = (nextInterCoord - travelCoord) * dirSign;
          const distToStopLine = distToCenter - 10.6;
          if (axisSignal !== 'green' && distToStopLine > -0.9 && distToStopLine < 18.5) {
            isBraking = true;
            if (distToStopLine <= 0.7) {
              desiredSpeed = 0;
            } else {
              desiredSpeed = Math.min(desiredSpeed, distToStopLine * 0.92);
            }
          } else if (
            axisSignal === 'green' &&
            v.aiTurnCooldown <= 0 &&
            Math.abs(distToCenter) < 1.35 &&
            Math.abs(lateralCoord - targetLane) < 1.4 &&
            Math.random() < 0.28
          ) {
            // Turn cleanly only on a green intersection when lined up in intersection center
            const turn = Math.random() > 0.5 ? Math.PI / 2 : -Math.PI / 2;
            v.heading = cardinalHeading + turn;
            v.aiTurnCooldown = 3.2;
            desiredSpeed = Math.min(desiredSpeed, 8.5);
          }
        }

        // 3) Forward Radar Collision Avoidance (all other vehicles + stopped/parked/player cars)
        const fwdX = Math.sin(v.heading);
        const fwdZ = Math.cos(v.heading);
        for (const other of this.vehicles) {
          if (other === v) continue;
          const dx = other.x - v.x;
          const dz = other.z - v.z;
          const fwdProj = dx * fwdX + dz * fwdZ;
          if (fwdProj <= 0.3 || fwdProj > 17.5) continue;
          const latOffset = Math.abs(dx * fwdZ - dz * fwdX);
          if (latOffset > 2.55) continue;

          const safeGap = fwdProj - 4.85;
          isBraking = true;
          if (safeGap <= 1.15) {
            desiredSpeed = 0;
            break;
          }
          const sameWay = Math.sin(other.heading) * fwdX + Math.cos(other.heading) * fwdZ > 0.4;
          const leadSpeed = sameWay ? Math.max(0, other.speed) : 0;
          const followCap = Math.max(leadSpeed, safeGap * 1.15);
          desiredSpeed = Math.min(desiredSpeed, safeGap < 4.5 ? safeGap * 1.05 : followCap);
        }

        // 4) Pedestrian Crosswalk Yielding
        if (desiredSpeed > 0.5) {
          for (const ped of this.peds) {
            if (ped.knockTimer > 0 || ped.ridingState === 'seated') continue;
            const dx = ped.x - v.x;
            const dz = ped.z - v.z;
            const fwdProj = dx * fwdX + dz * fwdZ;
            if (fwdProj <= 0.2 || fwdProj > 8.5) continue;
            const latOffset = Math.abs(dx * fwdZ - dz * fwdX);
            if (latOffset < 1.85) {
              isBraking = true;
              desiredSpeed = Math.min(desiredSpeed, fwdProj < 3.6 ? 0 : (fwdProj - 2.6) * 1.1);
            }
          }
        }

        const accelRate = desiredSpeed < v.speed ? 4.8 : 2.1;
        v.speed = THREE.MathUtils.lerp(v.speed, desiredSpeed, 1 - Math.exp(-accelRate * dt));
        if (v.speed < 0.08 && desiredSpeed <= 0.05) {
          v.speed = 0;
          isBraking = true;
        }
      } else {
        // Parked vehicle friction
        v.speed *= Math.exp(-3 * dt);
      }

      if (v.aiDriven || (!v.isPolice && v !== this.activeVehicle)) {
        v.rig.taillights.forEach((tl) => {
          const mat = tl.material as THREE.MeshStandardMaterial;
          if (mat && typeof mat.emissiveIntensity === 'number') {
            mat.emissiveIntensity = isBraking || Math.abs(v.speed) < 0.4 ? 2.4 : 0.7;
          }
        });
      }

      if (Math.abs(v.speed) > 0.08) {
        v.x += Math.sin(v.heading) * v.speed * dt;
        v.z += Math.cos(v.heading) * v.speed * dt;
        const bodyRes = this.resolveVehicleWorldCollisions(v);
        if (bodyRes.hit) {
          v.heading += v.isPolice ? Math.PI * 0.35 : Math.PI * 0.5;
          v.speed *= 0.25;
        }

        v.wheelSpin += (v.speed / 0.38) * dt;
        v.rig.wheels.forEach((w) => (w.rotation.x = v.wheelSpin));
      }
    }

    // Full Pairwise Vehicle-to-Vehicle Collisions (Player Car vs Traffic/Police/Parked, AND Traffic vs Traffic/Parked)
    const vCount = this.vehicles.length;
    for (let i = 0; i < vCount; i++) {
      const a = this.vehicles[i];
      for (let j = i + 1; j < vCount; j++) {
        const b = this.vehicles[j];
        const dx = a.x - b.x;
        const dz = a.z - b.z;
        // Quick broadphase reject
        if (dx * dx + dz * dz > 22) continue;

        const col = this.resolveVehiclePairCollision(a, b);
        if (col.hit) {
          const relSpeed = Math.abs(a.speed) + Math.abs(b.speed);
          if (relSpeed > 6.5) {
            const distFromPlayer = Math.hypot(
              (a.x + b.x) * 0.5 - this.playerX,
              (a.z + b.z) * 0.5 - this.playerZ
            );
            if (distFromPlayer < 38) {
              this.sound.playImpact(Math.min(1, relSpeed / 34));
            }

            if (a.stunTimer <= 0 || b.stunTimer <= 0) {
              if (a !== this.activeVehicle) a.stunTimer = 0.85;
              if (b !== this.activeVehicle) b.stunTimer = 0.85;

              const avg = (a.speed - b.speed) * 0.35;
              a.speed = a.speed * 0.52 - avg * 0.25;
              b.speed = b.speed * 0.52 + avg * 0.25;

              if (a === this.activeVehicle && b.isPolice) {
                this.raiseWanted(1, 'صدمت دورية الشرطة!');
              } else if (b === this.activeVehicle && a.isPolice) {
                this.raiseWanted(1, 'صدمت دورية الشرطة!');
              }
            }
          } else {
            // Low-speed traffic bump: steer slightly to pass
            if (a !== this.activeVehicle && a.aiDriven) {
              a.speed *= 0.85;
            }
            if (b !== this.activeVehicle && b.aiDriven) {
              b.speed *= 0.85;
            }
          }
        }
      }
    }

    // Sync final transforms after pairwise collision resolution
    for (const v of this.vehicles) {
      if (v === this.activeVehicle) {
        this.playerX = v.x;
        this.playerZ = v.z;
      }
      v.rig.group.position.set(v.x, v.y, v.z);
      v.rig.group.rotation.y = v.heading;
    }
  }

  private isPointObstructed(
    x: number,
    z: number,
    radius: number,
    room: InteriorRoom | null,
    includeVehicles: boolean
  ): boolean {
    if (room) {
      const minX = room.cx - room.halfW + 0.35 + radius;
      const maxX = room.cx + room.halfW - 0.35 - radius;
      const minZ = room.cz - room.halfD + 0.35 + radius;
      const maxZ = room.cz + room.halfD - 0.35 - radius;
      if (x < minX || x > maxX || z < minZ || z > maxZ) return true;
      for (const c of room.colliders) {
        const cx = THREE.MathUtils.clamp(x, c.minX, c.maxX);
        const cz = THREE.MathUtils.clamp(z, c.minZ, c.maxZ);
        const dx = x - cx;
        const dz = z - cz;
        if (dx * dx + dz * dz < radius * radius) return true;
      }
      return false;
    }

    const bound = this.world.cityBounds - radius;
    if (Math.abs(x) > bound || Math.abs(z) > bound) return true;
    for (const b of this.world.buildings) {
      const bx = THREE.MathUtils.clamp(x, b.minX, b.maxX);
      const bz = THREE.MathUtils.clamp(z, b.minZ, b.maxZ);
      const dx = x - bx;
      const dz = z - bz;
      if (dx * dx + dz * dz < radius * radius) return true;
    }
    for (const p of this.world.props) {
      const r = radius + p.radius;
      const dx = x - p.x;
      const dz = z - p.z;
      if (dx * dx + dz * dz < r * r) return true;
    }
    if (includeVehicles) {
      for (const v of this.vehicles) {
        if (Math.abs(v.speed) > 2.5) continue;
        const vr = radius + Math.max(0.95, v.rig.width * 0.5);
        const fx = Math.sin(v.heading);
        const fz = Math.cos(v.heading);
        for (const off of [-1.05, 1.05]) {
          const dx = x - (v.x + fx * off);
          const dz = z - (v.z + fz * off);
          if (dx * dx + dz * dz < vr * vr) return true;
        }
      }
    }
    return false;
  }

  private isSegmentBlockedByBuildings(
    x1: number,
    z1: number,
    x2: number,
    z2: number
  ): boolean {
    const dist = Math.hypot(x2 - x1, z2 - z1);
    const steps = Math.min(18, Math.max(2, Math.ceil(dist / 2.6)));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const px = x1 + (x2 - x1) * t;
      const pz = z1 + (z2 - z1) * t;
      for (const b of this.world.buildings) {
        if (
          px >= b.minX - 0.5 &&
          px <= b.maxX + 0.5 &&
          pz >= b.minZ - 0.5 &&
          pz <= b.maxZ + 0.5
        ) {
          return true;
        }
      }
    }
    return false;
  }

  private steerAroundObstacles(
    x: number,
    z: number,
    targetX: number,
    targetZ: number,
    radius: number,
    avoidSide: 1 | -1,
    avoidTimer: number,
    room: InteriorRoom | null,
    includeVehicles: boolean
  ): { heading: number; avoidSide: 1 | -1; avoidTimer: number } {
    const desiredHeading = Math.atan2(targetX - x, targetZ - z);
    const dNear = room ? 0.5 : 0.72;
    const dFar = room ? 0.98 : 1.45;
    const checkClear = (ang: number, d: number) =>
      !this.isPointObstructed(
        x + Math.sin(ang) * d,
        z + Math.cos(ang) * d,
        radius,
        room,
        includeVehicles
      );

    const straightNear = checkClear(desiredHeading, dNear);
    const straightFar = checkClear(desiredHeading, dFar);
    if (straightNear && straightFar && avoidTimer <= 0) {
      return { heading: desiredHeading, avoidSide, avoidTimer: 0 };
    }

    const candidates = [
      0,
      avoidSide * 0.48,
      avoidSide * 0.92,
      avoidSide * 1.32,
      avoidSide * 1.72,
      -avoidSide * 0.48,
      -avoidSide * 0.92,
      -avoidSide * 1.32,
      -avoidSide * 1.72,
      avoidSide * 2.25,
      -avoidSide * 2.25,
      Math.PI,
    ];

    let bestAngle = desiredHeading;
    let bestScore = -9999;
    let bestOffset = 0;

    for (const off of candidates) {
      const ang = desiredHeading + off;
      const clearNear = checkClear(ang, dNear);
      const clearFar = checkClear(ang, dFar);
      let score = Math.cos(off) * 1.25;
      if (clearNear) score += 4.0;
      if (clearNear && clearFar) score += 4.5;
      if (off !== 0 && Math.sign(off) === avoidSide) score += 0.45;
      if (score > bestScore) {
        bestScore = score;
        bestAngle = ang;
        bestOffset = off;
      }
    }

    let nextSide = avoidSide;
    let nextTimer = avoidTimer;
    if (Math.abs(bestOffset) > 0.35) {
      nextSide = bestOffset >= 0 ? 1 : -1;
      nextTimer = room ? 0.65 : 0.85;
    } else if (!straightNear || !straightFar) {
      nextTimer = room ? 0.45 : 0.6;
    }
    return { heading: bestAngle, avoidSide: nextSide, avoidTimer: nextTimer };
  }

  private showPedBubble(
    ped: PedActor,
    text: string,
    kind: 'warm' | 'casual' | 'angry' | 'fight',
    duration = 3.2
  ): void {
    ped.socialBubbleTimer = duration;
    ped.socialBubbleSprite.visible = true;
    if (ped.socialBubbleText === `${kind}:${text}`) return;
    ped.socialBubbleText = `${kind}:${text}`;

    const canvas = ped.socialBubbleCanvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const bg =
      kind === 'fight'
        ? 'rgba(153, 27, 27, 0.94)'
        : kind === 'angry'
          ? 'rgba(180, 83, 9, 0.94)'
          : kind === 'warm'
            ? 'rgba(6, 95, 70, 0.92)'
            : 'rgba(15, 23, 42, 0.9)';
    const border =
      kind === 'fight'
        ? '#fca5a5'
        : kind === 'angry'
          ? '#fcd34d'
          : kind === 'warm'
            ? '#6ee7b7'
            : '#94a3b8';

    ctx.fillStyle = bg;
    ctx.strokeStyle = border;
    ctx.lineWidth = 3;
    const padX = 12;
    const padY = 8;
    const w = canvas.width - padX * 2;
    const h = canvas.height - padY * 2;
    const r = 18;
    ctx.beginPath();
    ctx.moveTo(padX + r, padY);
    ctx.lineTo(padX + w - r, padY);
    ctx.quadraticCurveTo(padX + w, padY, padX + w, padY + r);
    ctx.lineTo(padX + w, padY + h - r);
    ctx.quadraticCurveTo(padX + w, padY + h, padX + w - r, padY + h);
    ctx.lineTo(padX + r, padY + h);
    ctx.quadraticCurveTo(padX, padY + h, padX, padY + h - r);
    ctx.lineTo(padX, padY + r);
    ctx.quadraticCurveTo(padX, padY, padX + r, padY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 23px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text.slice(0, 28), canvas.width * 0.5, canvas.height * 0.5 + 1);
    ped.socialBubbleTex.needsUpdate = true;
  }

  private clearPedSocial(ped: PedActor): void {
    const partner = ped.socialPartner;
    ped.socialState = 'none';
    ped.socialPartner = null;
    ped.socialTimer = 0;
    ped.socialLineTimer = 0;
    ped.socialBubbleTimer = 0;
    ped.socialBubbleSprite.visible = false;
    if (partner && partner.socialPartner === ped) {
      partner.socialState = 'none';
      partner.socialPartner = null;
      partner.socialTimer = 0;
      partner.socialLineTimer = 0;
      partner.socialCooldown = Math.max(partner.socialCooldown, 14);
    }
  }

  private startPedSocialPair(a: PedActor, b: PedActor): void {
    const relation = getNpcRelation(a.persona.id, b.persona.id);
    a.socialPartner = b;
    b.socialPartner = a;
    a.socialCooldown = 28;
    b.socialCooldown = 28;

    if (relation === 'family') {
      a.socialState = 'chatting';
      b.socialState = 'chatting';
      a.socialTimer = 6.5;
      b.socialTimer = 6.5;
      a.socialLineTimer = 2.4;
      b.socialLineTimer = 2.4;
      const lines = getFamilyBanter(a.persona.id, b.persona.id) ?? [
        'Hey! Good to see you!',
        'Take care on your walk!',
      ];
      this.showPedBubble(a, lines[0], 'warm', 3.4);
      this.showPedBubble(b, lines[1], 'warm', 3.4);
      return;
    }

    if (relation === 'friend' || relation === 'coworker') {
      const minorDisagree = Math.random() < 0.14;
      if (minorDisagree) {
        a.socialState = 'arguing';
        b.socialState = 'arguing';
        a.socialTimer = 4.2;
        b.socialTimer = 4.2;
        this.showPedBubble(a, 'Seriously? Not again...', 'angry', 3.2);
        this.showPedBubble(b, 'Hey, chill out!', 'angry', 3.2);
      } else {
        a.socialState = 'chatting';
        b.socialState = 'chatting';
        a.socialTimer = 5.8;
        b.socialTimer = 5.8;
        const friendPairs: Array<[string, string]> =
          relation === 'coworker'
            ? [
                ['Busy shift out here?', 'Non-stop all morning!'],
                ['Watch that corner!', 'Yeah, crazy drivers today.'],
              ]
            : [
                ['Hey! Long time!', 'Good seeing you!'],
                ['Grab coffee later?', 'Definitely, call me!'],
              ];
        const pair = friendPairs[Math.floor(Math.random() * friendPairs.length)];
        this.showPedBubble(a, pair[0], 'warm', 3.2);
        this.showPedBubble(b, pair[1], 'warm', 3.2);
      }
      return;
    }

    // Strangers: can be friendly, politely pass, argue, or start a street fight
    const hotChance =
      a.persona.temperament === 'hotheaded' || b.persona.temperament === 'hotheaded'
        ? 0.42
        : 0.22;
    const isPoliceInvolved =
      a.persona.role.startsWith('police') || b.persona.role.startsWith('police');
    const roll = Math.random();

    if (!isPoliceInvolved && roll < hotChance) {
      const startsFightNow = roll < hotChance * 0.58;
      a.socialState = startsFightNow ? 'fighting' : 'arguing';
      b.socialState = startsFightNow ? 'fighting' : 'arguing';
      a.socialTimer = startsFightNow ? 5.6 : 4.2;
      b.socialTimer = a.socialTimer;
      a.socialLineTimer = 1.6;
      b.socialLineTimer = 1.6;
      if (startsFightNow) {
        this.showPedBubble(a, 'Watch where you walk!', 'fight', 3.0);
        this.showPedBubble(b, 'Back off right now!', 'fight', 3.0);
      } else {
        this.showPedBubble(a, 'Hey, watch it!', 'angry', 3.0);
        this.showPedBubble(b, 'Excuse me?!', 'angry', 3.0);
      }
      return;
    }

    a.socialState = 'chatting';
    b.socialState = 'chatting';
    a.socialTimer = 4.2;
    b.socialTimer = 4.2;
    const strangerPairs: Array<[string, string]> = [
      ['Hey! Nice weather today.', 'Sure is! Take care.'],
      ['Excuse me—busy street!', 'No worries, have a good one!'],
      ['Hi! How is it going?', 'Doing alright, thanks!'],
    ];
    const pair = strangerPairs[Math.floor(Math.random() * strangerPairs.length)];
    this.showPedBubble(a, pair[0], 'casual', 2.8);
    this.showPedBubble(b, pair[1], 'casual', 2.8);
  }

  private getRoutineWaypoint(
    x: number,
    z: number,
    targetX: number,
    targetZ: number
  ): { wx: number; wz: number } {
    const dist = Math.hypot(targetX - x, targetZ - z);
    if (dist < 14 || !this.isSegmentBlockedByBuildings(x, z, targetX, targetZ)) {
      return { wx: targetX, wz: targetZ };
    }
    const nearRoadX = Math.round(x / 40) * 40;
    const laneX = nearRoadX + (x >= nearRoadX ? 7.2 : -7.2);
    const targetRoadZ = Math.round(targetZ / 40) * 40;
    const laneZ = targetRoadZ + (targetZ >= targetRoadZ ? 7.2 : -7.2);

    if (Math.abs(x - laneX) > 3.2 && Math.abs(z - laneZ) > 3.5) {
      return { wx: laneX, wz: z };
    }
    if (Math.abs(z - laneZ) > 2.8) {
      return { wx: laneX, wz: laneZ };
    }
    if (Math.abs(x - targetX) > 4.5) {
      return { wx: targetX, wz: laneZ };
    }
    return { wx: targetX, wz: targetZ };
  }

  private updatePedestrians(dt: number): void {
    const pedCount = this.peds.length;
    const followerList = this.peds.filter((p) => p.behaviorMode === 'follow');
    const followerAngles = [-0.72, 0.72, Math.PI];
    const currentPhase = this.getEffectivePhase();
    const elapsedTime = this.clock.elapsedTime;

    // Pairwise social interaction triggers (family, friends, strangers chatting/arguing/fighting)
    if (!this.activeInterior) {
      for (let i = 0; i < pedCount; i++) {
        const a = this.peds[i];
        if (
          a.socialState !== 'none' ||
          a.socialCooldown > 0 ||
          a.inConversation ||
          a.knockTimer > 0 ||
          a.scaredTimer > 0 ||
          a.behaviorMode !== 'patrol' ||
          a.ridingState !== 'none'
        ) {
          continue;
        }
        for (let j = i + 1; j < pedCount; j++) {
          const b = this.peds[j];
          if (
            b.socialState !== 'none' ||
            b.socialCooldown > 0 ||
            b.inConversation ||
            b.knockTimer > 0 ||
            b.scaredTimer > 0 ||
            b.behaviorMode !== 'patrol' ||
            b.ridingState !== 'none'
          ) {
            continue;
          }
          const d = Math.hypot(a.x - b.x, a.z - b.z);
          if (d < 2.85) {
            this.startPedSocialPair(a, b);
            break;
          }
        }
      }
    }

    for (let i = 0; i < pedCount; i++) {
      const ped = this.peds[i];
      if (ped.socialCooldown > 0) {
        ped.socialCooldown = Math.max(0, ped.socialCooldown - dt);
      }
      if (ped.socialBubbleTimer > 0) {
        ped.socialBubbleTimer = Math.max(0, ped.socialBubbleTimer - dt);
        if (ped.socialBubbleTimer <= 0) {
          ped.socialBubbleSprite.visible = false;
        }
      }
      if (ped.scaredTimer > 0) {
        ped.scaredTimer = Math.max(0, ped.scaredTimer - dt);
        if (ped.scaredTimer <= 0 && ped.behaviorMode === 'flee') {
          ped.behaviorMode = 'patrol';
          ped.mood = 'nervous';
        }
      }
      if (ped.cheerTimer > 0) {
        ped.cheerTimer = Math.max(0, ped.cheerTimer - dt);
      }
      if (ped.glanceTimer > 0) {
        ped.glanceTimer = Math.max(0, ped.glanceTimer - dt);
      }

      // 1. Companion Seated Inside Player's Vehicle
      if (ped.ridingState === 'seated' && ped.ridingVehicle) {
        ped.socialBubbleSprite.visible = false;
        const rv = ped.ridingVehicle;
        if (rv !== this.activeVehicle || ped.behaviorMode !== 'follow') {
          this.dismountCompanionFromVehicle(ped, rv);
        } else {
          ped.x = rv.x;
          ped.y = rv.y;
          ped.z = rv.z;
          ped.heading = rv.heading;
          ped.rig.group.visible = rv.hasTransparentCabin;
          if (ped.externalNpc && rv.hasTransparentCabin) {
            setExternalNpcAnimState(ped.externalNpc, 'drive', dt);
          }
          continue;
        }
      }

      // 2. Companion Sprinting to Board Player's Vehicle
      if (ped.ridingState === 'boarding' && ped.ridingVehicle) {
        this.clearPedSocial(ped);
        const rv = ped.ridingVehicle;
        if (rv !== this.activeVehicle || ped.behaviorMode !== 'follow') {
          ped.ridingVehicle = null;
          ped.ridingState = 'none';
          ped.boardingTimer = 0;
        } else {
          ped.boardingTimer += dt;
          const door = this.getPassengerDoorWorldPos(rv, ped.seatIndex);
          const dxDoor = door.x - ped.x;
          const dzDoor = door.z - ped.z;
          const distDoor = Math.hypot(dxDoor, dzDoor);

          if (distDoor < 1.65 || ped.boardingTimer > 2.2 || Math.abs(rv.speed) > 8.5) {
            this.seatCompanionInVehicle(ped, rv);
            this.sound.playDoor();
            this.showToast(`ركب ${ped.persona.name} معك في السيارة!`);
            continue;
          }

          const sprintSpd = 8.4;
          const step = Math.min(distDoor, sprintSpd * dt);
          ped.x += (dxDoor / distDoor) * step;
          ped.z += (dzDoor / distDoor) * step;
          ped.y = this.getGroundHeight(ped.x, ped.z);
          const targetH = Math.atan2(dxDoor, dzDoor);
          ped.heading += shortestAngleDiff(ped.heading, targetH) * (1 - Math.exp(-12 * dt));
          ped.rig.group.visible = true;
          ped.rig.group.position.set(ped.x, ped.y, ped.z);
          ped.rig.group.rotation.y = ped.heading;
          if (ped.externalNpc) {
            setExternalNpcAnimState(ped.externalNpc, 'run', dt);
          }
          continue;
        }
      }

      if (ped.inConversation) {
        this.clearPedSocial(ped);
        if (ped.externalNpc) {
          setExternalNpcAnimState(ped.externalNpc, 'idle', dt);
        }
        ped.rig.group.position.set(ped.x, ped.y, ped.z);
        ped.rig.group.rotation.y = ped.heading;
        continue;
      }

      if (ped.knockTimer > 0) {
        this.clearPedSocial(ped);
        ped.knockTimer -= dt;
        ped.x += ped.vx * dt;
        ped.z += ped.vz * dt;
        ped.vx *= Math.exp(-5 * dt);
        ped.vz *= Math.exp(-5 * dt);
        const knockWall = this.resolveCircleCollisions(ped.x, ped.z, 0.36);
        ped.x = knockWall.x;
        ped.z = knockWall.z;
        ped.rig.group.rotation.x = -Math.PI * 0.45;
        ped.rig.group.position.set(ped.x, 0.35, ped.z);
        if (ped.externalNpc) {
          setExternalNpcAnimState(ped.externalNpc, 'idle', dt);
        }
        continue;
      }

      ped.rig.group.rotation.x = 0;

      // Sync daily routine schedule when time-of-day transitions
      if (ped.routinePhase !== currentPhase && ped.behaviorMode === 'patrol') {
        this.assignPedRoutine(ped, currentPhase, 0);
      }

      if (ped.avoidTimer > 0) {
        ped.avoidTimer = Math.max(0, ped.avoidTimer - dt);
      }

      const distToPlayer = Math.hypot(ped.x - this.playerX, ped.z - this.playerZ);
      ped.rig.group.visible = this.activeInterior
        ? ped.behaviorMode === 'follow'
        : distToPlayer < 105;

      const isWantedNearby =
        !this.activeInterior &&
        this.wantedLevel > 0 &&
        distToPlayer < 14 &&
        !ped.persona.role.startsWith('police');
      const isFleeing = ped.scaredTimer > 0 || ped.behaviorMode === 'flee' || isWantedNearby;
      if (isFleeing || ped.behaviorMode !== 'patrol') {
        this.clearPedSocial(ped);
      }

      const baseWalk = ped.externalNpc?.walkSpeed ?? 2.05;
      const rainBoost =
        this.rainIntensity > 0.35 && !ped.persona.role.startsWith('police') ? 1.25 : 1.0;

      let animState: NpcAnimState = 'walk';
      let bobY = 0;

      if (isFleeing) {
        // Run actively AWAY from the player while steering around buildings/props
        const awayX = ped.x + Math.sin(Math.atan2(ped.x - this.playerX, ped.z - this.playerZ)) * 12;
        const awayZ = ped.z + Math.cos(Math.atan2(ped.x - this.playerX, ped.z - this.playerZ)) * 12;
        const steered = this.steerAroundObstacles(
          ped.x,
          ped.z,
          awayX,
          awayZ,
          0.38,
          ped.avoidSide,
          ped.avoidTimer,
          null,
          true
        );
        ped.avoidSide = steered.avoidSide;
        ped.avoidTimer = steered.avoidTimer;
        ped.fleeAngle +=
          shortestAngleDiff(ped.fleeAngle, steered.heading) * (1 - Math.exp(-6 * dt));
        const fleeSpeed = Math.max(4.4, baseWalk * 2.25);
        ped.x += Math.sin(ped.fleeAngle) * fleeSpeed * dt;
        ped.z += Math.cos(ped.fleeAngle) * fleeSpeed * dt;
        ped.heading +=
          shortestAngleDiff(ped.heading, ped.fleeAngle) * (1 - Math.exp(-10 * dt));
        animState = 'run';
      } else if (ped.behaviorMode === 'follow') {
        if (this.activeVehicle && distToPlayer > 78) {
          ped.behaviorMode = 'patrol';
          this.showToast(`توقف ${ped.persona.name} لأنك ابتعدت بالسيارة`);
        } else if (this.activeVehicle && distToPlayer < 38) {
          ped.ridingVehicle = this.activeVehicle;
          ped.ridingState = 'boarding';
          ped.boardingTimer = 0;
          const activeSeats = this.peds.filter((p) => p.ridingVehicle === this.activeVehicle && p !== ped).length;
          ped.seatIndex = Math.min(2, activeSeats);
          animState = 'run';
        } else {
          const slotIdx = Math.max(0, followerList.indexOf(ped));
          const angleRel = followerAngles[slotIdx % followerAngles.length];
          const slotAngle = this.playerHeading + Math.PI + angleRel;
          const slotX = this.playerX + Math.sin(slotAngle) * 2.3;
          const slotZ = this.playerZ + Math.cos(slotAngle) * 2.3;
          const distSlot = Math.hypot(slotX - ped.x, slotZ - ped.z);

          if (distSlot > 1.05 && distToPlayer > 1.65) {
            const shouldSprint = distSlot > 5.2 || this.input.sprint;
            const followSpeed = shouldSprint
              ? Math.max(4.6, baseWalk * 2.25)
              : Math.max(2.6, baseWalk * 1.35);
            const steered = this.steerAroundObstacles(
              ped.x,
              ped.z,
              slotX,
              slotZ,
              0.38,
              ped.avoidSide,
              ped.avoidTimer,
              this.activeInterior,
              !this.activeInterior
            );
            ped.avoidSide = steered.avoidSide;
            ped.avoidTimer = steered.avoidTimer;
            const step = Math.min(distSlot, followSpeed * dt);
            ped.x += Math.sin(steered.heading) * step;
            ped.z += Math.cos(steered.heading) * step;
            ped.heading += shortestAngleDiff(ped.heading, steered.heading) * (1 - Math.exp(-11 * dt));
            animState = shouldSprint ? 'run' : 'walk';
          } else {
            const lookPlayer = Math.atan2(this.playerX - ped.x, this.playerZ - ped.z);
            ped.heading += shortestAngleDiff(ped.heading, lookPlayer) * (1 - Math.exp(-8 * dt));
            animState = 'idle';
          }
        }
      } else if (ped.socialState !== 'none' && ped.socialPartner) {
        const partner = ped.socialPartner;
        const dPair = Math.hypot(partner.x - ped.x, partner.z - ped.z);
        ped.socialTimer -= dt;
        const facePartner = Math.atan2(partner.x - ped.x, partner.z - ped.z);
        ped.heading += shortestAngleDiff(ped.heading, facePartner) * (1 - Math.exp(-12 * dt));

        // Police intervention breaks up nearby street fights!
        if (ped.socialState === 'fighting' && ped.index < partner.index) {
          const nearbyCop = this.peds.find(
            (c) =>
              c !== ped &&
              c !== partner &&
              c.persona.role.startsWith('police') &&
              c.knockTimer <= 0 &&
              Math.hypot(c.x - ped.x, c.z - ped.z) < 16
          );
          if (nearbyCop && Math.hypot(nearbyCop.x - ped.x, nearbyCop.z - ped.z) < 4.5) {
            this.showPedBubble(nearbyCop, 'Break it up! Stop!', 'angry', 3.0);
            this.showPedBubble(ped, 'Alright, leaving!', 'casual', 2.4);
            this.clearPedSocial(ped);
            ped.scaredTimer = 3.5;
            partner.scaredTimer = 3.5;
            animState = 'run';
          }
        }

        if (ped.socialState === 'fighting') {
          if (dPair > 1.25) {
            ped.x += Math.sin(facePartner) * 2.5 * dt;
            ped.z += Math.cos(facePartner) * 2.5 * dt;
          } else if (dPair < 0.85) {
            ped.x -= Math.sin(facePartner) * 1.6 * dt;
            ped.z -= Math.cos(facePartner) * 1.6 * dt;
          }
          ped.socialSwingPhase += dt * 9.5;
          animState = 'fight';
          ped.socialLineTimer -= dt;
          if (ped.socialLineTimer <= 0) {
            ped.socialLineTimer = 2.0;
            const punchLines = ['Back off!', 'Take that!', 'Stop pushing!', 'Had enough?!'];
            this.showPedBubble(
              ped,
              punchLines[(ped.index + Math.floor(elapsedTime)) % punchLines.length],
              'fight',
              2.0
            );
            if (distToPlayer < 16 && ped.index < partner.index) {
              this.sound.playPunch();
            }
          }
          if (ped.socialTimer <= 0) {
            const loser = ped.index < partner.index ? partner : ped;
            this.clearPedSocial(ped);
            loser.knockTimer = 1.6;
            const pushAng = Math.atan2(loser.x - ped.x, loser.z - ped.z);
            loser.vx = Math.sin(pushAng) * 4.5;
            loser.vz = Math.cos(pushAng) * 4.5;
            loser.scaredTimer = 4.5;
          }
        } else if (ped.socialState === 'arguing') {
          if (dPair > 1.6) {
            ped.x += Math.sin(facePartner) * 1.4 * dt;
            ped.z += Math.cos(facePartner) * 1.4 * dt;
          }
          bobY = Math.abs(Math.sin(elapsedTime * 7 + ped.index)) * 0.05;
          animState = 'idle';
          if (ped.socialTimer <= 0) {
            if (
              ped.index < partner.index &&
              (ped.persona.temperament === 'hotheaded' || partner.persona.temperament === 'hotheaded') &&
              Math.random() < 0.45
            ) {
              ped.socialState = 'fighting';
              partner.socialState = 'fighting';
              ped.socialTimer = 5.0;
              partner.socialTimer = 5.0;
              this.showPedBubble(ped, 'That is it!', 'fight', 2.4);
              this.showPedBubble(partner, 'Bring it on!', 'fight', 2.4);
            } else {
              this.clearPedSocial(ped);
            }
          }
        } else {
          // Friendly chatting / family reunion
          if (dPair > 1.75) {
            ped.x += Math.sin(facePartner) * 1.25 * dt;
            ped.z += Math.cos(facePartner) * 1.25 * dt;
            animState = 'walk';
          } else {
            animState = 'idle';
          }
          if (ped.socialTimer <= 0) {
            this.clearPedSocial(ped);
          }
        }
      } else if (ped.cheerTimer > 0) {
        const lookPlayer = Math.atan2(this.playerX - ped.x, this.playerZ - ped.z);
        ped.heading += shortestAngleDiff(ped.heading, lookPlayer) * (1 - Math.exp(-10 * dt));
        bobY = Math.abs(Math.sin(ped.cheerTimer * 9.5)) * 0.16;
        animState = 'idle';
      } else if (ped.glanceTimer > 0) {
        const lookPlayer = Math.atan2(this.playerX - ped.x, this.playerZ - ped.z);
        ped.heading += shortestAngleDiff(ped.heading, lookPlayer) * (1 - Math.exp(-9 * dt));
        animState = 'idle';
      } else if (ped.pauseTimer > 0) {
        ped.pauseTimer -= dt;
        animState = 'idle';
      } else if (ped.routineStage === 'dwell') {
        ped.routineDwellTimer -= dt;
        animState = 'idle';

        if (ped.routineVenueId === 'nightclub-mirage' && currentPhase !== 'day') {
          bobY = Math.abs(Math.sin(elapsedTime * 5.2 + i * 0.8)) * 0.05;
        }

        if (ped.routineVenueId === 'home') {
          const homeLook = Math.atan2(ped.persona.home.x - ped.x, ped.persona.home.z - ped.z - 2.0);
          ped.heading += shortestAngleDiff(ped.heading, homeLook) * (1 - Math.exp(-3 * dt));
        } else {
          const venue = this.world.venues.find((v) => v.id === ped.routineVenueId);
          if (venue) {
            const faceAngle = Math.atan2(venue.x - ped.x, venue.z - ped.z);
            ped.heading += shortestAngleDiff(ped.heading, faceAngle) * (1 - Math.exp(-3 * dt));
          }
        }

        if (ped.routineDwellTimer <= 0) {
          this.assignPedRoutine(ped, currentPhase, ped.routineStepIndex + 1);
        }
      } else {
        // Purposeful sidewalk commute with real multi-angle obstacle avoidance
        const distDest = Math.hypot(ped.routineTargetX - ped.x, ped.routineTargetZ - ped.z);
        if (distDest <= 1.95) {
          ped.routineStage = 'dwell';
          animState = 'idle';
        } else {
          const { wx, wz } = this.getRoutineWaypoint(
            ped.x,
            ped.z,
            ped.routineTargetX,
            ped.routineTargetZ
          );
          const steered = this.steerAroundObstacles(
            ped.x,
            ped.z,
            wx,
            wz,
            0.4,
            ped.avoidSide,
            ped.avoidTimer,
            null,
            true
          );
          ped.avoidSide = steered.avoidSide;
          ped.avoidTimer = steered.avoidTimer;
          const moveSpeed = baseWalk * rainBoost;
          ped.x += Math.sin(steered.heading) * moveSpeed * dt;
          ped.z += Math.cos(steered.heading) * moveSpeed * dt;
          ped.heading += shortestAngleDiff(ped.heading, steered.heading) * (1 - Math.exp(-9 * dt));
          animState =
            this.rainIntensity > 0.72 && !ped.persona.role.startsWith('police')
              ? 'run'
              : 'walk';

          ped.stuckTimer += dt;
          if (ped.stuckTimer >= 1.5) {
            const moved = Math.hypot(ped.x - ped.lastCheckX, ped.z - ped.lastCheckZ);
            ped.lastCheckX = ped.x;
            ped.lastCheckZ = ped.z;
            ped.stuckTimer = 0;
            if (moved < 0.45) {
              ped.avoidSide = (ped.avoidSide * -1) as 1 | -1;
              ped.avoidTimer = 1.25;
            }
          }
        }
      }

      ped.y = this.getGroundHeight(ped.x, ped.z);

      // Pedestrian vs Buildings, Trees, Poles, Hydrants, Benches & Fountains
      const pedWall = this.resolveCircleCollisions(ped.x, ped.z, 0.36);
      ped.x = pedWall.x;
      ped.z = pedWall.z;
      if (pedWall.hit) {
        if (isFleeing) {
          ped.fleeAngle += ped.avoidSide * Math.PI * 0.45;
        } else {
          if (ped.avoidTimer <= 0) {
            ped.avoidTimer = 0.85;
          }
          const slideAngle = ped.heading + ped.avoidSide * (Math.PI * 0.45);
          ped.x += Math.sin(slideAngle) * 1.45 * dt;
          ped.z += Math.cos(slideAngle) * 1.45 * dt;
        }
      }

      // Pedestrian vs ALL Vehicles (Player Car, AI Traffic, Police & Parked Cars)
      for (const v of this.vehicles) {
        const dx = ped.x - v.x;
        const dz = ped.z - v.z;
        if (dx * dx + dz * dz > 12) continue;

        const vSpeed = Math.abs(v.speed);
        const hitV = this.resolvePointAgainstVehicle(ped.x, ped.z, 0.36, v);
        if (hitV.hit) {
          ped.x = hitV.x;
          ped.z = hitV.z;
          if (vSpeed > 5.2) {
            this.clearPedSocial(ped);
            ped.knockTimer = 2.8;
            ped.scaredTimer = 8.0;
            ped.behaviorMode = 'flee';
            ped.mood = 'scared';
            const fwdSign = v.speed >= 0 ? 1 : -1;
            ped.vx = Math.sin(v.heading) * 9.5 * fwdSign + hitV.nx * 3.0;
            ped.vz = Math.cos(v.heading) * 9.5 * fwdSign + hitV.nz * 3.0;
            if (distToPlayer < 40) {
              this.sound.playImpact(0.55);
            }
            if (v === this.activeVehicle) {
              this.raiseWanted(1, 'مخالفة مرورية! انتبه للمشاة');
            }
            break;
          } else {
            ped.avoidTimer = Math.max(ped.avoidTimer, 0.65);
          }
        }
      }

      if (ped.externalNpc) {
        if (distToPlayer <= 22) {
          setExternalNpcAnimState(ped.externalNpc, animState, dt + ped.animAccum);
          ped.animAccum = 0;
        } else if (distToPlayer <= 48) {
          ped.animAccum += dt;
          if (ped.animAccum >= 0.06) {
            setExternalNpcAnimState(ped.externalNpc, animState, ped.animAccum);
            ped.animAccum = 0;
          }
        }
      } else if (distToPlayer < 65) {
        if (animState === 'fight') {
          const punch = Math.sin(ped.socialSwingPhase);
          ped.rig.leftArm.rotation.x = -1.15 - Math.max(0, punch) * 0.65;
          ped.rig.rightArm.rotation.x = -1.15 - Math.max(0, -punch) * 0.65;
          ped.rig.leftLeg.rotation.x = -0.25;
          ped.rig.rightLeg.rotation.x = 0.25;
        } else if (animState === 'idle') {
          ped.rig.leftLeg.rotation.x *= 0.85;
          ped.rig.rightLeg.rotation.x *= 0.85;
          ped.rig.leftArm.rotation.x *= 0.85;
          ped.rig.rightArm.rotation.x *= 0.85;
        } else {
          ped.walkPhase += dt * (animState === 'run' ? 12 : 7);
          const swing = Math.sin(ped.walkPhase) * (animState === 'run' ? 0.72 : 0.48);
          ped.rig.leftLeg.rotation.x = swing;
          ped.rig.rightLeg.rotation.x = -swing;
          ped.rig.leftArm.rotation.x = -swing * 0.7;
          ped.rig.rightArm.rotation.x = swing * 0.7;
        }
      }

      ped.rig.group.position.set(ped.x, ped.y + bobY, ped.z);
      ped.rig.group.rotation.y = ped.heading;
    }

    // Pedestrian-to-Pedestrian separation (skip anyone mounted inside a car)
    for (let i = 0; i < pedCount; i++) {
      const a = this.peds[i];
      if (a.knockTimer > 0 || a.ridingState === 'seated') continue;
      for (let j = i + 1; j < pedCount; j++) {
        const b = this.peds[j];
        if (b.knockTimer > 0 || b.ridingState === 'seated') continue;
        const dx = a.x - b.x;
        const dz = a.z - b.z;
        const distSq = dx * dx + dz * dz;
        const minDist = a.socialState === 'fighting' && a.socialPartner === b ? 0.92 : 0.72;
        if (distSq < minDist * minDist && distSq > 0.0001) {
          const dist = Math.sqrt(distSq);
          const push = (minDist - dist) * 0.5;
          const nx = dx / dist;
          const nz = dz / dist;
          if (!a.inConversation) {
            a.x += nx * push;
            a.z += nz * push;
          }
          if (!b.inConversation) {
            b.x -= nx * push;
            b.z -= nz * push;
          }
        }
      }
      a.rig.group.position.x = a.x;
      a.rig.group.position.z = a.z;
      a.rig.group.rotation.y = a.heading;
    }
  }

  private resolveInteriorCircleCollisions(
    room: InteriorRoom,
    x: number,
    z: number,
    radius: number
  ): { x: number; z: number; hit: boolean } {
    let rx = x;
    let rz = z;
    let hit = false;

    const minX = room.cx - room.halfW + 0.35 + radius;
    const maxX = room.cx + room.halfW - 0.35 - radius;
    const minZ = room.cz - room.halfD + 0.35 + radius;
    const maxZ = room.cz + room.halfD - 0.35 - radius;

    if (rx < minX) {
      rx = minX;
      hit = true;
    } else if (rx > maxX) {
      rx = maxX;
      hit = true;
    }
    if (rz < minZ) {
      rz = minZ;
      hit = true;
    } else if (rz > maxZ) {
      rz = maxZ;
      hit = true;
    }

    for (const c of room.colliders) {
      const closestX = THREE.MathUtils.clamp(rx, c.minX, c.maxX);
      const closestZ = THREE.MathUtils.clamp(rz, c.minZ, c.maxZ);
      const dx = rx - closestX;
      const dz = rz - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        hit = true;
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const overlap = radius - dist;
          rx += (dx / dist) * overlap;
          rz += (dz / dist) * overlap;
        } else {
          const dLeft = Math.abs(rx - c.minX);
          const dRight = Math.abs(c.maxX - rx);
          const dTop = Math.abs(rz - c.minZ);
          const dBot = Math.abs(c.maxZ - rz);
          const minD = Math.min(dLeft, dRight, dTop, dBot);
          if (minD === dLeft) rx = c.minX - radius;
          else if (minD === dRight) rx = c.maxX + radius;
          else if (minD === dTop) rz = c.minZ - radius;
          else rz = c.maxZ + radius;
        }
      }
    }

    return { x: rx, z: rz, hit };
  }

  private updateInteriorActors(room: InteriorRoom, dt: number): void {
    const animateActor = (actor: InteriorActor, state: NpcAnimState) => {
      // Adjust procedural rig hip/prop pivots cleanly without lifting root actor.y off the floor
      if (state === 'sit') {
        actor.procedural.torso.position.y = 0.48;
        actor.procedural.leftLeg.position.y = 0.48;
        actor.procedural.rightLeg.position.y = 0.48;
        actor.heldProp.position.set(0.22, 0.62, 0.25);
      } else {
        actor.procedural.torso.position.y = 0.88;
        actor.procedural.leftLeg.position.y = 0.88;
        actor.procedural.rightLeg.position.y = 0.88;
        actor.heldProp.position.set(0.24, 0.96, 0.25);
      }

      if (actor.external) {
        setExternalNpcAnimState(actor.external, state, dt);
      } else {
        if (state === 'sit') {
          actor.procedural.leftLeg.rotation.x = -Math.PI * 0.45;
          actor.procedural.rightLeg.rotation.x = -Math.PI * 0.45;
          actor.procedural.leftArm.rotation.x = -0.35;
          actor.procedural.rightArm.rotation.x = -0.35;
        } else if (state === 'idle') {
          actor.procedural.leftLeg.rotation.x *= 0.85;
          actor.procedural.rightLeg.rotation.x *= 0.85;
          actor.procedural.leftArm.rotation.x *= 0.85;
          actor.procedural.rightArm.rotation.x *= 0.85;
        } else {
          actor.animTime += dt * (state === 'run' ? 11 : 6.8);
          const sw = Math.sin(actor.animTime) * 0.5;
          actor.procedural.leftLeg.rotation.x = sw;
          actor.procedural.rightLeg.rotation.x = -sw;
          actor.procedural.leftArm.rotation.x = -sw * 0.65;
          actor.procedural.rightArm.rotation.x = sw * 0.65;
        }
      }
    };

    for (const actor of room.actors) {
      if (actor === this.activeChatInteriorActor) {
        animateActor(actor, actor.state === 'sitting' ? 'sit' : 'idle');
        continue;
      }

      if (actor.avoidTimer > 0) {
        actor.avoidTimer = Math.max(0, actor.avoidTimer - dt);
      }

      if (actor.scaredTimer > 0) {
        actor.scaredTimer = Math.max(0, actor.scaredTimer - dt);
        if (actor.scaredTimer <= 0) actor.scared = false;
      }

      if (actor.kind === 'staff') {
        const distP = Math.hypot(this.playerX - actor.x, this.playerZ - actor.z);
        if (distP < 5.5) {
          const faceP = Math.atan2(this.playerX - actor.x, this.playerZ - actor.z);
          actor.heading += shortestAngleDiff(actor.heading, faceP) * (1 - Math.exp(-5 * dt));
        } else {
          actor.heading += shortestAngleDiff(actor.heading, 0) * (1 - Math.exp(-3 * dt));
        }
        actor.mesh.position.set(actor.x - room.cx, room.floorY, actor.z - room.cz);
        actor.mesh.rotation.y = actor.heading;
        actor.shadow.position.set(actor.x - room.cx, room.floorY + 0.015, actor.z - room.cz);
        animateActor(actor, 'idle');
        continue;
      }

      // Autonomous Customer Life Loop with real multi-feeler steering around tables, walls & furniture
      let anim: NpcAnimState = 'idle';

      const walkSteeredToward = (tx: number, tz: number, checkRadius = 0.36) => {
        const steered = this.steerAroundObstacles(
          actor.x,
          actor.z,
          tx,
          tz,
          checkRadius,
          actor.avoidSide,
          actor.avoidTimer,
          room,
          false
        );
        actor.avoidSide = steered.avoidSide;
        actor.avoidTimer = steered.avoidTimer;
        const distGoal = Math.hypot(tx - actor.x, tz - actor.z);
        const step = Math.min(distGoal, actor.walkSpeed * dt);
        actor.x += Math.sin(steered.heading) * step;
        actor.z += Math.cos(steered.heading) * step;
        const res = this.resolveInteriorCircleCollisions(room, actor.x, actor.z, 0.32);
        actor.x = res.x;
        actor.z = res.z;
        actor.heading += shortestAngleDiff(actor.heading, steered.heading) * (1 - Math.exp(-9 * dt));

        actor.stuckTimer += dt;
        if (actor.stuckTimer >= 1.25) {
          const moved = Math.hypot(actor.x - actor.lastCheckX, actor.z - actor.lastCheckZ);
          actor.lastCheckX = actor.x;
          actor.lastCheckZ = actor.z;
          actor.stuckTimer = 0;
          if (moved < 0.32) {
            actor.avoidSide = (actor.avoidSide * -1) as 1 | -1;
            actor.avoidTimer = 1.05;
          }
        }
      };

      if (actor.state === 'to_counter') {
        const dist = Math.hypot(actor.targetX - actor.x, actor.targetZ - actor.z);
        if (dist < 0.48) {
          actor.state = 'buying';
          actor.stateTimer = 2.4 + Math.random() * 1.4;
          actor.heading = Math.PI;
          anim = 'idle';
        } else {
          walkSteeredToward(actor.targetX, actor.targetZ, 0.36);
          anim = 'walk';
        }
      } else if (actor.state === 'buying') {
        actor.heading += shortestAngleDiff(actor.heading, Math.PI) * (1 - Math.exp(-6 * dt));
        actor.stateTimer -= dt;
        anim = 'idle';
        if (actor.stateTimer <= 0) {
          actor.heldProp.visible = true;
          const freeSeats = room.seats.filter((s) => !room.seatOccupiedBy.has(s.id));
          if (freeSeats.length > 0) {
            const chosen = freeSeats[Math.floor(Math.random() * freeSeats.length)];
            room.seatOccupiedBy.set(chosen.id, actor.id);
            actor.assignedSeatId = chosen.id;
            actor.targetX = chosen.x;
            actor.targetZ = chosen.z;
            actor.state = 'to_seat';
          } else {
            actor.targetX = room.exitX + (Math.random() - 0.5) * 2.2;
            actor.targetZ = room.exitZ - 0.8;
            actor.state = 'to_exit';
            actor.stateTimer = 2.0;
          }
        }
      } else if (actor.state === 'to_seat') {
        const seat = room.seats.find((s) => s.id === actor.assignedSeatId);
        if (!seat) {
          actor.state = 'to_exit';
        } else {
          const dist = Math.hypot(seat.x - actor.x, seat.z - actor.z);
          if (dist < 0.48) {
            actor.x = seat.x;
            actor.z = seat.z;
            actor.y = room.floorY;
            actor.heading = seat.heading;
            actor.state = 'sitting';
            actor.stateTimer = 11 + Math.random() * 8;
            anim = 'sit';
          } else {
            // Approach from the open walkway behind/beside the chair first when far from the chair
            let navX = seat.x;
            let navZ = seat.z;
            if (dist > 0.95) {
              const appX = seat.x - Math.sin(seat.heading) * 0.56;
              const appZ = seat.z - Math.cos(seat.heading) * 0.56;
              if (!this.isPointObstructed(appX, appZ, 0.28, room, false)) {
                navX = appX;
                navZ = appZ;
              }
            }
            walkSteeredToward(navX, navZ, 0.34);
            anim = 'walk';
          }
        }
      } else if (actor.state === 'sitting') {
        const seat = room.seats.find((s) => s.id === actor.assignedSeatId);
        if (seat) {
          actor.x = seat.x;
          actor.z = seat.z;
          actor.y = room.floorY;
          actor.heading = seat.heading;
        }
        anim = 'sit';
        actor.stateTimer -= dt;
        if (actor.stateTimer <= 0) {
          if (actor.assignedSeatId) {
            room.seatOccupiedBy.delete(actor.assignedSeatId);
            actor.assignedSeatId = null;
          }
          if (seat) {
            if (seat.id.includes('-seat-')) {
              actor.x = seat.x + Math.cos(seat.heading) * 0.62;
              actor.z = seat.z - Math.sin(seat.heading) * 0.62;
            } else {
              actor.x = seat.x + Math.sin(seat.heading) * 0.56;
              actor.z = seat.z + Math.cos(seat.heading) * 0.56;
            }
          }
          actor.y = room.floorY;
          actor.targetX = room.exitX + (Math.random() - 0.5) * 2.5;
          actor.targetZ = room.exitZ - 0.8;
          actor.state = 'to_exit';
          actor.stateTimer = 2.0;
        }
      } else if (actor.state === 'to_exit') {
        const dist = Math.hypot(actor.targetX - actor.x, actor.targetZ - actor.z);
        if (dist < 0.62) {
          anim = 'idle';
          actor.stateTimer -= dt;
          if (actor.stateTimer <= 0) {
            actor.heldProp.visible = false;
            const qp = room.queuePoints[Math.floor(Math.random() * room.queuePoints.length)];
            actor.targetX = qp.x;
            actor.targetZ = qp.z;
            actor.state = 'to_counter';
          }
        } else {
          walkSteeredToward(actor.targetX, actor.targetZ, 0.36);
          anim = 'walk';
        }
      }

      actor.mesh.position.set(actor.x - room.cx, actor.y, actor.z - room.cz);
      actor.mesh.rotation.y = actor.heading;
      actor.shadow.position.set(actor.x - room.cx, room.floorY + 0.015, actor.z - room.cz);
      actor.shadow.visible = actor.state !== 'sitting';
      animateActor(actor, anim);
    }

    // Soft actor-to-actor indoor separation so customers never block each other
    for (let i = 0; i < room.actors.length; i++) {
      const a = room.actors[i];
      if (a.state === 'sitting' || a.kind === 'staff') continue;
      for (let j = i + 1; j < room.actors.length; j++) {
        const b = room.actors[j];
        if (b.state === 'sitting' || b.kind === 'staff') continue;
        const dx = a.x - b.x;
        const dz = a.z - b.z;
        const distSq = dx * dx + dz * dz;
        const minDist = 0.64;
        if (distSq < minDist * minDist && distSq > 0.0001) {
          const dist = Math.sqrt(distSq);
          const push = (minDist - dist) * 0.5;
          a.x += (dx / dist) * push;
          a.z += (dz / dist) * push;
          b.x -= (dx / dist) * push;
          b.z -= (dz / dist) * push;
        }
      }
      a.mesh.position.x = a.x - room.cx;
      a.mesh.position.z = a.z - room.cz;
    }
  }

  private updateCollectibles(dt: number): void {
    const t = this.clock.elapsedTime;
    for (const item of this.collectibles) {
      if (item.cooldown > 0) {
        item.cooldown -= dt;
        if (item.cooldown <= 0) {
          item.mesh.visible = true;
        }
        continue;
      }

      item.mesh.children[1].rotation.y += dt * 2.2;
      if (item.mesh.children[2]) {
        item.mesh.children[2].rotation.y += dt * 2.2;
      }
      const bob = Math.sin(t * 3 + item.x) * 0.16;
      item.mesh.children.forEach((c, idx) => {
        if (idx > 0) c.position.y = 0.9 + bob;
      });

      const pickupRadius = this.activeVehicle ? 2.6 : 1.5;
      const dist = Math.hypot(item.x - this.playerX, item.z - this.playerZ);
      if (dist < pickupRadius) {
        item.mesh.visible = false;
        item.cooldown = 25;
        this.sound.playCash();
        if (item.type === 'cash') {
          this.cash += item.value;
          this.showToast(`+$${item.value} أموال مجمعة`);
          this.saveProgress();
        } else {
          this.health = Math.min(this.maxHealth, this.health + item.value);
          this.showToast(`+${item.value} صحة`);
        }
      }
    }
  }

  private updateMission(dt: number): void {
    if (!this.mission) {
      this.missionCooldown -= dt;
      if (this.missionCooldown <= 0) {
        this.spawnNextMission();
      }
      return;
    }

    this.mission.timeLeft -= dt;
    const dist = Math.hypot(this.mission.targetX - this.playerX, this.mission.targetZ - this.playerZ);
    if (dist < 4.5) {
      const reward = this.mission.reward;
      this.cash += reward;
      this.missionsCompleted += 1;
      this.sound.playMissionComplete();
      this.showToast(`تمت المهمة بنجاح! +$${reward}`);
      this.mission = null;
      this.world.missionBeacon.visible = false;
      this.missionCooldown = 4.0;
      this.saveProgress();
      return;
    }

    if (this.mission.timeLeft <= 0) {
      this.showToast('انتهى وقت المهمة! تم تعيين هدف جديد');
      this.mission = null;
      this.world.missionBeacon.visible = false;
      this.missionCooldown = 2.5;
    }
  }

  private raiseWanted(levels: number, reason: string): void {
    const prev = this.wantedLevel;
    this.wantedLevel = Math.min(5, this.wantedLevel + levels);
    this.wantedCooldown = 18;
    if (this.wantedLevel > prev) {
      this.showToast(`${reason} (${this.wantedLevel} ★)`);
    }
  }

  private damagePlayer(amount: number): void {
    this.health = Math.max(0, this.health - amount);
    this.sound.playImpact(0.85);
    if (this.health <= 0 && !this.wasted) {
      this.wasted = true;
      this.wastedTimer = 2.8;
      this.wantedLevel = 0;
      this.showToast('تم نقلك إلى المستشفى');
    }
  }

  private respawnPlayer(): void {
    this.wasted = false;
    this.activeBench = null;
    this.activeShopMenu = null;
    if (this.activeInterior) {
      this.activeInterior.group.visible = false;
      this.activeInterior = null;
      this.scene.fog = this.savedFog;
    }
    this.health = this.maxHealth;
    if (this.activeVehicle) {
      const v = this.activeVehicle;
      for (const ped of this.peds) {
        if (ped.ridingVehicle === v) {
          this.dismountCompanionFromVehicle(ped, v);
        }
      }
      if (this.playerDriverMount.parent === v.rig.group) {
        v.rig.group.remove(this.playerDriverMount);
      }
      this.activeVehicle = null;
      this.playerHero.group.visible = true;
    }
    this.playerX = -18.5;
    this.playerZ = 29.5;
    this.playerY = this.getGroundHeight(this.playerX, this.playerZ);
    this.playerVy = 0;
    this.cash = Math.max(0, this.cash - 100);
    this.saveProgress();
  }

  private resolvePointAgainstVehicle(
    px: number,
    pz: number,
    pRadius: number,
    v: VehicleActor
  ): { x: number; z: number; hit: boolean; nx: number; nz: number } {
    let rx = px;
    let rz = pz;
    let hit = false;
    let lastNx = 0;
    let lastNz = 0;

    const fx = Math.sin(v.heading);
    const fz = Math.cos(v.heading);
    const bodyR = Math.max(0.88, v.rig.width * 0.48);
    const minDist = pRadius + bodyR;
    const minDistSq = minDist * minDist;
    const offsets = [-1.05, 1.05];

    for (const off of offsets) {
      const cx = v.x + fx * off;
      const cz = v.z + fz * off;
      const dx = rx - cx;
      const dz = rz - cz;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDistSq) {
        hit = true;
        const dist = Math.sqrt(distSq);
        const nx = dist > 0.0001 ? dx / dist : 1;
        const nz = dist > 0.0001 ? dz / dist : 0;
        const overlap = minDist - dist;
        rx += nx * overlap;
        rz += nz * overlap;
        lastNx = nx;
        lastNz = nz;
      }
    }

    return { x: rx, z: rz, hit, nx: lastNx, nz: lastNz };
  }

  private resolveVehicleWorldCollisions(v: VehicleActor): { hit: boolean } {
    let anyHit = false;
    const fx = Math.sin(v.heading);
    const fz = Math.cos(v.heading);
    const bodyR = Math.max(0.92, v.rig.width * 0.48);
    const offsets = [1.05, -1.05];

    for (const off of offsets) {
      const cx = v.x + fx * off;
      const cz = v.z + fz * off;
      const res = this.resolveCircleCollisions(cx, cz, bodyR);
      if (res.hit) {
        anyHit = true;
        v.x += res.x - cx;
        v.z += res.z - cz;
      }
    }

    return { hit: anyHit };
  }

  private resolveVehiclePairCollision(a: VehicleActor, b: VehicleActor): { hit: boolean } {
    const afx = Math.sin(a.heading);
    const afz = Math.cos(a.heading);
    const bfx = Math.sin(b.heading);
    const bfz = Math.cos(b.heading);
    const ar = Math.max(0.92, a.rig.width * 0.48);
    const br = Math.max(0.92, b.rig.width * 0.48);
    const minDist = ar + br;
    const minDistSq = minDist * minDist;

    let hit = false;
    const offsets = [1.05, -1.05];

    for (const oa of offsets) {
      for (const ob of offsets) {
        const ax = a.x + afx * oa;
        const az = a.z + afz * oa;
        const bx = b.x + bfx * ob;
        const bz = b.z + bfz * ob;
        const dx = ax - bx;
        const dz = az - bz;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDistSq && distSq > 0.0001) {
          hit = true;
          const dist = Math.sqrt(distSq);
          const overlap = (minDist - dist) * 0.5;
          const nx = dx / dist;
          const nz = dz / dist;
          a.x += nx * overlap;
          a.z += nz * overlap;
          b.x -= nx * overlap;
          b.z -= nz * overlap;
        }
      }
    }

    return { hit };
  }

  private resolveCircleCollisions(
    x: number,
    z: number,
    radius: number
  ): { x: number; z: number; hit: boolean } {
    if (
      this.activeInterior &&
      Math.abs(x - this.activeInterior.cx) < this.activeInterior.halfW + 4 &&
      Math.abs(z - this.activeInterior.cz) < this.activeInterior.halfD + 4
    ) {
      return this.resolveInteriorCircleCollisions(this.activeInterior, x, z, radius);
    }

    let rx = x;
    let rz = z;
    let hit = false;

    const bound = this.world.cityBounds - radius;
    if (rx < -bound) {
      rx = -bound;
      hit = true;
    } else if (rx > bound) {
      rx = bound;
      hit = true;
    }
    if (rz < -bound) {
      rz = -bound;
      hit = true;
    } else if (rz > bound) {
      rz = bound;
      hit = true;
    }

    // 1. Buildings & Bus Stop Shelters (AABBs)
    for (const b of this.world.buildings) {
      const closestX = THREE.MathUtils.clamp(rx, b.minX, b.maxX);
      const closestZ = THREE.MathUtils.clamp(rz, b.minZ, b.maxZ);
      const dx = rx - closestX;
      const dz = rz - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        hit = true;
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const overlap = radius - dist;
          rx += (dx / dist) * overlap;
          rz += (dz / dist) * overlap;
        } else {
          // Push out along shortest axis
          const dLeft = Math.abs(rx - b.minX);
          const dRight = Math.abs(b.maxX - rx);
          const dTop = Math.abs(rz - b.minZ);
          const dBot = Math.abs(b.maxZ - rz);
          const minD = Math.min(dLeft, dRight, dTop, dBot);
          if (minD === dLeft) rx = b.minX - radius;
          else if (minD === dRight) rx = b.maxX + radius;
          else if (minD === dTop) rz = b.minZ - radius;
          else rz = b.maxZ + radius;
        }
      }
    }

    // 2. City Props (Trees, Streetlights, Traffic Lights, Hydrants, Benches, Fountains)
    for (const p of this.world.props) {
      if (p.benchId && this.activeBench?.id === p.benchId) {
        continue;
      }
      const dx = rx - p.x;
      const dz = rz - p.z;
      const minDist = radius + p.radius;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist) {
        hit = true;
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const overlap = minDist - dist;
          rx += (dx / dist) * overlap;
          rz += (dz / dist) * overlap;
        } else {
          rx += minDist;
        }
      }
    }

    return { x: rx, z: rz, hit };
  }

  private getGroundHeight(x: number, z: number): number {
    if (
      this.activeInterior &&
      Math.abs(x - this.activeInterior.cx) < this.activeInterior.halfW + 3 &&
      Math.abs(z - this.activeInterior.cz) < this.activeInterior.halfD + 3
    ) {
      return this.activeInterior.floorY;
    }
    // Check stunt ramps
    for (const r of this.world.ramps) {
      const dx = x - r.x;
      const dz = z - r.z;
      const cos = Math.cos(-r.rotationY);
      const sin = Math.sin(-r.rotationY);
      const localX = dx * cos - dz * sin;
      const localZ = dx * sin + dz * cos;
      if (
        Math.abs(localX) <= r.width * 0.5 &&
        Math.abs(localZ) <= r.length * 0.5
      ) {
        const t = (localZ + r.length * 0.5) / r.length;
        return Math.max(0, t * r.height);
      }
    }

    // Check green plaza raised lawn & cobblestone terrace
    if (
      (Math.abs(x - 20) < 12.2 && Math.abs(z - 20) < 12.2) ||
      (Math.abs(x + 20) < 12.2 && Math.abs(z + 20) < 12.2)
    ) {
      return 0.205;
    }

    // Check dedicated city venue forecourt decks (Hospital, Police HQ, Restaurants, Cafes, Nightclub)
    for (const v of this.world.venues) {
      if (v.kind === 'plaza') continue;
      if (Math.abs(x - v.x) < 12.8 && Math.abs(z - v.z) < 12.8) {
        return 0.175;
      }
    }

    // Check sidewalk elevation inside city blocks
    const inRoadX = this.world.roadCoords.some((rc) => Math.abs(x - rc) < 6.0);
    const inRoadZ = this.world.roadCoords.some((rc) => Math.abs(z - rc) < 6.0);
    if (!inRoadX && !inRoadZ && Math.abs(x) < 134 && Math.abs(z) < 134) {
      return 0.144;
    }

    return 0;
  }

  private getRampSlopePitch(x: number, z: number, heading: number): number {
    for (const r of this.world.ramps) {
      const dx = x - r.x;
      const dz = z - r.z;
      const cos = Math.cos(-r.rotationY);
      const sin = Math.sin(-r.rotationY);
      const localX = dx * cos - dz * sin;
      const localZ = dx * sin + dz * cos;
      if (
        Math.abs(localX) <= r.width * 0.5 &&
        Math.abs(localZ) <= r.length * 0.5
      ) {
        const alignment = Math.cos(heading - r.rotationY);
        return Math.atan2(r.height, r.length) * alignment;
      }
    }
    return 0;
  }

  private updateCamera(dt: number, isNitro: boolean): void {
    // Gentle auto-follow behind driving vehicle
    if (this.activeVehicle && Math.abs(this.activeVehicle.speed) > 2.5) {
      const desiredYaw = this.activeVehicle.heading + Math.PI;
      const diff = shortestAngleDiff(this.cameraYaw, desiredYaw);
      this.cameraYaw += diff * (1 - Math.exp(-2.6 * dt));
    }

    const modeDist: Record<CameraMode, number> = this.activeInterior
      ? {
          chase: 3.55,
          far: 4.5,
          cinematic: 4.0,
        }
      : {
          chase: this.activeVehicle ? 8.8 : 5.8,
          far: this.activeVehicle ? 13.5 : 8.5,
          cinematic: this.activeVehicle ? 11.2 : 7.0,
        };
    const dist = modeDist[this.cameraMode];
    const targetY =
      this.playerY +
      (this.activeVehicle ? 1.55 : this.activeBench ? 1.15 : this.crouching ? 1.08 : 1.45);
    const rawPitch = this.activeInterior
      ? THREE.MathUtils.clamp(this.cameraPitch, 0.1, 0.55)
      : this.cameraPitch;
    const pitch = this.cameraMode === 'cinematic' ? Math.max(0.2, rawPitch * 0.85) : rawPitch;

    const camOffsetX = Math.sin(this.cameraYaw) * Math.cos(pitch) * dist;
    const camOffsetY = Math.sin(pitch) * dist + (this.activeInterior ? 0.55 : 0.9);
    const camOffsetZ = Math.cos(this.cameraYaw) * Math.cos(pitch) * dist;

    _camDesired.set(
      this.playerX + camOffsetX,
      Math.max(1.15, targetY + camOffsetY),
      this.playerZ + camOffsetZ
    );

    if (this.activeInterior) {
      const rm = this.activeInterior;
      _camDesired.x = THREE.MathUtils.clamp(
        _camDesired.x,
        rm.cx - rm.halfW + 0.48,
        rm.cx + rm.halfW - 0.48
      );
      _camDesired.z = THREE.MathUtils.clamp(
        _camDesired.z,
        rm.cz - rm.halfD + 0.48,
        rm.cz + rm.halfD - 0.48
      );
      _camDesired.y = THREE.MathUtils.clamp(_camDesired.y, 1.1, rm.height - 0.42);
    }

    const damping = 1 - Math.exp(-10 * dt);
    this.camera.position.lerp(_camDesired, damping);

    _forwardVec.set(Math.sin(this.playerHeading), 0, Math.cos(this.playerHeading));
    _camLookTarget.set(
      this.playerX + _forwardVec.x * (this.activeVehicle ? 1.8 : 0.4),
      targetY,
      this.playerZ + _forwardVec.z * (this.activeVehicle ? 1.8 : 0.4)
    );
    this.camera.lookAt(_camLookTarget);

    // Dynamic speed FOV widening
    const speedRatio = this.activeVehicle ? Math.abs(this.activeVehicle.speed) / 40 : 0;
    const targetFov = 62 + speedRatio * 12 + (isNitro ? 8 : 0);
    this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 6, dt);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  private getEffectivePhase(): 'day' | 'sunset' | 'night' {
    const sunHeight = Math.sin(this.dayPhase * Math.PI * 2);
    if (sunHeight > 0.24) return 'day';
    if (sunHeight > -0.18) return 'sunset';
    return 'night';
  }

  private getEffectiveWeather(): 'clear' | 'fog' | 'rain' | 'storm' {
    if (this.weatherPreset !== 'auto') return this.weatherPreset;
    const cycle = this.weatherTimer % 140;
    if (cycle < 52) return 'clear';
    if (cycle < 80) return 'fog';
    if (cycle < 116) return 'rain';
    return 'storm';
  }

  private updateAtmosphereAndWeather(dt: number, advanceGameplayTimers: boolean): void {
    // 1. Day/Sunset/Night time progression
    if (this.timePreset === 'auto') {
      if (advanceGameplayTimers) {
        this.dayPhase = (this.dayPhase + dt / 120) % 1;
      }
    } else {
      const targetPhase =
        this.timePreset === 'day' ? 0.25 : this.timePreset === 'sunset' ? 0.51 : 0.78;
      let diff = targetPhase - this.dayPhase;
      if (diff > 0.5) diff -= 1;
      if (diff < -0.5) diff += 1;
      this.dayPhase = (this.dayPhase + diff * (1 - Math.exp(-3.5 * dt)) + 1) % 1;
    }

    if (this.weatherPreset === 'auto' && advanceGameplayTimers) {
      this.weatherTimer += dt;
    }

    const effWeather = this.getEffectiveWeather();
    const targetRain = effWeather === 'storm' ? 1.0 : effWeather === 'rain' ? 0.65 : 0.0;
    const targetFog =
      effWeather === 'fog'
        ? 0.0175
        : effWeather === 'storm'
        ? 0.012
        : effWeather === 'rain'
        ? 0.0082
        : 0.003;

    this.rainIntensity = THREE.MathUtils.damp(this.rainIntensity, targetRain, 1.8, dt);
    this.fogDensity = THREE.MathUtils.damp(this.fogDensity, targetFog, 1.6, dt);

    // Lightning in thunderstorm
    if (effWeather === 'storm' && advanceGameplayTimers) {
      this.lightningCooldown -= dt;
      if (this.lightningCooldown <= 0) {
        this.lightningCooldown = 6.5 + Math.random() * 7.5;
        this.lightningFlash = 1.0;
        this.sound.playThunder();
      }
    }
    if (this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 4.2);
    }

    // 2. Sun, Moon, Stars & Lighting interpolation
    const angle = this.dayPhase * Math.PI * 2;
    const sunSin = Math.sin(angle); // +1 noon, 0 sunset/sunrise, -1 midnight
    const sunCos = Math.cos(angle);
    const orbitR = 390;

    this.sunDisc.position.set(
      this.playerX + sunCos * orbitR,
      sunSin * orbitR,
      this.playerZ + 120
    );
    this.sunDisc.visible = sunSin > -0.08;

    this.moonDisc.position.set(
      this.playerX - sunCos * orbitR,
      -sunSin * orbitR,
      this.playerZ - 120
    );
    this.moonDisc.visible = -sunSin > -0.08;

    const sunShadowAlt = Math.max(12, Math.abs(sunSin) * 72 + 16);
    this.sunLight.position.set(
      this.playerX + sunCos * 55,
      sunShadowAlt,
      this.playerZ + 35
    );
    this.sunLight.target.position.set(this.playerX, 0, this.playerZ);

    const dayMix = THREE.MathUtils.smoothstep(sunSin, -0.15, 0.35);
    const sunsetBell = Math.exp(-Math.pow(sunSin / 0.24, 2));
    const nightMix = THREE.MathUtils.smoothstep(-sunSin, -0.1, 0.35);
    const stormDim = 1 - this.rainIntensity * 0.42;

    this.starField.position.set(this.playerX, 0, this.playerZ);
    this.starMat.opacity = Math.max(0, nightMix * (1 - this.rainIntensity * 0.85) * 0.9);
    this.starField.visible = this.starMat.opacity > 0.02;

    // Sky / Fog colors
    const daySkyR = 0.53, daySkyG = 0.8, daySkyB = 0.97;
    const sunsetSkyR = 0.88, sunsetSkyG = 0.46, sunsetSkyB = 0.36;
    const nightSkyR = 0.05, nightSkyG = 0.08, nightSkyB = 0.16;

    let skyR = THREE.MathUtils.lerp(nightSkyR, daySkyR, dayMix);
    let skyG = THREE.MathUtils.lerp(nightSkyG, daySkyG, dayMix);
    let skyB = THREE.MathUtils.lerp(nightSkyB, daySkyB, dayMix);

    skyR = THREE.MathUtils.lerp(skyR, sunsetSkyR, sunsetBell * 0.72);
    skyG = THREE.MathUtils.lerp(skyG, sunsetSkyG, sunsetBell * 0.65);
    skyB = THREE.MathUtils.lerp(skyB, sunsetSkyB, sunsetBell * 0.55);

    // Overcast rain/fog desaturation + lightning flash boost
    const greyBias = this.rainIntensity * 0.45 + (effWeather === 'fog' ? 0.28 : 0);
    const overcastLum = THREE.MathUtils.lerp(0.18, 0.58, dayMix);
    skyR = THREE.MathUtils.lerp(skyR, overcastLum, greyBias) + this.lightningFlash * 0.45;
    skyG = THREE.MathUtils.lerp(skyG, overcastLum * 1.03, greyBias) + this.lightningFlash * 0.48;
    skyB = THREE.MathUtils.lerp(skyB, overcastLum * 1.08, greyBias) + this.lightningFlash * 0.55;

    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.setRGB(skyR, skyG, skyB);
    }
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.setRGB(
        THREE.MathUtils.clamp(skyR * 1.06, 0, 1),
        THREE.MathUtils.clamp(skyG * 1.06, 0, 1),
        THREE.MathUtils.clamp(skyB * 1.06, 0, 1)
      );
      this.scene.fog.density = this.fogDensity;
    }

    // Multiplicative tint on sky dome texture
    this.world.skyDomeMat.color.setRGB(
      THREE.MathUtils.clamp(0.18 + dayMix * 0.85 + sunsetBell * 0.25 + this.lightningFlash * 0.6 - this.rainIntensity * 0.25, 0.12, 1.4),
      THREE.MathUtils.clamp(0.2 + dayMix * 0.82 - sunsetBell * 0.12 + this.lightningFlash * 0.65 - this.rainIntensity * 0.22, 0.12, 1.4),
      THREE.MathUtils.clamp(0.32 + dayMix * 0.7 - sunsetBell * 0.25 + this.lightningFlash * 0.75 - this.rainIntensity * 0.14, 0.15, 1.4)
    );

    // Key & Hemisphere light colors/intensities
    this.sunLight.color.setRGB(
      THREE.MathUtils.lerp(0.55, 1.0, dayMix) + sunsetBell * 0.15,
      THREE.MathUtils.lerp(0.65, 0.94, dayMix) - sunsetBell * 0.24,
      THREE.MathUtils.lerp(0.95, 0.84, dayMix) - sunsetBell * 0.42
    );
    this.sunLight.intensity =
      (0.38 + dayMix * 1.65) * stormDim + this.lightningFlash * 2.2;

    this.hemiLight.color.setRGB(
      THREE.MathUtils.lerp(0.16, 0.78, dayMix) + sunsetBell * 0.18,
      THREE.MathUtils.lerp(0.22, 0.92, dayMix) - sunsetBell * 0.08,
      THREE.MathUtils.lerp(0.38, 1.0, dayMix) - sunsetBell * 0.18
    );
    this.hemiLight.intensity = (0.38 + dayMix * 0.45) * stormDim + this.lightningFlash * 1.1;
    this.rimLight.intensity = 0.25 + dayMix * 0.25;
    this.renderer.toneMappingExposure = 0.86 + dayMix * 0.24 + this.lightningFlash * 0.25;

    // 3. Night Emissive City Lights, Plaza Globe Lamps & Vehicle Headlights
    const lampFactor = Math.max(nightMix, this.rainIntensity * 0.55);
    this.world.bulbMat.emissiveIntensity = 0.35 + lampFactor * 2.1;
    this.world.shopWindowMat.emissiveIntensity = 0.18 + lampFactor * 1.15;
    for (const gm of this.world.nightGlowMaterials) {
      gm.emissiveIntensity = 0.35 + lampFactor * 2.1;
    }
    const clubT = this.clock.elapsedTime * 2.2;
    this.world.nightclubGlowMaterials.forEach((ncm, idx) => {
      const pulse = 0.5 + 0.5 * Math.sin(clubT + idx * 1.4);
      ncm.emissiveIntensity = 0.3 + lampFactor * (0.9 + pulse * 1.5);
      if (lampFactor > 0.2 && idx === 0) {
        const hue = (this.clock.elapsedTime * 0.14) % 1;
        ncm.emissive.setHSL(0.75 + (hue * 0.2 - 0.1), 0.9, 0.58);
      }
    });
    for (const sm of this.world.signMaterials) {
      sm.emissiveIntensity = 0.2 + lampFactor * 1.0;
    }

    // Wet road & sidewalk sheen
    this.world.asphaltMat.roughness = THREE.MathUtils.lerp(0.84, 0.22, this.rainIntensity);
    this.world.sidewalkMat.roughness = THREE.MathUtils.lerp(0.86, 0.36, this.rainIntensity);

    // Position 3 streetlamp point lights at closest avenue corners near player
    const baseRoadX = Math.round(this.playerX / 40) * 40;
    const baseRoadZ = Math.round(this.playerZ / 40) * 40;
    const lampOffsets: Array<[number, number]> = [
      [7, 7],
      [-7, -7],
      [7, -7],
    ];
    for (let i = 0; i < this.streetLampLights.length; i++) {
      const [ox, oz] = lampOffsets[i];
      this.streetLampLights[i].position.set(baseRoadX + ox, 5.4, baseRoadZ + oz);
      this.streetLampLights[i].intensity = lampFactor * 2.6;
    }

    // Vehicle Headlights
    for (const v of this.vehicles) {
      for (const hl of v.rig.headlights) {
        const mat = hl.material as THREE.MeshStandardMaterial;
        if (mat && typeof mat.emissiveIntensity === 'number') {
          mat.emissiveIntensity = 0.35 + lampFactor * 2.4;
        }
      }
    }
    if (this.activeVehicle && lampFactor > 0.15) {
      const av = this.activeVehicle;
      const fx = Math.sin(av.heading);
      const fz = Math.cos(av.heading);
      this.vehicleHeadlight.position.set(av.x + fx * 1.8, av.y + 0.85, av.z + fz * 1.8);
      this.vehicleHeadlight.target.position.set(av.x + fx * 18, av.y + 0.1, av.z + fz * 18);
      this.vehicleHeadlight.intensity = lampFactor * 4.5;
    } else {
      this.vehicleHeadlight.intensity = 0;
    }

    // 4. Rain Streaks & Ground Splashes around Player (hidden indoors)
    const showRain = !this.activeInterior && this.rainIntensity > 0.03;
    this.rainLines.visible = showRain;
    this.splashPoints.visible = showRain;
    if (showRain) {
      this.rainMat.opacity = 0.12 + this.rainIntensity * 0.42;
      this.splashMat.opacity = 0.15 + this.rainIntensity * 0.4;
      const activeCount = Math.floor(this.rainDropsCount * Math.min(1, this.rainIntensity));
      const rainLen = 0.65 + this.rainIntensity * 0.55;
      const windX = -2.8 * this.rainIntensity;
      const fallSpeed = 22 + this.rainIntensity * 9;

      for (let i = 0; i < this.rainDropsCount; i++) {
        if (i >= activeCount) {
          this.rainPositions[i * 6 + 1] = -500;
          this.rainPositions[i * 6 + 4] = -500;
          continue;
        }
        let ox = this.rainOffsets[i * 3] + windX * dt;
        let oy = this.rainOffsets[i * 3 + 1] - fallSpeed * dt;
        let oz = this.rainOffsets[i * 3 + 2];
        if (oy < 0) {
          oy += 22;
          ox = (Math.random() - 0.5) * 38;
          oz = (Math.random() - 0.5) * 38;
        }
        this.rainOffsets[i * 3] = ox;
        this.rainOffsets[i * 3 + 1] = oy;
        this.rainOffsets[i * 3 + 2] = oz;

        const wx = this.playerX + ox;
        const wy = Math.max(0.05, this.playerY + oy - 1);
        const wz = this.playerZ + oz;

        this.rainPositions[i * 6] = wx;
        this.rainPositions[i * 6 + 1] = wy;
        this.rainPositions[i * 6 + 2] = wz;
        this.rainPositions[i * 6 + 3] = wx - windX * 0.04;
        this.rainPositions[i * 6 + 4] = wy + rainLen;
        this.rainPositions[i * 6 + 5] = wz;
      }
      (this.rainLines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

      // Ground splashes
      const sCount = this.splashLife.length;
      for (let i = 0; i < sCount; i++) {
        this.splashLife[i] -= dt * 3.4;
        if (this.splashLife[i] <= 0) {
          this.splashLife[i] = 0.6 + Math.random() * 0.4;
          const sx = this.playerX + (Math.random() - 0.5) * 30;
          const sz = this.playerZ + (Math.random() - 0.5) * 30;
          const sy = this.getGroundHeight(sx, sz) + 0.04;
          this.splashPositions[i * 3] = sx;
          this.splashPositions[i * 3 + 1] = sy;
          this.splashPositions[i * 3 + 2] = sz;
        } else {
          this.splashPositions[i * 3 + 1] += dt * 0.7;
        }
      }
      (this.splashPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    // 5. Plaza Fountain Water Spray Particles
    if (this.fountainPoints && this.fountainPositions && this.fountainVelocities && this.world.fountainCenters.length > 0) {
      const fCount = this.fountainPositions.length / 3;
      const centers = this.world.fountainCenters;
      for (let i = 0; i < fCount; i++) {
        const idx = i * 3;
        this.fountainVelocities[idx + 1] -= 9.5 * dt;
        this.fountainPositions[idx] += this.fountainVelocities[idx] * dt;
        this.fountainPositions[idx + 1] += this.fountainVelocities[idx + 1] * dt;
        this.fountainPositions[idx + 2] += this.fountainVelocities[idx + 2] * dt;

        if (this.fountainPositions[idx + 1] < 0.72) {
          const fc = centers[i % centers.length];
          const ang = Math.random() * Math.PI * 2;
          const spd = 0.5 + Math.random() * 0.95;
          this.fountainPositions[idx] = fc.x + Math.cos(ang) * 0.2;
          this.fountainPositions[idx + 1] = 1.65;
          this.fountainPositions[idx + 2] = fc.z + Math.sin(ang) * 0.2;
          this.fountainVelocities[idx] = Math.cos(ang) * spd;
          this.fountainVelocities[idx + 1] = 2.6 + Math.random() * 1.9;
          this.fountainVelocities[idx + 2] = Math.sin(ang) * spd;
        }
      }
      (this.fountainPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  private emitHud(): void {
    const nearby = this.activeVehicle || this.activeInterior ? null : this.findNearestVehicle(4.4);
    const nearbyPortal = this.activeVehicle || this.activeInterior ? null : this.findNearestDoorPortal(2.8);
    const canExitBuilding = this.isNearInteriorExit(2.4);
    const canUseCounter = this.isNearInteriorCounter(2.8);
    const nearbyBench = this.activeVehicle || this.activeBench ? null : this.findNearestBench(2.4);

    let nearbyNpcTarget: NpcChatTarget | null = null;
    if (!this.activeVehicle && !this.activeChatPed && !this.activeChatInteriorActor) {
      if (this.activeInterior) {
        const actor = this.findNearestInteriorTalkable(4.2);
        const folPed = this.findNearestTalkableNpc(4.2);
        const distA = actor ? Math.hypot(actor.x - this.playerX, actor.z - this.playerZ) : Infinity;
        const distP = folPed ? Math.hypot(folPed.x - this.playerX, folPed.z - this.playerZ) : Infinity;
        if (actor && distA <= distP) {
          nearbyNpcTarget = this.interiorActorToChatTarget(actor);
        } else if (folPed) {
          nearbyNpcTarget = this.toNpcChatTarget(folPed);
        }
      } else {
        nearbyNpcTarget = this.toNpcChatTarget(this.findNearestTalkableNpc(4.5));
      }
    }

    const activeChatTarget = this.activeChatInteriorActor
      ? this.interiorActorToChatTarget(this.activeChatInteriorActor)
      : this.toNpcChatTarget(this.activeChatPed);

    const counterLabelMap: Record<InteriorRoom['kind'], string> = {
      restaurant: 'قائمة الطعام والشراء',
      cafe: 'قائمة القهوة والشراء',
      hospital: 'الصيدلية والعلاج',
      police_hq: 'خدمات مركز الشرطة',
    };

    const minimapEntities: MinimapEntity[] = [];

    for (const v of this.vehicles) {
      if (v === this.activeVehicle) continue;
      minimapEntities.push({
        x: v.x,
        z: v.z,
        type: v.isPolice ? 'police' : 'car',
        heading: v.heading,
      });
    }
    for (const c of this.collectibles) {
      if (c.cooldown <= 0 && c.type === 'cash') {
        minimapEntities.push({ x: c.x, z: c.z, type: 'cash' });
      }
    }
    for (const r of this.world.ramps) {
      minimapEntities.push({ x: r.x, z: r.z, type: 'ramp' });
    }
    for (const ven of this.world.venues) {
      if (ven.kind !== 'plaza') {
        minimapEntities.push({ x: ven.x, z: ven.z, type: ven.kind });
      }
    }
    if (this.mission) {
      minimapEntities.push({
        x: this.mission.targetX,
        z: this.mission.targetZ,
        type: 'mission',
      });
    }

    const speedKmh = this.activeVehicle
      ? Math.round(Math.abs(this.activeVehicle.speed) * 3.8)
      : 0;

    const followersNames = this.peds
      .filter((p) => p.behaviorMode === 'follow')
      .map((p) => p.persona.name);

    const passengersNames = this.activeVehicle
      ? this.peds
          .filter((p) => p.ridingVehicle === this.activeVehicle && p.ridingState === 'seated')
          .map((p) => p.persona.name)
      : [];

    const minimapPlayerX =
      this.activeInterior && this.activePortalOutPos ? this.activePortalOutPos.x : this.playerX;
    const minimapPlayerZ =
      this.activeInterior && this.activePortalOutPos ? this.activePortalOutPos.z : this.playerZ;

    this.onHudUpdate({
      assetsReady: this.assetsReady,
      loadingProgress: this.loadingProgress,
      loadingLabel: this.loadingLabel,
      started: this.started,
      paused: this.paused,
      inVehicle: Boolean(this.activeVehicle),
      canEnterVehicle: Boolean(nearby),
      nearbyVehicleLabel: nearby ? VEHICLE_LABELS[nearby.kind] : '',
      currentVehicleLabel: this.activeVehicle ? VEHICLE_LABELS[this.activeVehicle.kind] : '',
      canEnterBuilding: Boolean(nearbyPortal),
      nearbyBuildingLabel: nearbyPortal ? nearbyPortal.nameAr : '',
      inInterior: Boolean(this.activeInterior),
      activeInteriorId: this.activeInterior ? this.activeInterior.venueId : null,
      activeInteriorLabel: this.activeInterior ? `${this.activeInterior.nameAr} · ${this.activeInterior.nameEn}` : '',
      canExitBuilding,
      canUseCounter,
      counterPromptLabel: this.activeInterior ? counterLabelMap[this.activeInterior.kind] : '',
      shopMenu: this.activeShopMenu,
      speedBoostActive: this.speedBoostTimer > 0,
      canSitBench: Boolean(nearbyBench),
      isSitting: Boolean(this.activeBench),
      nearbyNpc: nearbyNpcTarget,
      activeNpcChat: activeChatTarget,
      followersNames,
      passengersNames,
      health: Math.round(this.health),
      maxHealth: this.maxHealth,
      cash: this.cash,
      wantedLevel: this.wantedLevel,
      speedKmh,
      nitro: Math.round(this.nitro),
      stuntsCompleted: this.stuntsCompleted,
      missionsCompleted: this.missionsCompleted,
      districtName: this.activeInterior
        ? `${this.activeInterior.nameAr} · ${this.activeInterior.nameEn}`
        : this.world.getDistrictName(this.playerX, this.playerZ),
      toastMessage: this.toastMessage,
      playerX: minimapPlayerX,
      playerZ: minimapPlayerZ,
      playerHeading: this.playerHeading,
      cameraYaw: this.cameraYaw,
      minimapEntities,
      mission: this.mission ? { ...this.mission } : null,
      wasted: this.wasted,
      muted: this.sound.isMuted(),
      cameraMode: this.cameraMode,
      timePreset: this.timePreset,
      weatherPreset: this.weatherPreset,
      effectivePhase: this.getEffectivePhase(),
      effectiveWeather: this.getEffectiveWeather(),
      showRig: this.showRig,
      crouching: this.crouching,
      titleZoomFace: this.titleZoomFace,
      previewAnim:
        this.previewAnim === 'idle' ||
        this.previewAnim === 'walk' ||
        this.previewAnim === 'run' ||
        this.previewAnim === 'jump' ||
        this.previewAnim === 'crouch' ||
        this.previewAnim === 'combat'
          ? this.previewAnim
          : 'idle',
    });
  }

  public dispose(): void {
    this.disposed = true;
    if (this.loadingFailSafeTimer !== null) {
      window.clearTimeout(this.loadingFailSafeTimer);
      this.loadingFailSafeTimer = null;
    }
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.playerHero.dispose();
    this.playerDriverNpc?.dispose();
    this.peds.forEach((p) => {
      p.externalNpc?.dispose();
      p.socialBubbleTex.dispose();
      p.socialBubbleMat.dispose();
    });
    this.vehicles.forEach((v) => v.driverNpc?.dispose());
    this.vehicleDisposables.forEach((d) => d.dispose());
    clearExternalVehicleCache();
    this.interiors.dispose();
    this.world.dispose();
    this.sound.dispose();

    this.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => mat.dispose());
        } else {
          m.material?.dispose();
        }
      }
    });

    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
