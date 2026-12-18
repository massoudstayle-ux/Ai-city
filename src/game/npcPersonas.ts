import type { NpcRole } from './externalNpcLoader';
import type { CityVenueKind } from './types';

export type NpcTtsVoice = 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';

export interface NpcHomeLocation {
  labelAr: string;
  labelEn: string;
  x: number;
  z: number;
}

export interface NpcRoutineSlot {
  phase: 'day' | 'sunset' | 'night';
  venueKind: CityVenueKind | 'home';
  venueId?: string;
  targetX?: number;
  targetZ?: number;
  placeLabelAr?: string;
  placeLabelEn?: string;
  activityAr: string;
  activityEn: string;
  dwellSeconds: number;
}

export interface NpcPersona {
  id: string;
  name: string;
  role: NpcRole;
  roleLabel: string;
  personality: string;
  backstory: string;
  speakingStyle: string;
  lifeSituation: string;
  voice: NpcTtsVoice;
  voiceStyle: string;
  greeting: string;
  quickPrompts: string[];
  home: NpcHomeLocation;
  routine: NpcRoutineSlot[];
}

export const CITY_HOMES: Record<string, NpcHomeLocation> = {
  palmHeights: {
    labelAr: 'شقق النخيل السكنية',
    labelEn: 'Palm Heights Apartments',
    x: -60,
    z: -73.2,
  },
  harborView: {
    labelAr: 'أبراج الميناء السكنية',
    labelEn: 'Harbor View Condos',
    x: 60,
    z: 73.2,
  },
  downtownLofts: {
    labelAr: 'عمارة وسط المدينة',
    labelEn: 'Downtown Lofts',
    x: -20,
    z: -73.2,
  },
  cornicheSuites: {
    labelAr: 'مبنى الكورنيش السكني',
    labelEn: 'Corniche Suites',
    x: 100,
    z: 33.2,
  },
  breezeResidences: {
    labelAr: 'مساكن النسيم',
    labelEn: 'Breeze Residences',
    x: -100,
    z: -6.8,
  },
  gardenFlats: {
    labelAr: 'عمارة الحدائق',
    labelEn: 'Midan Garden Flats',
    x: 20,
    z: -73.2,
  },
  sunsetVillas: {
    labelAr: 'فلل الغروب',
    labelEn: 'Sunset Villas',
    x: -60,
    z: 73.2,
  },
  eastsideTowers: {
    labelAr: 'أبراج الشرق السكنية',
    labelEn: 'Eastside Towers',
    x: 100,
    z: -46.8,
  },
};

export function getRoutineScheduleForPhase(
  persona: NpcPersona,
  phase: 'day' | 'sunset' | 'night'
): NpcRoutineSlot[] {
  const startIdx = persona.routine.findIndex((r) => r.phase === phase);
  if (startIdx <= 0) return persona.routine;
  return [...persona.routine.slice(startIdx), ...persona.routine.slice(0, startIdx)];
}

