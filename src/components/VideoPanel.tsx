import { ChevronDown } from 'lucide-react';
import type { UILanguage } from '../lib/i18n';
import { I18N } from '../lib/i18n';
import type {
  VideoAspect,
  VideoConcatMode,
  VideoParams,
  VideoTransitionMode,
} from '../lib/types';

interface VideoPanelProps {
  lang: UILanguage;
  params: VideoParams;
  onChange: <K extends keyof VideoParams>(key: K, value: VideoParams[K]) => void;
}

export function VideoPanel({ lang, params, onChange }: VideoPanelProps) {
  const t = I18N[lang];

  return (
    <section className="flex flex-col gap-3.5 rounded-xl border border-[#e5e7eb] bg-white p-4">
      <h2 className="text-[15px] font-bold text-[#262730]">{t.videoSettings}</h2>

      <div>
        <label htmlFor="video-source" className="block text-[13px] font-medium text-[#262730]">
          {t.videoSource}
        </label>
        <div className="relative mt-1.5">
          <select
            id="video-source"
            value={params.video_source}
            onChange={(e) => onChange('video_source', e.target.value)}
            className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-8 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
          >
            <option value="pexels">Pexels</option>
            <option value="pixabay">Pixabay</option>
            <option value="coverr">Coverr</option>
            <option value="local">Local file</option>
            <option value="bharatbazaro">BharatBazaro Deal Card</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
        </div>
      </div>

      <div>
        <label htmlFor="video-concat-mode" className="block text-[13px] font-medium text-[#262730]">
          {t.videoConcatMode}
        </label>
        <div className="relative mt-1.5">
          <select
            id="video-concat-mode"
            value={params.video_concat_mode}
            onChange={(e) => onChange('video_concat_mode', e.target.value as VideoConcatMode)}
            className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-8 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
          >
            <option value="random">{t.concatRandom}</option>
            <option value="sequential">{t.concatSequential}</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
        </div>
      </div>

      <label className="flex items-center gap-2.5 text-[13px] font-medium text-[#262730] cursor-pointer">
        <input
          type="checkbox"
          checked={params.match_materials_to_script}
          onChange={(e) => onChange('match_materials_to_script', e.target.checked)}
          className="mpt-checkbox h-4 w-4 rounded border-[#d5d8de]"
        />
        <span>{t.matchVisualsToScript}</span>
      </label>

      <div>
        <label htmlFor="video-transition" className="block text-[13px] font-medium text-[#262730]">
          {t.videoTransitionMode}
        </label>
        <div className="relative mt-1.5">
          <select
            id="video-transition"
            value={params.video_transition_mode}
            onChange={(e) => onChange('video_transition_mode', e.target.value as VideoTransitionMode)}
            className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-8 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
          >
            <option value="None">None</option>
            <option value="Shuffle">Shuffle</option>
            <option value="FadeIn">FadeIn</option>
            <option value="FadeOut">FadeOut</option>
            <option value="SlideIn">SlideIn</option>
            <option value="SlideOut">SlideOut</option>
            <option value="ZoomIn">ZoomIn</option>
            <option value="ZoomOut">ZoomOut</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
        </div>
      </div>

      <div>
        <label htmlFor="video-aspect" className="block text-[13px] font-medium text-[#262730]">
          {t.videoAspectRatio}
        </label>
        <div className="relative mt-1.5">
          <select
            id="video-aspect"
            value={params.video_aspect}
            onChange={(e) => onChange('video_aspect', e.target.value as VideoAspect)}
            className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-8 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
          >
            <option value="9:16">{t.portrait916}</option>
            <option value="16:9">{t.landscape169}</option>
            <option value="1:1">{t.square11}</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
        </div>
      </div>

      <div>
        <label htmlFor="clip-duration" className="block text-[13px] font-medium text-[#262730]">
          {t.maxClipDuration}
        </label>
        <div className="relative mt-1.5">
          <select
            id="clip-duration"
            value={params.video_clip_duration}
            onChange={(e) => onChange('video_clip_duration', Number(e.target.value))}
            className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-8 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
          >
            {[2, 3, 4, 5, 6, 8, 10, 12, 15].map((sec) => (
              <option key={sec} value={sec}>
                {sec}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
        </div>
      </div>

      <div>
        <label htmlFor="video-count" className="block text-[13px] font-medium text-[#262730]">
          {t.videosPerRun}
        </label>
        <div className="relative mt-1.5">
          <select
            id="video-count"
            value={params.video_count}
            onChange={(e) => onChange('video_count', Number(e.target.value))}
            className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-8 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
          >
            {[1, 2, 3, 4, 5].map((cnt) => (
              <option key={cnt} value={cnt}>
                {cnt}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
        </div>
      </div>

      <div>
        <label htmlFor="video-encoder" className="block text-[13px] font-medium text-[#262730]">
          {t.videoEncoder}
        </label>
        <div className="relative mt-1.5">
          <select
            id="video-encoder"
            value={params.video_codec}
            onChange={(e) => onChange('video_codec', e.target.value)}
            className="w-full appearance-none rounded-lg border border-transparent bg-[#f0f2f6] py-2 pl-3 pr-8 text-sm text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
          >
            <option value="default">{t.encoderDefault}</option>
            <option value="libx264">libx264 (Software H.264)</option>
            <option value="h264_nvenc">h264_nvenc (NVIDIA)</option>
            <option value="h264_videotoolbox">h264_videotoolbox (Apple)</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
        </div>
      </div>
    </section>
  );
}
