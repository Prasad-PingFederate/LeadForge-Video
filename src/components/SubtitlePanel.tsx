import { AlertTriangle, ChevronDown, RotateCcw } from 'lucide-react';
import type { UILanguage } from '../lib/i18n';
import { I18N } from '../lib/i18n';
import type { SubtitleAnimation, SubtitleDisplayMode, SubtitlePosition, VideoParams } from '../lib/types';

interface SubtitlePanelProps {
  lang: UILanguage;
  params: VideoParams;
  fonts: string[];
  onChange: <K extends keyof VideoParams>(key: K, value: VideoParams[K]) => void;
  onRestoreDefaults: () => void;
}

export function SubtitlePanel({
  lang,
  params,
  fonts,
  onChange,
  onRestoreDefaults,
}: SubtitlePanelProps) {
  const t = I18N[lang];
  const sameColorWarning =
    params.subtitle_enabled &&
    params.subtitle_background_enabled &&
    params.text_fore_color.toLowerCase() === params.text_background_color.toLowerCase();

  return (
    <section className="flex flex-col gap-3.5 rounded-xl border border-[#e5e7eb] bg-white p-4">
      <h2 className="text-[15px] font-bold text-[#262730]">{t.subtitleSettings}</h2>

      <label className="flex items-center gap-2.5 text-[13px] font-medium text-[#262730] cursor-pointer">
        <input
          type="checkbox"
          checked={params.subtitle_enabled}
          onChange={(e) => onChange('subtitle_enabled', e.target.checked)}
          className="mpt-checkbox h-4 w-4 rounded border-[#d5d8de]"
        />
        <span>{t.enableSubtitles}</span>
      </label>

      {params.subtitle_enabled && (
        <>
          <div>
            <label htmlFor="subtitle-font" className="block text-[13px] font-medium text-[#262730]">
              {t.font}
            </label>
            <div className="relative mt-1.5">
              <select
                id="subtitle-font"
                value={params.font_name}
                onChange={(e) => onChange('font_name', e.target.value)}
                className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-8 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
              >
                {fonts.map((font) => (
                  <option key={font} value={font}>
                    {font}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
            </div>
          </div>

          <div>
            <label htmlFor="subtitle-position" className="block text-[13px] font-medium text-[#262730]">
              {t.position}
            </label>
            <div className="relative mt-1.5">
              <select
                id="subtitle-position"
                value={params.subtitle_position}
                onChange={(e) => onChange('subtitle_position', e.target.value as SubtitlePosition)}
                className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-8 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
              >
                <option value="bottom">{t.posBottom}</option>
                <option value="center">{t.posCenter}</option>
                <option value="top">{t.posTop}</option>
                <option value="two_thirds_bottom">{t.posUpperThird}</option>
                <option value="custom">{t.posCustom}</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
            </div>
          </div>

          {params.subtitle_position === 'custom' && (
            <div>
              <label htmlFor="custom-sub-pos" className="block text-xs font-medium text-[#262730]">
                Custom Position ({params.custom_position}% from top)
              </label>
              <input
                id="custom-sub-pos"
                type="range"
                min={10}
                max={92}
                value={params.custom_position}
                onChange={(e) => onChange('custom_position', Number(e.target.value))}
                className="mpt-slider mt-1 w-full"
              />
            </div>
          )}

          <div>
            <label htmlFor="subtitle-display-mode" className="block text-[13px] font-medium text-[#262730]">
              {t.displayMode}
            </label>
            <div className="relative mt-1.5">
              <select
                id="subtitle-display-mode"
                value={params.subtitle_display_mode}
                onChange={(e) => onChange('subtitle_display_mode', e.target.value as SubtitleDisplayMode)}
                className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-8 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
              >
                <option value="sentence">{t.displaySentence}</option>
                <option value="word_by_word">{t.displayWordByWord}</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
            </div>
          </div>

          <div>
            <label htmlFor="subtitle-animation" className="block text-[13px] font-medium text-[#262730]">
              {t.subtitleAnimation}
            </label>
            <div className="relative mt-1.5">
              <select
                id="subtitle-animation"
                value={params.subtitle_animation}
                onChange={(e) => onChange('subtitle_animation', e.target.value as SubtitleAnimation)}
                className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-8 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
              >
                <option value="pop_spring">{t.animPopSpring}</option>
                <option value="karaoke_glow">{t.animKaraoke}</option>
                <option value="slide_up">{t.animSlideUp}</option>
                <option value="none">{t.animNone}</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
            </div>
          </div>

          <div className="grid grid-cols-[auto_1fr] items-center gap-4">
            <div>
              <label htmlFor="subtitle-color" className="block text-[13px] font-medium text-[#262730]">
                {t.color}
              </label>
              <input
                id="subtitle-color"
                type="color"
                value={params.text_fore_color}
                onChange={(e) => onChange('text_fore_color', e.target.value)}
                className="mt-1.5 h-9 w-9 cursor-pointer rounded-md border border-[#d5d8de] bg-white p-0.5"
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="subtitle-font-size" className="text-[13px] font-medium text-[#262730]">
                  {t.fontSize}
                </label>
                <span className="text-xs font-semibold text-[#ff4b4b] tabular-nums">
                  {params.font_size}
                </span>
              </div>
              <input
                id="subtitle-font-size"
                type="range"
                min={24}
                max={100}
                step={2}
                value={params.font_size}
                onChange={(e) => onChange('font_size', Number(e.target.value))}
                className="mpt-slider mt-2 w-full"
              />
            </div>
          </div>

          <div className="grid grid-cols-[auto_1fr] items-center gap-4">
            <div>
              <label htmlFor="outline-color" className="block text-[13px] font-medium text-[#262730]">
                {t.outline}
              </label>
              <input
                id="outline-color"
                type="color"
                value={params.stroke_color}
                onChange={(e) => onChange('stroke_color', e.target.value)}
                className="mt-1.5 h-9 w-9 cursor-pointer rounded-md border border-[#d5d8de] bg-white p-0.5"
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="outline-width" className="text-[13px] font-medium text-[#262730]">
                  {t.outlineWidth}
                </label>
                <span className="text-xs font-semibold text-[#ff4b4b] tabular-nums">
                  {params.stroke_width.toFixed(2)}
                </span>
              </div>
              <input
                id="outline-width"
                type="range"
                min={0}
                max={5}
                step={0.25}
                value={params.stroke_width}
                onChange={(e) => onChange('stroke_width', Number(e.target.value))}
                className="mpt-slider mt-2 w-full"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-0.5">
            <label className="flex items-center gap-2.5 text-[13px] font-medium text-[#262730] cursor-pointer">
              <input
                type="checkbox"
                checked={params.subtitle_background_enabled}
                onChange={(e) => onChange('subtitle_background_enabled', e.target.checked)}
                className="mpt-checkbox h-4 w-4 rounded border-[#d5d8de]"
              />
              <span>{t.background}</span>
            </label>

            {params.subtitle_background_enabled && (
              <div className="flex items-center gap-2">
                <label htmlFor="subtitle-bg-color" className="text-xs text-[#555867]">
                  {t.color}
                </label>
                <input
                  id="subtitle-bg-color"
                  type="color"
                  value={params.text_background_color}
                  onChange={(e) => onChange('text_background_color', e.target.value)}
                  className="h-8 w-8 cursor-pointer rounded-md border border-[#d5d8de] bg-white p-0.5"
                />
              </div>
            )}
          </div>

          <label className="flex items-center gap-2.5 text-[13px] font-medium text-[#262730] cursor-pointer">
            <input
              type="checkbox"
              checked={params.rounded_subtitle_background}
              onChange={(e) => onChange('rounded_subtitle_background', e.target.checked)}
              className="mpt-checkbox h-4 w-4 rounded border-[#d5d8de]"
            />
            <span>{t.roundedBackground}</span>
          </label>

          {sameColorWarning && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>Subtitle text and background use the same color, so subtitles may not be visible.</span>
            </div>
          )}

          <button
            type="button"
            onClick={onRestoreDefaults}
            className="mt-1 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#d5d8de] bg-white px-3 py-2 text-sm font-medium text-[#262730] transition-colors hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{t.restoreSubtitleDefaults}</span>
          </button>
        </>
      )}
    </section>
  );
}
