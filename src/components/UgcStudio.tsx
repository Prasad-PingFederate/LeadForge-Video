import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Film,
  ImagePlus,
  Loader2,
  Mic,
  Sparkles,
  Upload,
  Volume2,
  Wand2,
} from 'lucide-react';
import type { BgmFileInfo, UgcCreatorConfig, VideoParams } from '../lib/types';
import { UGC_CREATOR_PORTRAITS, UGC_PRODUCT_CUTAWAYS } from '../lib/ugcAssets';
import {
  UGC_CATEGORY_LABELS,
  UGC_CREATOR_PERSONAS,
  UGC_HOOK_LIBRARY,
  UGC_PRODUCT_PRESETS,
  VOICE_DIRECTION_TEXT,
  applyHookTemplate,
  buildBudgetPlan,
  buildCreatorImagePrompt,
  buildDeterministicUgcScript,
  buildMotionPrompt,
  buildScriptStyleVideoPrompt,
  buildUgcScriptPrompt,
  countWords,
  estimateUgcDurationSec,
  type UgcBudgetTier,
  type UgcCategory,
  type UgcCreatorPersona,
  type UgcLanguage,
} from '../lib/ugcWorkflow';

interface UgcStudioProps {
  bgmFiles: BgmFileInfo[];
  submittingVideo: boolean;
  onGenerateUgcVideo: (overrideParams: Partial<VideoParams>, ugcCreator: UgcCreatorConfig) => void;
}

const STEP_ITEMS = [
  { id: 'step-creator', num: '01', label: 'AI Creator' },
  { id: 'step-script', num: '02', label: 'Script & Hooks' },
  { id: 'step-voice', num: '03', label: 'Natural Voice' },
  { id: 'step-animate', num: '04', label: 'Animate & Prompts' },
  { id: 'step-export', num: '05', label: 'Caption & Export' },
] as const;

