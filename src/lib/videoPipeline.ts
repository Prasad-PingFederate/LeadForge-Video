import {
  TASK_STATE_COMPLETE,
  TASK_STATE_FAILED,
  TASK_STATE_PROCESSING,
  type StoryboardScene,
  type SubtitleAnimation,
  type SubtitleCue,
  type VideoAspect,
  type VideoParams,
  type VideoTaskRecord,
  type VideoTransitionMode,
  type VisualFxPreset,
} from './types.ts';

export const DEFAULT_BRAND_DOMAIN = 'bharatbazaro.com';

export const DEFAULT_SCRIPT_SYSTEM_PROMPT = `# Role: Video Script Generator

## Goals:
Generate a script for a video, depending on the subject of the video.

## Constrains:
1. the script is to be returned as a string with the specified number of paragraphs.
2. do not under any circumstance reference this prompt in your response.
3. get straight to the point, don't start with unnecessary things like, "welcome to this video".
4. you must not include any type of markdown or formatting in the script, never use a title.
5. only return the raw content of the script.
6. do not include "voiceover", "narrator" or similar indicators of what should be spoken at the beginning of each paragraph or line.
7. you must not mention the prompt, or anything about the script itself. also, never talk about the amount of paragraphs or lines. just write the script.
8. respond in the same language as the video subject.`;

export const DEFAULT_SUBTITLE_SETTINGS = {
  subtitle_enabled: true,
  font_name: 'MicrosoftYaHeiBold.ttc',
  subtitle_position: 'bottom' as const,
  custom_position: 70,
  subtitle_display_mode: 'sentence' as const,
  subtitle_animation: 'pop_spring' as const,
  text_fore_color: '#FFFFFF',
  font_size: 60,
  stroke_color: '#000000',
  stroke_width: 1.5,
  subtitle_background_enabled: true,
  text_background_color: '#000000',
  rounded_subtitle_background: true,
};

export const DEFAULT_VIDEO_PARAMS: VideoParams = {
  video_subject: '',
  video_script: '',
  video_terms: [],
  video_language: '',
  paragraph_number: 1,
  video_script_prompt: '',
  custom_system_prompt: DEFAULT_SCRIPT_SYSTEM_PROMPT,

  video_source: 'pexels',
  video_concat_mode: 'random',
  match_materials_to_script: false,
  video_transition_mode: 'FadeIn',
  video_aspect: '9:16',
  video_fit_mode: 'cover',
  image_motion: 'zoom',
  video_clip_duration: 3,
  video_clip_speed: 1.0,
  video_count: 1,
  video_codec: 'default',

  brand_watermark_enabled: true,
  brand_watermark_text: DEFAULT_BRAND_DOMAIN,
  visual_fx_preset: 'cinematic',
  fx_particles_enabled: true,
  fx_audio_visualizer_enabled: true,
  fx_vignette_enabled: true,

  voice_mode: 'tts',
  tts_server: 'gemini-3.8-flash-tts',
  voice_name: 'Kore',
  voice_style: 'Energetic, persuasive deal showcase host with crisp pacing',
  voice_volume: 1.0,
  voice_rate: 1.0,
  custom_audio_file: '',

  bgm_type: 'random',
  bgm_file: '',
  bgm_volume: 0.25,
  audio_auto_ducking: true,
  audio_transition_sfx: true,

  ...DEFAULT_SUBTITLE_SETTINGS,
};

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'your', 'have', 'are',
  'was', 'were', 'will', 'what', 'when', 'where', 'which', 'about', 'into',
  'more', 'than', 'then', 'them', 'they', 'their', 'there', 'just', 'like',
  'over', 'also', 'even', 'only', 'make', 'makes', 'every', 'how', 'why',
  'can', 'you', 'our', 'not', 'but', 'all', 'its', 'has', 'had', 'out',
]);

