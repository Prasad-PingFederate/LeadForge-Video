import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  Film,
  Loader2,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { VideoTaskRecord } from '../lib/types';
import {
  computeDuckedBgmVolume,
  computeSubtitleAnimationFrame,
  computeTransitionTransform,
  getVisualFxTheme,
  normalizeBrandWatermark,
} from '../lib/videoPipeline';

interface VideoPreviewModalProps {
  task: VideoTaskRecord | null;
  onClose: () => void;
  onTaskUpdated?: (updated: VideoTaskRecord) => void;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
  if (words.length <= 1) {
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

function playSynthesizedTransitionSfx(ctx: AudioContext, destination: AudioNode, isDeal: boolean) {
  try {
    const now = ctx.currentTime;
    // Soft filtered air whoosh
    const bufferSize = Math.floor(ctx.sampleRate * 0.22);
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.sin((i / bufferSize) * Math.PI);
    }

    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(1900, now + 0.16);
    filter.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(destination);
    noise.start(now);
    noise.stop(now + 0.23);

    // Subtle crisp chime accent on deal shorts
    if (isDeal) {
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(1320, now + 0.14);
      oscGain.gain.setValueAtTime(0.001, now);
      oscGain.gain.linearRampToValueAtTime(0.045, now + 0.02);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(oscGain);
      oscGain.connect(destination);
      osc.start(now);
      osc.stop(now + 0.19);
    }
  } catch {
    // Ignore Web Audio restrictions when autoplay hasn't been unlocked yet
  }
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  width: number,
  height: number,
  anchorYRatio = 0.25
) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const scale = Math.max(width / iw, height / ih);
  const drawW = iw * scale;
  const drawH = ih * scale;
  const dx = (width - drawW) / 2;
  const dy = (height - drawH) * anchorYRatio;
  ctx.drawImage(img, dx, dy, drawW, drawH);
}

