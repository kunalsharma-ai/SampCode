/**
 * Brand + Audience + Topic design engine (Kunal, 2027-01-02, ADR 0102).
 *
 * A survey can be sent for one research panel (Turn2Opinion, MyFrequentRewards or MyHealthOpinions), to one of
 * that panel's audiences, about one research topic. From those three choices the respondent screens get:
 * the panel's own logo and colours, a look that suits the audience, and topic pictures, section visuals and
 * answer icons. The brands, names, colours, websites and support addresses below come from the panels' own
 * repositories (kunalsharma-ai/turn2opinion, MFR, MHO); the logos are in survey-renderer/brand-assets.
 *
 * Presentation only: nothing here changes questions, answer codes, logic or data. A survey without a panel and
 * with the "general" topic looks exactly as before.
 */
import { z } from 'zod';
import type { Theme } from './index.js';

// ---------------------------------------------------------------------------------------------------------------
// Panels and audiences
// ---------------------------------------------------------------------------------------------------------------

export const PANEL_IDS = ['t2o', 'mfr', 'mho'] as const;
export type PanelId = (typeof PANEL_IDS)[number];

/** How an audience's screens feel: drives fonts, corners, cards and the welcome layout chosen by "Automatic". */
export type AudienceTone = 'friendly' | 'corporate' | 'rewarding' | 'clinical' | 'caring';

export interface PanelAudience {
  id: string;
  name: string;
  /** One line for the studio picker. */
  description: string;
  tone: AudienceTone;
  /** Buttons, selected answers, progress. */
  accent: string;
  /** Highlights and gradients. */
  accent2: string;
  /** Headings and text. */
  ink: string;
  /** Page background tint. */
  soft: string;
  font: Theme['font'];
  /** What respondents in this audience are called in greetings and emails ("Hi there" when no name). */
  greeting: string;
}

export interface PanelBrand {
  id: PanelId;
  /** The panel's name as it writes it. */
  name: string;
  /** Short name used in the studio (T2O, MFR, MHO). */
  short: string;
  website: string;
  supportEmail: string;
  /** Served by the runtime, studio and phone app at /survey-brands/ (copied from survey-renderer/brand-assets). */
  logo: string;
  /** PNG copy for emails (many mail apps cannot show WebP). */
  logoPng: string;
  /** Alternative text of the logo. */
  logoAlt: string;
  /** The panel's own tagline, where it has one (from its website). */
  tagline?: string;
  audiences: PanelAudience[];
}

export const PANEL_BRANDS: Record<PanelId, PanelBrand> = {
  t2o: {
    id: 't2o',
    name: 'Turn2Opinion',
    short: 'T2O',
    website: 'https://www.turn2opinion.com',
    supportEmail: 'support@turn2opinion.com',
    logo: '/survey-brands/t2o-logo.webp',
    logoPng: '/survey-brands/t2o-logo.png',
    logoAlt: 'Turn2Opinion',
    audiences: [
      {
        id: 'consumer',
        name: 'Consumer panel',
        description: 'Everyday consumers: friendly, warm and easy going.',
        tone: 'friendly',
        accent: '#1f5bff',
        accent2: '#e2802a',
        ink: '#0e1b4d',
        soft: '#f3f6ff',
        font: 'poppins',
        greeting: 'there',
      },
      {
        id: 'business',
        name: 'Business panel',
        description: 'Professionals and decision makers: calm, corporate and precise.',
        tone: 'corporate',
        accent: '#24356f',
        accent2: '#1f5bff',
        ink: '#0e1b4d',
        soft: '#f4f6fb',
        font: 'inter',
        greeting: 'there',
      },
    ],
  },
  mfr: {
    id: 'mfr',
    name: 'MyFrequentRewards',
    short: 'MFR',
    website: 'https://www.myfrequentrewards.com',
    supportEmail: 'support@myfrequentrewards.com',
    logo: '/survey-brands/mfr-logo.webp',
    logoPng: '/survey-brands/mfr-logo.png',
    logoAlt: 'MyFrequentRewards',
    tagline: 'Rewarding Loyalty. Enriching Everyday.',
    audiences: [
      {
        id: 'rewards',
        name: 'Rewards members',
        description: 'MyFrequentRewards members: bright, rewarding and upbeat.',
        tone: 'rewarding',
        accent: '#e8590c',
        accent2: '#0b1e5b',
        ink: '#0b1e5b',
        soft: '#fff7ef',
        font: 'montserrat',
        greeting: 'there',
      },
    ],
  },
  mho: {
    id: 'mho',
    name: 'MyHealthOpinions',
    short: 'MHO',
    website: 'https://www.myhealthopinions.com',
    supportEmail: 'support@myhealthopinions.com',
    logo: '/survey-brands/mho-logo.webp',
    logoPng: '/survey-brands/mho-logo.png',
    logoAlt: 'MyHealthOpinions',
    audiences: [
      {
        id: 'hcp',
        name: 'Healthcare professionals',
        description: 'Doctors, nurses and pharmacists: clinical, precise and respectful of time.',
        tone: 'clinical',
        accent: '#0b1b3f',
        accent2: '#14b8a6',
        ink: '#0b1b3f',
        soft: '#f4f7fc',
        font: 'source-sans',
        greeting: 'Doctor',
      },
      {
        id: 'healthcare',
        name: 'Healthcare panel',
        description: 'People sharing health experiences: clear, trustworthy and calm.',
        tone: 'clinical',
        accent: '#0d5cc7',
        accent2: '#ff7a00',
        ink: '#10243e',
        soft: '#f1f6fd',
        font: 'open-sans',
        greeting: 'there',
      },
      {
        id: 'patient',
        name: 'Patients',
        description: 'Patients sharing their journey: gentle, reassuring and simple.',
        tone: 'caring',
        accent: '#0e7490',
        accent2: '#22a3b8',
        ink: '#0e3a4a',
        soft: '#f0f9fb',
        font: 'nunito',
        greeting: 'there',
      },
      {
        id: 'caregiver',
        name: 'Caregivers',
        description: 'People caring for a loved one: warm, kind and supportive.',
        tone: 'caring',
        accent: '#a61e5b',
        accent2: '#d63370',
        ink: '#4a1942',
        soft: '#fff8f4',
        font: 'lato',
        greeting: 'there',
      },
      {
        id: 'team',
        name: 'Healthcare teams',
        description: 'Hospital, clinic and pharmacy teams: organised, professional and modern.',
        tone: 'corporate',
        accent: '#0d5cc7',
        accent2: '#14b8a6',
        ink: '#0b1b3f',
        soft: '#f3f7fc',
        font: 'inter',
        greeting: 'there',
      },
    ],
  },
};

