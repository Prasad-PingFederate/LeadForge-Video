export type UgcCategory = 'skincare' | 'fashion' | 'food' | 'gadgets' | 'fitness';
export type UgcLanguage = 'en' | 'hinglish' | 'hi';
export type UgcBudgetTier = 'free' | 'budget10' | 'budget20';

export interface UgcCreatorPersona {
  id: 'ananya' | 'priya' | 'meera' | 'kavya';
  name: string;
  age: number;
  city: string;
  niche: string;
  hair: string;
  outfit: string;
  setting: string;
  lighting: string;
  mood: string;
  voiceName: string;
  voiceLabel: string;
  defaultCategory: UgcCategory;
  bio: string;
}

export interface UgcProductPreset {
  id: string;
  name: string;
  category: UgcCategory;
  audience: string;
  problem: string;
  productType: string;
  priceText: string;
  brand: string;
  resultText: string;
  cutawayKey: 'serum' | 'flatlay';
}

export interface UgcHookItem {
  id: string;
  category: UgcCategory;
  template: string;
}

export const UGC_CREATOR_PERSONAS: UgcCreatorPersona[] = [
  {
    id: 'ananya',
    name: 'Ananya Sharma',
    age: 24,
    city: 'Mumbai',
    niche: 'Skincare & Daily Glow',
    hair: 'soft wavy dark hair',
    outfit: 'casual sage-green cotton tee',
    setting: 'sunlit bedroom by a sheer-curtained window',
    lighting: 'soft morning window light',
    mood: 'warm, genuine, relatable',
    voiceName: 'Kore',
    voiceLabel: 'Kore — Bright Studio (Female)',
    defaultCategory: 'skincare',
    bio: 'Natural morning skincare routine & honest ingredient-first reviews.',
  },
  {
    id: 'priya',
    name: 'Priya Nair',
    age: 26,
    city: 'Bengaluru',
    niche: 'Beauty & Everyday Fashion',
    hair: 'shoulder-length glossy dark hair with small gold hoops',
    outfit: 'cozy light-beige oversized hoodie',
    setting: 'bright modern apartment living room near a window',
    lighting: 'soft natural afternoon daylight',
    mood: 'relaxed, friendly, expressive',
    voiceName: 'Zephyr',
    voiceLabel: 'Zephyr — Warm Storyteller (Female)',
    defaultCategory: 'fashion',
    bio: 'Real-talk beauty finds, under-₹999 fashion staples, and styling tips.',
  },
  {
    id: 'meera',
    name: 'Meera Iyer',
    age: 23,
    city: 'Chennai',
    niche: 'Indian Skincare & Wellness',
    hair: 'long dark wavy hair with a minimal bindi',
    outfit: 'pastel peach cotton casual top',
    setting: 'sunlit home vanity corner with indoor plants',
    lighting: 'warm natural window daylight',
    mood: 'calm, trustworthy, glowing',
    voiceName: 'Kore',
    voiceLabel: 'Kore — Bright Studio (Female)',
    defaultCategory: 'skincare',
    bio: 'Humid-weather Indian skincare, barrier repair, and gentle daily cleansers.',
  },
  {
    id: 'kavya',
    name: 'Kavya Reddy',
    age: 27,
    city: 'Hyderabad',
    niche: 'Beauty Tech & Smart Finds',
    hair: 'soft layered dark hair',
    outfit: 'casual cream ribbed knit top',
    setting: 'sunlit home desk corner by a window',
    lighting: 'crisp morning daylight',
    mood: 'confident, sharp, friend-like',
    voiceName: 'Zephyr',
    voiceLabel: 'Zephyr — Warm Storyteller (Female)',
    defaultCategory: 'gadgets',
    bio: 'Honest 7-day tests on beauty tools, skincare routines, and everyday gadgets.',
  },
];

