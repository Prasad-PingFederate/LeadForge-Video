import { useEffect, useRef, useState } from 'react';
import { AudioLines, ChevronDown, Music, Square, Upload } from 'lucide-react';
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

export function AudioPanel({ lang, params, voices, bgmFiles, onChange }: AudioPanelProps) {
  const t = I18N[lang];
  const [speaking, setSpeaking] = useState(false);
  const [playingBgm, setPlayingBgm] = useState(false);
  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      bgmAudioRef.current?.pause();
    };
  }, []);

  const handlePreviewVoice = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    const sampleText =
      params.video_script.trim().slice(0, 120) ||
      (lang === 'zh'
        ? '这是一段用于测试语音合成效果的示例旁白。'
        : 'This is an example text for testing speech synthesis.');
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
                onChange={(e) => onChange('tts_server', e.target.value)}
                className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-8 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
              >
                <option value="azure-tts-v1">Azure TTS V1 (Edge TTS)</option>
                <option value="azure-tts-v2">Azure TTS V2</option>
                <option value="gemini-tts">Google Gemini TTS</option>
                <option value="elevenlabs">ElevenLabs</option>
                <option value="siliconflow">SiliconFlow</option>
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
                {voices.map((v) => (
                  <option key={v.name} value={v.name}>
                    {v.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
            </div>
          </div>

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
                <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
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
                <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
              </div>
            </div>
          </div>

          <div>
            <button
              type="button"
              onClick={handlePreviewVoice}
              className="inline-flex items-center gap-2 rounded-lg border border-[#d5d8de] bg-white px-3.5 py-2 text-sm font-medium text-[#262730] transition-colors hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer"
            >
              {speaking ? <Square className="h-3.5 w-3.5 text-[#ff4b4b]" /> : <AudioLines className="h-4 w-4" />}
              <span>{speaking ? t.stopPreview : t.previewVoice}</span>
            </button>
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
                {[0.1, 0.2, 0.3, 0.4, 0.5, 0.7, 1.0].map((v) => (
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
    </section>
  );
}