/** The panel brand of a survey, or null when it has none. */
export function panelBrand(panel: string | undefined): PanelBrand | null {
  return panel && panel in PANEL_BRANDS ? PANEL_BRANDS[panel as PanelId] : null;
}

/** The chosen audience of a panel; the panel's first audience when the stored one is not the panel's. */
export function panelAudience(panel: string | undefined, audience: string | undefined): PanelAudience | null {
  const brand = panelBrand(panel);
  if (!brand) return null;
  return brand.audiences.find((a) => a.id === audience) ?? brand.audiences[0]!;
}

// ---------------------------------------------------------------------------------------------------------------
// Topics
// ---------------------------------------------------------------------------------------------------------------

export const TOPIC_IDS = [
  'general',
  'healthcare',
  'pharma',
  'automotive',
  'travel',
  'technology',
  'finance',
  'consumer',
  'retail',
  'food',
  'education',
  'real-estate',
  'telecom',
  'energy',
  'manufacturing',
  'hr',
  'media',
  'agriculture',
  'logistics',
  'professional',
] as const;
export type TopicId = (typeof TOPIC_IDS)[number];

export interface SurveyTopic {
  id: TopicId;
  name: string;
  /** Main picture of the topic (an icon id of the survey icon set, see SURVEY_ICON_IDS). */
  icon: string;
  /** Pictures around the main one in the welcome hero, and the faint pattern behind the survey. */
  motifs: string[];
  /** Section pictures, used in turn for sections without their own picture. */
  sections: string[];
  /** Small label on the welcome page ("Healthcare research"). */
  label: string;
}

export const SURVEY_TOPICS: Record<TopicId, SurveyTopic> = {
  general: {
    id: 'general',
    name: 'General',
    icon: 'message-square-text',
    motifs: ['clipboard-list', 'lightbulb', 'users', 'sparkles'],
    sections: ['clipboard-list', 'user', 'lightbulb', 'target', 'sparkles'],
    label: 'Research survey',
  },
  healthcare: {
    id: 'healthcare',
    name: 'Healthcare',
    icon: 'heart-pulse',
    motifs: ['stethoscope', 'hospital', 'pill', 'activity', 'shield-plus'],
    sections: ['stethoscope', 'clipboard-plus', 'heart-pulse', 'pill', 'monitor-smartphone', 'telescope'],
    label: 'Healthcare research',
  },
  pharma: {
    id: 'pharma',
    name: 'Pharmaceuticals',
    icon: 'pill',
    motifs: ['flask-conical', 'microscope', 'syringe', 'tablets', 'dna'],
    sections: ['flask-conical', 'pill', 'microscope', 'target', 'book-open'],
    label: 'Pharmaceutical research',
  },
  automotive: {
    id: 'automotive',
    name: 'Automotive',
    icon: 'car',
    motifs: ['battery-charging', 'gauge', 'plug-zap', 'route', 'cog'],
    sections: ['car', 'battery-charging', 'gauge', 'cpu', 'route', 'plug-zap'],
    label: 'Automotive research',
  },
  travel: {
    id: 'travel',
    name: 'Travel and tourism',
    icon: 'plane',
    motifs: ['tree-palm', 'mountain', 'luggage', 'compass', 'hotel'],
    sections: ['compass', 'plane', 'hotel', 'map', 'camera', 'luggage'],
    label: 'Travel research',
  },
  technology: {
    id: 'technology',
    name: 'Technology',
    icon: 'cpu',
    motifs: ['smartphone', 'cloud', 'sparkles', 'wifi', 'code'],
    sections: ['cpu', 'smartphone', 'cloud', 'shield', 'sparkles', 'chart-column'],
    label: 'Technology research',
  },
  finance: {
    id: 'finance',
    name: 'Finance',
    icon: 'landmark',
    motifs: ['trending-up', 'credit-card', 'piggy-bank', 'wallet', 'coins'],
    sections: ['landmark', 'wallet', 'trending-up', 'credit-card', 'shield', 'piggy-bank'],
    label: 'Financial research',
  },
  consumer: {
    id: 'consumer',
    name: 'Consumer',
    icon: 'shopping-bag',
    motifs: ['heart', 'star', 'gift', 'tag', 'smile'],
    sections: ['user', 'shopping-bag', 'heart', 'star', 'gift', 'sparkles'],
    label: 'Consumer research',
  },
  retail: {
    id: 'retail',
    name: 'Retail',
    icon: 'store',
    motifs: ['shopping-cart', 'tag', 'package', 'credit-card', 'truck'],
    sections: ['store', 'shopping-cart', 'tag', 'package', 'star'],
    label: 'Retail research',
  },
  food: {
    id: 'food',
    name: 'Food and beverages',
    icon: 'utensils',
    motifs: ['coffee', 'apple', 'cup-soda', 'chef-hat', 'pizza'],
    sections: ['utensils', 'coffee', 'apple', 'chef-hat', 'shopping-basket'],
    label: 'Food and drink research',
  },
  education: {
    id: 'education',
    name: 'Education',
    icon: 'graduation-cap',
    motifs: ['book-open', 'school', 'lightbulb', 'pencil', 'library'],
    sections: ['graduation-cap', 'book-open', 'school', 'lightbulb', 'award'],
    label: 'Education research',
  },
  'real-estate': {
    id: 'real-estate',
    name: 'Real estate',
    icon: 'house',
    motifs: ['building', 'key-round', 'map-pin', 'landmark', 'sofa'],
    sections: ['house', 'building', 'map-pin', 'key-round', 'landmark'],
    label: 'Real estate research',
  },
  telecom: {
    id: 'telecom',
    name: 'Telecommunications',
    icon: 'signal',
    motifs: ['smartphone', 'wifi', 'phone', 'router', 'globe'],
    sections: ['signal', 'smartphone', 'wifi', 'headset', 'receipt'],
    label: 'Telecom research',
  },
  energy: {
    id: 'energy',
    name: 'Energy',
    icon: 'zap',
    motifs: ['sun', 'wind', 'battery-full', 'leaf', 'flame'],
    sections: ['zap', 'sun', 'wind', 'leaf', 'battery-full'],
    label: 'Energy research',
  },
  manufacturing: {
    id: 'manufacturing',
    name: 'Manufacturing',
    icon: 'factory',
    motifs: ['cog', 'hard-hat', 'wrench', 'package', 'bot'],
    sections: ['factory', 'cog', 'bot', 'hard-hat', 'package'],
    label: 'Manufacturing research',
  },
  hr: {
    id: 'hr',
    name: 'Human resources',
    icon: 'users',
    motifs: ['briefcase', 'handshake', 'graduation-cap', 'target', 'heart-handshake'],
    sections: ['users', 'briefcase', 'graduation-cap', 'heart-handshake', 'target'],
    label: 'Workplace research',
  },
  media: {
    id: 'media',
    name: 'Media and entertainment',
    icon: 'clapperboard',
    motifs: ['music', 'tv', 'gamepad-2', 'radio', 'ticket'],
    sections: ['tv', 'clapperboard', 'music', 'newspaper', 'gamepad-2'],
    label: 'Media research',
  },
  agriculture: {
    id: 'agriculture',
    name: 'Agriculture',
    icon: 'wheat',
    motifs: ['tractor', 'sprout', 'cloud-rain', 'sun', 'carrot'],
    sections: ['wheat', 'tractor', 'sprout', 'droplets', 'store'],
    label: 'Agriculture research',
  },
  logistics: {
    id: 'logistics',
    name: 'Logistics',
    icon: 'truck',
    motifs: ['package', 'container', 'warehouse', 'route', 'ship'],
    sections: ['truck', 'package', 'warehouse', 'route', 'timer'],
    label: 'Logistics research',
  },
  professional: {
    id: 'professional',
    name: 'Professional services',
    icon: 'briefcase',
    motifs: ['scale', 'calculator', 'lightbulb', 'handshake', 'file-text'],
    sections: ['briefcase', 'lightbulb', 'handshake', 'scale', 'file-text'],
    label: 'Professional services research',
  },
};

