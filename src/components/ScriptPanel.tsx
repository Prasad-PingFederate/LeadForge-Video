import { useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw, Sparkles } from 'lucide-react';
import type { UILanguage } from '../lib/i18n';
import { I18N } from '../lib/i18n';
import type { VideoParams } from '../lib/types';
import { DEFAULT_SCRIPT_SYSTEM_PROMPT, estimateVoiceoverDuration } from '../lib/videoPipeline';

interface ScriptPanelProps {
  lang: UILanguage;
  params: VideoParams;
  keywordsText: string;
  onChange: <K extends keyof VideoParams>(key: K, value: VideoParams[K]) => void;
  onKeywordsTextChange: (text: string) => void;
  onGenerateScriptAndKeywords: () => Promise<void>;
  onGenerateKeywordsOnly: () => Promise<void>;
  generatingScript: boolean;
  generatingKeywords: boolean;
}

export function ScriptPanel({
  lang,
  params,
  keywordsText,
  onChange,
  onKeywordsTextChange,
  onGenerateScriptAndKeywords,
  onGenerateKeywordsOnly,
  generatingScript,
  generatingKeywords,
}: ScriptPanelProps) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const t = I18N[lang];
  const estimate = estimateVoiceoverDuration(params.video_script, params.voice_rate);

  return (
    <section className="flex flex-col gap-3.5 rounded-xl border border-[#e5e7eb] bg-white p-4">
      <h2 className="text-[15px] font-bold text-[#262730]">{t.videoScriptSettings}</h2>

      <div>
        <label htmlFor="video-subject" className="block text-[13px] font-medium text-[#262730]">
          {t.videoSubject}
        </label>
        <input
          id="video-subject"
          type="text"
          value={params.video_subject}
          onChange={(e) => onChange('video_subject', e.target.value)}
          placeholder={t.videoSubjectPlaceholder}
          className="mt-1.5 w-full rounded-lg border border-transparent bg-[#f0f2f6] px-3 py-2 text-sm text-[#262730] placeholder:text-[#8a8f9c] focus:border-[#ff4b4b] focus:bg-white focus:outline-none"
        />
      </div>

      <div>
        <label htmlFor="script-language" className="block text-[13px] font-medium text-[#262730]">
          {t.scriptLanguage}
        </label>
        <div className="relative mt-1.5">
          <select
            id="script-language"
            value={params.video_language}
            onChange={(e) => onChange('video_language', e.target.value)}
            className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-8 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
          >
            <option value="">{t.autoDetect}</option>
            <option value="en">English</option>
            <option value="zh">简体中文 (Chinese)</option>
            <option value="hi">हिन्दी (Hindi)</option>
            <option value="es">Español (Spanish)</option>
            <option value="ja">日本語 (Japanese)</option>
            <option value="fr">Français (French)</option>
            <option value="de">Deutsch (German)</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
        </div>
      </div>

      <div>
        <button
          type="button"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((o) => !o)}
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#555867] hover:text-[#262730] cursor-pointer"
        >
          {advancedOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          <span>{t.advancedScriptSettings}</span>
        </button>

        {advancedOpen && (
          <div className="mt-2.5 space-y-3 rounded-lg border border-[#e5e7eb] bg-[#fafafa] p-3">
            <div>
              <label htmlFor="paragraph-count" className="block text-xs font-medium text-[#262730]">
                {t.paragraphCount}: {params.paragraph_number}
              </label>
              <input
                id="paragraph-count"
                type="range"
                min={1}
                max={6}
                step={1}
                value={params.paragraph_number}
                onChange={(e) => onChange('paragraph_number', Number(e.target.value))}
                className="mpt-slider mt-1 w-full"
              />
            </div>

            <div>
              <label htmlFor="custom-script-req" className="block text-xs font-medium text-[#262730]">
                {t.customScriptRequirements}
              </label>
              <textarea
                id="custom-script-req"
                rows={2}
                value={params.video_script_prompt}
                onChange={(e) => onChange('video_script_prompt', e.target.value)}
                placeholder={t.customScriptPlaceholder}
                className="mt-1 w-full rounded-md border border-transparent bg-[#f0f2f6] p-2 text-xs text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="system-prompt" className="text-xs font-medium text-[#262730]">
                  {t.systemPrompt}
                </label>
                <button
                  type="button"
                  onClick={() => onChange('custom_system_prompt', DEFAULT_SCRIPT_SYSTEM_PROMPT)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0068c9] hover:underline cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  {t.restoreDefaultPrompt}
                </button>
              </div>
              <textarea
                id="system-prompt"
                rows={3}
                value={params.custom_system_prompt}
                onChange={(e) => onChange('custom_system_prompt', e.target.value)}
                className="mt-1 w-full rounded-md border border-transparent bg-[#f0f2f6] p-2 text-xs text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none"
              />
            </div>
          </div>
        )}
      </div>

      <button
        type="button"
        disabled={generatingScript}
        onClick={() => void onGenerateScriptAndKeywords()}
        className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#d5d8de] bg-white px-3 py-2 text-sm font-medium text-[#262730] transition-colors hover:border-[#ff4b4b] hover:text-[#ff4b4b] disabled:opacity-50 cursor-pointer"
      >
        <Sparkles className="h-4 w-4 shrink-0" />
        <span>{generatingScript ? t.generatingScriptAndKeywords : t.generateScriptAndKeywords}</span>
      </button>

      <div>
        <div className="flex items-center justify-between">
          <label htmlFor="video-script" className="text-[13px] font-medium text-[#262730]">
            {t.videoScriptOptional}
          </label>
          {estimate.estimatedSec > 0 && (
            <span className="text-[11px] text-[#6b7280]">
              ~{estimate.minSec}–{estimate.maxSec}s
            </span>
          )}
        </div>
        <textarea
          id="video-script"
          rows={6}
          value={params.video_script}
          onChange={(e) => onChange('video_script', e.target.value)}
          placeholder={t.videoScriptPlaceholder}
          className="mt-1.5 w-full resize-y rounded-lg border border-transparent bg-[#f0f2f6] p-3 text-sm leading-relaxed text-[#262730] placeholder:text-[#8a8f9c] focus:border-[#ff4b4b] focus:bg-white focus:outline-none"
        />
      </div>

      <button
        type="button"
        disabled={generatingKeywords}
        onClick={() => void onGenerateKeywordsOnly()}
        className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#d5d8de] bg-white px-3 py-2 text-sm font-medium text-[#262730] transition-colors hover:border-[#ff4b4b] hover:text-[#ff4b4b] disabled:opacity-50 cursor-pointer"
      >
        <Sparkles className="h-4 w-4 shrink-0" />
        <span>{generatingKeywords ? t.generatingKeywords : t.generateKeywords}</span>
      </button>

      <div>
        <label htmlFor="video-keywords" className="block text-[13px] font-medium text-[#262730]">
          {t.videoKeywordsOptional}
        </label>
        <textarea
          id="video-keywords"
          rows={3}
          value={keywordsText}
          onChange={(e) => onKeywordsTextChange(e.target.value)}
          placeholder={t.videoKeywordsPlaceholder}
          className="mt-1.5 w-full resize-y rounded-lg border border-transparent bg-[#f0f2f6] p-3 text-sm text-[#262730] placeholder:text-[#8a8f9c] focus:border-[#ff4b4b] focus:bg-white focus:outline-none"
        />
      </div>
    </section>
  );
}
