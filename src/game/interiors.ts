import * as THREE from 'three';
import {
  BenchSpot,
  BuildingCollider,
  CityVenue,
  NpcBehaviorMode,
  NpcMood,
  VenueShopMenu,
} from './types';
import { createDoorThresholdTexture, createInteriorFloorTexture, createMenuBoardTexture } from './textures';
import { CharacterRig, createCharacterModel } from './models';
import { ExternalNpcInstance, NpcRole, spawnExternalNpcInstance } from './externalNpcLoader';
import { NpcTtsVoice } from './npcPersonas';

export interface InteriorDoorPortal {
  venueId: string;
  kind: 'hospital' | 'police_hq' | 'restaurant' | 'cafe';
  nameAr: string;
  nameEn: string;
  doorX: number;
  doorZ: number;
  exitOutX: number;
  exitOutZ: number;
  exitOutHeading: number;
  mesh: THREE.Group;
}

export interface InteriorActorPersona {
  id: string;
  name: string;
  role: NpcRole;
  roleLabel: string;
  personality: string;
  backstory: string;
  speakingStyle: string;
  voice: NpcTtsVoice;
  voiceStyle: string;
  greeting: string;
  quickPrompts: string[];
  activityAr: string;
  activityEn: string;
}

export interface InteriorActor {
  id: string;
  venueId: string;
  kind: 'staff' | 'customer';
  persona: InteriorActorPersona;
  mesh: THREE.Group;
  procedural: CharacterRig;
  external?: ExternalNpcInstance;
  shadow: THREE.Mesh;
  heldProp: THREE.Group;
  x: number;
  y: number;
  z: number;
  heading: number;
  walkSpeed: number;
  state: 'staff_idle' | 'to_counter' | 'buying' | 'to_seat' | 'sitting' | 'to_exit';
  stateTimer: number;
  targetX: number;
  targetZ: number;
  assignedSeatId: string | null;
  behaviorMode: NpcBehaviorMode;
  mood: NpcMood;
  trust: number;
  memoryNote: string;
  scared: boolean;
  scaredTimer: number;
  animTime: number;
}

export interface InteriorRoom {
  venueId: string;
  kind: 'hospital' | 'police_hq' | 'restaurant' | 'cafe';
  nameAr: string;
  nameEn: string;
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  height: number;
  floorY: number;
  spawnX: number;
  spawnZ: number;
  spawnHeading: number;
  exitX: number;
  exitZ: number;
  counterX: number;
  counterZ: number;
  queuePoints: Array<{ x: number; z: number; heading: number }>;
  group: THREE.Group;
  colliders: BuildingCollider[];
  seats: BenchSpot[];
  seatOccupiedBy: Map<string, string>;
  shopMenu: VenueShopMenu;
  actors: InteriorActor[];
}

export interface InteriorsWorld {
  portals: InteriorDoorPortal[];
  rooms: Map<string, InteriorRoom>;
  updatePortals: (elapsed: number) => void;
  dispose: () => void;
}

interface DoorSpec {
  venueId: string;
  kind: 'hospital' | 'police_hq' | 'restaurant' | 'cafe';
  doorX: number;
  doorZ: number;
  exitOutX: number;
  exitOutZ: number;
  exitOutHeading: number;
  accentHex: string;
  accentColor: number;
}

const VENUE_DOOR_SPECS: DoorSpec[] = [
  {
    venueId: 'hospital-main',
    kind: 'hospital',
    doorX: -20.5,
    doorZ: 23.2,
    exitOutX: -20.5,
    exitOutZ: 25.4,
    exitOutHeading: 0,
    accentHex: '#38bdf8',
    accentColor: 0x38bdf8,
  },
  {
    venueId: 'police-hq',
    kind: 'police_hq',
    doorX: 22.4,
    doorZ: -17.0,
    exitOutX: 22.4,
    exitOutZ: -14.8,
    exitOutHeading: 0,
    accentHex: '#60a5fa',
    accentColor: 0x3b82f6,
  },
  {
    venueId: 'restaurant-main',
    kind: 'restaurant',
    doorX: -22.5,
    doorZ: 63.4,
    exitOutX: -22.5,
    exitOutZ: 65.8,
    exitOutHeading: 0,
    accentHex: '#fb923c',
    accentColor: 0xf97316,
  },
  {
    venueId: 'restaurant-diner',
    kind: 'restaurant',
    doorX: 62.5,
    doorZ: -17.0,
    exitOutX: 62.5,
    exitOutZ: -14.6,
    exitOutHeading: 0,
    accentHex: '#f87171',
    accentColor: 0xef4444,
  },
  {
    venueId: 'cafe-main',
    kind: 'cafe',
    doorX: 22.2,
    doorZ: 62.8,
    exitOutX: 22.2,
    exitOutZ: 65.2,
    exitOutHeading: 0,
    accentHex: '#fbbf24',
    accentColor: 0xd97706,
  },
  {
    venueId: 'cafe-beach',
    kind: 'cafe',
    doorX: -62.5,
    doorZ: 22.6,
    exitOutX: -62.5,
    exitOutZ: 25.0,
    exitOutHeading: 0,
    accentHex: '#22d3ee',
    accentColor: 0x06b6d4,
  },
];