// ---------------------------------------------------------------------------------------------------------------
// Answer icons: meaningful icons from the answer text only (never random decoration)
// ---------------------------------------------------------------------------------------------------------------

type Rule = [RegExp, string];
const r = (words: string, icon: string): Rule => [new RegExp(`(?:^|[^a-z0-9])(?:${words})(?=$|[^a-z0-9])`, 'i'), icon];

/** Answers that mean the same in every topic. Checked first, so "Don't know" never gets a topic icon. */
const SPECIAL_RULES: Rule[] = [
  r('prefer not(?: to)?(?: say| answer)?|rather not say', 'eye-off'),
  r("don'?t know|do not know|not sure|unsure|no idea|can'?t say|cannot say", 'circle-help'),
  r('none of (?:these|the above)|none|nothing', 'ban'),
  r('other(?: \\(please specify\\))?|something else|others', 'ellipsis'),
];

/** Feelings, frequencies and channels: the same icon whatever the topic. */
const COMMON_RULES: Rule[] = [
  r('neither\\b.*\\bnor|neutral|indifferent', 'meh'),
  r('very dissatisfied|extremely dissatisfied', 'angry'),
  r('dissatisfied|unhappy', 'frown'),
  r('very satisfied|extremely satisfied|delighted', 'laugh'),
  r('satisfied|happy', 'smile'),
  r('strongly disagree|disagree', 'thumbs-down'),
  r('strongly agree|agree', 'thumbs-up'),
  [/^yes\b/i, 'check'],
  [/^no\b/i, 'x'],
  r('daily|every day|everyday', 'sun'),
  r('weekly|every week|once a week', 'calendar-days'),
  r('monthly|every month|once a month', 'calendar'),
  r('yearly|annually|once a year|every year', 'calendar-range'),
  r('rarely|occasionally|seldom', 'hourglass'),
  r('never', 'circle-off'),
  r('email|e-mail', 'mail'),
  r('phone call|telephone|by phone', 'phone'),
  r('sms|text message', 'message-square'),
  r('whatsapp|chat|messag(?:e|ing) app', 'message-circle'),
  r('social media|facebook|instagram|linkedin|twitter', 'message-circle'),
  r('search engine|google|search', 'search'),
  r('website|online|internet', 'globe'),
  r('in person|face to face|face-to-face', 'users'),
  r('friends?|family|word of mouth|recommendation', 'users'),
  r('tv|television', 'tv'),
  r('radio', 'radio'),
  r('newspapers?|magazines?|print', 'newspaper'),
  r('mobile app|app', 'smartphone'),
  r('full[- ]time|part[- ]time|employed|employee', 'briefcase'),
  r('self[- ]employed|freelancer?|business owner|own business', 'store'),
  r('student', 'graduation-cap'),
  r('retired', 'armchair'),
  r('unemployed|looking for work', 'search'),
  r('homemaker|stay at home', 'house'),
  r('ceo|owner|founder|director|executive|c-level|vice president|vp', 'crown'),
  r('manager|management|team lead', 'user-cog'),
];

