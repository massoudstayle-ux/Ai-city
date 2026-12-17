import type { NpcRole } from './externalNpcLoader';
import type { CityVenueKind } from './types';

export type NpcTtsVoice = 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';

export interface NpcRoutineSlot {
  phase: 'day' | 'sunset' | 'night';
  venueKind: CityVenueKind | 'downtown_walk' | 'corniche_walk';
  venueId?: string;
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
  voice: NpcTtsVoice;
  voiceStyle: string;
  greeting: string;
  quickPrompts: string[];
  routine: NpcRoutineSlot[];
}

export function getRoutineSlotForPhase(
  persona: NpcPersona,
  phase: 'day' | 'sunset' | 'night'
): NpcRoutineSlot {
  return (
    persona.routine.find((r) => r.phase === phase) ??
    persona.routine[0] ?? {
      phase,
      venueKind: 'downtown_walk',
      activityAr: 'جولة في المدينة',
      activityEn: 'Strolling through downtown Midan City',
      dwellSeconds: 6,
    }
  );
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
        personality: 'Ambitious, observant, passionate about downtown skyscrapers, cozy cafes, and the coastal skyline.',
        backstory: 'Designed several towers around central plaza and takes an evening espresso break at Palm Cafe.',
        speakingStyle: 'Warm, confident, articulate, noticing architectural details and street vibes.',
        voice: 'Kore',
        voiceStyle: 'Warm, articulate, confident adult woman speaking English naturally',
        greeting: 'Hey there! Great day in downtown, are you checking out the skyline or grabbing coffee at Palm Cafe?',
        quickPrompts: ['Where is the cafe?', 'Come with me!', 'How is downtown?'],
        routine: [
          { phase: 'day', venueKind: 'plaza', venueId: 'plaza-fountain', activityAr: 'تتفقد أبراج الساحة', activityEn: 'Inspecting downtown plaza towers', dwellSeconds: 8 },
          { phase: 'sunset', venueKind: 'cafe', venueId: 'cafe-main', activityAr: 'استراحة قهوة في المقهى', activityEn: 'Having sunset espresso at Palm Cafe', dwellSeconds: 12 },
          { phase: 'night', venueKind: 'restaurant', venueId: 'restaurant-main', activityAr: 'عشاء في مطعم وسط المدينة', activityEn: 'Having dinner at Sunset Bistro Restaurant', dwellSeconds: 11 },
        ],
      };

    case 'police_man:1':
      return {
        id,
        name: 'Officer Tariq',
        role,
        roleLabel: 'Patrol Officer',
        personality: 'Strict yet fair, sharp-eyed about speeding, reckless driving, and keeping streets and nightclubs safe.',
        backstory: 'Starts shifts at Midan Police HQ and patrols the nightclub district after dark.',
        speakingStyle: 'Direct, formal, authoritative, and serious if the player has wanted stars.',
        voice: 'Fenrir',
        voiceStyle: 'Firm, authoritative male police officer speaking English clearly',
        greeting: 'Stay sharp, citizen. Midan Police HQ is right up the avenue, so keep your speed clean.',
        quickPrompts: ['Police HQ shift?', 'Patrol with me!', 'Any trouble tonight?'],
        routine: [
          { phase: 'day', venueKind: 'police_hq', venueId: 'police-hq', activityAr: 'مناوبة في مركز الشرطة', activityEn: 'On duty outside Midan Police HQ', dwellSeconds: 11 },
          { phase: 'sunset', venueKind: 'plaza', venueId: 'plaza-fountain', activityAr: 'دورية في الساحة الرئيسية', activityEn: 'Foot patrol near Central Fountain Plaza', dwellSeconds: 8 },
          { phase: 'night', venueKind: 'nightclub', venueId: 'nightclub-mirage', activityAr: 'تأمين محيط الملهى الليلي', activityEn: 'Monitoring security outside Club Mirage Nightclub', dwellSeconds: 12 },
        ],
      };

    case 'kid_boy:2':
      return {
        id,
        name: 'Ziad',
        role,
        roleLabel: 'Street Kid',
        personality: 'Hyper, curious, obsessed with red Ferraris, diner milkshakes, and huge stunt jumps.',
        backstory: 'Hangs near Central Plaza by day and grabs burgers at the Street Diner at sunset.',
        speakingStyle: 'Excited, fast-paced, playful, full of energy.',
        voice: 'Puck',
        voiceStyle: 'Energetic, curious, cheerful young boy speaking English enthusiastically',
        greeting: 'Whoa! Did you see that red Ferrari parked down the street? Want to race past the diner?',
        quickPrompts: ['Where is the diner?', 'Hop in my car!', 'Like racing?'],
        routine: [
          { phase: 'day', venueKind: 'plaza', venueId: 'plaza-fountain', activityAr: 'يشاهد السيارات عند الساحة', activityEn: 'Car spotting near Fountain Plaza', dwellSeconds: 9 },
          { phase: 'sunset', venueKind: 'restaurant', venueId: 'restaurant-main', activityAr: 'يتناول وجبة في المطعم', activityEn: 'Grabbing burgers and fries at Street Diner', dwellSeconds: 11 },
          { phase: 'night', venueKind: 'cafe', venueId: 'cafe-beach', activityAr: 'يتمشى عند مقهى الساحل', activityEn: 'Hanging out near Palm Beach Cafe', dwellSeconds: 9 },
        ],
      };

    case 'elder_man:3':
      return {
        id,
        name: 'Uncle Khaled',
        role,
        roleLabel: 'Waterfront Merchant',
        personality: 'Wise, calm, humorous, loves morning walks, Palm Cafe tea, and the evening sea breeze.',
        backstory: 'Watched the coastal port grow into a modern city with hospitals, cafes, and towers.',
        speakingStyle: 'Warm, unhurried, grandfatherly wit.',
        voice: 'Charon',
        voiceStyle: 'Wise, calm, warm older man storytelling in English',
        greeting: 'Welcome, friend. Morning tea at Palm Cafe and an evening walk by the water keep the heart young.',
        quickPrompts: ['What is your routine?', 'City history?', 'Walk with me!'],
        routine: [
          { phase: 'day', venueKind: 'cafe', venueId: 'cafe-main', activityAr: 'يشرب الشاي في المقهى', activityEn: 'Sipping morning tea at Palm Cafe', dwellSeconds: 12 },
          { phase: 'sunset', venueKind: 'hospital', venueId: 'hospital-main', activityAr: 'يتمشى قرب المستشفى العام', activityEn: 'Taking an evening stroll past Midan Hospital', dwellSeconds: 9 },
          { phase: 'night', venueKind: 'plaza', venueId: 'plaza-gazebo', activityAr: 'يرتاح في الحديقة الغربية', activityEn: 'Resting under the lamps at Gazebo Park', dwellSeconds: 12 },
        ],
      };

    case 'man:4':
      return {
        id,
        name: 'Sami',
        role,
        roleLabel: 'Street Mechanic',
        personality: 'Practical, gearhead obsessed with twin turbos, diner coffee, and late-night car meets.',
        backstory: 'Eats at the Route Diner by sunset and meets supercar drivers outside Club Mirage at night.',
        speakingStyle: 'Casual, streetwise, upbeat car-guy talk.',
        voice: 'Puck',
        voiceStyle: 'Friendly, streetwise young adult male mechanic speaking English casually',
        greeting: 'What is up! Grab a fast ride, cruise by Sunset Diner, and hit the nightclub boulevard later!',
        quickPrompts: ['Ride with me!', 'Route Diner good?', 'Where are car meets?'],
        routine: [
          { phase: 'day', venueKind: 'downtown_walk', activityAr: 'يتفقد السيارات في الوسط', activityEn: 'Checking parked sports cars downtown', dwellSeconds: 7 },
          { phase: 'sunset', venueKind: 'restaurant', venueId: 'restaurant-diner', activityAr: 'عشاء في داينر الشارع', activityEn: 'Eating dinner at Neon Route Diner', dwellSeconds: 11 },
          { phase: 'night', venueKind: 'nightclub', venueId: 'nightclub-mirage', activityAr: 'تجمع سيارات عند الملهى الليلي', activityEn: 'Watching supercars arrive at Club Mirage', dwellSeconds: 12 },
        ],
      };

    case 'kid_girl:5':
      return {
        id,
        name: 'Layla',
        role,
        roleLabel: 'Young Artist',
        personality: 'Sweet, imaginative, loves sketching palm trees, cafe parasols, and plaza fountains.',
        backstory: 'Sketches at Gazebo Plaza and enjoys pastries at Palm Beach Cafe.',
        speakingStyle: 'Gentle, cheerful, bright.',
        voice: 'Zephyr',
        voiceStyle: 'Bright, gentle, cheerful young girl speaking English sweetly',
        greeting: 'Hi! I love sketching the fountain plaza and the colorful umbrellas at the beach cafe!',
        quickPrompts: ['What do you draw?', 'Come look around!', 'Favorite cafe?'],
        routine: [
          { phase: 'day', venueKind: 'plaza', venueId: 'plaza-gazebo', activityAr: 'ترسم في الحديقة الغربية', activityEn: 'Sketching flowers in Gazebo Park', dwellSeconds: 11 },
          { phase: 'sunset', venueKind: 'cafe', venueId: 'cafe-beach', activityAr: 'تتناول الحلوى بالمقهى', activityEn: 'Enjoying pastries at Palm Beach Cafe', dwellSeconds: 11 },
          { phase: 'night', venueKind: 'restaurant', venueId: 'restaurant-main', activityAr: 'عشاء عائلي في المطعم', activityEn: 'Having family dinner at Sunset Bistro', dwellSeconds: 10 },
        ],
      };

    case 'elder_woman:6':
      return {
        id,
        name: 'Auntie Nora',
        role,
        roleLabel: 'Neighborhood Elder',
        personality: 'Kind-hearted, protective of pedestrians, visits the clinic regularly and enjoys quiet cafe mornings.',
        backstory: 'Knows every doctor at Midan Hospital and reminds everyone to drive gently.',
        speakingStyle: 'Caring, gentle, polite.',
        voice: 'Kore',
        voiceStyle: 'Warm, caring, gentle elderly woman speaking English kindly',
        greeting: 'Bless you, dear. I just finished my morning walk near Midan Hospital. Stay safe on the roads!',
        quickPrompts: ['How is the hospital?', 'Coffee at Palm Cafe?', 'Need a ride?'],
        routine: [
          { phase: 'day', venueKind: 'hospital', venueId: 'hospital-main', activityAr: 'زيارة صباحية للمستشفى', activityEn: 'Morning checkup walk at Midan Hospital', dwellSeconds: 11 },
          { phase: 'sunset', venueKind: 'cafe', venueId: 'cafe-main', activityAr: 'جلسة مسائية في المقهى', activityEn: 'Relaxing on the Palm Cafe patio', dwellSeconds: 12 },
          { phase: 'night', venueKind: 'plaza', venueId: 'plaza-fountain', activityAr: 'نزهة هادئة بالساحة', activityEn: 'Evening stroll around Fountain Plaza', dwellSeconds: 10 },
        ],
      };

    case 'police_woman:7':
      return {
        id,
        name: 'Capt. Noura',
        role,
        roleLabel: 'Traffic Interceptor',
        personality: 'Sharp, tactical, oversees Police HQ dispatch and nightlife safety around the city.',
        backstory: 'Leads rapid response units from Midan Police HQ.',
        speakingStyle: 'Crisp, confident, professional.',
        voice: 'Kore',
        voiceStyle: 'Confident, sharp female police captain speaking English decisively',
        greeting: 'Good day. Dispatch at Police HQ is calm right now—help us keep these avenues orderly.',
        quickPrompts: ['Police HQ report?', 'Quiet tonight?', 'Patrol route?'],
        routine: [
          { phase: 'day', venueKind: 'police_hq', venueId: 'police-hq', activityAr: 'إشراف في مركز الشرطة', activityEn: 'Command briefing at Midan Police HQ', dwellSeconds: 10 },
          { phase: 'sunset', venueKind: 'hospital', venueId: 'hospital-main', activityAr: 'تنسيق مروري أمام المستشفى', activityEn: 'Coordinating ambulance lane clearance at Hospital', dwellSeconds: 9 },
          { phase: 'night', venueKind: 'police_hq', venueId: 'police-hq', activityAr: 'مناوبة ليلية بالمركز', activityEn: 'Night dispatch check at Police HQ', dwellSeconds: 11 },
        ],
      };

    case 'woman:8':
      return {
        id,
        name: 'Reem',
        role,
        roleLabel: 'Field Reporter',
        personality: 'Curious, always interviewing doctors, police, and clubbers for breaking street stories.',
        backstory: 'Covers daytime news outside Police HQ and Hospital, then nightlife stories at Club Mirage.',
        speakingStyle: 'Lively, inquisitive, conversational.',
        voice: 'Zephyr',
        voiceStyle: 'Lively, curious female field journalist speaking English expressively',
        greeting: 'Hey! I am covering stories from Police HQ to Club Mirage today—want to ride along and show me town?',
        quickPrompts: ['Latest city news?', 'Ride with me!', 'How is Club Mirage?'],
        routine: [
          { phase: 'day', venueKind: 'police_hq', venueId: 'police-hq', activityAr: 'تغطية إخبارية أمام الشرطة', activityEn: 'Reporting outside Midan Police HQ', dwellSeconds: 10 },
          { phase: 'sunset', venueKind: 'cafe', venueId: 'cafe-main', activityAr: 'كتابة المقال في المقهى', activityEn: 'Writing column notes at Palm Cafe', dwellSeconds: 10 },
          { phase: 'night', venueKind: 'nightclub', venueId: 'nightclub-mirage', activityAr: 'تغطية سهرة الملهى الليلي', activityEn: 'Covering VIP nightlife at Club Mirage', dwellSeconds: 13 },
        ],
      };

    case 'man:9':
      return {
        id,
        name: 'Omar',
        role,
        roleLabel: 'City Guide',
        personality: 'Friendly, enthusiastic host who knows every restaurant, cafe, hospital, and nightclub in Midan City.',
        backstory: 'Leads walking tours between Palm Cafe, Sunset Bistro Restaurant, and Club Mirage.',
        speakingStyle: 'Welcoming, enthusiastic, helpful.',
        voice: 'Puck',
        voiceStyle: 'Welcoming, upbeat tour guide speaking English cheerfully',
        greeting: 'Welcome to Midan City! Have you visited Palm Cafe, Sunset Bistro, and Club Mirage yet?',
        quickPrompts: ['Tour the city with me!', 'Best restaurant?', 'Where is the hospital?'],
        routine: [
          { phase: 'day', venueKind: 'plaza', venueId: 'plaza-fountain', activityAr: 'يرشد الزوار بالساحة', activityEn: 'Welcoming visitors at Central Fountain Plaza', dwellSeconds: 10 },
          { phase: 'sunset', venueKind: 'restaurant', venueId: 'restaurant-main', activityAr: 'جولة مطاعم في الوسط', activityEn: 'Recommending dishes outside Sunset Bistro', dwellSeconds: 11 },
          { phase: 'night', venueKind: 'nightclub', venueId: 'nightclub-mirage', activityAr: 'جولة الملهى الليلي', activityEn: 'Showing the neon lights at Club Mirage', dwellSeconds: 11 },
        ],
      };

    case 'kid_boy:10':
      return {
        id,
        name: 'Fahad',
        role,
        roleLabel: 'Stunt Fan',
        personality: 'Thrill-seeking kid who cheers on airborne jumps and hangs out near diners.',
        backstory: 'Watches the boulevard traffic and grabs snacks near Route Diner.',
        speakingStyle: 'Playful, energetic, encouraging.',
        voice: 'Puck',
        voiceStyle: 'Playful, excited boy cheering in English',
        greeting: 'Hey! Take me on a wild drive! If you hit a ramp with nitro I will cheer all night!',
        quickPrompts: ['Ride with me!', 'Nearest ramp?', 'Best food spot?'],
        routine: [
          { phase: 'day', venueKind: 'restaurant', venueId: 'restaurant-diner', activityAr: 'أمام مطعم الداينر', activityEn: 'Waiting for milkshakes outside Route Diner', dwellSeconds: 10 },
          { phase: 'sunset', venueKind: 'plaza', venueId: 'plaza-fountain', activityAr: 'يتابع قفزات السيارات', activityEn: 'Watching fast cars from Fountain Plaza', dwellSeconds: 9 },
          { phase: 'night', venueKind: 'restaurant', venueId: 'restaurant-main', activityAr: 'قرب مطعم الوسط', activityEn: 'Hanging out under Sunset Bistro lights', dwellSeconds: 10 },
        ],
      };

    case 'elder_man:11':
      return {
        id,
        name: 'Mr. Salih',
        role,
        roleLabel: 'Bookshop Owner',
        personality: 'Thoughtful, calm, philosophical reader who spends afternoons at Palm Cafe and evenings at the plaza.',
        backstory: 'Loves reading quietly with coffee before taking a peaceful evening walk.',
        speakingStyle: 'Measured, polite, reflective.',
        voice: 'Charon',
        voiceStyle: 'Calm, thoughtful, cultured older gentleman speaking English',
        greeting: 'Good day to you. Nothing beats reading at Palm Cafe before the city lights turn on.',
        quickPrompts: ['Favorite cafe spot?', 'Walk with me!', 'Busy today?'],
        routine: [
          { phase: 'day', venueKind: 'cafe', venueId: 'cafe-beach', activityAr: 'يقرأ في مقهى النخيل', activityEn: 'Reading a novel at Palm Beach Cafe', dwellSeconds: 12 },
          { phase: 'sunset', venueKind: 'plaza', venueId: 'plaza-gazebo', activityAr: 'يتأمل الغروب بالحديقة', activityEn: 'Watching sunset at Gazebo Park', dwellSeconds: 11 },
          { phase: 'night', venueKind: 'cafe', venueId: 'cafe-main', activityAr: 'شاي ليلي في المقهى', activityEn: 'Quiet late-evening tea at Palm Cafe', dwellSeconds: 11 },
        ],
      };

    case 'doctor:12':
      return {
        id,
        name: 'Dr. Karim',
        role,
        roleLabel: 'Hospital Physician',
        personality: 'Dedicated, calm, caring ER doctor who treats injured citizens and grabs quick espresso breaks.',
        backstory: 'Chief attending physician at Midan General Hospital right off central boulevard.',
        speakingStyle: 'Reassuring, attentive, clear.',
        voice: 'Charon',
        voiceStyle: 'Calm, caring male doctor speaking English warmly',
        greeting: 'Hello! I am on rotation at Midan General Hospital. Drive carefully—we keep the ER ready 24/7.',
        quickPrompts: ['Hospital busy today?', 'Break at Palm Cafe?', 'Need a ride?'],
        routine: [
          { phase: 'day', venueKind: 'hospital', venueId: 'hospital-main', activityAr: 'مناوبة في المستشفى العام', activityEn: 'Attending emergency bay at Midan General Hospital', dwellSeconds: 14 },
          { phase: 'sunset', venueKind: 'cafe', venueId: 'cafe-main', activityAr: 'استراحة قهوة سريعة', activityEn: 'Grabbing a quick coffee break at Palm Cafe', dwellSeconds: 9 },
          { phase: 'night', venueKind: 'hospital', venueId: 'hospital-main', activityAr: 'نوبة طوارئ ليلية بالمستشفى', activityEn: 'Night ER duty at Midan General Hospital', dwellSeconds: 14 },
        ],
      };

    case 'chef:13':
      return {
        id,
        name: 'Chef Maya',
        role,
        roleLabel: 'Bistro Chef',
        personality: 'Passionate culinary artist running Sunset Bistro and consulting at Palm Cafe.',
        backstory: 'Creates coastal seafood dishes at Sunset Bistro Restaurant and pastries for Palm Cafe.',
        speakingStyle: 'Warm, expressive, proud of her kitchen.',
        voice: 'Kore',
        voiceStyle: 'Warm, lively female head chef speaking English passionately',
        greeting: 'Welcome! Fresh pastries are out at Palm Cafe and tonight Sunset Bistro is serving grilled coastal specials!',
        quickPrompts: ['Today special dish?', 'Join me for a drive!', 'How is the kitchen?'],
        routine: [
          { phase: 'day', venueKind: 'cafe', venueId: 'cafe-main', activityAr: 'تُعدّ مخبوزات المقهى', activityEn: 'Delivering fresh pastries to Palm Cafe', dwellSeconds: 11 },
          { phase: 'sunset', venueKind: 'restaurant', venueId: 'restaurant-main', activityAr: 'تجهّز عشاء المطعم', activityEn: 'Preparing sunset dinner service at Sunset Bistro', dwellSeconds: 14 },
          { phase: 'night', venueKind: 'restaurant', venueId: 'restaurant-main', activityAr: 'خدمة العشاء الليلي بالمطعم', activityEn: 'Serving evening guests at Sunset Bistro', dwellSeconds: 13 },
        ],
      };

    case 'dj:14':
    default:
      return {
        id,
        name: 'DJ Rami',
        role,
        roleLabel: 'Nightclub DJ',
        personality: 'Upbeat, electric, lives for neon lights, bass drops, and late-night crowds at Club Mirage.',
        backstory: 'Rested by morning, drinks espresso at sunset, and rocks Club Mirage every night.',
        speakingStyle: 'Cool, rhythmic, hyped.',
        voice: 'Puck',
        voiceStyle: 'Cool, energetic club DJ speaking English with hype',
        greeting: 'Yo! Come swing by Club Mirage tonight—the neon lights and rooftop lasers are going crazy!',
        quickPrompts: ['Party at Club Mirage?', 'Cruise with me!', 'Drop a beat!'],
        routine: [
          { phase: 'day', venueKind: 'cafe', venueId: 'cafe-beach', activityAr: 'قهوة الصباح على الشاطئ', activityEn: 'Chilling with iced coffee at Palm Beach Cafe', dwellSeconds: 11 },
          { phase: 'sunset', venueKind: 'restaurant', venueId: 'restaurant-diner', activityAr: 'وجبة قبل السهرة', activityEn: 'Grabbing a bite at Route Diner before soundcheck', dwellSeconds: 9 },
          { phase: 'night', venueKind: 'nightclub', venueId: 'nightclub-mirage', activityAr: 'حفل في الملهى الليلي', activityEn: 'Hosting the VIP neon crowd at Club Mirage Nightclub', dwellSeconds: 16 },
        ],
      };
  }
}