function createShopMenuForVenue(
  venueId: string,
  kind: 'hospital' | 'police_hq' | 'restaurant' | 'cafe',
  nameAr: string
): VenueShopMenu {
  if (kind === 'hospital') {
    return {
      venueId,
      venueKind: 'hospital',
      titleAr: `${nameAr} · قسم الطوارئ والصيدلية`,
      subtitleAr: 'علاج فوري، إسعافات أولية ومقويات صحية',
      staffName: 'Dr. Karim',
      staffRoleAr: 'طبيب الطوارئ المناوب',
      items: [
        {
          id: 'hosp-vitamins',
          nameAr: 'مشروب فيتامينات منشط',
          descAr: 'يستعيد 35 صحة + شحن النيترو +30%',
          price: 25,
          category: 'medical',
          healAmount: 35,
          nitroAmount: 30,
        },
        {
          id: 'hosp-checkup',
          nameAr: 'علاج طبي متكامل',
          descAr: 'شفاء كامل للصحة 100%',
          price: 45,
          category: 'medical',
          healAmount: 100,
        },
        {
          id: 'hosp-medkit',
          nameAr: 'حقيبة إسعافات فائقة',
          descAr: 'رفع الحد الأقصى للصحة +25 وشفاء كامل',
          price: 90,
          category: 'medical',
          healAmount: 150,
          maxHealthBoost: 25,
        },
      ],
    };
  }

  if (kind === 'police_hq') {
    return {
      venueId,
      venueKind: 'police_hq',
      titleAr: `${nameAr} · مكتب البلاغات والخدمات`,
      subtitleAr: 'تسوية المخالفات، سترات الحماية وتنسيق الأمن',
      staffName: 'Capt. Noura',
      staffRoleAr: 'ضابطة العمليات المناوبة',
      items: [
        {
          id: 'pol-fine',
          nameAr: 'سداد الغرامة ومسح المطاردة',
          descAr: 'يزيل جميع نجوم الشرطة فوراً لتتجول بأمان',
          price: 80,
          category: 'police',
          clearWanted: true,
        },
        {
          id: 'pol-vest',
          nameAr: 'سترة حماية تكتيكية',
          descAr: 'يزيد الحد الأقصى للصحة إلى 150 + شفاء فوري',
          price: 120,
          category: 'police',
          healAmount: 150,
          maxHealthBoost: 50,
        },
        {
          id: 'pol-coffee',
          nameAr: 'قهوة الدورية السريعة',
          descAr: 'صحة +20 وسرعة ركض عالية لمدة 30 ثانية',
          price: 20,
          category: 'drink',
          healAmount: 20,
          speedBoostSeconds: 30,
          nitroAmount: 40,
        },
      ],
    };
  }

  if (kind === 'restaurant') {
    return {
      venueId,
      venueKind: 'restaurant',
      titleAr: `${nameAr} · قائمة الطلبات والوجبات`,
      subtitleAr: 'اطلب وجبتك الطازجة أو اجلس على الطاولات',
      staffName: venueId === 'restaurant-main' ? 'Chef Maya' : 'Chef Adel',
      staffRoleAr: 'رئيس الطهاة والكاشير',
      items: [
        {
          id: 'rest-burger',
          nameAr: 'ساندويتش برجر مشوي',
          descAr: 'يستعيد +40 صحة فوراً',
          price: 18,
          category: 'food',
          healAmount: 40,
        },
        {
          id: 'rest-platter',
          nameAr: 'وجبة شواء بحرية كاملة',
          descAr: 'شفاء كامل +100 صحة وطاقة ركض 25 ثانية',
          price: 42,
          category: 'food',
          healAmount: 100,
          speedBoostSeconds: 25,
          nitroAmount: 35,
        },
        {
          id: 'rest-juice',
          nameAr: 'عصير مانجو طازج',
          descAr: 'يستعيد +20 صحة ويزيد النيترو +40%',
          price: 12,
          category: 'drink',
          healAmount: 20,
          nitroAmount: 40,
        },
      ],
    };
  }

  return {
    venueId,
    venueKind: 'cafe',
    titleAr: `${nameAr} · ركن القهوة والمخبوزات`,
    subtitleAr: 'اسبريسو مختص، لاتيه بارد وحلويات طازجة',
    staffName: venueId === 'cafe-main' ? 'Barista Lina' : 'Barista Omar',
    staffRoleAr: 'صانع القهوة المختصة',
    items: [
      {
        id: 'cafe-espresso',
        nameAr: 'اسبريسو دبل شوت',
        descAr: 'صحة +20 ونشاط وسرعة ركض عالية 35 ثانية',
        price: 10,
        category: 'drink',
        healAmount: 20,
        speedBoostSeconds: 35,
        nitroAmount: 45,
      },
      {
        id: 'cafe-latte',
        nameAr: 'آيس لاتيه كراميل',
        descAr: 'صحة +35 وطاقة ركض لمدة 30 ثانية',
        price: 16,
        category: 'drink',
        healAmount: 35,
        speedBoostSeconds: 30,
        nitroAmount: 30,
      },
      {
        id: 'cafe-croissant',
        nameAr: 'كرواسون فرنسي طازج',
        descAr: 'يستعيد +45 صحة فوراً',
        price: 14,
        category: 'food',
        healAmount: 45,
      },
    ],
  };
}

function createHeldPropMesh(kind: 'hospital' | 'police_hq' | 'restaurant' | 'cafe'): THREE.Group {
  const g = new THREE.Group();
  if (kind === 'cafe') {
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.04, 0.14, 10),
      new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.35 })
    );
    const lid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.02, 10),
      new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.4 })
    );
    lid.position.y = 0.075;
    g.add(cup, lid);
  } else if (kind === 'restaurant') {
    const bag = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.22, 0.12),
      new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.72 })
    );
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.19, 0.05, 0.125),
      new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.5 })
    );
    stripe.position.y = 0.03;
    g.add(bag, stripe);
  } else if (kind === 'hospital') {
    const kit = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.15, 0.09),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 })
    );
    const cross = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.03, 0.1),
      new THREE.MeshStandardMaterial({ color: 0xef4444 })
    );
    g.add(kit, cross);
  } else {
    const folder = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.22, 0.04),
      new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.45 })
    );
    g.add(folder);
  }
  g.visible = false;
  return g;
}

function createFurnitureSet(
  cx: number,
  cz: number,
  tx: number,
  tz: number,
  style: 'restaurant' | 'cafe',
  roomGroup: THREE.Group,
  colliders: BuildingCollider[],
  seats: BenchSpot[],
  venueId: string,
  tableIdx: number,
  woodMat: THREE.Material,
  metalMat: THREE.Material,
  cushionMat: THREE.Material,
  plateMat: THREE.Material
): void {
  const gx = cx + tx;
  const gz = cz + tz;
  const tableG = new THREE.Group();
  tableG.position.set(tx, 0, tz);

  // Round or rectangular pedestal table
  const isRound = style === 'cafe';
  const topMesh = new THREE.Mesh(
    isRound ? new THREE.CylinderGeometry(0.68, 0.68, 0.06, 16) : new THREE.BoxGeometry(1.35, 0.07, 0.92),
    woodMat
  );
  topMesh.position.y = 0.76;
  topMesh.castShadow = true;
  topMesh.receiveShadow = true;

  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.74, 10), metalMat);
  leg.position.y = 0.37;
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.04, 14), metalMat);
  foot.position.y = 0.02;
  tableG.add(topMesh, leg, foot);

  // Cups / plates on table
  if (style === 'cafe') {
    [-0.22, 0.22].forEach((ox) => {
      const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.038, 0.1, 10), plateMat);
      mug.position.set(ox, 0.84, ox * 0.4);
      tableG.add(mug);
    });
  } else {
    [-0.32, 0.32].forEach((ox) => {
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.025, 14), plateMat);
      plate.position.set(ox, 0.805, 0);
      const burger = new THREE.Mesh(
        new THREE.CylinderGeometry(0.07, 0.07, 0.055, 10),
        new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.6 })
      );
      burger.position.set(ox, 0.845, 0);
      tableG.add(plate, burger);
    });
  }
  roomGroup.add(tableG);

  // Table AABB collider
  const tw = isRound ? 0.68 : 0.7;
  const td = isRound ? 0.68 : 0.48;
  colliders.push({
    minX: gx - tw,
    maxX: gx + tw,
    minZ: gz - td,
    maxZ: gz + td,
    height: 1.0,
    color: '#78350f',
  });

  // Two opposing chairs facing the table with comfortable knee clearance
  const chairOffset = isRound ? 1.04 : 1.06;
  [-1, 1].forEach((side, cIdx) => {
    const chX = tx + side * chairOffset;
    const chZ = tz;
    const chHeading = side === -1 ? Math.PI * 0.5 : -Math.PI * 0.5;

    const chair = new THREE.Group();
    chair.position.set(chX, 0, chZ);
    chair.rotation.y = chHeading;

    const seatMesh = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.46), cushionMat);
    seatMesh.position.y = 0.45;
    seatMesh.castShadow = true;
    const backMesh = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.06), cushionMat);
    backMesh.position.set(0, 0.7, -0.2);
    backMesh.castShadow = true;

    [-0.18, 0.18].forEach((lx) => {
      [-0.18, 0.18].forEach((lz) => {
        const l = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.02, 0.45, 6), metalMat);
        l.position.set(lx, 0.225, lz);
        chair.add(l);
      });
    });

    chair.add(seatMesh, backMesh);
    roomGroup.add(chair);

    seats.push({
      id: `${venueId}-seat-${tableIdx}-${cIdx}`,
      x: cx + chX,
      y: 0.04,
      z: cz + chZ,
      heading: chHeading,
      seatY: 0.46,
      interiorId: venueId,
      seatKind: 'chair',
    });
  });
}

