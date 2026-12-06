export type VideoAspect = '9:16' | '16:9' | '1:1';
export type VideoConcatMode = 'random' | 'sequential';
export type VideoFitMode = 'cover' | 'contain';
export type ImageMotion = 'static' | 'zoom';
export type VideoTransitionMode =
  | 'None'
  | 'Shuffle'
  | 'FadeIn'
  | 'FadeOut'
  | 'SlideIn'
  | 'SlideOut'
  | 'ZoomIn'
  | 'ZoomOut';

export type VisualFxPreset =
  | 'cinematic'
  | 'vibrant_deal'
  | 'neon_pulse'
  | 'editorial_warm'
  | 'clean_studio';

export type VoiceMode = 'tts' | 'upload' | 'none';
export type SubtitlePosition = 'top' | 'center' | 'bottom' | 'two_thirds_bottom' | 'custom';
export type SubtitleDisplayMode = 'sentence' | 'word_by_word';
export type SubtitleAnimation = 'none' | 'pop_spring' | 'karaoke_glow' | 'slide_up';

export const TASK_STATE_FAILED = -1;
export const TASK_STATE_COMPLETE = 1;
export const TASK_STATE_PROCESSING = 4;

export type TaskStateCode =
  | typeof TASK_STATE_FAILED
  | typeof TASK_STATE_COMPLETE
  | typeof TASK_STATE_PROCESSING;

export interface VideoParams {
  video_subject: string;
  video_script: string;
  video_terms: string[];
  video_language: string;
  paragraph_number: number;
  video_script_prompt: string;
  custom_system_prompt: string;

  video_source: string;
  video_concat_mode: VideoConcatMode;
  match_materials_to_script: boolean;
  video_transition_mode: VideoTransitionMode;
  video_aspect: VideoAspect;
  video_fit_mode: VideoFitMode;
  image_motion: ImageMotion;
  video_clip_duration: number;
  video_clip_speed: number;
  video_count: number;
  video_codec: string;

  brand_watermark_enabled: boolean;
  brand_watermark_text: string;
  visual_fx_preset: VisualFxPreset;
  fx_particles_enabled: boolean;
  fx_audio_visualizer_enabled: boolean;
  fx_vignette_enabled: boolean;

  voice_mode: VoiceMode;
  tts_server: string;
  voice_name: string;
  voice_style: string;
  voice_volume: number;
  voice_rate: number;
  custom_audio_file: string;

  bgm_type: string;
  bgm_file: string;
  bgm_volume: number;
  audio_auto_ducking: boolean;
  audio_transition_sfx: boolean;

  subtitle_enabled: boolean;
  font_name: string;
  subtitle_position: SubtitlePosition;
  custom_position: number;
  subtitle_display_mode: SubtitleDisplayMode;
  subtitle_animation: SubtitleAnimation;
  text_fore_color: string;
  font_size: number;
  stroke_color: string;
  stroke_width: number;
  subtitle_background_enabled: boolean;
  text_background_color: string;
  rounded_subtitle_background: boolean;
}

export interface SubtitleCue {
  index: number;
  startSec: number;
  endSec: number;
  text: string;
}

export interface StoryboardScene {
  index: number;
  keyword: string;
  startSec: number;
  endSec: number;
  gradient: [string, string];
  accent: string;
  caption: string;
}

export interface DealMetadata {
  asin: string;
  title: string;
  category: string;
  mrp: number;
  price: number;
  discount: number;
  savings: number;
  rating: number;
  reviews: number;
  affiliate_url: string;
  default_lang: string;
  default_voice: string;
  bgm: string;
  theme: {
    bgHex: string;
    headerHex: string;
    accentHex: string;
    headerText: string;
    hookBadge: string;
  };
}

export interface RenderedAsinRecord {
  asin: string;
  rendered_at_epoch: number;
  rendered_at_iso: string;
  title: string;
  video_file: string;
}

export interface UgcCreatorConfig {
  creator_id: string;
  creator_name: string;
  portrait_url: string;
  cutaway_urls: string[];
  product_name: string;
  category: string;
  hook_line: string;
}

export interface VideoTaskRecord {
  task_id: string;
  state: TaskStateCode;
  progress: number;
  stage: string;
  created_at: string;
  updated_at: string;
  params: VideoParams;
  script: string;
  terms: string[];
  duration_sec: number;
  resolution: { width: number; height: number };
  bgm_track: string | null;
  tts_audio_url?: string | null;
  tts_model_used?: string | null;
  tts_notice?: string | null;
  subtitles: SubtitleCue[];
  srt_content: string;
  scenes: StoryboardScene[];
  videos: string[];
  social_metadata: {
    title: string;
    caption: string;
    hashtags: string[];
  };
  deal?: DealMetadata;
  ugc_creator?: UgcCreatorConfig;
  failed_stage?: string;
  error?: string;
}

export interface VoiceOption {
  name: string;
  gender: 'Male' | 'Female';
  label: string;
  provider?: 'gemini' | 'azure';
}

export interface BgmFileInfo {
  name: string;
  size: number;
  file: string;
}

export interface RuntimeSettings {
  llm_provider: string;
  llm_model: string;
  subtitle_provider: 'edge' | 'whisper';
  video_codec: string;
  max_concurrent_tasks: number;
  material_concurrency: number;
  hide_log: boolean;
  provider_status: {
    gemini_configured: boolean;
    openai_configured: boolean;
    pexels_configured: boolean;
    pixabay_configured: boolean;
  };
}