const SCENE_PALETTES: Array<{ gradient: [string, string]; accent: string }> = [
  { gradient: ['#0f172a', '#1e3a8a'], accent: '#38bdf8' },
  { gradient: ['#1e1b4b', '#4c1d95'], accent: '#c084fc' },
  { gradient: ['#064e3b', '#0f766e'], accent: '#34d399' },
  { gradient: ['#27272a', '#7c2d12'], accent: '#fb923c' },
  { gradient: ['#18181b', '#881337'], accent: '#fb7185' },
  { gradient: ['#172554', '#0e7490'], accent: '#22d3ee' },
];

export interface VisualFxTheme {
  tintOverlay: string;
  vignetteStrength: number;
  sheenColor: string;
  particleColor: string;
  badgeAccent: string;
  highlightColor: string;
}

export function getVisualFxTheme(preset: VisualFxPreset): VisualFxTheme {
  switch (preset) {
    case 'vibrant_deal':
      return {
        tintOverlay: 'rgba(234, 88, 12, 0.14)',
        vignetteStrength: 0.52,
        sheenColor: 'rgba(251, 191, 36, 0.22)',
        particleColor: '#fbbf24',
        badgeAccent: '#f97316',
        highlightColor: '#fde047',
      };
    case 'neon_pulse':
      return {
        tintOverlay: 'rgba(139, 92, 246, 0.18)',
        vignetteStrength: 0.58,
        sheenColor: 'rgba(34, 211, 238, 0.22)',
        particleColor: '#38bdf8',
        badgeAccent: '#22d3ee',
        highlightColor: '#67e8f9',
      };
    case 'editorial_warm':
      return {
        tintOverlay: 'rgba(180, 83, 9, 0.14)',
        vignetteStrength: 0.48,
        sheenColor: 'rgba(253, 230, 138, 0.18)',
        particleColor: '#fed7aa',
        badgeAccent: '#f59e0b',
        highlightColor: '#fcd34d',
      };
    case 'clean_studio':
      return {
        tintOverlay: 'rgba(15, 23, 42, 0.04)',
        vignetteStrength: 0.28,
        sheenColor: 'rgba(255, 255, 255, 0.14)',
        particleColor: '#e2e8f0',
        badgeAccent: '#ff4b4b',
        highlightColor: '#fbbf24',
      };
    case 'cinematic':
    default:
      return {
        tintOverlay: 'rgba(14, 116, 144, 0.14)',
        vignetteStrength: 0.56,
        sheenColor: 'rgba(56, 189, 248, 0.18)',
        particleColor: '#7dd3fc',
        badgeAccent: '#ff4b4b',
        highlightColor: '#facc15',
      };
  }
}

export function normalizeBrandWatermark(text?: string): string {
  const cleaned = (text || '').trim();
  return cleaned || DEFAULT_BRAND_DOMAIN;
}

export function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

