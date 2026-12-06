import { useEffect, useRef, useState } from 'react';
import { AlertCircle, AudioLines, ChevronDown, Loader2, Music, Square, Upload } from 'lucide-react';
import type { UILanguage } from '../lib/i18n';
import { I18N } from '../lib/i18n';
import type { BgmFileInfo, VideoParams, VoiceMode, VoiceOption } from '../lib/types';

interface AudioPanelProps {
  lang: UILanguage;
  params: VideoParams;
  voices: VoiceOption[];
  bgmFiles: BgmFileInfo[];
  onChange: <K extends keyof VideoParams>(key: K, value: VideoParams[K]) => void;
}

const VOICE_STYLE_PRESETS = [
  {
    value: 'Energetic, persuasive deal showcase host with crisp pacing',
    label: 'Energetic Deal Host (bharatbazaro.com)',
  },
  {
    value: 'Warm, upbeat viral short-form video creator',
    label: 'Upbeat Viral Shorts Creator',
  },
  {
    value: 'Deep, cinematic trailer narrator with dramatic pauses',
    label: 'Cinematic Trailer Narrator',
  },
  {
    value: 'Clear, authoritative tech and product reviewer',
    label: 'Crisp Tech & Product Reviewer',
  },
  {
    value: 'Calm, engaging documentary storyteller',
    label: 'Calm Documentary Storyteller',
  },
];

function isGeminiProvider(ttsServer: string): boolean {
  return (
    ttsServer === 'gemini-3.8-flash-tts' ||
    ttsServer === 'gemini-3.8-flash-lite-tts' ||
    ttsServer === 'gemini-tts'
  );
}