function buildStaffAndCustomerPersonas(
  venueId: string,
  kind: 'hospital' | 'police_hq' | 'restaurant' | 'cafe',
  nameEn: string
): { staff: InteriorActorPersona[]; customers: InteriorActorPersona[] } {
  if (kind === 'hospital') {
    return {
      staff: [
        {
          id: `${venueId}-staff-0`,
          name: 'Dr. Karim',
          role: 'doctor',
          roleLabel: 'Attending Physician',
          personality: 'Calm, caring emergency physician running Midan Hospital.',
          backstory: 'Always ready to patch up injured drivers and offer medical kits.',
          speakingStyle: 'Warm, reassuring, professional.',
          voice: 'Charon',
          voiceStyle: 'Calm, reassuring male doctor speaking English',
          greeting: 'Rough morning out on the roads? Let me know if you need anything patched up.',
          quickPrompts: ['Need a quick checkup', 'Busy shift?', 'Take care!'],
          activityAr: 'يشرف على الاستقبال الطبي',
          activityEn: 'Handling medical triage at the hospital reception desk',
        },
        {
          id: `${venueId}-staff-1`,
          name: 'Nurse Salma',
          role: 'nurse',
          roleLabel: 'Triage Nurse',
          personality: 'Organized, compassionate nurse managing patient admissions and pharmacy supplies.',
          backstory: 'Keeps Midan Hospital ER running smoothly 24 hours a day.',
          speakingStyle: 'Kind, attentive, clear.',
          voice: 'Kore',
          voiceStyle: 'Gentle, attentive female nurse speaking English warmly',
          greeting: 'Phew, non-stop morning here... grab a seat if you are waiting, or ask at the counter.',
          quickPrompts: ['Long shift?', 'Pick up vitamins', 'Hope it slows down'],
          activityAr: 'تُجهز وصفات الصيدلية',
          activityEn: 'Preparing patient records and pharmacy kits at reception',
        },
      ],
      customers: [
        {
          id: `${venueId}-cust-0`,
          name: 'Huda',
          role: 'woman',
          roleLabel: 'Clinic Visitor',
          personality: 'Polite resident picking up fever medicine for her sick mother.',
          backstory: 'Rushed in before work to pick up her mother’s prescription.',
          speakingStyle: 'Friendly, slightly worried, conversational.',
          voice: 'Zephyr',
          voiceStyle: 'Warm, conversational young woman speaking English',
          greeting: 'Sorry, just waiting on my mom’s prescription—she came down with a rough cold.',
          quickPrompts: ['Hope she feels better', 'Long wait?', 'Need a ride?'],
          activityAr: 'تشتري دواء لوالدتها وتنتظر دورها',
          activityEn: 'Picking up medicine for her mom at the hospital pharmacy',
        },
        {
          id: `${venueId}-cust-1`,
          name: 'Uncle Mansour',
          role: 'elder_man',
          roleLabel: 'Hospital Patient',
          personality: 'Gentle elderly gentleman resting in the hospital waiting chairs.',
          backstory: 'Visits weekly for routine checkups and chats with nurses.',
          speakingStyle: 'Warm, unhurried, grandfatherly.',
          voice: 'Charon',
          voiceStyle: 'Warm, wise elderly man speaking English gently',
          greeting: 'Peace be upon you. My knees always ache a bit before the rain—waiting for my checkup.',
          quickPrompts: ['How are you feeling?', 'Doctor running late?', 'Rest up!'],
          activityAr: 'يجلس في صالة الانتظار الطبية',
          activityEn: 'Waiting peacefully in the hospital lounge chairs',
        },
        {
          id: `${venueId}-cust-2`,
          name: 'Yasser',
          role: 'man',
          roleLabel: 'Courier Rider',
          personality: 'Energetic courier grabbing a quick bandage pack before his next shift.',
          backstory: 'Delivers parcels all over Midan City and got scraped earlier.',
          speakingStyle: 'Upbeat, streetwise.',
          voice: 'Puck',
          voiceStyle: 'Friendly, brisk adult man speaking English casually',
          greeting: 'Man, a scooter almost clipped me outside—just grabbing bandages before my next delivery.',
          quickPrompts: ['Are you okay?', 'Crazy traffic!', 'Drive safe!'],
          activityAr: 'يشتري مستلزمات إسعافات',
          activityEn: 'Picking up quick bandages at the counter',
        },
      ],
    };
  }

  if (kind === 'police_hq') {
    return {
      staff: [
        {
          id: `${venueId}-staff-0`,
          name: 'Capt. Noura',
          role: 'police_woman',
          roleLabel: 'Precinct Captain',
          personality: 'Sharp, authoritative precinct commander overseeing dispatch and fines.',
          backstory: 'Commands Midan Police HQ and processes fine clearances and tactical gear.',
          speakingStyle: 'Crisp, decisive, professional.',
          voice: 'Kore',
          voiceStyle: 'Confident, decisive female police captain speaking English',
          greeting: 'Busy shift today. If you are here to sort out a fine or file a report, step up to the desk.',
          quickPrompts: ['Clear my wanted stars', 'Tough morning?', 'Everything under control?'],
          activityAr: 'تدير غرفة البلاغات والعمليات',
          activityEn: 'Coordinating city patrols from Police HQ dispatch counter',
        },
        {
          id: `${venueId}-staff-1`,
          name: 'Officer Fahad',
          role: 'police_man',
          roleLabel: 'Desk Sergeant',
          personality: 'Alert, disciplined desk officer handling walk-in citizens.',
          backstory: 'Processes reports and keeps an eye on the holding cells.',
          speakingStyle: 'Direct, steady, polite.',
          voice: 'Fenrir',
          voiceStyle: 'Firm, steady male police sergeant speaking English',
          greeting: 'Afternoon. Just catching up on paperwork after two speeding stops outside.',
          quickPrompts: ['Busy shift?', 'Anyone in the cell?', 'Take it easy'],
          activityAr: 'ينظم ملفات الضبط والموقوفين',
          activityEn: 'Handling incident paperwork at the front desk',
        },
      ],
      customers: [
        {
          id: `${venueId}-cust-0`,
          name: 'Walid',
          role: 'man',
          roleLabel: 'Taxi Driver',
          personality: 'Talkative cabbie clearing a parking ticket.',
          backstory: 'Drives yellow taxis downtown and hates getting speed camera tickets.',
          speakingStyle: 'Animated, friendly.',
          voice: 'Puck',
          voiceStyle: 'Lively, streetwise male taxi driver speaking English',
          greeting: 'Man, one minute double-parked for coffee and boom—ticket! Waiting to pay this off.',
          quickPrompts: ['Rough traffic?', 'How much was it?', 'Good luck!'],
          activityAr: 'يسدد مخالفة مرورية عند الكاونتر',
          activityEn: 'Paying a parking ticket at the desk',
        },
        {
          id: `${venueId}-cust-1`,
          name: 'Dina',
          role: 'woman',
          roleLabel: 'Legal Advisor',
          personality: 'Poised lawyer waiting on paperwork in the lobby.',
          backstory: 'Handles city permits and checks in regularly.',
          speakingStyle: 'Clear, articulate, calm.',
          voice: 'Zephyr',
          voiceStyle: 'Articulate, calm adult woman speaking English',
          greeting: 'Wait times are always unpredictable here... been waiting twenty minutes just for one stamp.',
          quickPrompts: ['Rough day?', 'Walk with me!', 'Hope it’s fast'],
          activityAr: 'تنتظر توقيع معاملة بالبهو',
          activityEn: 'Waiting for permit paperwork in the lobby',
        },
      ],
    };
  }

  if (kind === 'restaurant') {
    const isBistro = venueId === 'restaurant-main';
    return {
      staff: [
        {
          id: `${venueId}-staff-0`,
          name: isBistro ? 'Chef Maya' : 'Chef Adel',
          role: 'chef',
          roleLabel: 'Head Chef',
          personality: 'Passionate culinary master grilling fresh meals for hungry citizens.',
          backstory: `Runs the kitchen and counter at ${nameEn}.`,
          speakingStyle: 'Warm, proud, energetic.',
          voice: isBistro ? 'Kore' : 'Puck',
          voiceStyle: isBistro
            ? 'Warm, passionate female head chef speaking English'
            : 'Cheerful, energetic male diner chef speaking English',
          greeting: 'Man, the grill has not stopped all day! Hungry? Everything just came out fresh.',
          quickPrompts: ['What is good today?', 'Busy rush?', 'Give me a meal'],
          activityAr: 'يشوي الوجبات خلف الكاونتر',
          activityEn: `Preparing hot meals behind the counter at ${nameEn}`,
        },
        {
          id: `${venueId}-staff-1`,
          name: isBistro ? 'Waiter Rami' : 'Cashier Nadia',
          role: 'cashier',
          roleLabel: 'Restaurant Cashier',
          personality: 'Fast, welcoming cashier taking food orders and serving guests.',
          backstory: `Greets every diner at ${nameEn} with a smile.`,
          speakingStyle: 'Polite, upbeat, brisk.',
          voice: isBistro ? 'Puck' : 'Zephyr',
          voiceStyle: 'Friendly, welcoming restaurant cashier speaking English',
          greeting: 'Hey! Take your time deciding—you can order at the register whenever you are ready.',
          quickPrompts: ['What’s popular?', 'Busy today?', 'Come with me!'],
          activityAr: 'يستقبل طلبات الزبائن عند الكاشير',
          activityEn: `Taking orders at the register in ${nameEn}`,
        },
      ],
      customers: [
        {
          id: `${venueId}-cust-0`,
          name: isBistro ? 'Amira' : 'Sara',
          role: 'woman',
          roleLabel: 'Hungry Diner',
          personality: 'Cheerful local enjoying lunch after running errands.',
          backstory: `Stopped by ${nameEn} on her lunch break.`,
          speakingStyle: 'Upbeat, casual.',
          voice: 'Zephyr',
          voiceStyle: 'Bright, happy female restaurant guest speaking English',
          greeting: 'I am starving! Only have twenty minutes for lunch before I have to run back to work.',
          quickPrompts: ['Busy workday?', 'Enjoy your lunch!', 'Join my ride?'],
          activityAr: 'تشتري وجبة غداء سريعة',
          activityEn: `Grabbing a quick lunch break at ${nameEn}`,
        },
        {
          id: `${venueId}-cust-1`,
          name: isBistro ? 'Tariq' : 'Bilal',
          role: 'man',
          roleLabel: 'Regular Customer',
          personality: 'Relaxed local grabbing dinner after a long shift.',
          backstory: `Stops by ${nameEn} after work.`,
          speakingStyle: 'Casual, friendly.',
          voice: 'Puck',
          voiceStyle: 'Relaxed, friendly male diner guest speaking English',
          greeting: 'Finally off work! Honestly been thinking about a burger since noon.',
          quickPrompts: ['Long shift?', 'Food good here?', 'Want a ride home?'],
          activityAr: 'يتناول العشاء على الطاولة',
          activityEn: `Unwinding with a meal after work`,
        },
        {
          id: `${venueId}-cust-2`,
          name: isBistro ? 'Auntie Samira' : 'Zaid',
          role: isBistro ? 'elder_woman' : 'kid_boy',
          roleLabel: 'Diner Guest',
          personality: 'Friendly local grabbing a warm meal.',
          backstory: `Lives a few blocks away and stops by often.`,
          speakingStyle: 'Warm and natural.',
          voice: isBistro ? 'Kore' : 'Puck',
          voiceStyle: 'Warm, cheerful restaurant patron speaking English',
          greeting: 'Hey! Have you tried sitting down yet? My feet were killing me from walking all morning.',
          quickPrompts: ['Long walk today?', 'Enjoying the food?', 'Walk with me!'],
          activityAr: 'يرتاح ويتناول وجبته',
          activityEn: `Resting feet and having a bite to eat`,
        },
        {
          id: `${venueId}-cust-3`,
          name: isBistro ? 'Faisal' : 'Maya',
          role: isBistro ? 'man' : 'woman',
          roleLabel: 'Dinner Guest',
          personality: 'Friendly local unwinding after errands downtown.',
          backstory: `Lives nearby.`,
          speakingStyle: 'Relaxed, natural.',
          voice: isBistro ? 'Charon' : 'Kore',
          voiceStyle: 'Warm, relaxed diner speaking English',
          greeting: 'Oh hey! Honestly couldn’t be bothered to cook tonight—how’s your evening going?',
          quickPrompts: ['Same here!', 'Long day?', 'Walk with me!'],
          activityAr: 'يجلس في المطعم مع وجبته',
          activityEn: `Taking a break from cooking with a hot meal`,
        },
      ],
    };
  }

  // Cafes
  const isPalm = venueId === 'cafe-main';
  return {
    staff: [
      {
        id: `${venueId}-staff-0`,
        name: isPalm ? 'Barista Lina' : 'Barista Omar',
        role: 'barista',
        roleLabel: 'Head Barista',
        personality: 'Coffee maker chatting casually while steaming milk.',
        backstory: `Works the morning espresso bar at ${nameEn}.`,
        speakingStyle: 'Warm, relaxed, upbeat.',
        voice: isPalm ? 'Kore' : 'Puck',
        voiceStyle: isPalm
          ? 'Warm, cheerful female coffee barista speaking English'
          : 'Cool, upbeat male beach-cafe barista speaking English',
        greeting: 'Hey there! Long morning? Looks like half the neighborhood needs double espresso today.',
        quickPrompts: ['Make me coffee', 'Busy morning?', 'Need a break!'],
        activityAr: 'يحضر القهوة عند الآلة',
        activityEn: `Pulling espresso shots behind the counter`,
      },
      {
        id: `${venueId}-staff-1`,
        name: isPalm ? 'Noor' : 'Hassan',
        role: 'cashier',
        roleLabel: 'Cafe Host',
        personality: 'Friendly cafe host welcoming regulars and handing out croissants.',
        backstory: `Works the pastry counter at ${nameEn}.`,
        speakingStyle: 'Gentle, welcoming.',
        voice: isPalm ? 'Zephyr' : 'Charon',
        voiceStyle: 'Polite, welcoming cafe host speaking English',
        greeting: 'Hey! Fresh batch of croissants just came out—grab a seat wherever you like.',
        quickPrompts: ['Coffee please!', 'Nice day out', 'Come with me!'],
        activityAr: 'يخدم الزبائن عند ركن المخبوزات',
        activityEn: `Serving pastries and taking orders`,
      },
    ],
    customers: [
      {
        id: `${venueId}-cust-0`,
        name: isPalm ? 'Lama' : 'Tala',
        role: 'woman',
        roleLabel: 'Coffee Lover',
        personality: 'Creative designer catching up on emails over an iced latte.',
        backstory: `Lives nearby and stops in before meetings.`,
        speakingStyle: 'Relaxed, warm.',
        voice: 'Zephyr',
        voiceStyle: 'Calm, cheerful woman relaxing in a cafe speaking English',
        greeting: 'Hey! Sorry, my brain isn’t awake yet—still waiting for this iced latte to kick in.',
        quickPrompts: ['Rough morning?', 'Good coffee?', 'Want to go for a drive?'],
        activityAr: 'تشرب القهوة الصباحية',
        activityEn: `Waking up over iced coffee before work`,
      },
      {
        id: `${venueId}-cust-1`,
        name: isPalm ? 'Kareem' : 'Saud',
        role: 'man',
        roleLabel: 'Cafe Regular',
        personality: 'Tired office worker recharging between meetings.',
        backstory: `Works three blocks away.`,
        speakingStyle: 'Easygoing, candid.',
        voice: 'Puck',
        voiceStyle: 'Easygoing young man chatting in a cafe speaking English',
        greeting: 'Man, back-to-back meetings all morning... sneaking ten minutes here just to breathe.',
        quickPrompts: ['Tough job?', 'Take a breather', 'Come cruise around?'],
        activityAr: 'يستريح من ضغط العمل',
        activityEn: `Taking a quick breather between meetings`,
      },
      {
        id: `${venueId}-cust-2`,
        name: isPalm ? 'Mr. Salih' : 'Layla',
        role: isPalm ? 'elder_man' : 'kid_girl',
        roleLabel: 'Cafe Visitor',
        personality: 'Peaceful regular enjoying morning tea.',
        backstory: `Lives around the corner.`,
        speakingStyle: 'Polite, sweet.',
        voice: isPalm ? 'Charon' : 'Zephyr',
        voiceStyle: 'Calm, friendly cafe patron speaking English',
        greeting: 'Good morning! Always nice watching the street wake up from a quiet window table.',
        quickPrompts: ['How is your morning?', 'Walk with me!', 'Nice weather'],
        activityAr: 'يجلس في المقهى مع مشروبه',
        activityEn: `Enjoying tea and watching the street`,
      },
      {
        id: `${venueId}-cust-3`,
        name: isPalm ? 'Badr' : 'Reem',
        role: isPalm ? 'man' : 'woman',
        roleLabel: 'Latte Fan',
        personality: 'Hurrying customer grabbing coffee to go.',
        backstory: `In a rush to get across town.`,
        speakingStyle: 'Cheerful, quick.',
        voice: isPalm ? 'Fenrir' : 'Kore',
        voiceStyle: 'Friendly resident ordering coffee speaking English',
        greeting: 'Wait—did I leave my car keys outside? Haha, my head is everywhere today!',
        quickPrompts: ['Busy day?', 'Need a ride?', 'Take it easy!'],
        activityAr: 'يشتري قهوة سريعة قبل الانطلاق',
        activityEn: `Grabbing a quick coffee on the run`,
      },
    ],
  };
}