export function computeTransitionTransform(
  mode: VideoTransitionMode,
  sceneIndex: number,
  sceneProgress: number,
  sceneDurationSec: number,
  width: number,
  height: number
): {
  opacity: number;
  translateX: number;
  translateY: number;
  scale: number;
  effectiveMode: Exclude<VideoTransitionMode, 'Shuffle'>;
} {
  const shuffleModes: Array<Exclude<VideoTransitionMode, 'Shuffle' | 'None'>> = [
    'FadeIn',
    'SlideIn',
    'ZoomIn',
    'FadeOut',
    'SlideOut',
    'ZoomOut',
  ];
  const effectiveMode: Exclude<VideoTransitionMode, 'Shuffle'> =
    mode === 'Shuffle'
      ? shuffleModes[Math.max(0, sceneIndex - 1) % shuffleModes.length]
      : mode;

  const transitionFraction = Math.min(0.32, 0.55 / Math.max(0.8, sceneDurationSec));
  const enterT = transitionFraction > 0 ? Math.min(1, sceneProgress / transitionFraction) : 1;
  const exitT =
    transitionFraction > 0
      ? Math.min(1, Math.max(0, (1 - sceneProgress) / transitionFraction))
      : 1;
  const easedEnter = easeOutCubic(enterT);
  const easedExit = easeOutCubic(exitT);

  switch (effectiveMode) {
    case 'FadeIn':
      return { opacity: easedEnter, translateX: 0, translateY: 0, scale: 1, effectiveMode };
    case 'FadeOut':
      return { opacity: easedExit, translateX: 0, translateY: 0, scale: 1, effectiveMode };
    case 'SlideIn':
      return {
        opacity: Math.min(1, 0.35 + easedEnter * 0.65),
        translateX: (1 - easedEnter) * width * 0.24,
        translateY: 0,
        scale: 1,
        effectiveMode,
      };
    case 'SlideOut':
      return {
        opacity: Math.min(1, 0.35 + easedExit * 0.65),
        translateX: -(1 - easedExit) * width * 0.24,
        translateY: 0,
        scale: 1,
        effectiveMode,
      };
    case 'ZoomIn':
      return {
        opacity: Math.min(1, 0.4 + easedEnter * 0.6),
        translateX: 0,
        translateY: 0,
        scale: 0.88 + easedEnter * 0.12,
        effectiveMode,
      };
    case 'ZoomOut':
      return {
        opacity: Math.min(1, 0.4 + easedExit * 0.6),
        translateX: 0,
        translateY: (1 - easedExit) * height * 0.04,
        scale: 1 + (1 - easedExit) * 0.14,
        effectiveMode,
      };
    case 'None':
    default:
      return { opacity: 1, translateX: 0, translateY: 0, scale: 1, effectiveMode: 'None' };
  }
}

export function computeSubtitleAnimationFrame(
  animation: SubtitleAnimation,
  cueProgress: number,
  text: string
): {
  scale: number;
  translateY: number;
  opacity: number;
  highlightWordIndex: number;
} {
  const p = Math.max(0, Math.min(1, cueProgress));
  const words = text.trim().split(/\s+/).filter(Boolean);

  if (animation === 'pop_spring') {
    const enter = Math.min(1, p / 0.22);
    // Elastic overshoot curve: 0.8 -> 1.07 -> 1.0
    const scale =
      enter < 0.65
        ? 0.82 + (enter / 0.65) * 0.25
        : 1.07 - ((enter - 0.65) / 0.35) * 0.07;
    return {
      scale: Math.round(scale * 1000) / 1000,
      translateY: (1 - easeOutCubic(enter)) * 10,
      opacity: Math.min(1, enter * 1.4),
      highlightWordIndex: -1,
    };
  }

  if (animation === 'slide_up') {
    const enter = easeOutCubic(Math.min(1, p / 0.25));
    return {
      scale: 1,
      translateY: (1 - enter) * 20,
      opacity: enter,
      highlightWordIndex: -1,
    };
  }

  if (animation === 'karaoke_glow') {
    const idx = words.length > 0 ? Math.min(words.length - 1, Math.floor(p * words.length)) : -1;
    const enter = easeOutCubic(Math.min(1, p / 0.18));
    return {
      scale: 0.96 + enter * 0.04,
      translateY: 0,
      opacity: Math.min(1, 0.5 + enter * 0.5),
      highlightWordIndex: idx,
    };
  }

  return { scale: 1, translateY: 0, opacity: 1, highlightWordIndex: -1 };
}

export function computeDuckedBgmVolume(
  baseVolume: number,
  isVoiceActive: boolean,
  autoDucking: boolean
): number {
  const safeBase = Math.max(0, Math.min(1, Number.isFinite(baseVolume) ? baseVolume : 0.25));
  if (!autoDucking || !isVoiceActive) return safeBase;
  return Math.round(safeBase * 0.35 * 1000) / 1000;
}

export function aspectToResolution(aspect: VideoAspect): { width: number; height: number } {
  switch (aspect) {
    case '16:9':
      return { width: 1920, height: 1080 };
    case '1:1':
      return { width: 1080, height: 1080 };
    case '9:16':
    default:
      return { width: 1080, height: 1920 };
  }
}