export const UGC_PRODUCT_PRESETS: UgcProductPreset[] = [
  {
    id: 'minimalist-vitc',
    name: 'Minimalist 10% Vitamin C Face Serum',
    category: 'skincare',
    audience: 'Indian women dealing with dullness and uneven skin tone',
    problem: 'dull, tired-looking skin after long commutes',
    productType: 'Vitamin C serums',
    priceText: '₹599',
    brand: 'Minimalist',
    resultText: 'my skin actually looked brighter and calmer without any stickiness',
    cutawayKey: 'serum',
  },
  {
    id: 'dotkey-barrier',
    name: 'Dot & Key Ceramide Barrier Repair Cream',
    category: 'skincare',
    audience: 'Indian women with dry patches or sensitive skin',
    problem: 'tight, flaky skin right after washing your face',
    productType: 'heavy moisturizers',
    priceText: '₹395',
    brand: 'Dot & Key',
    resultText: 'my skin stayed plump and calm all day even in AC',
    cutawayKey: 'flatlay',
  },
  {
    id: 'plum-niacinamide',
    name: 'Plum 10% Niacinamide Rice Water Serum',
    category: 'skincare',
    audience: 'Indian women tackling acne marks and open pores',
    problem: 'stubborn post-acne marks that refuse to fade',
    productType: 'pore serums',
    priceText: '₹549',
    brand: 'Plum',
    resultText: 'my texture looked visibly smoother and less oily by week one',
    cutawayKey: 'serum',
  },
  {
    id: 'lakme-spf50',
    name: 'Lakmé Sun Expert SPF 50 Tinted Gel',
    category: 'skincare',
    audience: 'Indian women who hate white cast from sunscreens',
    problem: 'greasy white cast every time you step out in Indian sun',
    productType: 'chalky sunscreens',
    priceText: '₹449',
    brand: 'Lakmé',
    resultText: 'zero white cast and it sits like a light primer under makeup',
    cutawayKey: 'flatlay',
  },
  {
    id: 'cotton-kurta-set',
    name: 'Pastel Mulmul Cotton Co-ord Set',
    category: 'fashion',
    audience: 'Indian women looking for breathable everyday office outfits',
    problem: 'stiff summer fabrics that feel uncomfortable by noon',
    productType: 'everyday kurtas',
    priceText: '₹899',
    brand: 'BharatBazaro Finds',
    resultText: 'everyone at work asked where I picked it up from',
    cutawayKey: 'flatlay',
  },
  {
    id: 'protein-makhana',
    name: 'Roasted Peri-Peri Fox Nuts (Makhana)',
    category: 'food',
    audience: 'busy professionals craving healthy 5 PM snacks',
    problem: 'reaching for oily chips during late evening work calls',
    productType: 'packaged snacks',
    priceText: '₹249',
    brand: 'Farmley',
    resultText: 'super crunchy, light, and I stopped craving fried snacks completely',
    cutawayKey: 'flatlay',
  },
  {
    id: 'mini-face-steamer',
    name: 'Nano Ionic Facial Steamer & Mist Tool',
    category: 'gadgets',
    audience: 'skincare lovers who want salon glow at home',
    problem: 'clogged pores and expensive monthly salon cleanups',
    productType: 'facial steamers',
    priceText: '₹1,199',
    brand: 'BharatBazaro Tech',
    resultText: 'two minutes before serum makes my whole routine absorb twice as well',
    cutawayKey: 'serum',
  },
  {
    id: 'pilates-resistance-kit',
    name: '15-Minute Home Toning Resistance Band Set',
    category: 'fitness',
    audience: 'busy women working out at home without gym machines',
    problem: 'skipping workouts because getting to the gym takes an hour',
    productType: 'home workout kits',
    priceText: '₹499',
    brand: 'Boldfit',
    resultText: 'my arms and core actually felt sore after just 15 minutes at home',
    cutawayKey: 'flatlay',
  },
];

export const UGC_CATEGORY_LABELS: Record<UgcCategory, string> = {
  skincare: 'Skincare & Beauty',
  fashion: 'Fashion',
  food: 'Food',
  gadgets: 'Gadgets',
  fitness: 'Fitness',
};