const TOPIC_RULES: Partial<Record<TopicId, Rule[]>> = {
  automotive: [
    r('plug-in hybrid|phev|hybrid', 'leaf'),
    r('electric|ev|evs|bev|battery electric', 'battery-charging'),
    r('charging(?: station| infrastructure| network)?|charger', 'plug-zap'),
    r('battery|range', 'battery-full'),
    r('petrol|gasoline|diesel|fuel|cng|lpg', 'fuel'),
    r('suvs?|cars?|sedans?|hatchbacks?|vehicles?|passenger vehicles?|automobiles?', 'car'),
    r('trucks?|lorr(?:y|ies)|commercial vehicles?|pickups?', 'truck'),
    r('bus(?:es)?', 'bus'),
    r('motorcycles?|motorbikes?|scooters?|two[- ]wheelers?|bicycles?|bikes?', 'bike'),
    r('autonomous|self[- ]driving|adas|driver assistance', 'radar'),
    r('safety|crash', 'shield-check'),
    r('dealers?|dealerships?|showrooms?', 'store'),
    r('service|maintenance|repairs?|after[- ]sales', 'wrench'),
    r('parts|components?|supply chain|semiconductors?|chips?', 'cog'),
    r('connectivity|infotainment|software|connected car|technology', 'cpu'),
    r('design|styling|looks', 'palette'),
    r('performance|speed|power|mileage|fuel efficiency', 'gauge'),
    r('emissions?|environment|sustainab\\w*|green', 'leaf'),
    r('financ\\w*|loans?|leas\\w*', 'landmark'),
    r('insurance', 'shield'),
    r('prices?|cost|afford\\w*|budget', 'wallet'),
    r('brand|reputation', 'award'),
    r('routes?|navigation|trips?', 'route'),
  ],
  healthcare: [
    r('hospitals?|inpatient', 'hospital'),
    r('clinics?|outpatient|practice', 'building-2'),
    r('doctors?|physicians?|gps?|general practitioners?|specialists?|consultants?', 'stethoscope'),
    r('nurs(?:e|es|ing)', 'briefcase-medical'),
    r('pharmac(?:y|ies|ists?)|chemists?', 'pill'),
    r('medications?|medicines?|drugs?|pills?|tablets?|prescriptions?', 'pill'),
    r('vaccines?|vaccinations?|injections?|shots?', 'syringe'),
    r('lab(?:oratory)?|tests?|diagnos\\w*|screening|blood test', 'flask-conical'),
    r('heart|cardi\\w*|blood pressure|hypertension', 'heart-pulse'),
    r('mental health|brain|neuro\\w*|stress|anxiety|depression', 'brain'),
    r('tele(?:health|medicine)|video consult\\w*|online consult\\w*|virtual', 'monitor-smartphone'),
    r('health insurance|insurance|insurers?', 'shield-plus'),
    r('caregivers?|carers?|family care', 'hand-heart'),
    r('diet|nutrition|food', 'apple'),
    r('exercise|fitness|physical activity', 'dumbbell'),
    r('sleep', 'moon'),
    r('pain', 'activity'),
    r('diabetes|glucose|insulin|blood sugar', 'droplet'),
    r('cancer|oncology|tumou?r', 'ribbon'),
    r('child(?:ren)?|paediatric|pediatric|baby|infants?', 'baby'),
    r('eyes?|vision|ophthalm\\w*', 'eye'),
    r('emergency|ambulance|urgent care', 'ambulance'),
    r('clinical trials?|research|studies|study', 'microscope'),
    r('guidelines?|journals?|publications?|conferences?|cme|education', 'book-open'),
    r('patients?', 'user-round'),
  ],
  pharma: [
    r('prescriptions?|rx|prescrib\\w*', 'clipboard-plus'),
    r('tablets?|capsules?|pills?|oral', 'pill'),
    r('injections?|injectables?|vaccines?|biologics?|infusions?', 'syringe'),
    r('generics?', 'tablets'),
    r('side effects?|adverse events?|safety|tolerab\\w*', 'triangle-alert'),
    r('efficacy|effectiveness|outcomes?', 'target'),
    r('clinical trials?|studies|study|evidence|clinical data', 'microscope'),
    r('medical rep\\w*|sales rep\\w*|msls?|medical science liaisons?', 'briefcase'),
    r('samples?', 'package'),
    r('guidelines?|journals?|publications?|conferences?|congress', 'book-open'),
    r('cost|price|reimbursement|insurance|coverage|formulary', 'wallet'),
    r('patient support|adherence|compliance', 'hand-heart'),
    r('dos(?:e|age|ing)', 'beaker'),
    r('molecules?|genetic\\w*|genom\\w*|biomarkers?', 'dna'),
  ],
  travel: [
    r('beach(?:es)?|coast(?:al)?|islands?|seaside', 'tree-palm'),
    r('mountains?|hiking|trek\\w*|hills?', 'mountain'),
    r('cit(?:y|ies)|urban|city break', 'building-2'),
    r('flights?|air(?:line|lines|plane|port)?s?|planes?|fly(?:ing)?', 'plane'),
    r('trains?|rail(?:way)?s?', 'train-front'),
    r('cruises?|ships?|boats?|ferr(?:y|ies)', 'ship'),
    r('car rental|rental car|road trips?|driv\\w*|cars?', 'car'),
    r('hotels?|resorts?|accommodation|stays?', 'hotel'),
    r('hostels?|homestays?|vacation rentals?|airbnb|apartments?', 'house'),
    r('camping|campsites?', 'tent'),
    r('international|abroad|overseas|passports?', 'globe'),
    r('domestic|local|nearby', 'map-pin'),
    r('business travel|work trips?|business', 'briefcase'),
    r('famil(?:y|ies)|kids|children', 'users'),
    r('solo|alone', 'user'),
    r('budget|cheap|low[- ]cost', 'wallet'),
    r('luxury|premium|five[- ]star', 'gem'),
    r('adventure|explor\\w*', 'compass'),
    r('culture|heritage|museums?|history', 'landmark'),
    r('food|culinary|cuisine|restaurants?', 'utensils'),
    r('wellness|spa|relax\\w*', 'flower-2'),
    r('book(?:ing|ed)?|reservations?|travel agents?|online travel', 'calendar-check'),
    r('luggage|baggage|bags?', 'luggage'),
    r('sightseeing|photos?|photography', 'camera'),
    r('maps?|itinerar(?:y|ies)', 'map'),
  ],
  technology: [
    r('smartphones?|mobile phones?|phones?|iphones?|android', 'smartphone'),
    r('laptops?|notebooks?', 'laptop'),
    r('desktops?|computers?|pcs?', 'monitor'),
    r('tablets?|ipads?', 'tablet'),
    r('cloud|saas', 'cloud'),
    r('ai|artificial intelligence|machine learning|generative ai|chatbots?|genai', 'sparkles'),
    r('cyber ?security|security|privacy', 'shield'),
    r('software|apps?|applications?|platforms?', 'app-window'),
    r('data|analytics|dashboards?|reports?', 'chart-column'),
    r('networks?|5g|4g|wi-?fi|internet|broadband', 'wifi'),
    r('smartwatch(?:es)?|wearables?|watch(?:es)?', 'watch'),
    r('gaming|games?|consoles?', 'gamepad-2'),
    r('headphones|earbuds|audio|speakers?', 'headphones'),
    r('smart tvs?|tvs?|television', 'tv'),
    r('cameras?', 'camera'),
    r('printers?', 'printer'),
    r('servers?|data cent(?:er|re)s?|infrastructure', 'server'),
    r('code|coding|developers?|programming', 'code'),
    r('smart home|iot|internet of things', 'house-wifi'),
    r('robots?|automation|rpa', 'bot'),
    r('vr|ar|virtual reality|augmented reality|headsets?', 'glasses'),
    r('chips?|processors?|hardware|semiconductors?', 'cpu'),
  ],
  finance: [
    r('banks?|banking|branch(?:es)?', 'landmark'),
    r('credit cards?|debit cards?|cards?', 'credit-card'),
    r('cash', 'banknote'),
    r('loans?|mortgages?|borrow\\w*|emi', 'hand-coins'),
    r('invest\\w*|stocks?|shares|equit(?:y|ies)|mutual funds?|etfs?|trading', 'trending-up'),
    r('savings?|deposits?|fixed deposits?', 'piggy-bank'),
    r('insurance|insurers?', 'shield'),
    r('crypto\\w*|bitcoin|blockchain', 'bitcoin'),
    r('upi|wallets?|digital payments?|payments?|paypal', 'wallet'),
    r('tax(?:es)?', 'receipt'),
    r('retirement|pension', 'armchair'),
    r('budget(?:ing)?', 'calculator'),
    r('gold', 'coins'),
    r('advis(?:or|er)s?|planners?|wealth managers?', 'user-check'),
    r('online banking|mobile banking|banking apps?|apps?', 'smartphone'),
    r('fees|interest(?: rates?)?|rates?', 'percent'),
    r('fraud|security', 'shield-alert'),
  ],
  consumer: [
    r('online|e-commerce|websites?|online shopping', 'shopping-cart'),
    r('stores?|shops?|in[- ]store|malls?|supermarkets?|hypermarkets?', 'store'),
    r('prices?|discounts?|deals?|offers?|sales?|coupons?', 'tag'),
    r('quality', 'badge-check'),
    r('brands?', 'award'),
    r('delivery|shipping', 'truck'),
    r('returns?', 'undo-2'),
    r('gifts?', 'gift'),
    r('cloth(?:es|ing)|fashion|apparel|shoes|footwear', 'shirt'),
    r('beauty|cosmetics?|skin ?care|make[- ]?up|personal care', 'sparkles'),
    r('home|furniture|d[eé]cor', 'sofa'),
    r('grocer(?:y|ies)|food', 'shopping-basket'),
    r('electronics|gadgets?', 'plug'),
    r('subscriptions?', 'repeat'),
    r('reviews?|ratings?', 'star'),
    r('influencers?', 'message-circle'),
    r('ads?|adverts?|advertis\\w*', 'megaphone'),
    r('packaging', 'package'),
    r('loyalty|rewards?|points', 'gift'),
    r('payments?|cards?', 'credit-card'),
    r('health|wellness', 'heart-pulse'),
    r('pets?', 'paw-print'),
  ],
  food: [
    r('coffee|espresso|tea', 'coffee'),
    r('beers?|wines?|alcohol\\w*|spirits?|whisk(?:e)?y', 'wine'),
    r('soft drinks?|sodas?|juices?|beverages?|drinks?|energy drinks?', 'cup-soda'),
    r('water|bottled water', 'glass-water'),
    r('snacks?|chips|crisps|biscuits?|cookies?', 'cookie'),
    r('fruits?|vegetables?|fresh produce|fresh', 'apple'),
    r('meat|chicken|beef|pork|fish|seafood', 'drumstick'),
    r('vegetarian|vegan|plant[- ]based', 'leaf'),
    r('restaurants?|dining|eat(?:ing)? out|cafes?', 'utensils'),
    r('fast food|burgers?|quick service', 'sandwich'),
    r('pizzas?', 'pizza'),
    r('desserts?|ice creams?|sweets?|chocolates?|confectionery', 'ice-cream-cone'),
    r('cook(?:ing)?|home[- ]cooked|recipes?', 'chef-hat'),
    r('food delivery|delivery apps?|delivery', 'bike'),
    r('breakfast|bakery|bread|pastr(?:y|ies)', 'croissant'),
    r('organic|natural', 'sprout'),
    r('dairy|milk|cheese|yog(?:h)?urt', 'milk'),
    r('grocer(?:y|ies)|supermarkets?', 'shopping-basket'),
  ],
  retail: [
    r('online|e-commerce|websites?|marketplaces?', 'shopping-cart'),
    r('stores?|shops?|in[- ]store|outlets?|malls?|supermarkets?', 'store'),
    r('prices?|discounts?|promotions?|deals?|offers?|sales?', 'tag'),
    r('deliver(?:y|ies)|shipping|click and collect', 'truck'),
    r('returns?|refunds?', 'undo-2'),
    r('inventory|stock|warehouses?', 'warehouse'),
    r('checkout|payments?|cards?|pos', 'credit-card'),
    r('customer service|staff|support', 'headset'),
    r('loyalty|rewards?|points|membership', 'gift'),
    r('packaging|parcels?|packages?', 'package'),
    r('reviews?|ratings?', 'star'),
    r('brands?|private label', 'award'),
  ],
  education: [
    r('schools?|k-12|primary|secondary', 'school'),
    r('universit(?:y|ies)|colleges?|degrees?|undergraduate|postgraduate|mba', 'graduation-cap'),
    r('online courses?|e-?learning|moocs?|online learning|virtual classes?', 'monitor-play'),
    r('books?|textbooks?|reading', 'book-open'),
    r('teachers?|tutors?|faculty|professors?|lecturers?', 'presentation'),
    r('students?|learners?', 'backpack'),
    r('exams?|tests?|assessments?|grades?', 'clipboard-check'),
    r('certificat(?:e|es|ion)s?|diplomas?', 'award'),
    r('languages?', 'languages'),
    r('librar(?:y|ies)', 'library'),
    r('science|stem', 'flask-conical'),
    r('math(?:s|ematics)?', 'calculator'),
    r('skills?|training|workshops?', 'lightbulb'),
  ],
  'real-estate': [
    r('apartments?|flats?|condos?|condominiums?', 'building'),
    r('houses?|villas?|bungalows?|homes?', 'house'),
    r('rent(?:al|ing)?|lease|tenants?|landlords?', 'key-round'),
    r('commercial|offices?|retail space', 'building-2'),
    r('land|plots?', 'map'),
    r('mortgages?|home loans?|loans?', 'landmark'),
    r('locations?|neighbou?rhoods?|area', 'map-pin'),
    r('agents?|brokers?|realtors?', 'handshake'),
    r('parking', 'square-parking'),
    r('furnish\\w*|interiors?', 'sofa'),
  ],
  telecom: [
    r('prepaid|postpaid|mobile plans?|plans?|sim', 'smartphone'),
    r('data|internet|broadband|fib(?:er|re)|wi-?fi', 'wifi'),
    r('5g|4g|lte|networks?|coverage|signal', 'signal'),
    r('calls?|voice|calling', 'phone'),
    r('sms|text(?:s|ing)?', 'message-square'),
    r('roaming|international', 'globe'),
    r('bills?|billing|tariffs?', 'receipt'),
    r('customer service|support|care', 'headset'),
    r('routers?|modems?', 'router'),
    r('tv|streaming|iptv', 'tv'),
    r('speed', 'gauge'),
  ],
  energy: [
    r('solar|sun', 'sun'),
    r('wind', 'wind'),
    r('electricity|power|grid|electric', 'zap'),
    r('natural gas|gas|lpg', 'flame'),
    r('oil|petrol|diesel|fuel', 'fuel'),
    r('nuclear', 'atom'),
    r('batter(?:y|ies)|storage', 'battery-full'),
    r('bills?|tariffs?|prices?', 'receipt'),
    r('efficien\\w*|saving energy|save energy|renewables?|green|sustainab\\w*|clean', 'leaf'),
    r('ev charging|charging|chargers?', 'plug-zap'),
    r('heating|heat pumps?|boilers?', 'thermometer-sun'),
    r('hydro\\w*|water', 'waves'),
  ],
  manufacturing: [
    r('factor(?:y|ies)|plants?|production lines?', 'factory'),
    r('machines?|machinery|equipment', 'cog'),
    r('automation|robots?|robotics', 'bot'),
    r('quality|inspection', 'badge-check'),
    r('suppl(?:y|iers?)|supply chain|sourcing|procurement', 'link'),
    r('inventory|warehous\\w*|storage', 'warehouse'),
    r('safety|health and safety|ppe', 'hard-hat'),
    r('maintenance|repairs?', 'wrench'),
    r('raw materials?|steel|metals?|plastics?', 'layers'),
    r('costs?|prices?|margins?', 'coins'),
    r('workforce|labou?r|staff|workers?', 'users'),
    r('sustainab\\w*|emissions?|waste', 'leaf'),
    r('packaging', 'package'),
    r('design|engineering|r&d', 'drafting-compass'),
  ],
  hr: [
    r('recruit\\w*|hiring|talent acquisition|talent', 'user-plus'),
    r('salar(?:y|ies)|pay|compensation|wages?|bonus(?:es)?', 'banknote'),
    r('benefits?|perks?', 'gift'),
    r('training|learning|development|upskilling', 'graduation-cap'),
    r('remote|work from home|wfh|hybrid', 'house'),
    r('office|on[- ]site', 'building-2'),
    r('teams?|colleagues?|teamwork', 'users'),
    r('leadership|leaders?', 'user-cog'),
    r('culture|values', 'heart-handshake'),
    r('performance|appraisals?|reviews?|goals?|okrs?', 'target'),
    r('well-?being|wellness|mental health', 'heart-pulse'),
    r('diversity|inclusion|equity|dei', 'users-round'),
    r('leave|vacation|holidays?|time off', 'plane'),
    r('flexib\\w*|working hours|hours', 'clock'),
    r('careers?|promotions?|growth', 'trending-up'),
    r('engagement|recognition', 'smile'),
  ],
  media: [
    r('streaming|ott|netflix|prime video|disney', 'clapperboard'),
    r('movies?|films?|cinemas?', 'film'),
    r('music|songs?|spotify|concerts?', 'music'),
    r('podcasts?', 'mic'),
    r('radio', 'radio'),
    r('news', 'newspaper'),
    r('videos?|youtube|short videos?|reels', 'circle-play'),
    r('gaming|games?|esports', 'gamepad-2'),
    r('books?|e-?books?|magazines?', 'book-open'),
    r('live events?|events?|shows?|theat(?:er|re)', 'ticket'),
    r('sports?', 'trophy'),
    r('ads?|advertis\\w*|commercials?', 'megaphone'),
    r('tv|television|cable', 'tv'),
  ],
  agriculture: [
    r('crops?|farming|farms?|grains?|wheat|rice|cereals?', 'wheat'),
    r('tractors?|machinery|equipment', 'tractor'),
    r('seeds?|saplings?', 'sprout'),
    r('fertili[sz]ers?|pesticides?|agrochemicals?', 'flask-round'),
    r('irrigation|water', 'droplets'),
    r('livestock|cattle|dairy|poultry|animals?', 'paw-print'),
    r('weather|rain(?:fall)?|climate|monsoon', 'cloud-rain'),
    r('markets?|mandis?|prices?', 'store'),
    r('loans?|credit|subsid(?:y|ies)|insurance', 'landmark'),
    r('organic', 'leaf'),
    r('storage|warehouses?|cold storage', 'warehouse'),
    r('fruits?', 'apple'),
    r('vegetables?', 'carrot'),
  ],
  logistics: [
    r('shipping|freight|cargo|containers?', 'container'),
    r('trucks?|road(?: freight)?|trucking|ltl|ftl', 'truck'),
    r('air(?: freight| cargo)?', 'plane'),
    r('sea|ocean|ports?|maritime', 'ship'),
    r('rail', 'train-front'),
    r('warehous\\w*|storage|fulfil?ment', 'warehouse'),
    r('last[- ]mile|deliver(?:y|ies)|couriers?|parcels?|packages?', 'package'),
    r('tracking|visibility|gps', 'locate'),
    r('customs|compliance|documentation', 'file-check'),
    r('cold chain|refrigerat\\w*', 'snowflake'),
    r('costs?|rates?|prices?', 'coins'),
    r('on[- ]time|speed|transit time|lead time', 'timer'),
    r('routes?|routing', 'route'),
  ],
  professional: [
    r('consult\\w*|advisory|strategy', 'lightbulb'),
    r('legal|law|lawyers?|attorneys?', 'scale'),
    r('accounting|audit\\w*|tax(?:es)?|bookkeeping', 'calculator'),
    r('marketing|advertising|pr', 'megaphone'),
    r('it services?|managed services?|outsourc\\w*', 'server'),
    r('design|creative|branding', 'palette'),
    r('architecture|engineering', 'drafting-compass'),
    r('recruit\\w*|staffing|headhunt\\w*', 'user-plus'),
    r('contracts?|agreements?', 'file-pen-line'),
    r('meetings?|appointments?', 'calendar'),
    r('clients?|customers?|partners?', 'handshake'),
    r('projects?', 'folder-kanban'),
    r('reports?|documents?', 'file-text'),
  ],
};

