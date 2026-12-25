/**
 * Every language a survey can be translated into from the Languages tab: the languages Google
 * Translate supports (2026), with BCP 47 tags as stored in the survey. Any other tag can still be
 * typed by hand. [tag, English name, name in the language itself]
 */
export const ALL_LANGUAGES: ReadonlyArray<readonly [string, string, string]> = [
  ['af', 'Afrikaans', 'Afrikaans'],
  ['sq', 'Albanian', 'Shqip'],
  ['am', 'Amharic', 'አማርኛ'],
  ['ar', 'Arabic', 'العربية'],
  ['hy', 'Armenian', 'Հայերեն'],
  ['as', 'Assamese', 'অসমীয়া'],
  ['ay', 'Aymara', 'Aymar aru'],
  ['az', 'Azerbaijani', 'Azərbaycan'],
  ['bm', 'Bambara', 'Bamanankan'],
  ['eu', 'Basque', 'Euskara'],
  ['be', 'Belarusian', 'Беларуская'],
  ['bn', 'Bengali', 'বাংলা'],
  ['bho', 'Bhojpuri', 'भोजपुरी'],
  ['bs', 'Bosnian', 'Bosanski'],
  ['bg', 'Bulgarian', 'Български'],
  ['my', 'Burmese', 'မြန်မာ'],
  ['ca', 'Catalan', 'Català'],
  ['ceb', 'Cebuano', 'Cebuano'],
  ['ny', 'Chichewa', 'Chichewa'],
  ['zh-Hans', 'Chinese (simplified)', '简体中文'],
  ['zh-Hant', 'Chinese (traditional)', '繁體中文'],
  ['co', 'Corsican', 'Corsu'],
  ['hr', 'Croatian', 'Hrvatski'],
  ['cs', 'Czech', 'Čeština'],
  ['da', 'Danish', 'Dansk'],
  ['dv', 'Dhivehi', 'ދިވެހި'],
  ['doi', 'Dogri', 'डोगरी'],
  ['nl', 'Dutch', 'Nederlands'],
  ['en', 'English', 'English'],
  ['eo', 'Esperanto', 'Esperanto'],
  ['et', 'Estonian', 'Eesti'],
  ['ee', 'Ewe', 'Eʋegbe'],
  ['fil', 'Filipino', 'Filipino'],
  ['fi', 'Finnish', 'Suomi'],
  ['fr', 'French', 'Français'],
  ['fr-CA', 'French (Canada)', 'Français (Canada)'],
  ['fy', 'Frisian', 'Frysk'],
  ['gl', 'Galician', 'Galego'],
  ['ka', 'Georgian', 'ქართული'],
  ['de', 'German', 'Deutsch'],
  ['el', 'Greek', 'Ελληνικά'],
  ['gn', 'Guarani', 'Avañeʼẽ'],
  ['gu', 'Gujarati', 'ગુજરાતી'],
  ['ht', 'Haitian Creole', 'Kreyòl ayisyen'],
  ['ha', 'Hausa', 'Hausa'],
  ['haw', 'Hawaiian', 'ʻŌlelo Hawaiʻi'],
  ['he', 'Hebrew', 'עברית'],
  ['hi', 'Hindi', 'हिन्दी'],
  ['hmn', 'Hmong', 'Hmoob'],
  ['hu', 'Hungarian', 'Magyar'],
  ['is', 'Icelandic', 'Íslenska'],
  ['ig', 'Igbo', 'Igbo'],
  ['ilo', 'Ilocano', 'Ilokano'],
  ['id', 'Indonesian', 'Bahasa Indonesia'],
  ['ga', 'Irish', 'Gaeilge'],
  ['it', 'Italian', 'Italiano'],
  ['ja', 'Japanese', '日本語'],
  ['jv', 'Javanese', 'Basa Jawa'],
  ['kn', 'Kannada', 'ಕನ್ನಡ'],
  ['kk', 'Kazakh', 'Қазақ'],
  ['km', 'Khmer', 'ខ្មែរ'],
  ['rw', 'Kinyarwanda', 'Kinyarwanda'],
  ['gom', 'Konkani', 'कोंकणी'],
  ['ko', 'Korean', '한국어'],
  ['kri', 'Krio', 'Krio'],
  ['ku', 'Kurdish (Kurmanji)', 'Kurdî'],
  ['ckb', 'Kurdish (Sorani)', 'کوردی'],
  ['ky', 'Kyrgyz', 'Кыргызча'],
  ['lo', 'Lao', 'ລາວ'],
  ['la', 'Latin', 'Latina'],
  ['lv', 'Latvian', 'Latviešu'],
  ['ln', 'Lingala', 'Lingála'],
  ['lt', 'Lithuanian', 'Lietuvių'],
  ['lg', 'Luganda', 'Luganda'],
  ['lb', 'Luxembourgish', 'Lëtzebuergesch'],
  ['mk', 'Macedonian', 'Македонски'],
  ['mai', 'Maithili', 'मैथिली'],
  ['mg', 'Malagasy', 'Malagasy'],
  ['ms', 'Malay', 'Bahasa Melayu'],
  ['ml', 'Malayalam', 'മലയാളം'],
  ['mt', 'Maltese', 'Malti'],
  ['mi', 'Maori', 'Māori'],
  ['mr', 'Marathi', 'मराठी'],
  ['mni-Mtei', 'Meiteilon (Manipuri)', 'ꯃꯤꯇꯩꯂꯣꯟ'],
  ['lus', 'Mizo', 'Mizo ṭawng'],
  ['mn', 'Mongolian', 'Монгол'],
  ['ne', 'Nepali', 'नेपाली'],
  ['no', 'Norwegian', 'Norsk'],
  ['or', 'Odia', 'ଓଡ଼ିଆ'],
  ['om', 'Oromo', 'Afaan Oromoo'],
  ['ps', 'Pashto', 'پښتو'],
  ['fa', 'Persian', 'فارسی'],
  ['pl', 'Polish', 'Polski'],
  ['pt-BR', 'Portuguese (Brazil)', 'Português do Brasil'],
  ['pt-PT', 'Portuguese (Portugal)', 'Português europeu'],
  ['pa', 'Punjabi', 'ਪੰਜਾਬੀ'],
  ['qu', 'Quechua', 'Runa Simi'],
  ['ro', 'Romanian', 'Română'],
  ['ru', 'Russian', 'Русский'],
  ['sm', 'Samoan', 'Gagana Sāmoa'],
  ['sa', 'Sanskrit', 'संस्कृतम्'],
  ['gd', 'Scots Gaelic', 'Gàidhlig'],
  ['nso', 'Sepedi', 'Sepedi'],
  ['sr', 'Serbian', 'Српски'],
  ['st', 'Sesotho', 'Sesotho'],
  ['sn', 'Shona', 'chiShona'],
  ['sd', 'Sindhi', 'سنڌي'],
  ['si', 'Sinhala', 'සිංහල'],
  ['sk', 'Slovak', 'Slovenčina'],
  ['sl', 'Slovenian', 'Slovenščina'],
  ['so', 'Somali', 'Soomaali'],
  ['es', 'Spanish', 'Español'],
  ['es-MX', 'Spanish (Mexico)', 'Español de México'],
  ['su', 'Sundanese', 'Basa Sunda'],
  ['sw', 'Swahili', 'Kiswahili'],
  ['sv', 'Swedish', 'Svenska'],
  ['tg', 'Tajik', 'Тоҷикӣ'],
  ['ta', 'Tamil', 'தமிழ்'],
  ['tt', 'Tatar', 'Татар'],
  ['te', 'Telugu', 'తెలుగు'],
  ['th', 'Thai', 'ไทย'],
  ['ti', 'Tigrinya', 'ትግርኛ'],
  ['ts', 'Tsonga', 'Xitsonga'],
  ['tr', 'Turkish', 'Türkçe'],
  ['tk', 'Turkmen', 'Türkmen'],
  ['ak', 'Twi', 'Twi'],
  ['uk', 'Ukrainian', 'Українська'],
  ['ur', 'Urdu', 'اردو'],
  ['ug', 'Uyghur', 'ئۇيغۇرچە'],
  ['uz', 'Uzbek', 'Oʻzbek'],
  ['vi', 'Vietnamese', 'Tiếng Việt'],
  ['cy', 'Welsh', 'Cymraeg'],
  ['xh', 'Xhosa', 'isiXhosa'],
  ['yi', 'Yiddish', 'ייִדיש'],
  ['yo', 'Yoruba', 'Yorùbá'],
  ['zu', 'Zulu', 'isiZulu'],
];