export function UgcStudio({ bgmFiles, submittingVideo, onGenerateUgcVideo }: UgcStudioProps) {
  const [selectedCreatorId, setSelectedCreatorId] = useState<UgcCreatorPersona['id']>('ananya');
  const [customPortraitUrl, setCustomPortraitUrl] = useState<string | null>(null);

  const [category, setCategory] = useState<UgcCategory>('skincare');
  const [language, setLanguage] = useState<UgcLanguage>('en');
  const [productName, setProductName] = useState(UGC_PRODUCT_PRESETS[0].name);
  const [audience, setAudience] = useState(UGC_PRODUCT_PRESETS[0].audience);
  const [problemText, setProblemText] = useState(UGC_PRODUCT_PRESETS[0].problem);
  const [resultText, setResultText] = useState(UGC_PRODUCT_PRESETS[0].resultText);

  const initialDraft = useMemo(
    () =>
      buildDeterministicUgcScript({
        product: UGC_PRODUCT_PRESETS[0].name,
        audience: UGC_PRODUCT_PRESETS[0].audience,
        category: 'skincare',
        problem: UGC_PRODUCT_PRESETS[0].problem,
        resultText: UGC_PRODUCT_PRESETS[0].resultText,
        language: 'en',
      }),
    []
  );

  const [hooks, setHooks] = useState<string[]>(initialDraft.hooks);
  const [activeHookIdx, setActiveHookIdx] = useState(0);
  const [scriptText, setScriptText] = useState(initialDraft.script);
  const [generatingScript, setGeneratingScript] = useState(false);
  const [scriptNotice, setScriptNotice] = useState<string | null>(null);

  const [voiceName, setVoiceName] = useState('Kore');
  const [voiceRate, setVoiceRate] = useState(1.03);
  const [previewingVoice, setPreviewingVoice] = useState(false);
  const [voiceAudioUrl, setVoiceAudioUrl] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const [includeSerumCutaway, setIncludeSerumCutaway] = useState(true);
  const [includeFlatlayCutaway, setIncludeFlatlayCutaway] = useState(true);
  const [customCutawayUrls, setCustomCutawayUrls] = useState<string[]>([]);

  const [wordHighlightCaptions, setWordHighlightCaptions] = useState(true);
  const [quietBgmEnabled, setQuietBgmEnabled] = useState(true);
  const [selectedBgmFile, setSelectedBgmFile] = useState<string>('output001.mp3');
  const [brandWatermarkEnabled, setBrandWatermarkEnabled] = useState(true);

  const [hookLibraryTab, setHookLibraryTab] = useState<UgcCategory>('skincare');
  const [budgetTier, setBudgetTier] = useState<UgcBudgetTier>('free');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const audioUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (bgmFiles.length > 0 && !bgmFiles.some((f) => f.file === selectedBgmFile)) {
      setSelectedBgmFile(bgmFiles[0].file);
    }
  }, [bgmFiles, selectedBgmFile]);

  const activeCreator = useMemo(
    () => UGC_CREATOR_PERSONAS.find((c) => c.id === selectedCreatorId) || UGC_CREATOR_PERSONAS[0],
    [selectedCreatorId]
  );

  const activePortraitUrl = customPortraitUrl || UGC_CREATOR_PORTRAITS[activeCreator.id];
  const activeHookLine = hooks[activeHookIdx] || hooks[0] || '';
  const wordCount = countWords(scriptText);
  const estimatedSec = estimateUgcDurationSec(scriptText, voiceRate);

  const activeCutaways = useMemo(() => {
    const list: string[] = [...customCutawayUrls];
    if (includeSerumCutaway) list.push(UGC_PRODUCT_CUTAWAYS.serum.url);
    if (includeFlatlayCutaway) list.push(UGC_PRODUCT_CUTAWAYS.flatlay.url);
    return list.slice(0, 3);
  }, [customCutawayUrls, includeSerumCutaway, includeFlatlayCutaway]);

  const creatorImagePrompt = useMemo(() => buildCreatorImagePrompt(activeCreator), [activeCreator]);
  const scriptPrompt = useMemo(
    () => buildUgcScriptPrompt({ product: productName, audience, language }),
    [productName, audience, language]
  );
  const motionPrompt = useMemo(() => buildMotionPrompt(productName), [productName]);
  const scriptStylePrompt = useMemo(
    () =>
      buildScriptStyleVideoPrompt({
        creator: activeCreator,
        product: productName,
        hookLine: activeHookLine,
      }),
    [activeCreator, productName, activeHookLine]
  );
  const activeBudgetPlan = useMemo(() => buildBudgetPlan(budgetTier, productName), [budgetTier, productName]);

  const filteredPresets = useMemo(
    () => UGC_PRODUCT_PRESETS.filter((p) => p.category === category),
    [category]
  );

  const filteredHookLibrary = useMemo(
    () => UGC_HOOK_LIBRARY.filter((h) => h.category === hookLibraryTab),
    [hookLibraryTab]
  );

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback for restricted clipboard contexts
      const el = document.createElement('textarea');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 1800);
  };

  const handleSelectCreator = (creator: UgcCreatorPersona) => {
    setSelectedCreatorId(creator.id);
    setCustomPortraitUrl(null);
    setVoiceName(creator.voiceName);
  };

  const handleSelectPreset = (presetId: string) => {
    const preset = UGC_PRODUCT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setCategory(preset.category);
    setHookLibraryTab(preset.category);
    setProductName(preset.name);
    setAudience(preset.audience);
    setProblemText(preset.problem);
    setResultText(preset.resultText);
    const next = buildDeterministicUgcScript({
      product: preset.name,
      audience: preset.audience,
      category: preset.category,
      problem: preset.problem,
      resultText: preset.resultText,
      language,
    });
    setHooks(next.hooks);
    setActiveHookIdx(0);
    setScriptText(next.script);
    setScriptNotice(null);
  };

  const handleCategoryChange = (nextCategory: UgcCategory) => {
    setCategory(nextCategory);
    setHookLibraryTab(nextCategory);
    const match = UGC_PRODUCT_PRESETS.find((p) => p.category === nextCategory);
    if (match) {
      setProductName(match.name);
      setAudience(match.audience);
      setProblemText(match.problem);
      setResultText(match.resultText);
      const next = buildDeterministicUgcScript({
        product: match.name,
        audience: match.audience,
        category: nextCategory,
        problem: match.problem,
        resultText: match.resultText,
        language,
      });
      setHooks(next.hooks);
      setActiveHookIdx(0);
      setScriptText(next.script);
    }
  };

  const handleLanguageChange = (nextLang: UgcLanguage) => {
    setLanguage(nextLang);
    const next = buildDeterministicUgcScript({
      product: productName,
      audience,
      category,
      problem: problemText,
      resultText,
      language: nextLang,
    });
    setHooks(next.hooks);
    setActiveHookIdx(0);
    setScriptText(next.script);
  };

  const handleApplyHook = (hookLine: string, idx?: number) => {
    if (typeof idx === 'number') {
      setActiveHookIdx(idx);
    } else {
      setHooks((prev) => [hookLine, ...prev.filter((h) => h !== hookLine).slice(0, 2)]);
      setActiveHookIdx(0);
    }
    const rebuilt = buildDeterministicUgcScript({
      product: productName,
      audience,
      category,
      problem: problemText,
      resultText,
      hookLine,
      language,
    });
    setScriptText(rebuilt.script);
    setScriptNotice('Applied hook to your 20-second UGC script.');
  };

  const handleGenerateAiScript = async () => {
    if (!productName.trim()) {
      setScriptNotice('Enter a product name first.');
      return;
    }
    setGeneratingScript(true);
    setScriptNotice(null);
    try {
      const res = await fetch('/api/v1/ugc/script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product: productName,
          audience,
          category,
          language,
          problem: problemText,
          result_text: resultText,
          hook_line: activeHookLine,
        }),
      });
      const json = await res.json();
      if (res.ok && json?.data?.script) {
        setScriptText(String(json.data.script));
        if (Array.isArray(json.data.hooks) && json.data.hooks.length > 0) {
          setHooks(json.data.hooks as string[]);
          setActiveHookIdx(0);
        }
        setScriptNotice(
          json.data.source === 'gemini'
            ? 'Generated fresh UGC script & 3 hooks with Gemini 4 Hydrogen.'
            : 'Generated fresh 20-second UGC script & 3 hooks.'
        );
      } else {
        setScriptNotice(json?.message || 'Could not generate UGC script.');
      }
    } catch {
      setScriptNotice('Network error while generating script.');
    } finally {
      setGeneratingScript(false);
    }
  };

  const handlePreviewCreatorVoice = async () => {
    if (!scriptText.trim()) return;
    setPreviewingVoice(true);
    setVoiceError(null);
    try {
      const res = await fetch('/api/v1/tts/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: scriptText.trim(),
          tts_server: 'gemini-3.8-flash-tts',
          voice_name: voiceName,
          voice_style: VOICE_DIRECTION_TEXT,
        }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        setVoiceError(
          errJson?.message ||
            'Gemini 3.8 Flash TTS preview requires GEMINI_API_KEY in Secrets (you can still render and preview the full 9:16 UGC video).'
        );
        return;
      }
      const blob = await res.blob();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      const nextUrl = URL.createObjectURL(blob);
      audioUrlRef.current = nextUrl;
      setVoiceAudioUrl(nextUrl);
    } catch {
      setVoiceError('Could not reach voice preview endpoint.');
    } finally {
      setPreviewingVoice(false);
    }
  };

  const handlePortraitUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCustomPortraitUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCutawayUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCustomCutawayUrls((prev) => [reader.result as string, ...prev].slice(0, 2));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleLaunchVideoRender = () => {
    const ugcCreator: UgcCreatorConfig = {
      creator_id: activeCreator.id,
      creator_name: activeCreator.name,
      portrait_url: activePortraitUrl,
      cutaway_urls: activeCutaways,
      product_name: productName.trim() || 'Beauty Skincare Review',
      category,
      hook_line: activeHookLine,
    };

    const overrideParams: Partial<VideoParams> = {
      video_subject: `${productName.trim()} — ${activeCreator.name} UGC Review`,
      video_script: scriptText.trim(),
      video_terms: [
        `${activeCreator.name} talking review`,
        `${productName.trim()} close-up`,
        `${UGC_CATEGORY_LABELS[category]} routine`,
        'authentic creator result',
        'bharatbazaro.com offer',
      ],
      video_language: language === 'hi' ? 'hi' : 'en',
      video_source: 'ugc_creator',
      video_aspect: '9:16',
      video_transition_mode: 'FadeIn',
      image_motion: 'zoom',
      video_clip_duration: 4,
      visual_fx_preset: 'editorial_warm',
      fx_particles_enabled: false,
      fx_vignette_enabled: true,
      fx_audio_visualizer_enabled: true,
      brand_watermark_enabled: brandWatermarkEnabled,
      brand_watermark_text: 'bharatbazaro.com',
      voice_mode: 'tts',
      tts_server: 'gemini-3.8-flash-tts',
      voice_name: voiceName,
      voice_style: VOICE_DIRECTION_TEXT,
      voice_rate: voiceRate,
      voice_volume: 1.0,
      bgm_type: quietBgmEnabled ? 'preset' : 'none',
      bgm_file: selectedBgmFile,
      bgm_volume: quietBgmEnabled ? 0.1 : 0,
      audio_auto_ducking: true,
      audio_transition_sfx: false,
      subtitle_enabled: true,
      subtitle_display_mode: 'sentence',
      subtitle_animation: wordHighlightCaptions ? 'karaoke_glow' : 'pop_spring',
      subtitle_position: 'two_thirds_bottom',
      text_fore_color: '#FFFFFF',
      font_size: 62,
      stroke_color: '#000000',
      stroke_width: 2.2,
      subtitle_background_enabled: true,
      text_background_color: '#0B0D14',
      rounded_subtitle_background: true,
    };

    onGenerateUgcVideo(overrideParams, ugcCreator);
  };

  return (
    <div className="space-y-8">
      {/* Editorial Intro + 5-Step Anchor Bar */}
      <section className="rounded-xl border border-[#e5e7eb] bg-[#fafafa] p-5 sm:p-6">
        <div className="space-y-4">
          <div className="max-w-3xl space-y-1.5">
            <p className="text-xs font-semibold tracking-wide text-[#ff4b4b]">
              Indian Beauty &amp; Product UGC Workflow · 5 of 5 Steps Ready
            </p>
            <h2 className="text-2xl font-bold tracking-tight text-[#1f2430] [text-wrap:balance]">
              Make Authentic Indian Creator Review Videos in 5 Steps
            </h2>
            <p className="text-sm leading-relaxed text-[#555867]">
              Lock one consistent Indian woman creator face, write an under-20s friend-style script, synthesize natural voiceover, insert close-up product cutaways, and export 1080×1920 vertical reels with word-highlight captions.
            </p>
          </div>

          <nav aria-label="UGC Workflow Steps" className="flex flex-wrap items-center gap-2">
            {STEP_ITEMS.map((step) => (
              <a
                key={step.id}
                href={`#${step.id}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e7eb] bg-white px-3 py-1.5 text-xs font-medium text-[#262730] transition-colors hover:border-[#ff4b4b] hover:text-[#ff4b4b] whitespace-nowrap shrink-0"
              >
                <span className="font-mono tabular-nums text-[#ff4b4b]">{step.num}</span>
                <span>{step.label}</span>
              </a>
            ))}
          </nav>
        </div>
      </section>

      {/* Main 2-Column UGC Builder + Sticky 9:16 Live Preview */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          {/* STEP 1: Indian AI Creator */}
          <section id="step-creator" className="rounded-xl border border-[#e5e7eb] bg-white p-5 sm:p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 flex-1">
                <h3 className="text-lg font-semibold text-[#1f2430]">
                  01. Choose Your Indian AI Creator
                </h3>
                <p className="mt-0.5 text-sm text-[#555867]">
                  Pick one creator below and reuse her exact reference portrait across every beauty or product review so viewers recognize her face.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 rounded-lg border border-[#d5d8de] bg-white px-3.5 py-2 text-xs font-medium text-[#262730] transition-colors hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer whitespace-nowrap shrink-0">
                <Upload className="h-3.5 w-3.5" />
                <span>Upload Custom Face</span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => handlePortraitUpload(e.target.files?.[0])}
                />
              </label>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3.5 sm:grid-cols-4">
              {UGC_CREATOR_PERSONAS.map((creator) => {
                const isSelected = creator.id === selectedCreatorId && !customPortraitUrl;
                return (
                  <button
                    key={creator.id}
                    type="button"
                    onClick={() => handleSelectCreator(creator)}
                    aria-pressed={isSelected}
                    className={`group flex flex-col overflow-hidden rounded-xl border text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'border-[#ff4b4b] ring-2 ring-[#ff4b4b]/20 bg-[#fff8f8]'
                        : 'border-[#e5e7eb] bg-white hover:border-[#b8bec9]'
                    }`}
                  >
                    <div className="relative aspect-[9/14] w-full overflow-hidden bg-[#f0f2f6]">
                      <img
                        src={UGC_CREATOR_PORTRAITS[creator.id]}
                        alt={`${creator.name}, ${creator.age}-year-old Indian UGC creator`}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/70 via-black/25 to-transparent" />
                      <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-white">
                        <span className="text-xs font-semibold truncate">{creator.name}</span>
                        {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[#fbbf24]" />}
                      </div>
                    </div>
                    <div className="p-2.5">
                      <p className="text-[11px] font-medium text-[#555867] tabular-nums">
                        {creator.age} · {creator.city}
                      </p>
                      <p className="mt-0.5 text-xs font-semibold text-[#1f2430] truncate">
                        {creator.niche}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Copyable Image Prompt */}
            <div className="mt-4 rounded-lg border border-[#e5e7eb] bg-[#fafafa] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#374151]">
                  Candid Selfie Prompt (for Gemini / Leonardo / Dreamina)
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopy('creator-prompt', creatorImagePrompt)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#d5d8de] bg-white px-2.5 py-1 text-xs font-medium text-[#262730] hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedKey === 'creator-prompt' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Prompt</span>
                    </>
                  )}
                </button>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[#4b5563]">{creatorImagePrompt}</p>
            </div>
          </section>

          {/* STEP 2: Script & 3 Hooks */}
          <section id="step-script" className="rounded-xl border border-[#e5e7eb] bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-[#1f2430]">
                  02. Write a 20-Second Friend Script
                </h3>
                <p className="mt-0.5 text-sm text-[#555867]">
                  Hook in the first 2 seconds → problem → what I tried → honest result → soft CTA. Keep it under 55 words.
                </p>
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-[#f0f2f6] p-1">
                {(['en', 'hinglish', 'hi'] as const).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => handleLanguageChange(code)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      language === code
                        ? 'bg-white text-[#1f2430] shadow-xs'
                        : 'text-[#555867] hover:text-[#1f2430]'
                    }`}
                  >
                    {code === 'en' ? 'English' : code === 'hinglish' ? 'Hinglish' : 'हिन्दी'}
                  </button>
                ))}
              </div>
            </div>

            {/* Category selector */}
            <div className="mt-4 flex flex-wrap items-center gap-1.5">
              {(Object.keys(UGC_CATEGORY_LABELS) as UgcCategory[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleCategoryChange(cat)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    category === cat
                      ? 'bg-[#1f2430] text-white'
                      : 'border border-[#e5e7eb] bg-white text-[#374151] hover:border-[#9ca3af]'
                  }`}
                >
                  {UGC_CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>

            {/* Quick-pick beauty / product presets */}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[#6b7280]">Quick picks:</span>
              {filteredPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset.id)}
                  className={`rounded-md border px-2.5 py-1 text-xs transition-colors cursor-pointer ${
                    productName === preset.name
                      ? 'border-[#ff4b4b] bg-[#fff5f5] font-semibold text-[#c81e1e]'
                      : 'border-[#e5e7eb] bg-[#fafafa] text-[#374151] hover:border-[#9ca3af]'
                  }`}
                >
                  {preset.name}
                </button>
              ))}
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="ugc-product-input" className="block text-xs font-semibold text-[#374151]">
                  Product Being Reviewed
                </label>
                <input
                  id="ugc-product-input"
                  type="text"
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  placeholder="e.g. Minimalist 10% Vitamin C Face Serum"
                  className="mt-1 w-full rounded-lg border border-[#d5d8de] bg-white px-3 py-2 text-sm text-[#1f2430] focus:border-[#ff4b4b] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="ugc-audience-input" className="block text-xs font-semibold text-[#374151]">
                  Target Audience
                </label>
                <input
                  id="ugc-audience-input"
                  type="text"
                  value={audience}
                  onChange={(e) => setAudience(e.target.value)}
                  placeholder="e.g. Indian women with dull or oily skin"
                  className="mt-1 w-full rounded-lg border border-[#d5d8de] bg-white px-3 py-2 text-sm text-[#1f2430] focus:border-[#ff4b4b] focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={generatingScript}
                onClick={() => void handleGenerateAiScript()}
                className="inline-flex items-center gap-2 rounded-lg bg-[#1f2430] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#111827] disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {generatingScript ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5" />
                )}
                <span>{generatingScript ? 'Writing UGC Script...' : 'Generate Script + 3 Hooks (Gemini)'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopy('script-prompt', scriptPrompt)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#d5d8de] bg-white px-3 py-2 text-xs font-medium text-[#262730] hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer whitespace-nowrap"
              >
                {copiedKey === 'script-prompt' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Copied Script Prompt</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Prompt for Claude / Gemini</span>
                  </>
                )}
              </button>
            </div>

            {scriptNotice && (
              <p className="mt-2.5 text-xs font-medium text-[#374151]">{scriptNotice}</p>
            )}

            {/* 3 Selectable Hooks */}
            <div className="mt-4 space-y-2">
              <p className="text-xs font-semibold text-[#374151]">
                Pick Your 2-Second Opening Hook
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {hooks.map((hook, idx) => {
                  const selected = idx === activeHookIdx;
                  return (
                    <button
                      key={`${hook}-${idx}`}
                      type="button"
                      onClick={() => handleApplyHook(hook, idx)}
                      className={`rounded-lg border p-2.5 text-left text-xs leading-snug transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#ff4b4b] bg-[#fff5f5] font-medium text-[#1f2430]'
                          : 'border-[#e5e7eb] bg-[#fafafa] text-[#374151] hover:border-[#9ca3af]'
                      }`}
                    >
                      <span className="block text-[11px] font-semibold text-[#ff4b4b]">
                        Hook {idx + 1}
                      </span>
                      <span className="mt-1 block">{hook}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Editable Script Box + Live Word & Duration Counter */}
            <div className="mt-4">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="ugc-script-textarea" className="text-xs font-semibold text-[#374151]">
                  Spoken UGC Script (max 55 words · under 20 seconds)
                </label>
                <span
                  className={`text-xs font-medium tabular-nums ${
                    wordCount > 55 ? 'text-amber-700' : 'text-[#555867]'
                  }`}
                >
                  {wordCount} / 55 words · ~{estimatedSec.toFixed(1)}s
                </span>
              </div>
              <textarea
                id="ugc-script-textarea"
                rows={4}
                value={scriptText}
                onChange={(e) => setScriptText(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#d5d8de] bg-white px-3.5 py-2.5 text-sm leading-relaxed text-[#1f2430] focus:border-[#ff4b4b] focus:outline-none"
              />
            </div>
          </section>

          {/* STEP 3: Turn Script into Natural Voice */}
          <section id="step-voice" className="rounded-xl border border-[#e5e7eb] bg-white p-5 sm:p-6">
            <h3 className="text-lg font-semibold text-[#1f2430]">
              03. Turn the Script Into a Natural Friend Voice
            </h3>
            <p className="mt-0.5 text-sm text-[#555867]">
              Uses Gemini 3.8 Flash TTS with conversational speed (1.00×–1.05×) and zero announcer tone. Export WAV or send directly to your 9:16 video.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="ugc-voice-select" className="block text-xs font-semibold text-[#374151]">
                  Indian Creator Voice (Female)
                </label>
                <select
                  id="ugc-voice-select"
                  value={voiceName}
                  onChange={(e) => setVoiceName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#d5d8de] bg-white px-3 py-2 text-sm text-[#1f2430] focus:border-[#ff4b4b] focus:outline-none"
                >
                  <option value="Kore">Kore — Bright Studio (Female · Gemini 3.8 TTS)</option>
                  <option value="Zephyr">Zephyr — Warm Storyteller (Female · Gemini 3.8 TTS)</option>
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-[#374151]">
                  <label htmlFor="ugc-voice-rate">Speaking Speed</label>
                  <span className="tabular-nums text-[#555867]">{voiceRate.toFixed(2)}×</span>
                </div>
                <input
                  id="ugc-voice-rate"
                  type="range"
                  min={0.95}
                  max={1.1}
                  step={0.01}
                  value={voiceRate}
                  onChange={(e) => setVoiceRate(Number(e.target.value))}
                  className="mpt-slider mt-3 w-full"
                />
                <p className="mt-1 text-[11px] text-[#6b7280]">
                  Recommended UGC pacing: 1.00× to 1.05×
                </p>
              </div>
            </div>

            <div className="mt-4 rounded-lg border border-[#e5e7eb] bg-[#fafafa] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#374151]">Voice Direction</span>
                <button
                  type="button"
                  onClick={() => void handleCopy('voice-dir', VOICE_DIRECTION_TEXT)}
                  className="inline-flex items-center gap-1 rounded-md border border-[#d5d8de] bg-white px-2.5 py-1 text-xs font-medium text-[#262730] hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer"
                >
                  {copiedKey === 'voice-dir' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#4b5563]">{VOICE_DIRECTION_TEXT}</p>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={previewingVoice || !scriptText.trim()}
                onClick={() => void handlePreviewCreatorVoice()}
                className="inline-flex items-center gap-2 rounded-lg border border-[#d5d8de] bg-white px-4 py-2 text-xs font-semibold text-[#1f2430] hover:border-[#ff4b4b] hover:text-[#ff4b4b] disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {previewingVoice ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Mic className="h-3.5 w-3.5 text-[#ff4b4b]" />
                )}
                <span>{previewingVoice ? 'Synthesizing Voice...' : 'Preview Creator Voice (Gemini TTS)'}</span>
              </button>

              {voiceAudioUrl && (
                <>
                  <audio controls src={voiceAudioUrl} className="h-9 max-w-[260px]" />
                  <a
                    href={voiceAudioUrl}
                    download={`${activeCreator.id}-ugc-voice.wav`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#d5d8de] bg-white px-3 py-2 text-xs font-medium text-[#262730] hover:border-[#ff4b4b] hover:text-[#ff4b4b] whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download WAV</span>
                  </a>
                </>
              )}
            </div>

            {voiceError && (
              <p className="mt-2.5 text-xs text-amber-800">{voiceError}</p>
            )}
          </section>

          {/* STEP 4: Animate, Lip-Sync & Product Close-Up Cutaways */}
          <section id="step-animate" className="rounded-xl border border-[#e5e7eb] bg-white p-5 sm:p-6">
            <h3 className="text-lg font-semibold text-[#1f2430]">
              04. Animate, Lip-Sync &amp; Product Cutaways
            </h3>
            <p className="mt-0.5 text-sm text-[#555867]">
              Render immediately inside this studio with handheld camera motion and product cutaways, or copy these auto-filled prompts into TAAFT Free Mode, Google Flow, Dreamina, Hedra, Kling, or PixVerse.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3.5 md:grid-cols-2">
              <div className="rounded-lg border border-[#e5e7eb] bg-[#fafafa] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#374151]">Motion Prompt</span>
                  <button
                    type="button"
                    onClick={() => void handleCopy('motion-prompt', motionPrompt)}
                    className="inline-flex items-center gap-1 rounded-md border border-[#d5d8de] bg-white px-2.5 py-1 text-xs font-medium text-[#262730] hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer"
                  >
                    {copiedKey === 'motion-prompt' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#4b5563]">{motionPrompt}</p>
              </div>

              <div className="rounded-lg border border-[#e5e7eb] bg-[#fafafa] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#374151]">Script-Style Video Prompt</span>
                  <button
                    type="button"
                    onClick={() => void handleCopy('script-style-prompt', scriptStylePrompt)}
                    className="inline-flex items-center gap-1 rounded-md border border-[#d5d8de] bg-white px-2.5 py-1 text-xs font-medium text-[#262730] hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer"
                  >
                    {copiedKey === 'script-style-prompt' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#4b5563]">{scriptStylePrompt}</p>
              </div>
            </div>

            {/* Product Close-Up Cutaways */}
            <div className="mt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#374151]">
                  Product Close-Up Cutaways (2–3 shots spliced mid-reel)
                </span>
                <label className="inline-flex items-center gap-1.5 rounded-md border border-[#d5d8de] bg-white px-2.5 py-1 text-xs font-medium text-[#262730] hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer">
                  <ImagePlus className="h-3.5 w-3.5" />
                  <span>Add Product Photo</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => handleCutawayUpload(e.target.files?.[0])}
                  />
                </label>
              </div>

              <div className="mt-2.5 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => setIncludeSerumCutaway((v) => !v)}
                  aria-pressed={includeSerumCutaway}
                  className={`overflow-hidden rounded-lg border text-left transition-all cursor-pointer ${
                    includeSerumCutaway
                      ? 'border-[#ff4b4b] ring-2 ring-[#ff4b4b]/15'
                      : 'border-[#e5e7eb] opacity-65 hover:opacity-100'
                  }`}
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-[#f0f2f6]">
                    <img
                      src={UGC_PRODUCT_CUTAWAYS.serum.url}
                      alt={UGC_PRODUCT_CUTAWAYS.serum.label}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="flex items-center justify-between px-2.5 py-1.5 text-xs font-medium text-[#1f2430]">
                    <span className="truncate">{UGC_PRODUCT_CUTAWAYS.serum.label}</span>
                    {includeSerumCutaway && <Check className="h-3.5 w-3.5 shrink-0 text-[#ff4b4b]" />}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setIncludeFlatlayCutaway((v) => !v)}
                  aria-pressed={includeFlatlayCutaway}
                  className={`overflow-hidden rounded-lg border text-left transition-all cursor-pointer ${
                    includeFlatlayCutaway
                      ? 'border-[#ff4b4b] ring-2 ring-[#ff4b4b]/15'
                      : 'border-[#e5e7eb] opacity-65 hover:opacity-100'
                  }`}
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-[#f0f2f6]">
                    <img
                      src={UGC_PRODUCT_CUTAWAYS.flatlay.url}
                      alt={UGC_PRODUCT_CUTAWAYS.flatlay.label}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="flex items-center justify-between px-2.5 py-1.5 text-xs font-medium text-[#1f2430]">
                    <span className="truncate">{UGC_PRODUCT_CUTAWAYS.flatlay.label}</span>
                    {includeFlatlayCutaway && <Check className="h-3.5 w-3.5 shrink-0 text-[#ff4b4b]" />}
                  </div>
                </button>

                {customCutawayUrls.map((url, idx) => (
                  <div
                    key={`custom-cutaway-${idx}`}
                    className="overflow-hidden rounded-lg border border-[#ff4b4b] bg-white"
                  >
                    <div className="aspect-[4/3] w-full overflow-hidden bg-[#f0f2f6]">
                      <img
                        src={url}
                        alt={`Uploaded product cutaway ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="flex items-center justify-between px-2.5 py-1.5 text-xs font-medium text-[#1f2430]">
                      <span>Custom Product Shot</span>
                      <button
                        type="button"
                        onClick={() =>
                          setCustomCutawayUrls((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-[11px] text-[#ff4b4b] hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* STEP 5: Edit, Word-Highlight Captions & Export */}
          <section id="step-export" className="rounded-xl border border-[#e5e7eb] bg-white p-5 sm:p-6">
            <h3 className="text-lg font-semibold text-[#1f2430]">
              05. Edit, Word-Highlight Captions &amp; 1080×1920 Export
            </h3>
            <p className="mt-0.5 text-sm text-[#555867]">
              Automatically applies bright word-by-word karaoke captions, quiet 10% background music, tight pacing, and your product close-ups.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex items-start gap-2.5 rounded-lg border border-[#e5e7eb] bg-[#fafafa] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={wordHighlightCaptions}
                  onChange={(e) => setWordHighlightCaptions(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#ff4b4b]"
                />
                <span className="text-xs leading-snug text-[#374151]">
                  <strong className="block text-[#1f2430]">Word-by-Word Highlight Captions</strong>
                  Highlights the active spoken word in bright color like viral UGC reels.
                </span>
              </label>

              <label className="flex items-start gap-2.5 rounded-lg border border-[#e5e7eb] bg-[#fafafa] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={quietBgmEnabled}
                  onChange={(e) => setQuietBgmEnabled(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#ff4b4b]"
                />
                <span className="text-xs leading-snug text-[#374151]">
                  <strong className="block text-[#1f2430]">Quiet Background Music (10%)</strong>
                  Soft auto-ducked BGM underneath the creator voice.
                </span>
              </label>

              <label className="flex items-start gap-2.5 rounded-lg border border-[#e5e7eb] bg-[#fafafa] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={brandWatermarkEnabled}
                  onChange={(e) => setBrandWatermarkEnabled(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#ff4b4b]"
                />
                <span className="text-xs leading-snug text-[#374151]">
                  <strong className="block text-[#1f2430]">bharatbazaro.com Branding</strong>
                  Clean glass domain badge + bottom store CTA ribbon.
                </span>
              </label>

              <div className="rounded-lg border border-[#e5e7eb] bg-[#fafafa] p-3">
                <label htmlFor="ugc-bgm-select" className="block text-xs font-semibold text-[#1f2430]">
                  Background Music Track
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <Volume2 className="h-4 w-4 shrink-0 text-[#6b7280]" />
                  <select
                    id="ugc-bgm-select"
                    disabled={!quietBgmEnabled}
                    value={selectedBgmFile}
                    onChange={(e) => setSelectedBgmFile(e.target.value)}
                    className="w-full rounded-md border border-[#d5d8de] bg-white px-2.5 py-1 text-xs text-[#1f2430] disabled:opacity-50"
                  >
                    {bgmFiles.length > 0 ? (
                      bgmFiles.map((file) => (
                        <option key={file.file} value={file.file}>
                          {file.name}
                        </option>
                      ))
                    ) : (
                      <option value="output001.mp3">output001.mp3</option>
                    )}
                  </select>
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={submittingVideo || !scriptText.trim()}
              onClick={handleLaunchVideoRender}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-[#ff4b4b] px-6 py-3 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#e63939] disabled:opacity-60 cursor-pointer"
            >
              {submittingVideo ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Film className="h-4 w-4" />
              )}
              <span>
                {submittingVideo
                  ? 'Rendering 9:16 UGC Review Video...'
                  : 'Generate 9:16 UGC Review Video (1080×1920)'}
              </span>
            </button>
          </section>
        </div>

        {/* Sticky Right Column: Locked Indian Creator 9:16 Live Frame */}
        <aside className="lg:sticky lg:top-4 space-y-4">
          <div className="rounded-xl border border-[#e5e7eb] bg-white p-4">
            <div className="flex items-center justify-between text-xs text-[#555867]">
              <span className="font-semibold text-[#1f2430]">Locked Creator Preview</span>
              <span className="tabular-nums">9:16 · ~{estimatedSec.toFixed(1)}s</span>
            </div>

            <div className="relative mt-3 aspect-[9/16] w-full overflow-hidden rounded-xl bg-[#111827]">
              <img
                src={activePortraitUrl}
                alt={`${activeCreator.name} locked UGC reference portrait`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover object-top"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-black/30" />

              {brandWatermarkEnabled && (
                <div className="absolute right-3 top-3 rounded-full border border-white/25 bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-xs">
                  bharatbazaro.com
                </div>
              )}

              <div className="absolute left-3 top-3 text-left text-white">
                <p className="text-xs font-semibold drop-shadow-xs">{activeCreator.name}</p>
                <p className="text-[11px] text-white/80">{activeCreator.niche}</p>
              </div>

              {/* Simulated Karaoke Hook Caption Preview */}
              <div className="absolute inset-x-3 bottom-12 text-center">
                <div className="inline-block rounded-lg bg-black/75 px-3 py-2 text-xs font-bold leading-snug text-white shadow-sm">
                  {activeHookLine.split(/\s+/).map((word, idx) => (
                    <span
                      key={`${word}-${idx}`}
                      className={idx === 2 ? 'text-[#fbbf24]' : 'text-white'}
                    >
                      {word}{' '}
                    </span>
                  ))}
                </div>
              </div>

              <div className="absolute inset-x-3 bottom-3 flex items-center justify-between text-[11px] text-white/85">
                <span className="truncate font-medium">{productName}</span>
                <span className="shrink-0 tabular-nums">{activeCutaways.length} cutaways</span>
              </div>
            </div>

            <div className="mt-3.5 space-y-1.5 text-xs text-[#555867]">
              <div className="flex items-center justify-between">
                <span>Creator Face</span>
                <span className="font-medium text-[#1f2430]">{activeCreator.name}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Voice &amp; Pace</span>
                <span className="font-medium text-[#1f2430] tabular-nums">
                  {voiceName} · {voiceRate.toFixed(2)}×
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Captions</span>
                <span className="font-medium text-[#1f2430]">
                  {wordHighlightCaptions ? 'Word-by-Word Glow' : 'Sentence'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>BGM Volume</span>
                <span className="font-medium text-[#1f2430] tabular-nums">
                  {quietBgmEnabled ? '10% Auto-Ducked' : 'Off'}
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={submittingVideo || !scriptText.trim()}
              onClick={handleLaunchVideoRender}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-[#ff4b4b] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#e63939] disabled:opacity-60 cursor-pointer"
            >
              {submittingVideo ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>{submittingVideo ? 'Rendering...' : 'Render 9:16 UGC Video'}</span>
            </button>
          </div>
        </aside>
      </div>

      {/* Interactive Hook Library (5 Categories) */}
      <section className="rounded-xl border border-[#e5e7eb] bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-lg font-semibold text-[#1f2430]">Viral Hook Library</h3>
            <p className="mt-0.5 text-sm text-[#555867]">
              The first 2 seconds decide if viewers keep watching. Tap any hook to inject it straight into your script with your product swapped in.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#f0f2f6] p-1">
            {(Object.keys(UGC_CATEGORY_LABELS) as UgcCategory[]).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setHookLibraryTab(cat)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  hookLibraryTab === cat
                    ? 'bg-white text-[#1f2430] shadow-xs'
                    : 'text-[#555867] hover:text-[#1f2430]'
                }`}
              >
                {UGC_CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {filteredHookLibrary.map((item) => {
            const filled = applyHookTemplate(item.template, {
              product: productName,
              problem: problemText,
              productType: hookLibraryTab === 'skincare' ? 'serums' : hookLibraryTab,
              priceText: '₹599',
              brand: productName.split(/\s+/)[0],
            });
            return (
              <div
                key={item.id}
                className="flex flex-col justify-between gap-3 rounded-lg border border-[#e5e7eb] bg-[#fafafa] p-3.5 sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#1f2430]">{filled}</p>
                  <p className="mt-0.5 text-[11px] text-[#6b7280]">{item.template}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleApplyHook(filled)}
                    className="rounded-md bg-[#1f2430] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#111827] cursor-pointer whitespace-nowrap"
                  >
                    Use Hook
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy(item.id, filled)}
                    className="inline-flex items-center gap-1 rounded-md border border-[#d5d8de] bg-white px-2.5 py-1.5 text-xs font-medium text-[#262730] hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer whitespace-nowrap"
                  >
                    {copiedKey === item.id ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Free Credit Rotation & $10 / $20 Budget Batch Planner */}
      <section className="rounded-xl border border-[#e5e7eb] bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-lg font-semibold text-[#1f2430]">
              Credit Rotation &amp; Monthly Budget Planner
            </h3>
            <p className="mt-0.5 text-sm text-[#555867]">
              Plan your batching cadence when free daily credits reset — or focus a $10 or $20 budget where it increases views most.
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-[#f0f2f6] p-1">
            {(
              [
                { id: 'free', label: '$0 Free Stack' },
                { id: 'budget10', label: '$10 / Month' },
                { id: 'budget20', label: '$20 / Month' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setBudgetTier(opt.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  budgetTier === opt.id
                    ? 'bg-white text-[#1f2430] shadow-xs'
                    : 'text-[#555867] hover:text-[#1f2430]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-[1.2fr_1fr]">
          <div>
            <h4 className="text-sm font-semibold text-[#1f2430]">{activeBudgetPlan.title}</h4>
            <p className="mt-1 text-xs text-[#555867]">{activeBudgetPlan.subtitle}</p>
            <ul className="mt-3 space-y-2 text-xs leading-relaxed text-[#374151]">
              {activeBudgetPlan.bullets.map((line, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#ff4b4b]" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border border-[#e5e7eb] bg-[#fafafa] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#374151]">Batch Planning Prompt</span>
              <button
                type="button"
                onClick={() => void handleCopy(`budget-${budgetTier}`, activeBudgetPlan.copyPrompt)}
                className="inline-flex items-center gap-1 rounded-md border border-[#d5d8de] bg-white px-2.5 py-1 text-xs font-medium text-[#262730] hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer"
              >
                {copiedKey === `budget-${budgetTier}` ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Prompt</span>
                  </>
                )}
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#4b5563]">{activeBudgetPlan.copyPrompt}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