/** Other topics checked after the survey's own topic and the common answers, most general first. */
const FALLBACK_ORDER: TopicId[] = [
  'technology',
  'consumer',
  'finance',
  'travel',
  'automotive',
  'food',
  'healthcare',
  'media',
  'education',
  'energy',
  'telecom',
  'real-estate',
  'hr',
  'logistics',
  'retail',
  'manufacturing',
  'agriculture',
  'professional',
  'pharma',
];

/**
 * The icon that means what an answer says, or null when none fits (then the answer gets a letter badge, never a
 * random picture). The survey's topic is checked first, so "Tablet" is a pill in a pharma survey and a device in
 * a technology survey.
 */
export function iconForAnswer(label: string, topic: TopicId = 'general'): string | null {
  const text = label.trim();
  if (!text) return null;
  const lists: Rule[][] = [
    SPECIAL_RULES,
    TOPIC_RULES[topic] ?? [],
    COMMON_RULES,
    ...FALLBACK_ORDER.filter((t) => t !== topic).map((t) => TOPIC_RULES[t]!),
  ];
  for (const list of lists) for (const [re, icon] of list) if (re.test(text)) return icon;
  return null;
}

/** Share of a question's answers that must get a meaningful icon before icons are shown automatically. */
export const AUTO_ICON_SHARE = 0.6;