export function buildCityInteriors(
  scene: THREE.Scene,
  venues: CityVenue[],
  maxAnisotropy: number,
  shadowTex: THREE.CanvasTexture,
  isMobile: boolean,
  isSoftwareGl: boolean
): InteriorsWorld {
  const portals: InteriorDoorPortal[] = [];
  const rooms = new Map<string, InteriorRoom>();
  const disposables: Array<{ dispose: () => void }> = [];

  const portalRings: THREE.Mesh[] = [];
  const portalGlows: THREE.Mesh[] = [];

  // Build glowing street entrance portals + full 3D enclosed interior rooms
  VENUE_DOOR_SPECS.forEach((spec, idx) => {
    const venue = venues.find((v) => v.id === spec.venueId);
    const nameAr = venue?.nameAr ?? spec.venueId;
    const nameEn = venue?.nameEn ?? spec.venueId;

    // 1. Outdoor Glowing Entrance Doorway Portal
    const portalGroup = new THREE.Group();
    portalGroup.position.set(spec.doorX, 0.165, spec.doorZ);

    const thresholdPad = new THREE.Mesh(
      new THREE.CylinderGeometry(1.15, 1.25, 0.04, 24),
      new THREE.MeshBasicMaterial({
        color: spec.accentColor,
        transparent: true,
        opacity: 0.34,
      })
    );
    thresholdPad.position.y = 0.02;

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1.22, 28),
      new THREE.MeshBasicMaterial({
        color: spec.accentColor,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    portalRings.push(ring);

    // Compact glowing doorway pillars + overhead ENTER sign
    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.35,
      metalness: 0.55,
    });
    const pillarL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.55, 0.16), pillarMat);
    pillarL.position.set(-1.05, 1.275, 0);
    const pillarR = pillarL.clone();
    pillarR.position.set(1.05, 1.275, 0);

    const lintel = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.24, 0.22), pillarMat);
    lintel.position.set(0, 2.55, 0);

    const signTex = createDoorThresholdTexture(`دخول · ${nameAr}`, spec.accentHex);
    disposables.push(signTex);
    const signMat = new THREE.MeshBasicMaterial({ map: signTex });
    const doorSign = new THREE.Mesh(new THREE.PlaneGeometry(1.96, 0.62), signMat);
    doorSign.position.set(0, 2.95, 0);
    const doorSignBack = doorSign.clone();
    doorSignBack.rotation.y = Math.PI;

    const glowCurtain = new THREE.Mesh(
      new THREE.PlaneGeometry(1.92, 2.4),
      new THREE.MeshBasicMaterial({
        color: spec.accentColor,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    glowCurtain.position.set(0, 1.2, 0);
    portalGlows.push(glowCurtain);

    portalGroup.add(thresholdPad, ring, pillarL, pillarR, lintel, doorSign, doorSignBack, glowCurtain);
    scene.add(portalGroup);

    portals.push({
      venueId: spec.venueId,
      kind: spec.kind,
      nameAr,
      nameEn,
      doorX: spec.doorX,
      doorZ: spec.doorZ,
      exitOutX: spec.exitOutX,
      exitOutZ: spec.exitOutZ,
      exitOutHeading: spec.exitOutHeading,
      mesh: portalGroup,
    });

    // 2. Spacious 3D Interior Room at off-city cluster (visible only when entered!)
    const cx = 520 + idx * 45;
    const cz = 520;
    const halfW = 8.6;
    const halfD = 8.6;
    const height = 4.6;
    const floorY = 0.04;

    const roomGroup = new THREE.Group();
    roomGroup.position.set(cx, 0, cz);
    roomGroup.visible = false;
    scene.add(roomGroup);

    const colliders: BuildingCollider[] = [];
    const seats: BenchSpot[] = [];

    const floorStyle =
      spec.kind === 'police_hq'
        ? 'police'
        : spec.kind === 'hospital'
        ? 'hospital'
        : spec.kind === 'restaurant'
        ? 'restaurant'
        : 'cafe';

    const floorTex = createInteriorFloorTexture(floorStyle, maxAnisotropy);
    disposables.push(floorTex);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: spec.kind === 'hospital' || spec.kind === 'police_hq' ? 0.36 : 0.65,
      metalness: 0.06,
    });
    const floorMesh = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2, 0.08, halfD * 2), floorMat);
    floorMesh.position.y = 0;
    floorMesh.receiveShadow = true;
    roomGroup.add(floorMesh);

    const wallColor =
      spec.kind === 'hospital'
        ? 0xf1f5f9
        : spec.kind === 'police_hq'
        ? 0xdbeafe
        : spec.kind === 'restaurant'
        ? 0xfef3c7
        : 0xf5ebe0;

    const trimColor =
      spec.kind === 'hospital'
        ? 0x0284c7
        : spec.kind === 'police_hq'
        ? 0x1e3a8a
        : spec.kind === 'restaurant'
        ? 0x9a3412
        : 0x5c3c24;

    const wallMat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.78 });
    const trimMat = new THREE.MeshStandardMaterial({ color: trimColor, roughness: 0.48, metalness: 0.14 });
    const ceilingMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.85 });

    // Ceiling + 4 outer walls
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2 + 0.4, 0.18, halfD * 2 + 0.4), ceilingMat);
    ceiling.position.y = height;
    roomGroup.add(ceiling);

    const wallN = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2, height, 0.3), wallMat);
    wallN.position.set(0, height * 0.5, -halfD);
    const wallS = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2, height, 0.3), wallMat);
    wallS.position.set(0, height * 0.5, halfD);
    const wallW = new THREE.Mesh(new THREE.BoxGeometry(0.3, height, halfD * 2), wallMat);
    wallW.position.set(-halfW, height * 0.5, 0);
    const wallE = new THREE.Mesh(new THREE.BoxGeometry(0.3, height, halfD * 2), wallMat);
    wallE.position.set(halfW, height * 0.5, 0);
    roomGroup.add(wallN, wallS, wallW, wallE);

    // Architectural baseboard / wainscoting trim around all walls
    const trimN = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2 - 0.1, 1.05, 0.34), trimMat);
    trimN.position.set(0, 0.525, -halfD + 0.02);
    const trimW = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.05, halfD * 2 - 0.1), trimMat);
    trimW.position.set(-halfW + 0.02, 0.525, 0);
    const trimE = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.05, halfD * 2 - 0.1), trimMat);
    trimE.position.set(halfW - 0.02, 0.525, 0);
    roomGroup.add(trimN, trimW, trimE);

    // Warm/Crisp Interior Lighting (Ambient boost via emissive panels + 2 local PointLights)
    const ceilingLightColor =
      spec.kind === 'hospital'
        ? 0xf0f9ff
        : spec.kind === 'police_hq'
        ? 0xe0f2fe
        : 0xffedd5;
    const panelMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: ceilingLightColor,
      emissiveIntensity: 1.35,
    });
    [
      [-3.6, -2.5],
      [3.6, -2.5],
      [-3.6, 3.2],
      [3.6, 3.2],
    ].forEach(([lx, lz]) => {
      const fixture = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 0.9), panelMat);
      fixture.position.set(lx, height - 0.1, lz);
      roomGroup.add(fixture);
    });

    const roomLightMain = new THREE.PointLight(
      spec.kind === 'hospital' || spec.kind === 'police_hq' ? 0xf8fafc : 0xffe4b5,
      isMobile ? 22 : 28,
      24,
      1.3
    );
    roomLightMain.position.set(0, height - 0.65, -0.5);
    roomGroup.add(roomLightMain);

    if (!isSoftwareGl) {
      const roomLightFront = new THREE.PointLight(ceilingLightColor, 14, 18, 1.4);
      roomLightFront.position.set(0, height - 0.8, 4.2);
      roomGroup.add(roomLightFront);
    }

    // Front Glass Double Doors + Illuminated Green EXIT Doormat at +Z wall
    const exitX = cx;
    const exitZ = cz + halfD - 1.25;
    const doorFrame = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 2.75, 0.25),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.3, metalness: 0.6 })
    );
    doorFrame.position.set(0, 1.375, halfD - 0.14);
    const doorGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(2.2, 2.45),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.22,
        transparent: true,
        opacity: 0.45,
      })
    );
    doorGlass.position.set(0, 1.3, halfD - 0.28);
    doorGlass.rotation.y = Math.PI;

    const exitTex = createDoorThresholdTexture('خروج للشارع · EXIT', '#10b981');
    disposables.push(exitTex);
    const exitSign = new THREE.Mesh(
      new THREE.PlaneGeometry(2.1, 0.55),
      new THREE.MeshBasicMaterial({ map: exitTex })
    );
    exitSign.position.set(0, 3.12, halfD - 0.22);
    exitSign.rotation.y = Math.PI;

    const exitMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.42,
    });
    const exitPad = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.04, 1.15), exitMat);
    exitPad.position.set(0, 0.055, halfD - 1.15);
    roomGroup.add(doorFrame, doorGlass, exitSign, exitPad);

    // Shared materials for furniture inside room
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c4a27, roughness: 0.55 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.72 });
    const counterStoneMat = new THREE.MeshStandardMaterial({
      color: spec.kind === 'hospital' ? 0xf8fafc : spec.kind === 'police_hq' ? 0x1e293b : 0x292524,
      roughness: 0.28,
      metalness: 0.15,
    });
    const cushionMat = new THREE.MeshStandardMaterial({
      color:
        spec.kind === 'cafe'
          ? 0x92400e
          : spec.kind === 'restaurant'
          ? 0xb91c1c
          : spec.kind === 'hospital'
          ? 0x0284c7
          : 0x1e3a8a,
      roughness: 0.7,
    });
    const plateMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25 });

    // Service / Reception Counter along rear wall (-Z)
    const counterW = 7.4;
    const counterD = 1.15;
    const counterZ = -4.8;
    const counterBase = new THREE.Mesh(
      new THREE.BoxGeometry(counterW, 1.02, counterD),
      trimMat
    );
    counterBase.position.set(0, 0.51, counterZ);
    counterBase.castShadow = true;
    counterBase.receiveShadow = true;

    const counterTop = new THREE.Mesh(
      new THREE.BoxGeometry(counterW + 0.2, 0.1, counterD + 0.22),
      counterStoneMat
    );
    counterTop.position.set(0, 1.06, counterZ);
    roomGroup.add(counterBase, counterTop);

    // Counter collider
    colliders.push({
      minX: cx - counterW * 0.5 - 0.1,
      maxX: cx + counterW * 0.5 + 0.1,
      minZ: cz + counterZ - counterD * 0.5 - 0.12,
      maxZ: cz + counterZ + counterD * 0.5 + 0.12,
      height: 1.2,
      color: '#1e293b',
    });

    // Illuminated Menu / Service Board on Rear Wall behind counter
    const boardSpec =
      spec.kind === 'hospital'
        ? {
            title: `${nameAr} · الطوارئ والصيدلية`,
            sub: 'Midan General Hospital & Pharmacy',
            lines: ['فيتامينات منشطة · $25', 'علاج طبي كامل · $45', 'حقيبة إسعافات فائقة · $90'],
            bg: '#0c1f38',
            accent: '#38bdf8',
          }
        : spec.kind === 'police_hq'
        ? {
            title: `${nameAr} · العمليات والأمن`,
            sub: 'Midan Police Department HQ',
            lines: ['مسح نجوم المطاردة · $80', 'سترة حماية تكتيكية · $120', 'قهوة الدورية السريعة · $20'],
            bg: '#0f172a',
            accent: '#60a5fa',
          }
        : spec.kind === 'restaurant'
        ? {
            title: `${nameAr} · قائمة الطعام`,
            sub: 'Fresh Grill & Diner Kitchen',
            lines: ['برجر مشوي طازج · $18', 'وجبة شواء كاملة · $42', 'عصير مانجو طازج · $12'],
            bg: '#23140d',
            accent: '#fb923c',
          }
        : {
            title: `${nameAr} · ركن القهوة`,
            sub: 'Specialty Coffee & Pastries',
            lines: ['اسبريسو دبل شوت · $10', 'آيس لاتيه كراميل · $16', 'كرواسون فرنسي طازج · $14'],
            bg: '#1c140f',
            accent: '#fbbf24',
          };

    const boardTex = createMenuBoardTexture(
      boardSpec.title,
      boardSpec.sub,
      boardSpec.lines,
      boardSpec.bg,
      boardSpec.accent
    );
    disposables.push(boardTex);
    const boardMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 2.3),
      new THREE.MeshBasicMaterial({ map: boardTex })
    );
    boardMesh.position.set(0, 2.75, -halfD + 0.2);
    roomGroup.add(boardMesh);

    // Cash register / dual computer monitors on counter
    [-1.4, 1.4].forEach((rx) => {
      const reg = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.3), metalMat);
      reg.position.set(rx, 1.28, counterZ - 0.1);
      const scr = new THREE.Mesh(
        new THREE.PlaneGeometry(0.36, 0.22),
        new THREE.MeshStandardMaterial({
          color: 0x0ea5e9,
          emissive: 0x0284c7,
          emissiveIntensity: 0.7,
        })
      );
      scr.position.set(rx, 1.32, counterZ + 0.06);
      roomGroup.add(reg, scr);
    });

    // Queue indicator line / interaction mat in front of counter
    const counterTriggerX = cx;
    const counterTriggerZ = cz + counterZ + 1.45;
    const servicePad = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.75, 24),
      new THREE.MeshBasicMaterial({
        color: spec.accentColor,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.75,
      })
    );
    servicePad.rotation.x = -Math.PI / 2;
    servicePad.position.set(0, 0.055, counterZ + 1.4);
    roomGroup.add(servicePad);

    // Venue-specific interior architecture & seating
    if (spec.kind === 'restaurant' || spec.kind === 'cafe') {
      // Pastry display case (cafe) or grill warmer cabinet (restaurant) on counter
      const glassCase = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, 0.52, 0.56),
        new THREE.MeshStandardMaterial({
          color: 0xe0f2fe,
          transparent: true,
          opacity: 0.45,
          roughness: 0.1,
        })
      );
      glassCase.position.set(0, 1.36, counterZ + 0.12);
      roomGroup.add(glassCase);

      if (spec.kind === 'cafe') {
        // Espresso machine behind counter
        const machine = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.52, 0.48), metalMat);
        machine.position.set(2.4, 1.36, counterZ - 0.12);
        roomGroup.add(machine);
      }

      // Potted decorative olive/ficus trees in the corners
      [
        [-7.2, -7.2],
        [7.2, -7.2],
        [-7.2, 6.8],
        [7.2, 6.8],
      ].forEach(([px, pz]) => {
        const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.25, 0.55, 10), trimMat);
        pot.position.set(px, 0.275, pz);
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.2, 6), woodMat);
        trunk.position.set(px, 1.0, pz);
        const leaves = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.58, 1),
          new THREE.MeshStandardMaterial({ color: 0x3b8c47, roughness: 0.8 })
        );
        leaves.position.set(px, 1.75, pz);
        roomGroup.add(pot, trunk, leaves);
        colliders.push({
          minX: cx + px - 0.45,
          maxX: cx + px + 0.45,
          minZ: cz + pz - 0.45,
          maxZ: cz + pz + 0.45,
          height: 2.0,
          color: '#3b8c47',
        });
      });

      // 5 Dining / Cafe Table Sets with 10 sittable chairs
      const tableCoords: Array<[number, number]> = [
        [-4.8, -0.6],
        [0, -0.6],
        [4.8, -0.6],
        [-4.5, 3.6],
        [4.5, 3.6],
      ];
      tableCoords.forEach(([tx, tz], tIdx) => {
        createFurnitureSet(
          cx,
          cz,
          tx,
          tz,
          spec.kind === 'cafe' ? 'cafe' : 'restaurant',
          roomGroup,
          colliders,
          seats,
          spec.venueId,
          tIdx,
          woodMat,
          metalMat,
          cushionMat,
          plateMat
        );
      });
    } else if (spec.kind === 'hospital') {
      // Waiting lounge chairs on left (-X) side
      [-1.5, 0.5, 2.5, 4.5].forEach((wz, wIdx) => {
        const chair = new THREE.Group();
        chair.position.set(-6.4, 0, wz);
        chair.rotation.y = Math.PI * 0.5;
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 0.52), cushionMat);
        seat.position.y = 0.45;
        const back = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.5, 0.08), cushionMat);
        back.position.set(0, 0.72, -0.22);
        chair.add(seat, back);
        roomGroup.add(chair);

        seats.push({
          id: `${spec.venueId}-wait-${wIdx}`,
          x: cx - 6.4,
          y: 0.04,
          z: cz + wz,
          heading: Math.PI * 0.5,
          seatY: 0.47,
          interiorId: spec.venueId,
          seatKind: 'chair',
        });
      });

      // 3 ER Ward Beds along right (+X) wing
      [-1.6, 1.4, 4.4].forEach((bzPos) => {
        const bedX = 5.4;
        const bedG = new THREE.Group();
        bedG.position.set(bedX, 0, bzPos);

        const frame = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.25, 1.1), metalMat);
        frame.position.y = 0.42;
        const mattress = new THREE.Mesh(
          new THREE.BoxGeometry(2.2, 0.18, 1.02),
          new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65 })
        );
        mattress.position.y = 0.62;
        const blanket = new THREE.Mesh(
          new THREE.BoxGeometry(1.3, 0.2, 1.04),
          new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.75 })
        );
        blanket.position.set(-0.35, 0.63, 0);
        const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, 0.66), plateMat);
        pillow.position.set(0.75, 0.74, 0);
        const ivPole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 1.8, 6), metalMat);
        ivPole.position.set(1.0, 0.9, -0.68);
        const ivBag = new THREE.Mesh(
          new THREE.BoxGeometry(0.12, 0.22, 0.08),
          new THREE.MeshStandardMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.85 })
        );
        ivBag.position.set(1.0, 1.62, -0.68);

        bedG.add(frame, mattress, blanket, pillow, ivPole, ivBag);
        roomGroup.add(bedG);

        colliders.push({
          minX: cx + bedX - 1.25,
          maxX: cx + bedX + 1.25,
          minZ: cz + bzPos - 0.65,
          maxZ: cz + bzPos + 0.65,
          height: 1.2,
          color: '#38bdf8',
        });
      });
    } else {
      // Police HQ: Armory Vest Case + Detective Desks + 2 Barred Holding Cells
      const armoryCase = new THREE.Mesh(
        new THREE.BoxGeometry(1.8, 2.2, 0.75),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.3, metalness: 0.5 })
      );
      armoryCase.position.set(-6.8, 1.1, -6.2);
      const armorBody = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.65, 0.26),
        new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.45 })
      );
      armorBody.position.set(-6.8, 1.3, -5.85);
      roomGroup.add(armoryCase, armorBody);
      colliders.push({
        minX: cx - 7.8,
        maxX: cx - 5.8,
        minZ: cz - 6.7,
        maxZ: cz - 5.6,
        height: 2.2,
        color: '#1e3a8a',
      });

      // Holding cell on East (+X) wing
      const cellBack = new THREE.Mesh(new THREE.BoxGeometry(3.6, 3.2, 0.2), metalMat);
      cellBack.position.set(6.4, 1.6, -1.6);
      roomGroup.add(cellBack);
      for (let b = -1.6; b <= 1.6; b += 0.4) {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 3.2, 6), metalMat);
        bar.position.set(4.6, 1.6, b);
        roomGroup.add(bar);
      }
      colliders.push({
        minX: cx + 4.5,
        maxX: cx + 8.3,
        minZ: cz - 1.8,
        maxZ: cz + 1.8,
        height: 3.2,
        color: '#334155',
      });

      // Waiting chairs on West (-X) lobby side
      [-0.5, 1.8, 4.1].forEach((wz, wIdx) => {
        const chair = new THREE.Group();
        chair.position.set(-6.4, 0, wz);
        chair.rotation.y = Math.PI * 0.5;
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.08, 0.5), cushionMat);
        seat.position.y = 0.45;
        const back = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.48, 0.08), cushionMat);
        back.position.set(0, 0.71, -0.21);
        chair.add(seat, back);
        roomGroup.add(chair);

        seats.push({
          id: `${spec.venueId}-lobby-${wIdx}`,
          x: cx - 6.4,
          y: 0.04,
          z: cz + wz,
          heading: Math.PI * 0.5,
          seatY: 0.47,
          interiorId: spec.venueId,
          seatKind: 'chair',
        });
      });

      // Two detective desks
      [-2.2, 2.2].forEach((dz) => {
        const desk = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.78, 0.85), woodMat);
        desk.position.set(-1.6, 0.39, dz);
        const laptop = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.04, 0.28), metalMat);
        laptop.position.set(-1.6, 0.8, dz);
        roomGroup.add(desk, laptop);
        colliders.push({
          minX: cx - 2.35,
          maxX: cx - 0.85,
          minZ: cz + dz - 0.48,
          maxZ: cz + dz + 0.48,
          height: 0.9,
          color: '#7c4a27',
        });
      });
    }

    // Spawn 2 Uniformed Staff + 3-4 Living Shopping/Dining Customers inside the room
    const { staff, customers } = buildStaffAndCustomerPersonas(spec.venueId, spec.kind, nameEn);
    const actors: InteriorActor[] = [];

    const queuePoints = [
      { x: cx - 1.2, z: cz + counterZ + 1.3, heading: Math.PI },
      { x: cx + 1.2, z: cz + counterZ + 1.3, heading: Math.PI },
      { x: cx, z: cz + counterZ + 1.55, heading: Math.PI },
    ];

    const rolePalette = (
      role: NpcRole,
      seedIdx: number
    ): { jacket: number; pants: number; skin: number; shades: boolean } => {
      const skins = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];
      const skin = skins[seedIdx % skins.length];
      switch (role) {
        case 'police_man':
        case 'police_woman':
          return { jacket: 0x1d4ed8, pants: 0x0f172a, skin, shades: seedIdx % 2 === 0 };
        case 'doctor':
          return { jacket: 0xf8fafc, pants: 0x0f766e, skin, shades: false };
        case 'nurse':
          return { jacket: 0x0d9488, pants: 0x115e59, skin, shades: false };
        case 'chef':
          return { jacket: 0xf8fafc, pants: 0x1e293b, skin, shades: false };
        case 'barista':
          return { jacket: 0x78350f, pants: 0x1e293b, skin, shades: false };
        case 'cashier':
          return { jacket: 0xd97706, pants: 0x1e293b, skin, shades: false };
        default: {
          const jackets = [0xef4444, 0x3b82f6, 0x10b981, 0xa855f7, 0xf59e0b, 0xec4899];
          const pantsList = [0x1e293b, 0x334155, 0x0f172a, 0x475569];
          return {
            jacket: jackets[seedIdx % jackets.length],
            pants: pantsList[seedIdx % pantsList.length],
            skin,
            shades: seedIdx % 3 === 0,
          };
        }
      }
    };

    const spawnActor = (
      p: InteriorActorPersona,
      actorKind: 'staff' | 'customer',
      ax: number,
      az: number,
      aHeading: number,
      aIdx: number
    ) => {
      const pal = rolePalette(p.role, idx * 7 + aIdx);
      const procedural = createCharacterModel(pal.jacket, pal.pants, pal.skin, pal.shades, shadowTex);
      procedural.group.position.set(ax - cx, floorY, az - cz);
      procedural.group.rotation.y = aHeading;
      roomGroup.add(procedural.group);

      const shadow = new THREE.Mesh(
        new THREE.PlaneGeometry(0.85, 0.85),
        new THREE.MeshBasicMaterial({
          map: shadowTex,
          transparent: true,
          opacity: 0.52,
          depthWrite: false,
        })
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(ax - cx, floorY + 0.015, az - cz);
      roomGroup.add(shadow);

      const heldProp = createHeldPropMesh(spec.kind);
      heldProp.position.set(0.24, 0.96, 0.25);
      procedural.group.add(heldProp);

      const actor: InteriorActor = {
        id: p.id,
        venueId: spec.venueId,
        kind: actorKind,
        persona: p,
        mesh: procedural.group,
        procedural,
        shadow,
        heldProp,
        x: ax,
        y: floorY,
        z: az,
        heading: aHeading,
        walkSpeed: 1.75 + (aIdx % 3) * 0.14,
        state: actorKind === 'staff' ? 'staff_idle' : aIdx % 2 === 0 ? 'to_seat' : 'to_counter',
        stateTimer: 1.5 + aIdx * 1.4,
        targetX: ax,
        targetZ: az,
        assignedSeatId: null,
        behaviorMode: 'patrol',
        mood: 'friendly',
        trust: 15,
        memoryNote: '',
        scared: false,
        scaredTimer: 0,
        animTime: aIdx * 1.7,
      };

      // Stagger initial customer positions: some already buying, some already seated!
      if (actorKind === 'customer') {
        if (aIdx === 0 && seats.length > 0) {
          const seat = seats[0];
          actor.assignedSeatId = seat.id;
          actor.x = seat.x;
          actor.z = seat.z;
          actor.y = floorY;
          actor.heading = seat.heading;
          actor.state = 'sitting';
          actor.stateTimer = 11 + Math.random() * 6;
          actor.heldProp.visible = true;
          actor.heldProp.position.set(0.22, 0.62, 0.25);
          procedural.torso.position.y = 0.48;
          procedural.leftLeg.position.y = 0.48;
          procedural.rightLeg.position.y = 0.48;
          procedural.group.position.set(seat.x - cx, floorY, seat.z - cz);
          procedural.group.rotation.y = seat.heading;
        } else if (aIdx === 1) {
          const qp = queuePoints[0];
          actor.x = qp.x;
          actor.z = qp.z;
          actor.heading = qp.heading;
          actor.state = 'buying';
          actor.stateTimer = 2.6;
          procedural.group.position.set(qp.x - cx, floorY, qp.z - cz);
          procedural.group.rotation.y = qp.heading;
        } else {
          const qp = queuePoints[aIdx % queuePoints.length];
          actor.targetX = qp.x;
          actor.targetZ = qp.z;
          actor.state = 'to_counter';
        }
      }

      actors.push(actor);

      // Async upgrade to ReadyPlayerMe rigged character
      void spawnExternalNpcInstance(p.role, maxAnisotropy, {
        variantIndex: idx * 7 + aIdx,
        initialState: actor.state === 'sitting' ? 'sit' : 'idle',
        castShadow: !isMobile,
      })
        .then((ext) => {
          actor.external = ext;
          actor.procedural.torso.visible = false;
          actor.procedural.leftLeg.visible = false;
          actor.procedural.rightLeg.visible = false;
          actor.mesh.add(ext.root);
        })
        .catch(() => {
          // Procedural fallback keeps running
        });
    };

    staff.forEach((sp, sIdx) => {
      const sx = cx + (sIdx === 0 ? -1.2 : 1.2);
      const sz = cz + counterZ - 1.15;
      spawnActor(sp, 'staff', sx, sz, 0, sIdx);
    });

    customers.forEach((cp, cIdx) => {
      const ax = cx + (cIdx - 1.5) * 2.1;
      const az = cz + 5.2 - (cIdx % 2) * 1.4;
      spawnActor(cp, 'customer', ax, az, Math.PI, cIdx);
    });

    const seatOccupiedBy = new Map<string, string>();
    actors.forEach((a) => {
      if (a.assignedSeatId) {
        seatOccupiedBy.set(a.assignedSeatId, a.id);
      }
    });

    rooms.set(spec.venueId, {
      venueId: spec.venueId,
      kind: spec.kind,
      nameAr,
      nameEn,
      cx,
      cz,
      halfW,
      halfD,
      height,
      floorY,
      spawnX: cx,
      spawnZ: cz + halfD - 2.6,
      spawnHeading: Math.PI,
      exitX,
      exitZ,
      counterX: counterTriggerX,
      counterZ: counterTriggerZ,
      queuePoints,
      group: roomGroup,
      colliders,
      seats,
      seatOccupiedBy,
      shopMenu: createShopMenuForVenue(spec.venueId, spec.kind, nameAr),
      actors,
    });
  });

  return {
    portals,
    rooms,
    updatePortals: (elapsed: number) => {
      const pulse = 0.55 + Math.sin(elapsed * 3.4) * 0.28;
      portalRings.forEach((r) => {
        const mat = r.material as THREE.MeshBasicMaterial;
        mat.opacity = pulse;
      });
      portalGlows.forEach((g) => {
        const mat = g.material as THREE.MeshBasicMaterial;
        mat.opacity = 0.1 + Math.sin(elapsed * 2.4) * 0.05;
      });
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
      rooms.forEach((room) => {
        room.actors.forEach((a) => a.external?.dispose());
      });
    },
  };
}