export function validateVideoParams(
  params: Pick<
    VideoParams,
    | 'video_subject'
    | 'video_script'
    | 'video_clip_duration'
    | 'video_count'
    | 'font_size'
    | 'stroke_width'
    | 'subtitle_enabled'
    | 'subtitle_background_enabled'
    | 'text_fore_color'
    | 'text_background_color'
  >
): {
  valid: boolean;
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];

  const subject = (params.video_subject || '').trim();
  const script = (params.video_script || '').trim();
  if (!subject && !script) {
    errors.push('Video Subject and Video Script cannot both be empty');
  }
  if (!Number.isFinite(params.video_clip_duration) || params.video_clip_duration < 1 || params.video_clip_duration > 15) {
    errors.push('Clip duration must be between 1 and 15 seconds');
  }
  if (!Number.isFinite(params.video_count) || params.video_count < 1 || params.video_count > 5) {
    errors.push('Videos per run must be between 1 and 5');
  }
  if (!Number.isFinite(params.font_size) || params.font_size < 12 || params.font_size > 120) {
    errors.push('Font size must be between 12 and 120');
  }
  if (!Number.isFinite(params.stroke_width) || params.stroke_width < 0 || params.stroke_width > 10) {
    errors.push('Outline width must be between 0 and 10');
  }
  if (
    params.subtitle_enabled &&
    params.subtitle_background_enabled &&
    params.text_fore_color.toLowerCase() === params.text_background_color.toLowerCase()
  ) {
    warnings.push('Subtitle text and background use the same color, so subtitles may not be visible.');
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function splitScriptSentences(script: string): string[] {
  const cleaned = script.replace(/\[(pause|silence|停顿)\s*:\s*[\d.]+s?\]/gi, ' ').trim();
  if (!cleaned) return [];
  const rawParts = cleaned
    .split(/(?<=[!?;])\s+|(?<=\.)\s+|(?<=[。！？；।])\s*|\n+/u)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  return rawParts.length > 0 ? rawParts : [cleaned];
}

export function estimateVoiceoverDuration(
  script: string,
  rate = 1.0
): { minSec: number; maxSec: number; estimatedSec: number } {
  const safeRate = Math.max(0.5, Math.min(2.0, Number.isFinite(rate) ? rate : 1.0));
  const cleaned = script.trim();
  if (!cleaned) {
    return { minSec: 0, maxSec: 0, estimatedSec: 0 };
  }
  const cjkCount = (cleaned.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
  const nonCjkWords = cleaned
    .replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length;

  const baseSeconds = (cjkCount / 4.2 + nonCjkWords / 2.6) / safeRate;
  const estimatedSec = Math.max(4, Math.round(baseSeconds * 10) / 10);
  return {
    minSec: Math.max(3, Math.floor(estimatedSec * 0.85)),
    maxSec: Math.ceil(estimatedSec * 1.15),
    estimatedSec,
  };
}

export function formatSrtTimestamp(seconds: number): string {
  const safeMs = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(safeMs / 3600000);
  const minutes = Math.floor((safeMs % 3600000) / 60000);
  const secs = Math.floor((safeMs % 60000) / 1000);
  const ms = safeMs % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function buildSubtitles(
  script: string,
  voiceRate = 1.0,
  displayMode: 'sentence' | 'word_by_word' = 'sentence',
  targetDurationSec?: number
): { cues: SubtitleCue[]; srt: string; durationSec: number } {
  const sentences = splitScriptSentences(script);
  if (sentences.length === 0) {
    return { cues: [], srt: '', durationSec: 0 };
  }

  const estimatedSec =
    targetDurationSec && Number.isFinite(targetDurationSec) && targetDurationSec >= 2
      ? targetDurationSec
      : estimateVoiceoverDuration(script, voiceRate).estimatedSec;

  const totalWeight = sentences.reduce((acc, s) => acc + Math.max(4, s.length), 0);
  const cues: SubtitleCue[] = [];
  let cursor = 0;

  for (const sentence of sentences) {
    const share = (Math.max(4, sentence.length) / totalWeight) * estimatedSec;
    const sentenceDur = Math.max(1.0, Math.round(share * 100) / 100);

    if (displayMode === 'word_by_word') {
      const words = sentence.split(/\s+/).filter(Boolean);
      const step = words.length > 0 ? sentenceDur / words.length : sentenceDur;
      for (const word of words) {
        const startSec = Math.round(cursor * 100) / 100;
        const endSec = Math.round((cursor + step) * 100) / 100;
        cues.push({ index: cues.length + 1, startSec, endSec, text: word });
        cursor += step;
      }
    } else {
      const startSec = Math.round(cursor * 100) / 100;
      const endSec = Math.round((cursor + sentenceDur) * 100) / 100;
      cues.push({ index: cues.length + 1, startSec, endSec, text: sentence });
      cursor += sentenceDur;
    }
  }

  const srt = cues
    .map((cue) => `${cue.index}\n${formatSrtTimestamp(cue.startSec)} --> ${formatSrtTimestamp(cue.endSec)}\n${cue.text}\n`)
    .join('\n');

  return {
    cues,
    srt,
    durationSec: Math.round(cursor * 100) / 100,
  };
}

export function buildDeterministicScript(subject: string, language = '', paragraphNumber = 1): string {
  const topic = subject.trim() || 'How AI is changing everyday life';
  const count = Math.max(1, Math.min(10, Math.round(paragraphNumber || 1)));
  const isChinese = language === 'zh' || /[\u4e00-\u9fff]/.test(topic);
  const isHindi = language === 'hi' || /[\u0900-\u097f]/.test(topic);

  if (isChinese) {
    const templates = [
      `${topic}正在悄然改变我们的日常节奏。过去需要耗费数小时才能完成的任务，如今借助智能工具几分钟就能高效落地。`,
      `真正带来差距的并不是复杂的理论，而是每天都能用得上的小改变。从清晨的效率规划到晚间的灵感创作，精准的自动化让注意力回到真正重要的事情上。`,
      `现在就开始尝试一个简单场景，把重复工作交给系统，把创造力留给自己。更多精选好物与实用推荐，尽在 bharatbazaro.com。`,
    ];
    return Array.from({ length: count }, (_, i) => templates[i % templates.length]).join('\n\n');
  }

  if (isHindi) {
    const templates = [
      `${topic} आज हर स्मार्ट यूज़र की पहली पसंद बन रहा है। कम समय और बेहतर क्वालिटी के साथ यह रोज़मर्रा के काम को पहले से कहीं आसान बना देता है।`,
      `इसकी सबसे बड़ी खासियत है भरोसेमंद परफॉर्मेंस और शानदार वैल्यू। सही समय पर सही चुनाव करने से आपका समय और पैसा दोनों बचते हैं।`,
      `अगर आप भी अपग्रेड करने की सोच रहे हैं, तो इस मौके को हाथ से न जाने दें। अभी bharatbazaro.com पर चेक करें और स्मार्ट शॉपिंग का फायदा उठाएँ।`,
    ];
    return Array.from({ length: count }, (_, i) => templates[i % templates.length]).join('\n\n');
  }

  const templates = [
    `${topic} is reshaping how we work, create, and make decisions every single day. Tasks that once took hours of manual effort now happen in seconds with smarter workflows.`,
    `What makes the biggest difference is not complex theory, but small practical upgrades you feel right away. From faster morning routines to clearer creative focus, intelligent tools free up time for what matters most.`,
    `Start with one everyday upgrade today and discover handpicked finds on bharatbazaro.com before the best offers sell out.`,
  ];
  return Array.from({ length: count }, (_, i) => templates[i % templates.length]).join('\n\n');
}

export function extractDeterministicTerms(subject: string, script: string, amount = 5): string[] {
  const safeAmount = Math.max(1, Math.min(20, Math.round(amount || 5)));
  const combined = `${subject} ${script}`.toLowerCase();
  const englishWords = combined
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));

  const unique: string[] = [];
  for (const word of englishWords) {
    if (!unique.includes(word)) {
      unique.push(word);
    }
    if (unique.length >= safeAmount) break;
  }

  const fallbacks = ['modern lifestyle', 'cinematic workspace', 'technology motion', 'city timelapse', 'creative studio'];
  let fallbackIdx = 0;
  while (unique.length < safeAmount) {
    const candidate = fallbacks[fallbackIdx % fallbacks.length];
    if (!unique.includes(candidate)) {
      unique.push(candidate);
    } else {
      unique.push(`visual scene ${unique.length + 1}`);
    }
    fallbackIdx++;
  }

  return unique.slice(0, safeAmount);
}

export function buildStoryboardScenes(
  terms: string[],
  cues: SubtitleCue[],
  durationSec: number,
  clipDuration: number,
  concatMode: 'random' | 'sequential'
): StoryboardScene[] {
  const safeDuration = Math.max(4, durationSec || 12);
  const safeClip = Math.max(1, Math.min(15, clipDuration || 3));
  const sceneCount = Math.max(2, Math.min(12, Math.ceil(safeDuration / safeClip)));
  const step = safeDuration / sceneCount;
  const keywords = terms.length > 0 ? terms : ['cinematic visual', 'modern motion', 'dynamic closeup'];

  const scenes: StoryboardScene[] = [];
  for (let i = 0; i < sceneCount; i++) {
    const startSec = Math.round(i * step * 100) / 100;
    const endSec = Math.round(Math.min(safeDuration, (i + 1) * step) * 100) / 100;
    const kwIndex = concatMode === 'sequential'
      ? i % keywords.length
      : (i * 2 + 1) % keywords.length;
    const palette = SCENE_PALETTES[i % SCENE_PALETTES.length];
    const matchingCue = cues.find((c) => c.startSec <= startSec + 0.5 && c.endSec >= startSec);
    scenes.push({
      index: i + 1,
      keyword: keywords[kwIndex],
      startSec,
      endSec,
      gradient: palette.gradient,
      accent: palette.accent,
      caption: matchingCue?.text || keywords[kwIndex],
    });
  }
  return scenes;
}

export function buildDeterministicSocialMetadata(subject: string, platform = 'tiktok'): {
  title: string;
  caption: string;
  hashtags: string[];
} {
  const cleanSubject = subject.trim() || 'Short Video Highlight';
  const title = cleanSubject.length > 72 ? `${cleanSubject.slice(0, 69)}...` : cleanSubject;
  const words = extractDeterministicTerms(cleanSubject, '', 3).map((w) => `#${w.replace(/[^a-z0-9]/gi, '')}`);
  const platformTag = platform === 'youtube' ? '#shorts' : platform === 'instagram' ? '#reels' : '#fyp';
  const hashtags = Array.from(new Set([platformTag, '#bharatbazaro', ...words, '#deals'])).slice(0, 5);
  return {
    title,
    caption: `${cleanSubject} — Watch till the end and explore more at ${DEFAULT_BRAND_DOMAIN}.`,
    hashtags,
  };
}

export function isTaskBusy(task: Pick<VideoTaskRecord, 'state'>): boolean {
  return task.state === TASK_STATE_PROCESSING;
}

export function getTaskStatusLabel(state: number): 'complete' | 'failed' | 'processing' {
  if (state === TASK_STATE_COMPLETE) return 'complete';
  if (state === TASK_STATE_FAILED) return 'failed';
  return 'processing';
}

export function parseSettingsPreset(rawJson: string): Partial<VideoParams> | null {
  try {
    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const candidate = parsed.params && typeof parsed.params === 'object' ? parsed.params : parsed;
    const allowedKeys = new Set(Object.keys(DEFAULT_VIDEO_PARAMS));
    const filtered: Record<string, unknown> = {};
    let matchedCount = 0;

    for (const [key, value] of Object.entries(candidate)) {
      if (allowedKeys.has(key)) {
        filtered[key] = value;
        matchedCount++;
      }
    }
    return matchedCount > 0 ? (filtered as Partial<VideoParams>) : null;
  } catch {
    return null;
  }
}