/**
 * Icons of a question's answers: the author's own choice per answer (`icon`, or "none"), else the matching icon.
 * Automatic icons are only used when most answers get one, so a list never looks half decorated.
 * Returns null when the question shows no icons.
 */
export function answerIcons(options: Array<{ label: string; icon?: string }>, topic: TopicId, enabled = true): Array<string | null> | null {
  if (!enabled || options.length === 0) return null;
  const chosen = options.map((o) => (o.icon && o.icon !== 'auto' ? (o.icon === 'none' ? null : o.icon) : undefined));
  const auto = options.map((o, i) => (chosen[i] === undefined ? iconForAnswer(o.label, topic) : null));
  const explicit = chosen.filter((c) => c !== undefined).length;
  const matched = auto.filter(Boolean).length;
  if (explicit === 0 && matched / options.length < AUTO_ICON_SHARE) return null;
  return options.map((_, i) => {
    const c = chosen[i];
    return c !== undefined ? c : (auto[i] ?? null);
  });
}

/**
 * Every icon the engine can show, for the studio picker and the renderer's icon set
 * (survey-renderer/src/icon-data.ts is generated from this list by scripts/make-icons.mjs).
 */
export function surveyIconIds(): string[] {
  const ids = new Set<string>();
  for (const t of Object.values(SURVEY_TOPICS)) [t.icon, ...t.motifs, ...t.sections].forEach((i) => ids.add(i));
  for (const list of [SPECIAL_RULES, COMMON_RULES, ...Object.values(TOPIC_RULES)]) for (const [, icon] of list) ids.add(icon);
  for (const extra of EXTRA_ICONS) ids.add(extra);
  return [...ids].sort();
}