export const UGC_HOOK_LIBRARY: UgcHookItem[] = [
  // Skincare
  { id: 'sk-1', category: 'skincare', template: 'I was skeptical about [product] until day 5.' },
  { id: 'sk-2', category: 'skincare', template: 'Nobody warns you about this when your skin gets [problem].' },
  { id: 'sk-3', category: 'skincare', template: 'I swapped one thing in my routine and everything changed.' },
  { id: 'sk-4', category: 'skincare', template: 'Stop buying [product type] until you watch this.' },
  // Fashion
  { id: 'fa-1', category: 'fashion', template: "This [item] is under [price] and everyone asks where it's from." },
  { id: 'fa-2', category: 'fashion', template: 'I wore the same [item] 5 ways, tell me which one wins.' },
  { id: 'fa-3', category: 'fashion', template: 'Three outfit mistakes I stopped making.' },
  { id: 'fa-4', category: 'fashion', template: "I didn't expect [brand] to fit like this." },
  // Food
  { id: 'fo-1', category: 'food', template: 'I found the easiest [dish] and it takes 10 minutes.' },
  { id: 'fo-2', category: 'food', template: 'This is the only [snack] I keep buying.' },
  { id: 'fo-3', category: 'food', template: "POV: you tried [product] and now you can't go back." },
  { id: 'fo-4', category: 'food', template: "I tested [product] so you don't waste your money." },
  // Gadgets
  { id: 'ga-1', category: 'gadgets', template: 'I bought this on a whim and now I use it every day.' },
  { id: 'ga-2', category: 'gadgets', template: 'This [gadget] replaced three things on my desk.' },
  { id: 'ga-3', category: 'gadgets', template: 'Wait until you see what this does in 10 seconds.' },
  { id: 'ga-4', category: 'gadgets', template: 'Why is nobody talking about [gadget]?' },
  // Fitness
  { id: 'fi-1', category: 'fitness', template: "I did this for 14 days, here's what I noticed." },
  { id: 'fi-2', category: 'fitness', template: 'The beginner mistake that stalls most people.' },
  { id: 'fi-3', category: 'fitness', template: 'If you only have 15 minutes, do this.' },
  { id: 'fi-4', category: 'fitness', template: 'I tried [product] for a week, honest review.' },
];

export const VOICE_DIRECTION_TEXT =
  "Talk like you're telling a friend about something you just found. Relaxed, a little excited, short pauses, no announcer voice.";