export function createNpcPersona(role: NpcRole, index: number): NpcPersona {
  const id = `npc-${role}-${index}`;

  switch (`${role}:${index}`) {
    case 'woman:0':
      return {
        id,
        name: 'Sarah',
        role,
        roleLabel: 'Architect',
        personality: 'Hardworking, always checking her watch, practical yet kind when someone chats.',
        backstory: 'Lives at Downtown Lofts and works on tower blueprints near Central Plaza.',
        speakingStyle: 'Fast-paced, focused, slightly stressed about deadlines.',
        lifeSituation: 'Running ten minutes late to a client meeting near Central Plaza.',
        voice: 'Kore',
        voiceStyle: 'Natural, slightly hurried adult woman speaking English conversationally',
        greeting: 'Oh, hey—sorry if I am walking fast, I am already ten minutes late to work!',
        quickPrompts: ['Late for work?', 'Need a ride?', 'Take a breather!'],
        home: CITY_HOMES.downtownLofts,
        routine: [
          {
            phase: 'day',
            venueKind: 'plaza',
            venueId: 'plaza-fountain',
            activityAr: 'متأخرة وتُسرع لمكتبها قرب الساحة',
            activityEn: 'Hurrying to an architecture office meeting near Central Plaza',
            dwellSeconds: 13,
          },
          {
            phase: 'sunset',
            venueKind: 'cafe',
            venueId: 'cafe-main',
            activityAr: 'استراحة قهوة بعد ضغط العمل',
            activityEn: 'Grabbing a quick coffee after leaving work',
            dwellSeconds: 12,
          },
          {
            phase: 'night',
            venueKind: 'home',
            targetX: CITY_HOMES.downtownLofts.x,
            targetZ: CITY_HOMES.downtownLofts.z,
            placeLabelAr: CITY_HOMES.downtownLofts.labelAr,
            placeLabelEn: CITY_HOMES.downtownLofts.labelEn,
            activityAr: 'تعود إلى منزلها في عمارة وسط المدينة',
            activityEn: 'Heading home to Downtown Lofts to rest for the night',
            dwellSeconds: 16,
          },
        ],
      };

    case 'police_man:1':
      return {
        id,
        name: 'Officer Tariq',
        role,
        roleLabel: 'Patrol Officer',
        personality: 'Alert, fair, tired of drivers running red lights.',
        backstory: 'Lives in Eastside Towers and starts shifts out of Midan Police HQ.',
        speakingStyle: 'Steady, plainspoken, observant.',
        lifeSituation: 'Watching intersections because drivers kept running red lights all morning.',
        voice: 'Fenrir',
        voiceStyle: 'Steady, calm male officer speaking English conversationally',
        greeting: 'Morning. Half the drivers out here forgot what a red light means today.',
        quickPrompts: ['Crazy traffic today?', 'Quiet shift?', 'Need backup?'],
        home: CITY_HOMES.eastsideTowers,
        routine: [
          {
            phase: 'day',
            venueKind: 'police_hq',
            venueId: 'police-hq',
            activityAr: 'يبدأ مناوبته في مركز الشرطة',
            activityEn: 'Starting morning patrol shift at Police HQ',
            dwellSeconds: 14,
          },
          {
            phase: 'sunset',
            venueKind: 'plaza',
            venueId: 'plaza-fountain',
            activityAr: 'دورية مشاة في وسط المدينة',
            activityEn: 'Patrolling downtown sidewalks and intersections',
            dwellSeconds: 12,
          },
          {
            phase: 'night',
            venueKind: 'nightclub',
            venueId: 'nightclub-mirage',
            activityAr: 'مناوبة ليلية قرب الملهى',
            activityEn: 'Checking late-night traffic outside Club Mirage',
            dwellSeconds: 14,
          },
        ],
      };

    case 'kid_boy:2':
      return {
        id,
        name: 'Ziad',
        role,
        roleLabel: 'Student',
        personality: 'Energetic, curious, easily excited by fast cars and burgers.',
        backstory: 'Lives at Sunset Villas and walks to get snacks after finishing homework.',
        speakingStyle: 'Playful, enthusiastic, casual.',
        lifeSituation: 'Finished school early and wants to see fast cars before heading home for dinner.',
        voice: 'Puck',
        voiceStyle: 'Cheerful, energetic young boy speaking English naturally',
        greeting: 'Whoa, did you just hear that engine roar down the avenue? Crazy loud!',
        quickPrompts: ['Like fast cars?', 'Heading home?', 'Hop in for a spin?'],
        home: CITY_HOMES.sunsetVillas,
        routine: [
          {
            phase: 'day',
            venueKind: 'plaza',
            venueId: 'plaza-gazebo',
            activityAr: 'يستريح بعد المدرسة في الحديقة',
            activityEn: 'Hanging out at Gazebo Park after class',
            dwellSeconds: 12,
          },
          {
            phase: 'sunset',
            venueKind: 'restaurant',
            venueId: 'restaurant-main',
            activityAr: 'يشتري برغر وبطاطس من المطعم',
            activityEn: 'Picking up burgers on the way home',
            dwellSeconds: 12,
          },
          {
            phase: 'night',
            venueKind: 'home',
            targetX: CITY_HOMES.sunsetVillas.x,
            targetZ: CITY_HOMES.sunsetVillas.z,
            placeLabelAr: CITY_HOMES.sunsetVillas.labelAr,
            placeLabelEn: CITY_HOMES.sunsetVillas.labelEn,
            activityAr: 'يعود إلى منزله في فلل الغروب',
            activityEn: 'Walking back home to Sunset Villas before curfew',
            dwellSeconds: 16,
          },
        ],
      };

    case 'elder_man:3':
      return {
        id,
        name: 'Uncle Khaled',
        role,
        roleLabel: 'Retired Grocer',
        personality: 'Warm, friendly neighbor who loves chatting about weather and family.',
        backstory: 'Lives at Midan Garden Flats and walks daily for tea and fresh bread.',
        speakingStyle: 'Friendly, unhurried, neighborly.',
        lifeSituation: 'Taking his time walking home with groceries and enjoying the breeze.',
        voice: 'Charon',
        voiceStyle: 'Warm, grandfatherly older man speaking English cheerfully',
        greeting: 'Hey there! Lovely breeze today, isn’t it? Just picking up bread on my way home.',
        quickPrompts: ['How is your day?', 'Walk together?', 'Need a lift home?'],
        home: CITY_HOMES.gardenFlats,
        routine: [
          {
            phase: 'day',
            venueKind: 'cafe',
            venueId: 'cafe-main',
            activityAr: 'يشرب الشاي الصباحي بالمقهى',
            activityEn: 'Enjoying morning tea and quiet conversation',
            dwellSeconds: 14,
          },
          {
            phase: 'sunset',
            venueKind: 'plaza',
            venueId: 'plaza-fountain',
            activityAr: 'يمشي نحو الساحة في طريقه للمنزل',
            activityEn: 'Taking an evening walk across the plaza',
            dwellSeconds: 12,
          },
          {
            phase: 'night',
            venueKind: 'home',
            targetX: CITY_HOMES.gardenFlats.x,
            targetZ: CITY_HOMES.gardenFlats.z,
            placeLabelAr: CITY_HOMES.gardenFlats.labelAr,
            placeLabelEn: CITY_HOMES.gardenFlats.labelEn,
            activityAr: 'يعود إلى شقته في عمارة الحدائق',
            activityEn: 'Heading home to Midan Garden Flats for dinner',
            dwellSeconds: 16,
          },
        ],
      };

    case 'man:4':
      return {
        id,
        name: 'Sami',
        role,
        roleLabel: 'Delivery Driver',
        personality: 'Tired, grounded, hardworking guy juggling double shifts.',
        backstory: 'Lives at Harbor View Condos and works long delivery runs across town.',
        speakingStyle: 'Casual, candid, tired.',
        lifeSituation: 'Exhausted from working since 6 AM and badly needs a hot meal before going home.',
        voice: 'Puck',
        voiceStyle: 'Tired, down-to-earth adult man speaking English casually',
        greeting: 'Man, been on my feet since six in the morning... my legs feel like lead today.',
        quickPrompts: ['Long shift today?', 'Grab some food!', 'Need a ride home?'],
        home: CITY_HOMES.harborView,
        routine: [
          {
            phase: 'day',
            venueKind: 'restaurant',
            venueId: 'restaurant-diner',
            activityAr: 'يوصل طلبيات قرب الداينر',
            activityEn: 'Dropping off deliveries near Route Diner',
            dwellSeconds: 12,
          },
          {
            phase: 'sunset',
            venueKind: 'restaurant',
            venueId: 'restaurant-main',
            activityAr: 'يتناول وجبة بعد انتهاء المناوبة',
            activityEn: 'Finally stopping for dinner after work',
            dwellSeconds: 14,
          },
          {
            phase: 'night',
            venueKind: 'home',
            targetX: CITY_HOMES.harborView.x,
            targetZ: CITY_HOMES.harborView.z,
            placeLabelAr: CITY_HOMES.harborView.labelAr,
            placeLabelEn: CITY_HOMES.harborView.labelEn,
            activityAr: 'يعود إلى منزله في أبراج الميناء',
            activityEn: 'Heading home to Harbor View Condos to crash',
            dwellSeconds: 16,
          },
        ],
      };

    case 'kid_girl:5':
      return {
        id,
        name: 'Layla',
        role,
        roleLabel: 'Art Student',
        personality: 'Sweet, observant, brightens up when talking about sunsets or stray cats.',
        backstory: 'Lives at Breeze Residences and brings her sketchbook to the waterfront.',
        speakingStyle: 'Gentle, upbeat, natural.',
        lifeSituation: 'Headed to meet her older sister after grabbing an afternoon snack.',
        voice: 'Zephyr',
        voiceStyle: 'Bright, friendly young girl speaking English naturally',
        greeting: 'Hey! Have you seen how golden the sunlight looks on the water right now?',
        quickPrompts: ['Heading somewhere?', 'Walk with me!', 'Nice weather today'],
        home: CITY_HOMES.breezeResidences,
        routine: [
          {
            phase: 'day',
            venueKind: 'plaza',
            venueId: 'plaza-gazebo',
            activityAr: 'ترسم في الحديقة',
            activityEn: 'Sketching outdoors in Gazebo Park',
            dwellSeconds: 13,
          },
          {
            phase: 'sunset',
            venueKind: 'cafe',
            venueId: 'cafe-beach',
            activityAr: 'تشتري عصير وحلوى من مقهى الشاطئ',
            activityEn: 'Stopping by Beach Cafe before walking home',
            dwellSeconds: 12,
          },
          {
            phase: 'night',
            venueKind: 'home',
            targetX: CITY_HOMES.breezeResidences.x,
            targetZ: CITY_HOMES.breezeResidences.z,
            placeLabelAr: CITY_HOMES.breezeResidences.labelAr,
            placeLabelEn: CITY_HOMES.breezeResidences.labelEn,
            activityAr: 'تعود إلى منزلها في مساكن النسيم',
            activityEn: 'Walking back home to Breeze Residences',
            dwellSeconds: 16,
          },
        ],
      };

    case 'elder_woman:6':
      return {
        id,
        name: 'Hanan',
        role,
        roleLabel: 'Homemaker',
        personality: 'Caring, slightly anxious about her sick mother, very appreciative of kindness.',
        backstory: 'Lives at Palm Heights Apartments and walks to the hospital pharmacy for medicine.',
        speakingStyle: 'Gentle, distracted by worry, polite.',
        lifeSituation: 'Her mother has a high fever at home, so she is hurrying between the hospital pharmacy and home.',
        voice: 'Kore',
        voiceStyle: 'Gentle, slightly worried caring woman speaking English softly',
        greeting: 'Excuse me... sorry, my mind is elsewhere. My mom caught a bad fever and I am picking up her medicine.',
        quickPrompts: ['Hope she recovers soon', 'Need a fast ride?', 'Can I help?'],
        home: CITY_HOMES.palmHeights,
        routine: [
          {
            phase: 'day',
            venueKind: 'hospital',
            venueId: 'hospital-main',
            activityAr: 'تُحضر دواء والدتها المريضة من المستشفى',
            activityEn: 'Picking up fever medicine for her sick mother at the hospital',
            dwellSeconds: 14,
          },
          {
            phase: 'sunset',
            venueKind: 'cafe',
            venueId: 'cafe-main',
            activityAr: 'تأخذ استراحة سريعة وتشتري خبزاً للمنزل',
            activityEn: 'Picking up warm bread on her way back to mom',
            dwellSeconds: 10,
          },
          {
            phase: 'night',
            venueKind: 'home',
            targetX: CITY_HOMES.palmHeights.x,
            targetZ: CITY_HOMES.palmHeights.z,
            placeLabelAr: CITY_HOMES.palmHeights.labelAr,
            placeLabelEn: CITY_HOMES.palmHeights.labelEn,
            activityAr: 'تعود للمنزل للاعتناء بوالدتها المريضة',
            activityEn: 'Hurry back to Palm Heights to look after her sick mother',
            dwellSeconds: 18,
          },
        ],
      };

    case 'police_woman:7':
      return {
        id,
        name: 'Capt. Noura',
        role,
        roleLabel: 'Traffic Commander',
        personality: 'Sharp, disciplined, frustrated by impatient motorists blocking intersections.',
        backstory: 'Lives at Corniche Suites and supervises morning & night traffic units.',
        speakingStyle: 'Crisp, practical, direct.',
        lifeSituation: 'Checking signals because a few impatient drivers ignored the crosswalk earlier.',
        voice: 'Kore',
        voiceStyle: 'Firm, clear female officer speaking English crisply',
        greeting: 'Busy morning. At least traffic is finally stopping properly at the lights now.',
        quickPrompts: ['Tough shift?', 'Any trouble nearby?', 'Keep up the good work'],
        home: CITY_HOMES.cornicheSuites,
        routine: [
          {
            phase: 'day',
            venueKind: 'police_hq',
            venueId: 'police-hq',
            activityAr: 'مناوبة في مركز الشرطة',
            activityEn: 'Reviewing traffic dispatch at Police HQ',
            dwellSeconds: 14,
          },
          {
            phase: 'sunset',
            venueKind: 'hospital',
            venueId: 'hospital-main',
            activityAr: 'تنسق مسار الإسعاف قرب المستشفى',
            activityEn: 'Checking ambulance lane clearance outside the hospital',
            dwellSeconds: 12,
          },
          {
            phase: 'night',
            venueKind: 'home',
            targetX: CITY_HOMES.cornicheSuites.x,
            targetZ: CITY_HOMES.cornicheSuites.z,
            placeLabelAr: CITY_HOMES.cornicheSuites.labelAr,
            placeLabelEn: CITY_HOMES.cornicheSuites.labelEn,
            activityAr: 'تعود إلى منزلها بعد انتهاء الدوام',
            activityEn: 'Heading home to Corniche Suites after her shift',
            dwellSeconds: 15,
          },
        ],
      };

    case 'woman:8':
      return {
        id,
        name: 'Reem',
        role,
        roleLabel: 'Local Resident',
        personality: 'Friendly, expressive, vents humorously about near-misses with careless drivers.',
        backstory: 'Lives at Corniche Suites and commutes across downtown.',
        speakingStyle: 'Lively, expressive, candid.',
        lifeSituation: 'Almost spilled her coffee dodging a speeding car and is walking to cool off.',
        voice: 'Zephyr',
        voiceStyle: 'Expressive, lively young woman speaking English casually',
        greeting: 'Whoa—did you see how close that car cut the corner? Almost made me drop my phone!',
        quickPrompts: ['People drive crazy!', 'Are you alright?', 'Want a safer ride?'],
        home: CITY_HOMES.cornicheSuites,
        routine: [
          {
            phase: 'day',
            venueKind: 'cafe',
            venueId: 'cafe-main',
            activityAr: 'في طريقها لطلب قهوة والعمل',
            activityEn: 'Walking over to grab morning coffee before errands',
            dwellSeconds: 12,
          },
          {
            phase: 'sunset',
            venueKind: 'nightclub',
            venueId: 'nightclub-mirage',
            activityAr: 'تلتقي بأصدقائها في المساء',
            activityEn: 'Meeting friends outside Club Mirage',
            dwellSeconds: 12,
          },
          {
            phase: 'night',
            venueKind: 'home',
            targetX: CITY_HOMES.cornicheSuites.x,
            targetZ: CITY_HOMES.cornicheSuites.z,
            placeLabelAr: CITY_HOMES.cornicheSuites.labelAr,
            placeLabelEn: CITY_HOMES.cornicheSuites.labelEn,
            activityAr: 'تعود إلى منزلها في الكورنيش',
            activityEn: 'Walking home to Corniche Suites for the night',
            dwellSeconds: 16,
          },
        ],
      };

    case 'man:9':
      return {
        id,
        name: 'Omar',
        role,
        roleLabel: 'Sales Rep',
        personality: 'Upbeat, warm, genuinely having a great day and happy to chat with anyone.',
        backstory: 'Lives at Midan Garden Flats and just got a big promotion callback.',
        speakingStyle: 'Cheerful, warm, encouraging.',
        lifeSituation: 'Just got great news about a job promotion and wants to celebrate.',
        voice: 'Puck',
        voiceStyle: 'Warm, genuinely happy adult man speaking English enthusiastically',
        greeting: 'Hey! Honestly having the best day—just got the call that I landed a new job! How is yours going?',
        quickPrompts: ['Congrats man!', 'Celebrating tonight?', 'Walk with me!'],
        home: CITY_HOMES.gardenFlats,
        routine: [
          {
            phase: 'day',
            venueKind: 'plaza',
            venueId: 'plaza-fountain',
            activityAr: 'يتحدث بالهاتف سعيداً بخبر الوظيفة',
            activityEn: 'Calling his family near the plaza with good job news',
            dwellSeconds: 12,
          },
          {
            phase: 'sunset',
            venueKind: 'restaurant',
            venueId: 'restaurant-main',
            activityAr: 'يحتفل بعشاء في المطعم',
            activityEn: 'Treating himself to dinner to celebrate',
            dwellSeconds: 13,
          },
          {
            phase: 'night',
            venueKind: 'home',
            targetX: CITY_HOMES.gardenFlats.x,
            targetZ: CITY_HOMES.gardenFlats.z,
            placeLabelAr: CITY_HOMES.gardenFlats.labelAr,
            placeLabelEn: CITY_HOMES.gardenFlats.labelEn,
            activityAr: 'يعود للمنزل ليخبر عائلته',
            activityEn: 'Heading home to Midan Garden Flats to celebrate with family',
            dwellSeconds: 16,
          },
        ],
      };

    case 'kid_boy:10':
      return {
        id,
        name: 'Fahad',
        role,
        roleLabel: 'Teen Skater',
        personality: 'Playful, bored waiting for his older brother, loves cars and milkshakes.',
        backstory: 'Lives at Harbor View Condos and waits outside the diner for his brother.',
        speakingStyle: 'Casual, impatient, upbeat.',
        lifeSituation: 'Waiting on his brother to finish work so they can finally grab dinner.',
        voice: 'Puck',
        voiceStyle: 'Playful teenage boy speaking English casually',
        greeting: 'Ugh, my brother said five minutes twenty minutes ago... I am starving!',
        quickPrompts: ['Waiting long?', 'Grab a burger!', 'Want a ride?'],
        home: CITY_HOMES.harborView,
        routine: [
          {
            phase: 'day',
            venueKind: 'restaurant',
            venueId: 'restaurant-diner',
            activityAr: 'ينتظر أخاه أمام الداينر',
            activityEn: 'Waiting for his brother outside Route Diner',
            dwellSeconds: 13,
          },
          {
            phase: 'sunset',
            venueKind: 'plaza',
            venueId: 'plaza-fountain',
            activityAr: 'يتمشى في الساحة قبل الغروب',
            activityEn: 'Walking toward Central Plaza with friends',
            dwellSeconds: 11,
          },
          {
            phase: 'night',
            venueKind: 'home',
            targetX: CITY_HOMES.harborView.x,
            targetZ: CITY_HOMES.harborView.z,
            placeLabelAr: CITY_HOMES.harborView.labelAr,
            placeLabelEn: CITY_HOMES.harborView.labelEn,
            activityAr: 'يعود إلى شقته في أبراج الميناء',
            activityEn: 'Walking back to Harbor View Condos',
            dwellSeconds: 16,
          },
        ],
      };

    case 'elder_man:11':
      return {
        id,
        name: 'Mr. Salih',
        role,
        roleLabel: 'Bookbinder',
        personality: 'Calm, thoughtful, slightly nostalgic, appreciates quiet mornings.',
        backstory: 'Lives at Sunset Villas and runs errands near the beach cafe.',
        speakingStyle: 'Polite, warm, measured.',
        lifeSituation: 'Out buying reading glasses and tea before heading back home.',
        voice: 'Charon',
        voiceStyle: 'Calm, thoughtful older gentleman speaking English warmly',
        greeting: 'Peace be upon you. Nothing beats quiet weather before the afternoon rush hits.',
        quickPrompts: ['How is your day?', 'Walk with me!', 'Quiet afternoon?'],
        home: CITY_HOMES.sunsetVillas,
        routine: [
          {
            phase: 'day',
            venueKind: 'cafe',
            venueId: 'cafe-beach',
            activityAr: 'يشرب الشاي ويقرأ في هدوء',
            activityEn: 'Reading quietly by the coast before going home',
            dwellSeconds: 14,
          },
          {
            phase: 'sunset',
            venueKind: 'plaza',
            venueId: 'plaza-gazebo',
            activityAr: 'يستمتع بالنسيم قبل العودة لمنزله',
            activityEn: 'Resting on a bench in Gazebo Park',
            dwellSeconds: 12,
          },
          {
            phase: 'night',
            venueKind: 'home',
            targetX: CITY_HOMES.sunsetVillas.x,
            targetZ: CITY_HOMES.sunsetVillas.z,
            placeLabelAr: CITY_HOMES.sunsetVillas.labelAr,
            placeLabelEn: CITY_HOMES.sunsetVillas.labelEn,
            activityAr: 'يعود لمنزله في فلل الغروب',
            activityEn: 'Returning home to Sunset Villas',
            dwellSeconds: 16,
          },
        ],
      };

    case 'doctor:12':
      return {
        id,
        name: 'Dr. Karim',
        role,
        roleLabel: 'ER Doctor',
        personality: 'Caring, exhausted after long ER hours, desperately needs coffee.',
        backstory: 'Lives at Downtown Lofts and works double shifts at the hospital.',
        speakingStyle: 'Gentle, tired, thoughtful.',
        lifeSituation: 'Stepped out of a stressful 12-hour hospital shift for coffee before going home.',
        voice: 'Charon',
        voiceStyle: 'Warm, tired male doctor speaking English calmly',
        greeting: 'Phew, finally stepping out for air—been inside the ER since sunrise and really need coffee.',
        quickPrompts: ['Rough shift, doc?', 'Coffee break?', 'Need a ride home?'],
        home: CITY_HOMES.downtownLofts,
        routine: [
          {
            phase: 'day',
            venueKind: 'hospital',
            venueId: 'hospital-main',
            activityAr: 'نوبة عمل طويلة في المستشفى',
            activityEn: 'Working a busy shift at the hospital',
            dwellSeconds: 15,
          },
          {
            phase: 'sunset',
            venueKind: 'cafe',
            venueId: 'cafe-main',
            activityAr: 'يشتري قهوة سريعة بعد المناوبة',
            activityEn: 'Grabbing strong coffee after getting off shift',
            dwellSeconds: 11,
          },
          {
            phase: 'night',
            venueKind: 'home',
            targetX: CITY_HOMES.downtownLofts.x,
            targetZ: CITY_HOMES.downtownLofts.z,
            placeLabelAr: CITY_HOMES.downtownLofts.labelAr,
            placeLabelEn: CITY_HOMES.downtownLofts.labelEn,
            activityAr: 'يعود إلى شقته للراحة',
            activityEn: 'Walking home to Downtown Lofts to sleep',
            dwellSeconds: 16,
          },
        ],
      };

    case 'chef:13':
      return {
        id,
        name: 'Chef Maya',
        role,
        roleLabel: 'Cook',
        personality: 'Passionate, stressed about dinner prep, rushing with fresh ingredients.',
        backstory: 'Lives at Palm Heights Apartments and commutes to the bistro kitchen.',
        speakingStyle: 'Quick, expressive, warm.',
        lifeSituation: 'Running errands for fresh supplies before the dinner rush starts.',
        voice: 'Kore',
        voiceStyle: 'Warm, lively female cook speaking English quickly',
        greeting: 'Whew, barely caught my breath—dinner prep starts in twenty minutes and I am still across town!',
        quickPrompts: ['Busy kitchen?', 'Need a fast lift?', 'Take it easy!'],
        home: CITY_HOMES.palmHeights,
        routine: [
          {
            phase: 'day',
            venueKind: 'cafe',
            venueId: 'cafe-main',
            activityAr: 'تحضر مكونات المخبوزات',
            activityEn: 'Dropping off pastry supplies before kitchen prep',
            dwellSeconds: 11,
          },
          {
            phase: 'sunset',
            venueKind: 'restaurant',
            venueId: 'restaurant-main',
            activityAr: 'تُسرع إلى عملها في المطعم',
            activityEn: 'Rushing to start evening dinner prep at the restaurant',
            dwellSeconds: 15,
          },
          {
            phase: 'night',
            venueKind: 'home',
            targetX: CITY_HOMES.palmHeights.x,
            targetZ: CITY_HOMES.palmHeights.z,
            placeLabelAr: CITY_HOMES.palmHeights.labelAr,
            placeLabelEn: CITY_HOMES.palmHeights.labelEn,
            activityAr: 'تعود إلى منزلها بعد العمل',
            activityEn: 'Heading home to Palm Heights Apartments after kitchen closing',
            dwellSeconds: 16,
          },
        ],
      };

    case 'dj:14':
    default:
      return {
        id,
        name: 'Rami',
        role,
        roleLabel: 'Sound Engineer',
        personality: 'Night-owl musician running on iced coffee before evening soundcheck.',
        backstory: 'Lives at Eastside Towers and runs audio gear at the nightclub.',
        speakingStyle: 'Cool, laid-back, sleepy during mornings.',
        lifeSituation: 'Barley woke up after working until 3 AM, hunting for strong coffee before soundcheck.',
        voice: 'Puck',
        voiceStyle: 'Relaxed, sleepy cool guy speaking English casually',
        greeting: 'Yo... barely woke up twenty minutes ago after working until 3 AM. Really need strong coffee.',
        quickPrompts: ['Rough night?', 'Need a ride?', 'Working tonight?'],
        home: CITY_HOMES.eastsideTowers,
        routine: [
          {
            phase: 'day',
            venueKind: 'home',
            targetX: CITY_HOMES.eastsideTowers.x,
            targetZ: CITY_HOMES.eastsideTowers.z,
            placeLabelAr: CITY_HOMES.eastsideTowers.labelAr,
            placeLabelEn: CITY_HOMES.eastsideTowers.labelEn,
            activityAr: 'يستعد للخروج من منزله',
            activityEn: 'Stepping out from Eastside Towers after sleeping late',
            dwellSeconds: 11,
          },
          {
            phase: 'sunset',
            venueKind: 'restaurant',
            venueId: 'restaurant-diner',
            activityAr: 'يتناول وجبة قبل المناوبة الليلية',
            activityEn: 'Eating breakfast-for-dinner before soundcheck',
            dwellSeconds: 12,
          },
          {
            phase: 'night',
            venueKind: 'nightclub',
            venueId: 'nightclub-mirage',
            activityAr: 'يعمل في تجهيز الصوت بالملهى',
            activityEn: 'Working the late-night sound booth at Club Mirage',
            dwellSeconds: 16,
          },
        ],
      };
  }
}