/** Icons the studio offers for sections and answers beyond those the rules use. */
const EXTRA_ICONS = [
  'circle-check-big',
  'party-popper',
  'clock',
  'lock',
  'user',
  'users',
  'star',
  'heart',
  'flag',
  'map-pin',
  'calendar',
  'shield-check',
  'hourglass',
  'circle-pause',
  'message-square-text',
  'chevron-right',
  'arrow-right',
  'sparkles',
  'clipboard-list',
  'target',
  'telescope',
  'circle-user',
  'building',
];

// ---------------------------------------------------------------------------------------------------------------
// Survey setting
// ---------------------------------------------------------------------------------------------------------------

/** Welcome page designs (the brief's seven), plus automatic = chosen from the audience. */
export const WELCOME_LAYOUTS = ['classic', 'friendly', 'corporate', 'minimal', 'editorial', 'interactive', 'industry'] as const;
export type WelcomeLayout = (typeof WELCOME_LAYOUTS)[number];

export const WELCOME_LAYOUT_NAMES: Record<WelcomeLayout, string> = {
  classic: 'Classic',
  friendly: 'Friendly',
  corporate: 'Corporate',
  minimal: 'Minimal',
  editorial: 'Premium editorial',
  interactive: 'Modern interactive',
  industry: 'Industry-specific',
};

/** Single choice, rating and NPS questions (never multiple choice, grids, ranking or text) may move on by themselves. */
export const AUTO_ADVANCE_DELAYS = [300, 500, 700, 1000, 1500] as const;

