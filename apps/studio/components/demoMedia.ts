/**
 * Sample pictures, a video and an audio clip for the live demos of the "Visual and interactive" question
 * types (Kunal, 2026-12-26: the previews should look like a real study, not empty boxes). The files are
 * the studio's own (public/demo/qtypes/); they are only used in the demo pop-up and hover card, never in
 * a question that is added to a survey (respondents load media from the API, where these files are not).
 */
import { defaultMediaUrl } from '@zapx/survey-renderer';
import type { HotspotRegion, Option, Question } from '@zapx/survey-schema';

const PREFIX = 'sampcodedemo-';
const FILES = {
  'design-a': 'design-a.svg',
  'design-b': 'design-b.svg',
  'design-c': 'design-c.svg',
  advert: 'advert.svg',
  landing: 'landing.svg',
  'city-map': 'city-map.svg',
  video: 'bloom-ad.mp4',
  audio: 'bloom-jingle.mp3',
} as const;
type DemoFile = keyof typeof FILES;

const id = (f: DemoFile) => `${PREFIX}${f}`;

/** Media URL for the demos: the sample files by their demo id, anything else from the API as usual. */
export function demoMediaUrl(mediaId: string): string {
  if (mediaId.startsWith(PREFIX)) {
    const file = FILES[mediaId.slice(PREFIX.length) as DemoFile];
    if (file) return `/demo/qtypes/${file}`;
  }
  return defaultMediaUrl(mediaId);
}

const PACKS: Option[] = [
  { code: 1, label: 'Mango Sunrise', image: id('design-a') },
  { code: 2, label: 'Berry Burst', image: id('design-b') },
  { code: 3, label: 'Lime Fresh', image: id('design-c') },
];

/** Areas of the sample landing page (percent of the picture). */
const LANDING: HotspotRegion[] = [
  { code: 1, label: 'Logo', x: 3, y: 1, w: 14, h: 11 },
  { code: 2, label: 'Menu', x: 57, y: 2, w: 30, h: 10 },
  { code: 3, label: 'Headline', x: 5, y: 23, w: 46, h: 33 },
  { code: 4, label: 'Shop now button', x: 6, y: 60, w: 19, h: 11 },
  { code: 5, label: 'Find a store link', x: 26, y: 61, w: 15, h: 9 },
  { code: 6, label: 'Product pack', x: 61, y: 22, w: 27, h: 58 },
  { code: 7, label: 'Price badge', x: 83, y: 17, w: 12, h: 18 },
  { code: 8, label: 'Free delivery offer', x: 5, y: 87, w: 41, h: 11 },
  { code: 9, label: 'Reviews', x: 61, y: 87, w: 38, h: 11 },
];
const LANDING_ALT =
  'Web page for Crisp&Co sweet chilli lentil crisps: logo, headline, Shop now button, product pack, price badge and reviews';

const MAP: HotspotRegion[] = [
  { code: 1, label: 'Supermarket', x: 10.6, y: 16, w: 16.25, h: 22 },
  { code: 2, label: 'Shopping mall', x: 61.9, y: 14, w: 16.25, h: 22 },
  { code: 3, label: 'Local market', x: 33.1, y: 52, w: 16.25, h: 22 },
  { code: 4, label: 'Corner shop', x: 71.9, y: 64, w: 16.25, h: 22 },
  { code: 5, label: 'Online pick-up point', x: 6.9, y: 68, w: 16.25, h: 22 },
];

type Dress = (q: Question, i: number) => Question;

/** How each visual type's demo is dressed: sample media and realistic wording. */
const DRESSING: Record<string, Dress> = {
  'image-select': (q) =>
    q.type === 'single' ? { ...q, text: 'Which bottle would you pick up first?', options: PACKS, display: 'cards' } : q,
  'image-rating': (q) => ({
    ...q,
    text: 'How much do you like this advert?',
    media: { kind: 'image', id: id('advert'), alt: 'Advert for the Nova X1 phone: all-day battery, night camera', requireComplete: false },
  }),
  'image-ranking': (q) => (q.type === 'ranking' ? { ...q, text: 'Drag the bottle designs into order, best first.', options: PACKS } : q),
  'video-eval': (q) => ({
    ...q,
    text: 'Please watch the advert. How much did you like it?',
    media: { kind: 'video', id: id('video'), alt: 'Six-second advert for Bloom fruit drinks', requireComplete: false },
  }),
  'audio-eval': (q) => ({
    ...q,
    text: 'Please listen to the new jingle. How much did you like it?',
    media: { kind: 'audio', id: id('audio'), alt: 'Six-second jingle', caption: 'Bloom jingle, 6 seconds', requireComplete: false },
  }),
  hotspot: (q) =>
    q.type === 'hotspot'
      ? {
          ...q,
          text: 'Click the part of the page that catches your eye first.',
          image: id('landing'),
          imageAlt: LANDING_ALT,
          regions: LANDING,
        }
      : q,
  heatmap: (q) =>
    q.type === 'hotspot'
      ? {
          ...q,
          text: 'Click all the parts of the page you find interesting.',
          image: id('landing'),
          imageAlt: LANDING_ALT,
          regions: LANDING,
        }
      : q,
  'click-map': (q) =>
    q.type === 'hotspot'
      ? {
          ...q,
          text: 'Where do you usually buy snacks? Click it on the map.',
          image: id('city-map'),
          imageAlt: 'Map of a town with five places to shop',
          regions: MAP,
        }
      : q,
  'image-annotation': (q, i) =>
    i === 0 && q.type === 'hotspot'
      ? { ...q, text: 'Mark the parts of the page you would change.', image: id('landing'), imageAlt: LANDING_ALT, regions: LANDING }
      : q,
  highlight: (q) =>
    q.type === 'multi'
      ? {
          ...q,
          text: 'Read the advert. Which phrases make you want to try it?',
          media: { kind: 'image', id: id('landing'), alt: LANDING_ALT, requireComplete: false },
          options: [
            { code: 1, label: 'Baked, not fried' },
            { code: 2, label: '40% less fat' },
            { code: 3, label: 'All of the crunch' },
            { code: 4, label: 'Sweet chilli flavour' },
            { code: 5, label: 'Free delivery over $20' },
          ],
          display: 'cards',
        }
      : q,
  swipe: (q) =>
    q.type === 'single'
      ? {
          ...q,
          text: 'New flavour: Berry Burst. Would you buy it?',
          media: { kind: 'image', id: id('design-b'), alt: 'Berry Burst bottle from Bloom', requireComplete: false },
          options: [
            { code: 1, label: '👍 Yes, I would buy it' },
            { code: 2, label: '👎 No, not for me' },
          ],
          display: 'cards',
        }
      : q,
};

/** The demo questions of a library type with sample media, when the type has a dressing. */
export function dressDemo(catalogKey: string, questions: Question[]): Question[] {
  const dress = DRESSING[catalogKey];
  return dress ? questions.map((q, i) => dress(q, i)) : questions;
}
