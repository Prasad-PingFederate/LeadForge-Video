import { useEffect, useRef, useState } from 'react';
import { Download, Pause, Play, RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import type { VideoTaskRecord } from '../lib/types';

interface VideoPreviewModalProps {
  task: VideoTaskRecord | null;
  onClose: () => void;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
  if (words.length <= 1) {
    // Handle CJK or single long tokens by character chunks
    const lines: string[] = [];
    let current = '';
    for (const ch of text) {
      const next = current + ch;
      if (ctx.measureText(next).width > maxWidth && current) {
        lines.push(current);
        current = ch;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function VideoPreviewModal({ task, onClose }: VideoPreviewModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);

  const [isPlaying, setIsPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);

  const duration = Math.max(4, task?.duration_sec || 12);

  useEffect(() => {
    setCurrentTime(0);
    setIsPlaying(true);
  }, [task?.task_id]);

  // Sync audio playback with play/pause & mute state
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !task?.bgm_track) return;
    audio.volume = Math.max(0, Math.min(1, task.params.bgm_volume ?? 0.2));
    audio.muted = muted;
    if (isPlaying) {
      audio.play().catch(() => {
        // Autoplay may be blocked until user clicks Play
      });
    } else {
      audio.pause();
    }
  }, [isPlaying, muted, task]);

  // Animation loop advancing currentTime when playing
  useEffect(() => {
    if (!task || !isPlaying) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }
    lastFrameRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastFrameRef.current) / 1000);
      lastFrameRef.current = now;
      setCurrentTime((prev) => {
        const next = prev + dt;
        if (next >= duration) {
          if (audioRef.current) audioRef.current.currentTime = 0;
          return 0;
        }
        return next;
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [task, isPlaying, duration]);

  // Render canvas frame whenever currentTime or task updates
  useEffect(() => {
    if (!task || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const aspect = task.params.video_aspect;
    const width = aspect === '16:9' ? 640 : aspect === '1:1' ? 420 : 360;
    const height = aspect === '16:9' ? 360 : aspect === '1:1' ? 420 : 640;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const scenes = task.scenes.length > 0
      ? task.scenes
      : [{ index: 1, keyword: task.params.video_subject || 'Scene 1', startSec: 0, endSec: duration, gradient: ['#0f172a', '#1e3a8a'] as [string, string], accent: '#38bdf8', caption: '' }];

    const scene = scenes.find((s) => currentTime >= s.startSec && currentTime < s.endSec) || scenes[scenes.length - 1];
    const sceneProgress = Math.max(0, Math.min(1, (currentTime - scene.startSec) / Math.max(0.5, scene.endSec - scene.startSec)));

    // Background gradient + subtle Ken Burns geometric motion
    const grad = ctx.createLinearGradient(0, 0, width, height);
    if (task.deal) {
      grad.addColorStop(0, task.deal.theme.bgHex);
      grad.addColorStop(1, '#09090b');
    } else {
      grad.addColorStop(0, scene.gradient[0]);
      grad.addColorStop(1, scene.gradient[1]);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    const zoom = task.params.image_motion === 'zoom' ? 1 + sceneProgress * 0.08 : 1;
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-width / 2, -height / 2);

    // Decorative motion rings representing stock footage clip motion
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = task.deal ? task.deal.theme.accentHex : scene.accent;
    ctx.beginPath();
    ctx.arc(width * (0.25 + sceneProgress * 0.15), height * 0.28, width * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(width * (0.78 - sceneProgress * 0.12), height * 0.68, width * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.restore();

    if (task.deal) {
      // Render BharatBazaro Deal Short visual layout
      const d = task.deal;
      ctx.fillStyle = d.theme.headerHex;
      ctx.fillRect(0, 0, width, 54);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(d.theme.headerText, width / 2, 33);

      // Deal card box
      const cardX = 24;
      const cardY = 82;
      const cardW = width - 48;
      const cardH = Math.min(250, height * 0.42);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.roundRect(cardX, cardY, cardW, cardH, 16);
      ctx.fill();

      ctx.fillStyle = d.theme.accentHex;
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(d.theme.hookBadge, width / 2, cardY + 30);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 17px sans-serif';
      const titleLines = wrapCanvasText(ctx, d.title, cardW - 32).slice(0, 3);
      titleLines.forEach((line, i) => {
        ctx.fillText(line, width / 2, cardY + 64 + i * 24);
      });

      // Price strip
      const priceY = cardY + cardH - 68;
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 30px sans-serif';
      ctx.fillText(`₹${d.price.toLocaleString('en-IN')}`, width / 2, priceY + 26);

      ctx.fillStyle = '#d1d5db';
      ctx.font = '13px sans-serif';
      ctx.fillText(`MRP ₹${d.mrp.toLocaleString('en-IN')}  •  ${d.discount}% OFF  •  ★ ${d.rating}`, width / 2, priceY + 50);
    } else {
      // Scene visual card
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.roundRect(22, 22, 130, 28, 6);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 12px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`CLIP ${scene.index}/${scenes.length}`, 34, 40);

      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.font = 'bold 20px sans-serif';
      const kwLines = wrapCanvasText(ctx, scene.keyword.toUpperCase(), width - 64);
      kwLines.forEach((l, idx) => {
        ctx.fillText(l, width / 2, height * 0.38 + idx * 28);
      });

      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.font = '12px sans-serif';
      ctx.fillText(`${task.params.video_source.toUpperCase()} • ${task.params.video_aspect} • ${task.params.video_transition_mode}`, width / 2, height * 0.38 + kwLines.length * 28 + 14);
    }

    // Active subtitle rendering matching user subtitle settings
    if (task.params.subtitle_enabled && task.subtitles.length > 0) {
      const cue = task.subtitles.find((c) => currentTime >= c.startSec && currentTime <= c.endSec);
      if (cue) {
        const scaledFont = Math.max(13, Math.min(28, Math.round((task.params.font_size / 60) * 18)));
        ctx.font = `bold ${scaledFont}px sans-serif`;
        ctx.textAlign = 'center';
        const lines = wrapCanvasText(ctx, cue.text, width - 48);
        const lineHeight = scaledFont + 8;
        const boxHeight = lines.length * lineHeight + 16;

        let anchorY = height * 0.82;
        if (task.params.subtitle_position === 'top') anchorY = height * 0.16;
        else if (task.params.subtitle_position === 'center') anchorY = height * 0.5;
        else if (task.params.subtitle_position === 'two_thirds_bottom') anchorY = height * 0.66;
        else if (task.params.subtitle_position === 'custom') anchorY = height * (task.params.custom_position / 100);

        const topY = Math.max(16, Math.min(height - boxHeight - 16, anchorY - boxHeight / 2));

        if (task.params.subtitle_background_enabled) {
          const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width));
          const bgW = Math.min(width - 28, maxLineW + 26);
          const bgX = (width - bgW) / 2;
          ctx.fillStyle = task.params.text_background_color || '#000000';
          ctx.globalAlpha = 0.78;
          ctx.beginPath();
          ctx.roundRect(bgX, topY, bgW, boxHeight, task.params.rounded_subtitle_background ? 12 : 4);
          ctx.fill();
          ctx.globalAlpha = 1;
        }

        lines.forEach((line, idx) => {
          const y = topY + 8 + (idx + 1) * lineHeight - 6;
          if (task.params.stroke_width > 0) {
            ctx.strokeStyle = task.params.stroke_color || '#000000';
            ctx.lineWidth = Math.max(1, task.params.stroke_width * 1.4);
            ctx.strokeText(line, width / 2, y);
          }
          ctx.fillStyle = task.params.text_fore_color || '#FFFFFF';
          ctx.fillText(line, width / 2, y);
        });
      }
    }
  }, [task, currentTime, duration]);

  if (!task) return null;

  const downloadFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Video Preview"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#e5e7eb] px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold text-[#262730]">
              {task.params.video_subject || 'Generated Video Preview'}
            </h2>
            <p className="text-xs text-[#6b7280]">
              {task.resolution.width}×{task.resolution.height} ({task.params.video_aspect}) · {duration.toFixed(1)}s · {task.scenes.length} clips
              {task.bgm_track ? ` · BGM: ${task.bgm_track}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Preview"
            className="rounded-lg p-1.5 text-[#6b7280] hover:bg-[#f0f2f6] hover:text-[#262730] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-6 overflow-y-auto p-5 md:grid-cols-[auto_1fr]">
          <div className="flex flex-col items-center gap-3">
            <canvas
              ref={canvasRef}
              data-testid="video-preview-canvas"
              className="max-h-[460px] w-auto rounded-lg border border-[#e5e7eb] shadow-md bg-black"
            />
            {task.bgm_track && (
              <audio
                ref={audioRef}
                src={`/api/v1/musics/${encodeURIComponent(task.bgm_track)}`}
                loop
              />
            )}

            <div className="flex w-full max-w-[360px] items-center gap-2">
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="inline-flex items-center justify-center rounded-lg bg-[#ff4b4b] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#e63939] cursor-pointer"
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCurrentTime(0);
                  if (audioRef.current) audioRef.current.currentTime = 0;
                }}
                aria-label="Restart"
                className="rounded-lg border border-[#d5d8de] p-1.5 text-[#262730] hover:bg-[#f0f2f6] cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <input
                type="range"
                aria-label="Timeline Scrubber"
                min={0}
                max={duration}
                step={0.1}
                value={currentTime}
                onChange={(e) => setCurrentTime(Number(e.target.value))}
                className="mpt-slider flex-1"
              />
              <span className="w-14 text-right text-xs tabular-nums text-[#555867]">
                {currentTime.toFixed(1)}s
              </span>
              {task.bgm_track && (
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted ? 'Unmute BGM' : 'Mute BGM'}
                  className="rounded-lg border border-[#d5d8de] p-1.5 text-[#262730] hover:bg-[#f0f2f6] cursor-pointer"
                >
                  {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <div className="rounded-lg border border-[#e5e7eb] bg-[#fafafa] p-3.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#6b7280]">
                Narration Script
              </h3>
              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#262730]">
                {task.script}
              </p>
            </div>

            <div className="rounded-lg border border-[#e5e7eb] bg-[#fafafa] p-3.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#6b7280]">
                Social Publishing Metadata
              </h3>
              <p className="mt-1 text-sm font-semibold text-[#262730]">{task.social_metadata.title}</p>
              <p className="mt-1 text-xs text-[#4b5563]">{task.social_metadata.caption}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {task.social_metadata.hashtags.map((tag) => (
                  <span key={tag} className="rounded bg-[#eef2ff] px-2 py-0.5 text-xs font-medium text-[#3730a3]">
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {task.srt_content && (
                <button
                  type="button"
                  onClick={() => downloadFile(`${task.task_id}.srt`, task.srt_content, 'text/plain;charset=utf-8')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#d5d8de] bg-white px-3 py-2 text-xs font-medium text-[#262730] hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Subtitles (.srt)
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  downloadFile(
                    `${task.task_id}-project.json`,
                    JSON.stringify(task, null, 2),
                    'application/json'
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#d5d8de] bg-white px-3 py-2 text-xs font-medium text-[#262730] hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Export Task Bundle (.json)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