/** "Français (French)" style label, or the English name alone when both are the same. */
export const languageLabel = ([, en, native]: readonly [string, string, string]) => (en === native ? en : `${native} (${en})`);

/** A question's text keys start with q.<id>. ; everything else belongs to the survey or the respondent screens. */
export function groupOfKey(key: string): { kind: 'survey' | 'page' | 'question' | 'ui'; id: string } {
  const [head, id] = key.split('.');
  if (head === 'q' && id) return { kind: 'question', id };
  if (head === 'page' && id) return { kind: 'page', id };
  if (head === 'ui') return { kind: 'ui', id: 'ui' };
  return { kind: 'survey', id: 'survey' };
}

/** Short row label for a text key, e.g. "Question", "Answer 2", "Row r1". */
export function partLabel(key: string): string {
  const parts = key.split('.');
  if (parts[0] === 'q') {
    const [, , what, code] = parts;
    switch (what) {
      case 'text':
        return 'Question';
      case 'help':
        return 'Help text';
      case 'opt':
        return `Answer ${code}`;
      case 'group':
        return `Group ${code}`;
      case 'row':
        return `Row ${code}`;
      case 'col':
        return `Column ${code}`;
      case 'region':
        return `Area ${code}`;
      case 'val':
        return 'Error message';
      case 'minLabel':
        return 'Low end label';
      case 'maxLabel':
        return 'High end label';
      case 'dontKnow':
        return "Don't know";
      case 'unit':
        return 'Unit';
      case 'imageAlt':
        return 'Picture description';
      case 'consent':
        return 'Consent text';
      case 'media':
        return code === 'caption' ? 'Media caption' : 'Media description';
      default:
        return what ?? key;
    }
  }
  if (parts[0] === 'page') return 'Page title';
  if (parts[0] === 'ui') return parts[1] ?? key;
  if (key === 'survey.title') return 'Survey title';
  if (key === 'survey.welcome') return 'Welcome text';
  if (key === 'survey.welcomeImage.alt') return 'Welcome picture description';
  if (key === 'survey.intro.title') return 'Welcome page heading';
  if (key === 'survey.intro.instructions') return 'Welcome page instructions';
  if (key === 'survey.intro.startLabel') return 'Start button';
  if (key === 'survey.thankYou') return 'Thank-you text';
  if (parts[0] === 'loop') return `Loop ${parts[1]} item ${parts[3]}`;
  return key;
}