export const experienceSchema = z.object({
  /** Research panel the survey is sent to; none = the survey's own design only (as before). */
  panel: z.enum(['none', ...PANEL_IDS]).default('none'),
  /** Audience within the panel (see PANEL_BRANDS); the panel's first audience when empty. */
  audience: z
    .string()
    .regex(/^[a-z-]{1,30}$/)
    .optional(),
  topic: z.enum(TOPIC_IDS).default('general'),
  /** Welcome and Thank you page design; auto = chosen from the audience. */
  welcomeLayout: z.enum(['auto', ...WELCOME_LAYOUTS]).default('auto'),
  /** Show the topic's hero picture on the welcome and thank you pages. */
  hero: z.boolean().default(true),
  /** Icons next to single and multiple choice answers, when they mean something (see answerIcons). */
  answerIcons: z.boolean().default(true),
  /** Faint topic pattern behind the survey. */
  topicPattern: z.boolean().default(true),
  /** Section visuals: a picture and colour band on pages with a title, and section cover pages where set. */
  sectionVisuals: z.boolean().default(true),
  /** Expected minutes, shown on the welcome page ("About 10 minutes"); hidden when empty. */
  minutes: z.number().int().min(1).max(240).optional(),
  /** Privacy line on the welcome page; a standard one from the panel when empty. */
  privacyNote: z.string().max(600).optional(),
  /**
   * Move to the next question by itself after a single choice, rating or NPS answer (phase 2). Never after multiple
   * choice, grids, ranking, text or any question whose answer is not complete yet.
   */
  autoAdvance: z
    .object({
      enabled: z.boolean().default(false),
      delayMs: z.number().int().min(200).max(3000).default(700),
    })
    .prefault({}),
  /**
   * End page wording per outcome (ADR 0105), in the survey's own language. Empty: the panel's wording for
   * surveys with a panel, else the standard messages. Translations keep the translated standard messages.
   */
  endPages: z
    .partialRecord(
      z.enum(['complete', 'terminate', 'quota_full', 'partial']),
      z.object({ title: z.string().max(120).optional(), message: z.string().max(600).optional() }),
    )
    .optional(),
});
export type Experience = z.infer<typeof experienceSchema>;

/** Outcomes whose end page wording can be set per survey (ADR 0105). */
export const END_PAGE_VARIANTS = [
  { status: 'complete', name: 'Completed' },
  { status: 'terminate', name: 'Screened out' },
  { status: 'quota_full', name: 'Quota full' },
  { status: 'partial', name: 'Session expired' },
] as const;
export type EndPageVariant = (typeof END_PAGE_VARIANTS)[number]['status'];

/**
 * The panel's own end page wording for an outcome, or null for surveys without a panel. Only true statements:
 * no reward is promised on any page (rewards are confirmed by the panel after review).
 */
export function panelEndCopy(e: Pick<Experience, 'panel'>, status: string): { title: string; message: string } | null {
  const brand = panelBrand(e.panel);
  if (!brand) return null;
  switch (status) {
    case 'complete':
      return { title: 'Thank you!', message: `Your answers have been recorded. Thank you for being part of ${brand.name}.` };
    case 'terminate':
      return {
        title: 'Thanks for your time',
        message: 'This survey was looking for people with a different profile, so it ends here. Thank you for taking the time to answer.',
      };
    case 'quota_full':
      return {
        title: 'We have enough answers',
        message: 'We already have enough answers from people like you. Thank you for your interest.',
      };
    case 'partial':
      return { title: 'This session has expired', message: 'Your session timed out, so this survey has ended. Thank you for your time.' };
    default:
      return null;
  }
}

/** Whether the engine changes anything on the respondent screens. */
export function experienceActive(e: Pick<Experience, 'panel' | 'topic'> | undefined): boolean {
  return !!e && (e.panel !== 'none' || e.topic !== 'general');
}

/** The welcome layout to use: the chosen one, or the audience's natural one. */
export function welcomeLayoutOf(e: Pick<Experience, 'panel' | 'audience' | 'welcomeLayout' | 'topic'>): WelcomeLayout {
  if (e.welcomeLayout !== 'auto') return e.welcomeLayout;
  const a = panelAudience(e.panel, e.audience);
  switch (a?.tone) {
    case 'friendly':
      return 'friendly';
    case 'corporate':
      return 'corporate';
    case 'rewarding':
      return 'interactive';
    case 'clinical':
      return a.id === 'hcp' ? 'editorial' : 'industry';
    case 'caring':
      return 'friendly';
    default:
      return e.topic === 'general' ? 'classic' : 'industry';
  }
}

/** The standard privacy line of a panel (true of every SampCode survey: answers are used for research only). */
export function defaultPrivacyNote(e: Pick<Experience, 'panel'>): string {
  const brand = panelBrand(e.panel);
  return brand
    ? `Your answers are confidential and used for research purposes only. ${brand.name} never sells your personal details.`
    : 'Your answers are confidential and used for research purposes only.';
}

/**
 * The theme for a panel, audience and topic: the panel's colours, the audience's font and shapes. Applied by the
 * studio's "Apply brand design" (the author can still change anything afterwards in Customize); logos, header
 * and footer text and device rules are kept.
 */
export function experienceTheme(base: Theme, e: Pick<Experience, 'panel' | 'audience' | 'topic'>): Theme {
  const a = panelAudience(e.panel, e.audience);
  const tone: AudienceTone = a?.tone ?? 'friendly';
  const accent = a?.accent ?? base.accent;
  const accent2 = a?.accent2 ?? base.accent2 ?? base.accent;
  const shapes: Record<AudienceTone, Partial<Theme>> = {
    friendly: { radius: 18, cardStyle: 'elevated', buttonShape: 'pill', optionStyle: 'filled', decoration: 'orbs', transition: 'rise' },
    rewarding: { radius: 16, cardStyle: 'elevated', buttonShape: 'pill', optionStyle: 'filled', decoration: 'rings', transition: 'zoom' },
    corporate: {
      radius: 10,
      cardStyle: 'outlined',
      buttonShape: 'rounded',
      optionStyle: 'outlined',
      decoration: 'grid',
      transition: 'fade',
    },
    clinical: {
      radius: 12,
      cardStyle: 'elevated',
      buttonShape: 'rounded',
      optionStyle: 'outlined',
      decoration: 'waves',
      transition: 'fade',
    },
    caring: { radius: 20, cardStyle: 'soft', buttonShape: 'pill', optionStyle: 'filled', decoration: 'orbs', transition: 'rise' },
  };
  return {
    ...base,
    ...shapes[tone],
    preset: e.panel === 'none' ? `topic-${e.topic}` : `panel-${e.panel}-${a?.id ?? ''}`,
    accent,
    accent2,
    background: a?.soft ?? base.background,
    background2: mixHex(a?.soft ?? base.background, accent2, 0.1),
    surface: '#ffffff',
    text: a?.ink ?? base.text,
    colorScheme: 'light',
    font: a?.font ?? base.font,
    backgroundStyle: 'mesh',
    density: 'comfortable',
    motion: base.motion === 'none' ? 'none' : 'subtle',
    progress: 'bar',
  };
}

function mixHex(a: string, b: string, weightOfB: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x
    .map((v, i) =>
      Math.round(v * (1 - weightOfB) + y[i]! * weightOfB)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}