export function countWords(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

export function estimateUgcDurationSec(text: string, voiceRate = 1.03): number {
  const words = countWords(text);
  if (words === 0) return 0;
  const safeRate = Math.max(0.75, Math.min(1.5, voiceRate || 1.03));
  // Natural conversational UGC pace is ~2.85 words/sec at 1.0x
  return Math.round((words / (2.85 * safeRate)) * 10) / 10;
}

export function applyHookTemplate(
  template: string,
  values: {
    product: string;
    problem?: string;
    productType?: string;
    priceText?: string;
    brand?: string;
  }
): string {
  const product = values.product.trim() || 'this skincare serum';
  const problem = values.problem?.trim() || 'dull and dehydrated';
  const productType = values.productType?.trim() || 'serums';
  const price = values.priceText?.trim() || '₹599';
  const brand = values.brand?.trim() || product.split(/\s+/)[0] || 'this brand';

  return template
    .replace(/\[product\]/gi, product)
    .replace(/\[problem\]/gi, problem)
    .replace(/\[product type\]/gi, productType)
    .replace(/\[item\]/gi, product)
    .replace(/\[price\]/gi, price)
    .replace(/\[brand\]/gi, brand)
    .replace(/\[dish\]/gi, product)
    .replace(/\[snack\]/gi, product)
    .replace(/\[gadget\]/gi, product);
}

export function buildCreatorImagePrompt(creator: UgcCreatorPersona): string {
  return `Candid selfie photo of a beautiful ${creator.age}-year-old Indian woman, ${creator.hair}, ${creator.outfit}, sitting in a ${creator.setting}. ${creator.lighting}, phone held at arm's length, slightly imperfect framing, real skin texture, looking into the camera. Vertical 9:16. Not studio, not glossy.`;
}

export function buildUgcScriptPrompt(input: {
  product: string;
  audience: string;
  language?: UgcLanguage;
}): string {
  const product = input.product.trim() || 'Minimalist 10% Vitamin C Face Serum';
  const audience = input.audience.trim() || 'Indian women looking for everyday skincare glow';
  const langInstruction =
    input.language === 'hi'
      ? ' Write in natural spoken Hindi (Devanagari).'
      : input.language === 'hinglish'
        ? ' Write in natural spoken Indian Hinglish (how friends chat in Mumbai/Delhi).'
        : '';

  return `Write a 20 second UGC script for ${product} aimed at ${audience}. Structure: hook in the first 2 seconds, the problem, what I tried, the result, a soft call to action mentioning bharatbazaro.com. Use casual spoken language with contractions, no ad-speak, max 55 words. Give me 3 different hooks to choose from.${langInstruction}`;
}

export function buildMotionPrompt(product: string): string {
  const cleanProduct = product.trim() || 'the product';
  return `The Indian woman in the reference image talks naturally to the camera, small authentic head movements, gentle blinks, and lifts ${cleanProduct} toward the lens at the end with a warm smile. Slight handheld phone shake. No camera cuts. Keep the face identical to the reference.`;
}

export function buildScriptStyleVideoPrompt(input: {
  creator: UgcCreatorPersona;
  product: string;
  hookLine: string;
}): string {
  const cleanProduct = input.product.trim() || 'Minimalist Vitamin C Serum';
  const cleanHook = (input.hookLine || `I was skeptical about ${cleanProduct} until day 5.`).replace(/"/g, "'");
  return `SCENE: ${input.creator.setting}, ${input.creator.lighting}, ${input.creator.mood}. A ${input.creator.age}-year-old Indian woman looks straight into the phone camera. PERSON: "${cleanHook}" [camera: slow push in]. She lifts ${cleanProduct} toward the lens and smiles. CUT TO BLACK. END OF VIDEO.`;
}

export function buildDeterministicUgcScript(input: {
  product: string;
  audience?: string;
  category: UgcCategory;
  problem?: string;
  resultText?: string;
  hookLine?: string;
  language?: UgcLanguage;
}): { script: string; hooks: string[] } {
  const product = input.product.trim() || 'Minimalist 10% Vitamin C Face Serum';
  const problem = input.problem?.trim() || 'dull, tired skin by midday';
  const result = input.resultText?.trim() || 'my skin actually looked brighter and calmer by day five';
  const lang = input.language || 'en';

  const categoryHooks = UGC_HOOK_LIBRARY.filter((h) => h.category === input.category)
    .slice(0, 3)
    .map((h) =>
      applyHookTemplate(h.template, {
        product,
        problem,
        productType: input.category === 'skincare' ? 'serums' : input.category,
        priceText: '₹599',
        brand: product.split(/\s+/)[0],
      })
    );

  const chosenHook = input.hookLine?.trim() || categoryHooks[0] || `I was skeptical about ${product} until day 5.`;

  if (lang === 'hi') {
    const hiHooks = [
      `सच बताऊँ, ${product} पर पहले भरोसा नहीं था, पर दिन 5 तक सब बदल गया।`,
      `अगर स्किन शाम तक डल लगती है, तो एक सेकंड रुकिए।`,
      `रूटीन में बस ${product} बदला और फर्क खुद दिख गया।`,
    ];
    const activeHiHook =
      input.hookLine?.trim() && /[\u0900-\u097F]/.test(input.hookLine) ? input.hookLine.trim() : hiHooks[0];
    const script = `${activeHiHook} पहले रोज़ स्किन डल लगती थी। फिर मैंने ${product} ट्राई किया। पाँच दिन में ही चेहरा फ्रेश और ग्लोइंग हो गया। लिंक bharatbazaro.com पर है।`;
    return { script, hooks: hiHooks };
  }

  if (lang === 'hinglish') {
    const hinglishHooks = [
      `Honestly, ${product} pe mujhe doubt tha until day 5.`,
      `Agar aapko bhi ${problem} hota hai, toh ye zaroor dekho.`,
      `Maine routine mein bas ${product} swap kiya and look at the glow.`,
    ];
    const activeHook = input.hookLine?.trim() || hinglishHooks[0];
    const script = `${activeHook} Mujhe roz ${problem} se irritation hoti thi. Phir maine ${product} try kiya, super light hai. Five days mein hi ${result}. Best deal bharatbazaro.com pe hai.`;
    return { script, hooks: hinglishHooks };
  }

  const script = `${chosenHook} I kept fighting ${problem}. So I tried ${product} every morning, and ${result}. Grab today's deal on bharatbazaro.com.`;
  return { script, hooks: categoryHooks };
}

export interface BudgetPlanDetail {
  tier: UgcBudgetTier;
  title: string;
  subtitle: string;
  bullets: string[];
  copyPrompt: string;
}

export function buildBudgetPlan(tier: UgcBudgetTier, product: string): BudgetPlanDetail {
  const cleanProduct = product.trim() || 'Minimalist 10% Vitamin C Face Serum';

  if (tier === 'budget10') {
    return {
      tier,
      title: 'Got about $10 to spend?',
      subtitle: "Don't spread $10 across five tools. Spend it where the free plan hurts you most and keep everything else free.",
      bullets: [
        'Pick one upgrade: the video tool if you run out of credits first, or the voice tool if you need longer or cleaner audio.',
        'Buy for one month only, batch 15–20 beauty review reels while it is active, then check conversion.',
        'Write 5 to 8 scripts and lock your Indian creator reference portrait first so every paid credit goes to a final clip.',
        'Keep captions, product cutaways, and 1080×1920 export free inside this studio or CapCut.',
      ],
      copyPrompt: `I have about $10 to spend this month for ${cleanProduct} UGC reviews. The free tools I use are Gemini 3.8 TTS, BharatBazaro UGC Studio, TAAFT/Google Flow, and CapCut. Tell me which single upgrade would improve my AI UGC beauty videos the most, and plan the videos I should batch while it's active.`,
    };
  }

  if (tier === 'budget20') {
    return {
      tier,
      title: 'Got about $20 to spend?',
      subtitle: '$20 lets you fix two weak spots or buy one stronger plan with watermark removal.',
      bullets: [
        'Split it across video credits + voice, or pick one stronger video tier for 1080p lip-sync and faster queues.',
        'Prioritize watermark removal so your Indian skincare & beauty UGC looks indistinguishable from real creator reels.',
        'Batch one to two weeks of Hindi + English reviews in a single sitting while your credits last.',
        'Test one paid-tier clip against one free clip on Reels/Shorts and keep only what drives higher watch time.',
      ],
      copyPrompt: `I have about $20 to spend this month on making AI UGC beauty review videos for ${cleanProduct}. Compare splitting it across two tools with buying one stronger plan, then recommend the best option and a 2 week batching schedule.`,
    };
  }

  return {
    tier: 'free',
    title: 'Free Daily Stack ($0)',
    subtitle: 'Rotate free allowances cleanly and batch clips on refresh days.',
    bullets: [
      'Creator Face: Lock one consistent Indian woman portrait from Step 1 (or Gemini/Leonardo/Dreamina free daily credits) so viewers recognize your creator.',
      'Script & Voice: Generate 55-word scripts with Gemini 4 Hydrogen + natural friend voice with Gemini 3.8 Flash TTS right here.',
      'Animation & Lip-Sync: Rotate There’s An AI For That (free mode), Google Flow (free daily credits), Dreamina, Hedra, or render directly here with handheld motion & product cutaways.',
      'Edit & Export: Word-by-word highlight captions, 2–3 product close-up shots, 10% quiet BGM, and 1080×1920 vertical export.',
    ],
    copyPrompt: `Plan a $0 free-tier weekly batching schedule to create 6 Indian beauty UGC reels (3 Hindi, 3 English) for ${cleanProduct} using consistent creator portraits, 55-word hook scripts, and word-by-word captions.`,
  };
}