export function VideoPreviewModal({ task, onClose, onTaskUpdated }: VideoPreviewModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);
  const lastSceneIdxRef = useRef<number>(-1);
  const portraitImgRef = useRef<HTMLImageElement | null>(null);
  const cutawayImgsRef = useRef<HTMLImageElement[]>([]);
  const [, setImageTick] = useState(0);

  // Web Audio mixer nodes (used for SFX, live audio visualizer, and .webm export)
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mixerDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const connectedBgmElRef = useRef<HTMLAudioElement | null>(null);
  const connectedTtsElRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);

  const [isPlaying, setIsPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [synthesizingVoice, setSynthesizingVoice] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [exportingVideo, setExportingVideo] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const duration = Math.max(4, task?.duration_sec || 12);

  useEffect(() => {
    setCurrentTime(0);
    setIsPlaying(true);
    setVoiceError(null);
    setExportNotice(null);
    lastSceneIdxRef.current = -1;
  }, [task?.task_id]);

  // Preload locked Indian UGC creator portrait + product close-up cutaways
  useEffect(() => {
    portraitImgRef.current = null;
    cutawayImgsRef.current = [];
    const ugc = task?.ugc_creator;
    if (!ugc) return;

    let cancelled = false;
    const loadImg = (src: string, onReady: (el: HTMLImageElement) => void) => {
      const img = new Image();
      if (!src.startsWith('data:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        if (!cancelled) {
          onReady(img);
          setImageTick((n) => n + 1);
        }
      };
      img.src = src;
    };

    if (ugc.portrait_url) {
      loadImg(ugc.portrait_url, (img) => {
        portraitImgRef.current = img;
      });
    }
    if (Array.isArray(ugc.cutaway_urls)) {
      const loaded: HTMLImageElement[] = [];
      ugc.cutaway_urls.forEach((url, idx) => {
        loadImg(url, (img) => {
          loaded[idx] = img;
          cutawayImgsRef.current = loaded.filter(Boolean);
        });
      });
    }

    return () => {
      cancelled = true;
    };
  }, [task?.task_id, task?.ugc_creator]);

  // Cleanup Web Audio / MediaRecorder on unmount or close
  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
      audioCtxRef.current = null;
      mixerDestRef.current = null;
      analyserRef.current = null;
      connectedBgmElRef.current = null;
      connectedTtsElRef.current = null;
    };
  }, [task?.task_id]);

  const ensureAudioGraph = () => {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      const ctx = new AudioCtx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      const dest = ctx.createMediaStreamDestination();
      analyser.connect(ctx.destination);
      analyser.connect(dest);
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      mixerDestRef.current = dest;
    }

    const ctx = audioCtxRef.current;
    const analyser = analyserRef.current!;

    if (bgmAudioRef.current && connectedBgmElRef.current !== bgmAudioRef.current) {
      try {
        const src = ctx.createMediaElementSource(bgmAudioRef.current);
        src.connect(analyser);
        connectedBgmElRef.current = bgmAudioRef.current;
      } catch {
        // Already connected or unsupported
      }
    }

    if (ttsAudioRef.current && connectedTtsElRef.current !== ttsAudioRef.current) {
      try {
        const src = ctx.createMediaElementSource(ttsAudioRef.current);
        src.connect(analyser);
        connectedTtsElRef.current = ttsAudioRef.current;
      } catch {
        // Already connected or unsupported
      }
    }

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return { ctx, analyser, dest: mixerDestRef.current! };
  };

  // Sync BGM + Gemini TTS playback & auto-ducking
  useEffect(() => {
    if (!task) return;
    const bgm = bgmAudioRef.current;
    const tts = ttsAudioRef.current;
    const hasTts = Boolean(task.tts_audio_url && tts);

    if (bgm) {
      const targetVol = computeDuckedBgmVolume(
        task.params.bgm_volume ?? 0.25,
        hasTts && isPlaying,
        task.params.audio_auto_ducking ?? true
      );
      bgm.volume = targetVol;
      bgm.muted = muted;
      if (isPlaying) {
        bgm.play().catch(() => {});
      } else {
        bgm.pause();
      }
    }

    if (tts && task.tts_audio_url) {
      tts.volume = Math.max(0, Math.min(1, task.params.voice_volume ?? 1.0));
      tts.playbackRate = Math.max(0.5, Math.min(2.0, task.params.voice_rate ?? 1.0));
      tts.muted = muted;
      if (isPlaying) {
        tts.play().catch(() => {});
      } else {
        tts.pause();
      }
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
          if (exportingVideo && mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
            mediaRecorderRef.current.stop();
            setExportingVideo(false);
          }
          if (bgmAudioRef.current) bgmAudioRef.current.currentTime = 0;
          if (ttsAudioRef.current) ttsAudioRef.current.currentTime = 0;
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
  }, [task, isPlaying, duration, exportingVideo]);

  // Render cinematic canvas frame whenever currentTime or task updates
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

    const fxTheme = getVisualFxTheme(task.params.visual_fx_preset || 'cinematic');
    const brandText = normalizeBrandWatermark(task.params.brand_watermark_text);
    const showBrand = task.params.brand_watermark_enabled !== false;

    const scenes =
      task.scenes.length > 0
        ? task.scenes
        : [
            {
              index: 1,
              keyword: task.params.video_subject || 'Scene 1',
              startSec: 0,
              endSec: duration,
              gradient: ['#0f172a', '#1e3a8a'] as [string, string],
              accent: '#38bdf8',
              caption: '',
            },
          ];

    const scene =
      scenes.find((s) => currentTime >= s.startSec && currentTime < s.endSec) ||
      scenes[scenes.length - 1];
    const sceneDuration = Math.max(0.6, scene.endSec - scene.startSec);
    const sceneProgress = Math.max(0, Math.min(1, (currentTime - scene.startSec) / sceneDuration));

    // Trigger synthesized transition SFX on scene boundary
    if (
      lastSceneIdxRef.current !== -1 &&
      lastSceneIdxRef.current !== scene.index &&
      isPlaying &&
      !muted &&
      task.params.audio_transition_sfx !== false &&
      audioCtxRef.current &&
      audioCtxRef.current.state === 'running' &&
      analyserRef.current
    ) {
      playSynthesizedTransitionSfx(audioCtxRef.current, analyserRef.current, Boolean(task.deal));
    }
    lastSceneIdxRef.current = scene.index;

    const transition = computeTransitionTransform(
      task.params.video_transition_mode || 'FadeIn',
      scene.index,
      sceneProgress,
      sceneDuration,
      width,
      height
    );

    // Base deep backdrop so FadeIn/SlideIn transitions reveal smoothly without white flash
    ctx.fillStyle = '#07090f';
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.globalAlpha = Math.max(0.08, transition.opacity);
    ctx.translate(width / 2 + transition.translateX, height / 2 + transition.translateY);
    ctx.scale(transition.scale, transition.scale);
    ctx.translate(-width / 2, -height / 2);

    // Scene background gradient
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

    // Ken Burns dynamic motion orbs & subtle studio light beams
    const zoom = task.params.image_motion === 'zoom' ? 1 + sceneProgress * 0.09 : 1;
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-width / 2, -height / 2);

    const orbColor = task.deal ? task.deal.theme.accentHex : scene.accent;
    ctx.globalAlpha = 0.22;
    const rad1 = ctx.createRadialGradient(
      width * (0.22 + sceneProgress * 0.16),
      height * 0.26,
      8,
      width * (0.22 + sceneProgress * 0.16),
      height * 0.26,
      width * 0.45
    );
    rad1.addColorStop(0, orbColor);
    rad1.addColorStop(1, 'transparent');
    ctx.fillStyle = rad1;
    ctx.fillRect(0, 0, width, height);

    const rad2 = ctx.createRadialGradient(
      width * (0.78 - sceneProgress * 0.14),
      height * 0.72,
      8,
      width * (0.78 - sceneProgress * 0.14),
      height * 0.72,
      width * 0.42
    );
    rad2.addColorStop(0, fxTheme.particleColor);
    rad2.addColorStop(1, 'transparent');
    ctx.fillStyle = rad2;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    // Color grade tint wash
    ctx.fillStyle = fxTheme.tintOverlay;
    ctx.fillRect(0, 0, width, height);

    // Ambient floating bokeh particles & diagonal light sheen
    if (task.params.fx_particles_enabled !== false) {
      ctx.save();
      for (let p = 0; p < 14; p++) {
        const seed = (p + 1) * 37.3 + scene.index * 11.7;
        const px = ((Math.sin(seed) * 0.5 + 0.5) * width + currentTime * (8 + (p % 4) * 5)) % width;
        const py =
          ((Math.cos(seed * 1.3) * 0.5 + 0.5) * height - currentTime * (12 + (p % 3) * 6) + height * 4) %
          height;
        const radius = 2 + (p % 4) * 1.6;
        ctx.globalAlpha = 0.18 + 0.16 * Math.sin(currentTime * 2.5 + p);
        ctx.fillStyle = fxTheme.particleColor;
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Subtle periodic light-leak sheen sweep
      const sweepPos = ((currentTime * 0.35) % 1.8) - 0.4;
      const sheenGrad = ctx.createLinearGradient(
        width * sweepPos - 60,
        0,
        width * sweepPos + 80,
        height
      );
      sheenGrad.addColorStop(0, 'transparent');
      sheenGrad.addColorStop(0.5, fxTheme.sheenColor);
      sheenGrad.addColorStop(1, 'transparent');
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = sheenGrad;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    // Foreground Scene Content (UGC Creator Reel, BharatBazaro Deal Card, or Cinematic Scene Card)
    if (task.ugc_creator && portraitImgRef.current) {
      const ugc = task.ugc_creator;
      const cutaways = cutawayImgsRef.current;
      // Show locked creator face on hook (scene 1) and closing CTA (last scene),
      // and splice close-up product cutaways into middle scenes when available
      const isCutawayScene =
        cutaways.length > 0 &&
        scenes.length >= 3 &&
        scene.index > 1 &&
        scene.index < scenes.length &&
        scene.index % 2 === 0;
      const activeImg = isCutawayScene
        ? cutaways[(Math.floor(scene.index / 2) - 1) % cutaways.length]
        : portraitImgRef.current;

      // Subtle authentic handheld phone micro-motion + slow push-in
      const swayX = Math.sin(currentTime * 1.65) * 3.2;
      const swayY = Math.cos(currentTime * 1.2) * 2.4;
      const pushScale = isCutawayScene ? 1.03 + sceneProgress * 0.08 : 1.02 + sceneProgress * 0.06;

      ctx.save();
      ctx.translate(width / 2 + swayX, height / 2 + swayY);
      ctx.scale(pushScale, pushScale);
      ctx.translate(-width / 2, -height / 2);
      drawCoverImage(ctx, activeImg, width, height, isCutawayScene ? 0.5 : 0.22);
      ctx.restore();

      // Measured contrast scrim for crisp caption & top overlay legibility
      const topScrim = ctx.createLinearGradient(0, 0, 0, height * 0.25);
      topScrim.addColorStop(0, 'rgba(0,0,0,0.52)');
      topScrim.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = topScrim;
      ctx.fillRect(0, 0, width, height * 0.25);

      const bottomScrim = ctx.createLinearGradient(0, height * 0.55, 0, height);
      bottomScrim.addColorStop(0, 'rgba(0,0,0,0)');
      bottomScrim.addColorStop(1, 'rgba(0,0,0,0.78)');
      ctx.fillStyle = bottomScrim;
      ctx.fillRect(0, height * 0.55, width, height * 0.45);

      // Subtle creator identity / cutaway callout top-left
      ctx.save();
      ctx.fillStyle = 'rgba(10, 14, 24, 0.65)';
      ctx.beginPath();
      ctx.roundRect(12, 16, Math.min(width - 150, 178), 34, 10);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(isCutawayScene ? 'Product Close-Up' : ugc.creator_name, 22, 31);
      ctx.fillStyle = 'rgba(255,255,255,0.78)';
      ctx.font = '10px sans-serif';
      const subLabel = isCutawayScene ? ugc.product_name : `${ugc.category.toUpperCase()} · UGC Review`;
      ctx.fillText(subLabel.slice(0, 26), 22, 44);
      ctx.restore();
    } else if (task.deal) {
      const d = task.deal;
      ctx.fillStyle = d.theme.headerHex;
      ctx.fillRect(0, 0, width, 46);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(d.theme.headerText, 14, 28);

      const cardX = 20;
      const cardY = 74;
      const cardW = width - 40;
      const cardH = Math.min(242, height * 0.41);
      ctx.fillStyle = 'rgba(255,255,255,0.09)';
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(cardX, cardY, cardW, cardH, 16);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = d.theme.accentHex;
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText(d.theme.hookBadge, width / 2, cardY + 28);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px sans-serif';
      const titleLines = wrapCanvasText(ctx, d.title, cardW - 28).slice(0, 3);
      titleLines.forEach((line, i) => {
        ctx.fillText(line, width / 2, cardY + 60 + i * 22);
      });

      const priceY = cardY + cardH - 64;
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 28px sans-serif';
      ctx.fillText(`₹${d.price.toLocaleString('en-IN')}`, width / 2, priceY + 24);

      ctx.fillStyle = '#e5e7eb';
      ctx.font = '12px sans-serif';
      ctx.fillText(
        `MRP ₹${d.mrp.toLocaleString('en-IN')}  •  ${d.discount}% OFF  •  ★ ${d.rating}`,
        width / 2,
        priceY + 46
      );
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.13)';
      ctx.beginPath();
      ctx.roundRect(16, 16, 98, 26, 6);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 11px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`CLIP ${scene.index}/${scenes.length}`, 26, 33);

      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.font = 'bold 22px sans-serif';
      const kwLines = wrapCanvasText(ctx, scene.keyword.toUpperCase(), width - 56);
      kwLines.forEach((l, idx) => {
        ctx.fillText(l, width / 2, height * 0.36 + idx * 28);
      });

      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.font = '11px sans-serif';
      ctx.fillText(
        `${task.params.video_source.toUpperCase()} • ${transition.effectiveMode} • ${(task.params.visual_fx_preset || 'cinematic').replace('_', ' ').toUpperCase()}`,
        width / 2,
        height * 0.36 + kwLines.length * 28 + 14
      );
    }

    ctx.restore(); // End scene transition transform

    // Cinematic radial vignette
    if (task.params.fx_vignette_enabled !== false) {
      const vig = ctx.createRadialGradient(
        width / 2,
        height / 2,
        Math.min(width, height) * 0.32,
        width / 2,
        height / 2,
        Math.max(width, height) * 0.72
      );
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, `rgba(0,0,0,${fxTheme.vignetteStrength})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, width, height);
    }

    // Live Audio-Reactive Spectrum Bars
    if (task.params.fx_audio_visualizer_enabled !== false) {
      const barCount = 18;
      const barAreaW = Math.min(200, width * 0.56);
      const barStartX = (width - barAreaW) / 2;
      const barBaseY = showBrand ? height - 46 : height - 20;
      const barGap = 3;
      const barW = Math.max(3, (barAreaW - barGap * (barCount - 1)) / barCount);

      let freqData: Uint8Array<ArrayBuffer> | null = null;
      if (analyserRef.current && isPlaying && !muted) {
        freqData = new Uint8Array(new ArrayBuffer(analyserRef.current.frequencyBinCount));
        analyserRef.current.getByteFrequencyData(freqData);
      }

      ctx.save();
      for (let b = 0; b < barCount; b++) {
        let energy = 0.16;
        if (freqData && freqData.length > 0) {
          const val = freqData[Math.min(freqData.length - 1, b + 1)] / 255;
          energy = Math.max(0.14, val);
        } else if (isPlaying) {
          // Graceful rhythmic motion when audio is muted or initializing
          energy = 0.18 + 0.52 * Math.abs(Math.sin(currentTime * 6.4 + b * 0.55));
        }
        const barH = Math.max(3, energy * 22);
        ctx.fillStyle = b % 2 === 0 ? fxTheme.particleColor : fxTheme.badgeAccent;
        ctx.globalAlpha = 0.78;
        ctx.beginPath();
        ctx.roundRect(barStartX + b * (barW + barGap), barBaseY - barH, barW, barH, 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Active Kinetic Subtitle Rendering
    if (task.params.subtitle_enabled && task.subtitles.length > 0) {
      const cue = task.subtitles.find((c) => currentTime >= c.startSec && currentTime <= c.endSec);
      if (cue) {
        const cueDur = Math.max(0.2, cue.endSec - cue.startSec);
        const cueProgress = Math.max(0, Math.min(1, (currentTime - cue.startSec) / cueDur));
        const anim = computeSubtitleAnimationFrame(
          task.params.subtitle_animation || 'pop_spring',
          cueProgress,
          cue.text
        );

        const scaledFont = Math.max(12, Math.min(24, Math.round((task.params.font_size / 60) * 16)));
        ctx.font = `bold ${scaledFont}px sans-serif`;
        ctx.textAlign = 'center';
        const lines = wrapCanvasText(ctx, cue.text, width - 72);
        const lineHeight = scaledFont + 8;
        const boxHeight = lines.length * lineHeight + 16;

        let anchorY = height * 0.76;
        if (task.params.subtitle_position === 'top') anchorY = height * 0.18;
        else if (task.params.subtitle_position === 'center') anchorY = height * 0.5;
        else if (task.params.subtitle_position === 'two_thirds_bottom') anchorY = height * 0.65;
        else if (task.params.subtitle_position === 'custom')
          anchorY = height * (task.params.custom_position / 100);

        const bottomSafeMargin = showBrand ? 76 : 24;
        const topY = Math.max(58, Math.min(height - boxHeight - bottomSafeMargin, anchorY - boxHeight / 2));

        ctx.save();
        ctx.globalAlpha = anim.opacity;
        ctx.translate(width / 2, topY + boxHeight / 2 + anim.translateY);
        ctx.scale(anim.scale, anim.scale);
        ctx.translate(-width / 2, -(topY + boxHeight / 2));

        if (task.params.subtitle_background_enabled) {
          const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width));
          const bgW = Math.min(width - 24, maxLineW + 28);
          const bgX = (width - bgW) / 2;
          ctx.fillStyle = task.params.text_background_color || '#000000';
          ctx.globalAlpha = 0.8 * anim.opacity;
          ctx.beginPath();
          ctx.roundRect(bgX, topY, bgW, boxHeight, task.params.rounded_subtitle_background ? 12 : 4);
          ctx.fill();
          ctx.globalAlpha = anim.opacity;
        }

        // Render lines (with active word highlight for karaoke_glow)
        let runningWordIdx = 0;
        lines.forEach((line, idx) => {
          const y = topY + 8 + (idx + 1) * lineHeight - 6;
          if (anim.highlightWordIndex >= 0 && line.includes(' ')) {
            const lineWords = line.split(/\s+/);
            const wordPieces = lineWords.map((word, w) => (w < lineWords.length - 1 ? `${word} ` : word));
            const totalW = wordPieces.reduce((sum, piece) => sum + ctx.measureText(piece).width, 0);
            let cursorX = Math.max(16, width / 2 - totalW / 2);
            ctx.textAlign = 'left';
            for (let w = 0; w < wordPieces.length; w++) {
              const wordText = wordPieces[w];
              const isHighlighted = runningWordIdx === anim.highlightWordIndex;
              if (task.params.stroke_width > 0) {
                ctx.strokeStyle = task.params.stroke_color || '#000000';
                ctx.lineWidth = Math.max(1, task.params.stroke_width * 1.4);
                ctx.strokeText(wordText, cursorX, y);
              }
              ctx.fillStyle = isHighlighted
                ? fxTheme.highlightColor
                : task.params.text_fore_color || '#FFFFFF';
              ctx.fillText(wordText, cursorX, y);
              cursorX += ctx.measureText(wordText).width;
              runningWordIdx++;
            }
            ctx.textAlign = 'center';
          } else {
            if (task.params.stroke_width > 0) {
              ctx.strokeStyle = task.params.stroke_color || '#000000';
              ctx.lineWidth = Math.max(1, task.params.stroke_width * 1.4);
              ctx.strokeText(line, width / 2, y);
            }
            ctx.fillStyle =
              anim.highlightWordIndex >= 0 && runningWordIdx === anim.highlightWordIndex
                ? fxTheme.highlightColor
                : task.params.text_fore_color || '#FFFFFF';
            ctx.fillText(line, width / 2, y);
            runningWordIdx += line.split(/\s+/).filter(Boolean).length;
          }
        });
        ctx.restore();
      }
    }

    // Always-crisp bharatbazaro.com Brand Overlay (Top-Right Glass Watermark + Bottom CTA Ribbon)
    if (showBrand) {
      // Top-right glass badge
      ctx.save();
      ctx.font = 'bold 11px sans-serif';
      const labelW = ctx.measureText(brandText).width;
      const badgeW = labelW + 28;
      const badgeH = 24;
      const badgeX = width - badgeW - 12;
      const badgeY = task.deal ? 11 : 16;

      ctx.fillStyle = 'rgba(10, 14, 24, 0.74)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 12);
      ctx.fill();
      ctx.stroke();

      // Pulsing brand accent dot
      const pulse = 0.7 + 0.3 * Math.sin(currentTime * 5);
      ctx.fillStyle = fxTheme.badgeAccent;
      ctx.globalAlpha = pulse;
      ctx.beginPath();
      ctx.arc(badgeX + 11, badgeY + badgeH / 2, 3.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.fillText(brandText, badgeX + 20, badgeY + 15.5);

      // Bottom CTA ribbon with subtle animated progress accent
      const ribbonH = 28;
      const ribbonY = height - ribbonH - 10;
      const ribbonW = Math.min(width - 28, 250);
      const ribbonX = (width - ribbonW) / 2;

      ctx.fillStyle = 'rgba(10, 14, 24, 0.82)';
      ctx.strokeStyle = fxTheme.badgeAccent;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(ribbonX, ribbonY, ribbonW, ribbonH, 14);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`Shop & Explore · ${brandText}`, width / 2, ribbonY + 17.5);
      ctx.restore();
    }

    // Sleek timeline progress bar at very bottom edge
    const progressRatio = Math.max(0, Math.min(1, currentTime / duration));
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(0, height - 3, width, 3);
    ctx.fillStyle = fxTheme.badgeAccent;
    ctx.fillRect(0, height - 3, width * progressRatio, 3);
  }, [task, currentTime, duration, isPlaying, muted]);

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

  const handleSynthesizeGeminiVoice = async () => {
    setVoiceError(null);
    setSynthesizingVoice(true);
    try {
      const res = await fetch(`/api/v1/tasks/${encodeURIComponent(task.task_id)}/synthesize-voice`, {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok) {
        setVoiceError(json?.message || 'Could not synthesize Gemini 3.8 Flash TTS narration.');
        return;
      }
      if (json?.data && onTaskUpdated) {
        onTaskUpdated(json.data as VideoTaskRecord);
      }
      setCurrentTime(0);
      setIsPlaying(true);
    } catch {
      setVoiceError('Network error while synthesizing Gemini 3.8 Flash TTS audio.');
    } finally {
      setSynthesizingVoice(false);
    }
  };

  const handleExportWebm = () => {
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === 'undefined') {
      setExportNotice('Browser video recording (MediaRecorder) is unavailable in this browser.');
      return;
    }

    setExportNotice(null);
    const graph = ensureAudioGraph();
    const videoStream = canvas.captureStream(30);
    const combinedTracks = [...videoStream.getVideoTracks()];
    if (graph?.dest) {
      combinedTracks.push(...graph.dest.stream.getAudioTracks());
    }
    const combinedStream = new MediaStream(combinedTracks);

    const mimeCandidates = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    const supportedMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';

    try {
      const chunks: BlobPart[] = [];
      const recorder = supportedMime
        ? new MediaRecorder(combinedStream, { mimeType: supportedMime })
        : new MediaRecorder(combinedStream);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: supportedMime || 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${task.task_id}-bharatbazaro.webm`;
        a.click();
        URL.revokeObjectURL(url);
        setExportingVideo(false);
        setExportNotice('Exported video (.webm) with bharatbazaro.com branding and mixed audio.');
      };

      mediaRecorderRef.current = recorder;
      if (bgmAudioRef.current) bgmAudioRef.current.currentTime = 0;
      if (ttsAudioRef.current) ttsAudioRef.current.currentTime = 0;
      setCurrentTime(0);
      setIsPlaying(true);
      setExportingVideo(true);
      recorder.start(250);
    } catch {
      setExportingVideo(false);
      setExportNotice('Could not start WebM capture in this browser session.');
    }
  };

  const brandLabel = normalizeBrandWatermark(task.params.brand_watermark_text);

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
              {task.resolution.width}×{task.resolution.height} ({task.params.video_aspect}) · {duration.toFixed(1)}s ·{' '}
              {task.scenes.length} clips
              {task.params.brand_watermark_enabled !== false ? ` · Brand: ${brandLabel}` : ''}
              {task.tts_model_used ? ` · Voice: ${task.tts_model_used}` : ''}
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
                ref={bgmAudioRef}
                crossOrigin="anonymous"
                src={`/api/v1/musics/${encodeURIComponent(task.bgm_track)}`}
                loop
              />
            )}
            {task.tts_audio_url && (
              <audio
                ref={ttsAudioRef}
                crossOrigin="anonymous"
                src={task.tts_audio_url}
              />
            )}

            <div className="flex w-full max-w-[360px] items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  ensureAudioGraph();
                  setIsPlaying((p) => !p);
                }}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="inline-flex items-center justify-center rounded-lg bg-[#ff4b4b] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#e63939] cursor-pointer"
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  ensureAudioGraph();
                  setCurrentTime(0);
                  if (bgmAudioRef.current) bgmAudioRef.current.currentTime = 0;
                  if (ttsAudioRef.current) ttsAudioRef.current.currentTime = 0;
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
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setCurrentTime(next);
                  if (ttsAudioRef.current && task.tts_audio_url) {
                    ttsAudioRef.current.currentTime = Math.min(next, ttsAudioRef.current.duration || next);
                  }
                }}
                className="mpt-slider flex-1"
              />
              <span className="w-14 text-right text-xs tabular-nums text-[#555867]">
                {currentTime.toFixed(1)}s
              </span>
              <button
                type="button"
                onClick={() => {
                  ensureAudioGraph();
                  setMuted((m) => !m);
                }}
                aria-label={muted ? 'Unmute Audio' : 'Mute Audio'}
                className="rounded-lg border border-[#d5d8de] p-1.5 text-[#262730] hover:bg-[#f0f2f6] cursor-pointer"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-3.5">
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#e5e7eb] bg-[#fafafa] px-3.5 py-2.5 text-xs text-[#374151]">
              <Sparkles className="h-4 w-4 shrink-0 text-[#ff4b4b]" />
              <span>
                FX: <strong>{(task.params.visual_fx_preset || 'cinematic').replace('_', ' ')}</strong> · Transition:{' '}
                <strong>{task.params.video_transition_mode}</strong> · Subtitles:{' '}
                <strong>{(task.params.subtitle_animation || 'pop_spring').replace('_', ' ')}</strong>
              </span>
            </div>

            {(task.tts_notice || voiceError) && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-0 break-words">{voiceError || task.tts_notice}</span>
              </div>
            )}

            {exportNotice && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-800">
                {exportNotice}
              </div>
            )}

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
              <button
                type="button"
                disabled={exportingVideo}
                onClick={handleExportWebm}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#ff4b4b] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#e63939] disabled:opacity-60 cursor-pointer"
              >
                {exportingVideo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Film className="h-3.5 w-3.5" />}
                {exportingVideo ? 'Recording Video...' : 'Export Video (.webm)'}
              </button>

              {!task.tts_audio_url && (
                <button
                  type="button"
                  disabled={synthesizingVoice}
                  onClick={() => void handleSynthesizeGeminiVoice()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#d5d8de] bg-white px-3 py-2 text-xs font-medium text-[#262730] hover:border-[#ff4b4b] hover:text-[#ff4b4b] disabled:opacity-60 cursor-pointer"
                >
                  {synthesizingVoice ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mic className="h-3.5 w-3.5" />}
                  {synthesizingVoice ? 'Synthesizing...' : 'Add Gemini 3.8 TTS Voice'}
                </button>
              )}

              {task.srt_content && (
                <button
                  type="button"
                  onClick={() => downloadFile(`${task.task_id}.srt`, task.srt_content, 'text/plain;charset=utf-8')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#d5d8de] bg-white px-3 py-2 text-xs font-medium text-[#262730] hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Subtitles (.srt)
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
                Task Bundle (.json)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