export function AudioPanel({ lang, params, voices, bgmFiles, onChange }: AudioPanelProps) {
  const t = I18N[lang];
  const [speaking, setSpeaking] = useState(false);
  const [loadingTts, setLoadingTts] = useState(false);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const [playingBgm, setPlayingBgm] = useState(false);
  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsBlobUrlRef = useRef<string | null>(null);

  const usingGemini = isGeminiProvider(params.tts_server);

  const filteredVoices = voices.filter((v) =>
    usingGemini ? v.provider === 'gemini' : v.provider !== 'gemini'
  );
  const displayVoices = filteredVoices.length > 0 ? filteredVoices : voices;

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      bgmAudioRef.current?.pause();
      ttsAudioRef.current?.pause();
      if (ttsBlobUrlRef.current) {
        URL.revokeObjectURL(ttsBlobUrlRef.current);
      }
    };
  }, []);

  const handleTtsServerChange = (nextServer: string) => {
    onChange('tts_server', nextServer);
    setTtsError(null);
    const nextIsGemini = isGeminiProvider(nextServer);
    const matching = voices.filter((v) =>
      nextIsGemini ? v.provider === 'gemini' : v.provider !== 'gemini'
    );
    if (matching.length > 0 && !matching.some((v) => v.name === params.voice_name)) {
      onChange('voice_name', matching[0].name);
    }
  };

  const stopVoicePreview = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (ttsAudioRef.current) {
      ttsAudioRef.current.pause();
      ttsAudioRef.current.currentTime = 0;
    }
    setSpeaking(false);
  };

  const handlePreviewVoice = async () => {
    if (speaking) {
      stopVoicePreview();
      return;
    }

    setTtsError(null);
    const sampleText =
      params.video_script.trim().slice(0, 180) ||
      (lang === 'zh'
        ? '欢迎来到 bharatbazaro.com，今天为你带来超值精选推荐与高效创作体验。'
        : 'Discover top curated deals and studio-quality short videos today on bharatbazaro.com.');

    if (usingGemini) {
      setLoadingTts(true);
      try {
        const res = await fetch('/api/v1/tts/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: sampleText,
            tts_server: params.tts_server,
            voice_name: params.voice_name,
            voice_style: params.voice_style,
          }),
        });

        if (!res.ok) {
          const errJson = await res.json().catch(() => null);
          setTtsError(errJson?.message || `Gemini TTS preview failed (HTTP ${res.status}).`);
          return;
        }

        const wavBlob = await res.blob();
        if (ttsBlobUrlRef.current) {
          URL.revokeObjectURL(ttsBlobUrlRef.current);
        }
        const blobUrl = URL.createObjectURL(wavBlob);
        ttsBlobUrlRef.current = blobUrl;

        const audio = ttsAudioRef.current;
        if (audio) {
          audio.src = blobUrl;
          audio.volume = Math.max(0, Math.min(1, params.voice_volume || 1));
          audio.playbackRate = Math.max(0.5, Math.min(2, params.voice_rate || 1));
          await audio.play();
          setSpeaking(true);
        }
      } catch {
        setTtsError('Could not reach Gemini TTS preview endpoint.');
      } finally {
        setLoadingTts(false);
      }
      return;
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(sampleText);
    utter.rate = Math.max(0.5, Math.min(2, params.voice_rate || 1));
    utter.volume = Math.max(0, Math.min(1, params.voice_volume || 1));
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utter);
  };

  const selectedBgmFilename =
    params.bgm_type === 'preset' && params.bgm_file
      ? params.bgm_file
      : bgmFiles[0]?.file || '';

  const handleToggleBgmPreview = () => {
    const audio = bgmAudioRef.current;
    if (!audio || !selectedBgmFilename) return;
    if (playingBgm) {
      audio.pause();
      setPlayingBgm(false);
      return;
    }
    audio.src = `/api/v1/musics/${encodeURIComponent(selectedBgmFilename)}`;
    audio.volume = Math.max(0, Math.min(1, params.bgm_volume || 0.2));
    audio
      .play()
      .then(() => setPlayingBgm(true))
      .catch(() => setPlayingBgm(false));
  };

  const voiceModes: Array<{ value: VoiceMode; label: string }> = [
    { value: 'tts', label: t.voiceAuto },
    { value: 'upload', label: t.voiceUpload },
    { value: 'none', label: t.voiceNone },
  ];

  return (
    <section className="flex flex-col gap-3.5 rounded-xl border border-[#e5e7eb] bg-white p-4">
      <h2 className="text-[15px] font-bold text-[#262730]">{t.audioSettings}</h2>

      <div>
        <span className="block text-[13px] font-medium text-[#262730]">{t.voiceoverMode}</span>
        <div
          role="radiogroup"
          aria-label={t.voiceoverMode}
          className="mt-1.5 grid grid-cols-3 overflow-hidden rounded-lg border border-[#d5d8de] bg-white"
        >
          {voiceModes.map((mode) => {
            const active = params.voice_mode === mode.value;
            return (
              <button
                key={mode.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChange('voice_mode', mode.value)}
                className={`py-2 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'border border-[#ff4b4b] bg-[#fff5f5] text-[#ff4b4b]'
                    : 'text-[#555867] hover:bg-[#f8f9fb]'
                }`}
              >
                {mode.label}
              </button>
            );
          })}
        </div>
      </div>

      {params.voice_mode === 'tts' && (
        <>
          <div>
            <label htmlFor="voice-service" className="block text-[13px] font-medium text-[#262730]">
              {t.voiceService}
            </label>
            <div className="relative mt-1.5">
              <select
                id="voice-service"
                value={params.tts_server}
                onChange={(e) => handleTtsServerChange(e.target.value)}
                className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-8 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
              >
                <option value="gemini-3.8-flash-tts">Gemini 3.8 Flash TTS (Best Expressive)</option>
                <option value="gemini-3.8-flash-lite-tts">Gemini 3.8 Flash Lite TTS (Fast HD)</option>
                <option value="azure-tts-v1">Azure TTS V1 (Edge TTS)</option>
                <option value="azure-tts-v2">Azure TTS V2</option>
                <option value="elevenlabs">ElevenLabs</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
            </div>
          </div>

          <div>
            <label htmlFor="voice-select" className="block text-[13px] font-medium text-[#262730]">
              {t.voiceLabel}
            </label>
            <div className="relative mt-1.5">
              <select
                id="voice-select"
                value={params.voice_name}
                onChange={(e) => onChange('voice_name', e.target.value)}
                className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-8 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
              >
                {displayVoices.map((v) => (
                  <option key={v.name} value={v.name}>
                    {v.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
            </div>
          </div>

          {usingGemini && (
            <div>
              <label htmlFor="voice-style" className="block text-[13px] font-medium text-[#262730]">
                {t.voiceStyle}
              </label>
              <div className="relative mt-1.5">
                <select
                  id="voice-style"
                  value={params.voice_style}
                  onChange={(e) => onChange('voice_style', e.target.value)}
                  className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-8 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
                >
                  {VOICE_STYLE_PRESETS.map((preset) => (
                    <option key={preset.value} value={preset.value}>
                      {preset.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="voice-volume" className="block text-[13px] font-medium text-[#262730]">
                {t.voiceVolume}
              </label>
              <div className="relative mt-1.5">
                <select
                  id="voice-volume"
                  value={params.voice_volume}
                  onChange={(e) => onChange('voice_volume', Number(e.target.value))}
                  className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-7 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
                >
                  {[0.6, 0.8, 1.0, 1.2, 1.5, 2.0].map((v) => (
                    <option key={v} value={v}>
                      {Math.round(v * 100)}%
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
              </div>
            </div>

            <div>
              <label htmlFor="voice-speed" className="block text-[13px] font-medium text-[#262730]">
                {t.voiceSpeed}
              </label>
              <div className="relative mt-1.5">
                <select
                  id="voice-speed"
                  value={params.voice_rate}
                  onChange={(e) => onChange('voice_rate', Number(e.target.value))}
                  className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-7 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
                >
                  {[0.8, 0.9, 1.0, 1.1, 1.2, 1.5].map((r) => (
                    <option key={r} value={r}>
                      {r.toFixed(1)}×
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              disabled={loadingTts}
              onClick={() => void handlePreviewVoice()}
              className="inline-flex items-center gap-2 rounded-lg border border-[#d5d8de] bg-white px-3.5 py-2 text-sm font-medium text-[#262730] transition-colors hover:border-[#ff4b4b] hover:text-[#ff4b4b] disabled:opacity-60 cursor-pointer"
            >
              {loadingTts ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#ff4b4b]" />
              ) : speaking ? (
                <Square className="h-3.5 w-3.5 text-[#ff4b4b]" />
              ) : (
                <AudioLines className="h-4 w-4" />
              )}
              <span>{loadingTts ? t.loadingVoice : speaking ? t.stopPreview : t.previewVoice}</span>
            </button>
            <audio ref={ttsAudioRef} onEnded={() => setSpeaking(false)} />

            {ttsError && (
              <div className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-800">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{ttsError}</span>
              </div>
            )}
          </div>
        </>
      )}

      {params.voice_mode === 'upload' && (
        <div className="rounded-lg border border-dashed border-[#cbd5e1] bg-[#fafafa] p-3.5">
          <label htmlFor="custom-audio-upload" className="flex flex-col items-center gap-1.5 text-center cursor-pointer">
            <Upload className="h-5 w-5 text-[#6b7280]" />
            <span className="text-xs font-medium text-[#262730]">{t.uploadVoiceoverFile}</span>
            <span className="text-[11px] text-[#6b7280]">
              {params.custom_audio_file || 'MP3, WAV, M4A'}
            </span>
          </label>
          <input
            id="custom-audio-upload"
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onChange('custom_audio_file', file.name);
            }}
          />
        </div>
      )}

      <hr className="my-1 border-[#e5e7eb]" />

      <div>
        <label htmlFor="bgm-source" className="block text-[13px] font-medium text-[#262730]">
          {t.bgmSource}
        </label>
        <div className="relative mt-1.5">
          <select
            id="bgm-source"
            value={params.bgm_type}
            onChange={(e) => onChange('bgm_type', e.target.value)}
            className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-8 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
          >
            <option value="random">{t.bgmRandom}</option>
            <option value="preset">{t.bgmPreset}</option>
            <option value="none">{t.bgmNone}</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
        </div>
      </div>

      {params.bgm_type === 'preset' && bgmFiles.length > 0 && (
        <div>
          <label htmlFor="bgm-preset-track" className="block text-[13px] font-medium text-[#262730]">
            {t.bgmPreset}
          </label>
          <div className="relative mt-1.5">
            <select
              id="bgm-preset-track"
              value={params.bgm_file || bgmFiles[0].file}
              onChange={(e) => onChange('bgm_file', e.target.value)}
              className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-8 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
            >
              {bgmFiles.map((f) => (
                <option key={f.file} value={f.file}>
                  {f.name} ({Math.round(f.size / 1024)} KB)
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
          </div>
        </div>
      )}

      {params.bgm_type !== 'none' && (
        <div className="space-y-2.5">
          <div>
            <label htmlFor="bgm-volume" className="block text-[13px] font-medium text-[#262730]">
              {t.bgmVolume}
            </label>
            <div className="relative mt-1.5">
              <select
                id="bgm-volume"
                value={params.bgm_volume}
                onChange={(e) => onChange('bgm_volume', Number(e.target.value))}
                className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-8 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
              >
                {[0.1, 0.2, 0.25, 0.3, 0.4, 0.5, 0.7, 1.0].map((v) => (
                  <option key={v} value={v}>
                    {Math.round(v * 100)}%
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
            </div>
          </div>

          {bgmFiles.length > 0 && (
            <div>
              <button
                type="button"
                onClick={handleToggleBgmPreview}
                className="inline-flex items-center gap-2 rounded-lg border border-[#d5d8de] bg-white px-3 py-1.5 text-xs font-medium text-[#262730] hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer"
              >
                {playingBgm ? <Square className="h-3.5 w-3.5 text-[#ff4b4b]" /> : <Music className="h-3.5 w-3.5" />}
                <span>{playingBgm ? t.stopPreview : `${t.previewBgm} (${selectedBgmFilename})`}</span>
              </button>
              <audio ref={bgmAudioRef} onEnded={() => setPlayingBgm(false)} />
            </div>
          )}
        </div>
      )}

      <div className="space-y-2 rounded-lg border border-[#e5e7eb] bg-[#fafafa] p-2.5">
        <label className="flex items-center gap-2 text-xs text-[#374151] cursor-pointer">
          <input
            type="checkbox"
            checked={params.audio_auto_ducking}
            onChange={(e) => onChange('audio_auto_ducking', e.target.checked)}
            className="mpt-checkbox h-3.5 w-3.5 rounded border-[#d5d8de]"
          />
          <span>{t.audioAutoDucking}</span>
        </label>
        <label className="flex items-center gap-2 text-xs text-[#374151] cursor-pointer">
          <input
            type="checkbox"
            checked={params.audio_transition_sfx}
            onChange={(e) => onChange('audio_transition_sfx', e.target.checked)}
            className="mpt-checkbox h-3.5 w-3.5 rounded border-[#d5d8de]"
          />
          <span>{t.audioTransitionSfx}</span>
        </label>
      </div>
    </section>
  );
}
