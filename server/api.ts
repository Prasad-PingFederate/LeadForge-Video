import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type Router } from 'express';
import { GoogleGenAI } from '@google/genai';
import {
  TASK_STATE_COMPLETE,
  TASK_STATE_FAILED,
  TASK_STATE_PROCESSING,
  type BgmFileInfo,
  type DealMetadata,
  type RenderedAsinRecord,
  type RuntimeSettings,
  type VideoParams,
  type VideoTaskRecord,
  type VoiceOption,
} from '../src/lib/types.ts';
import {
  aspectToResolution,
  buildDeterministicScript,
  buildDeterministicSocialMetadata,
  buildStoryboardScenes,
  buildSubtitles,
  DEFAULT_VIDEO_PARAMS,
  extractDeterministicTerms,
  isTaskBusy,
  validateVideoParams,
} from '../src/lib/videoPipeline.ts';

const ROOT_DIR = process.cwd();
const SONGS_DIR = path.join(ROOT_DIR, 'resource', 'songs');
const FONTS_DIR = path.join(ROOT_DIR, 'resource', 'fonts');
const DATA_DIR = path.join(ROOT_DIR, 'data');

const tasksMap = new Map<string, VideoTaskRecord>();
const taskOrder: string[] = [];

const runtimeSettings: RuntimeSettings = {
  llm_provider: process.env.GEMINI_API_KEY ? 'gemini' : 'moonshot',
  llm_model: process.env.GEMINI_API_KEY ? 'gemini-4-hydrogen' : 'kimi-k2',
  subtitle_provider: 'edge',
  video_codec: 'libx264',
  max_concurrent_tasks: 5,
  material_concurrency: 2,
  hide_log: false,
  provider_status: {
    gemini_configured: Boolean(process.env.GEMINI_API_KEY),
    openai_configured: Boolean(process.env.OPENAI_API_KEY),
    pexels_configured: Boolean(process.env.PEXELS_API_KEY),
    pixabay_configured: Boolean(process.env.PIXABAY_API_KEY),
  },
};

function okResponse<T>(data: T, message = 'success') {
  return { status: 200, message, data };
}

function listBgmFiles(): BgmFileInfo[] {
  if (!fs.existsSync(SONGS_DIR)) return [];
  try {
    return fs
      .readdirSync(SONGS_DIR)
      .filter((name) => name.toLowerCase().endsWith('.mp3'))
      .sort()
      .map((name) => {
        const stat = fs.statSync(path.join(SONGS_DIR, name));
        return { name, size: stat.size, file: name };
      });
  } catch {
    return [];
  }
}

function listFontFiles(): string[] {
  const defaults = ['MicrosoftYaHeiBold.ttc', 'STHeitiMedium.ttc'];
  if (!fs.existsSync(FONTS_DIR)) return defaults;
  try {
    const localFonts = fs
      .readdirSync(FONTS_DIR)
      .filter((f) => /\.(ttf|otf|ttc)$/i.test(f))
      .sort();
    return Array.from(new Set([...defaults, ...localFonts]));
  } catch {
    return defaults;
  }
}

function loadVoices(): VoiceOption[] {
  const voiceFile = path.join(DATA_DIR, 'azure_voices.json');
  try {
    const raw = JSON.parse(fs.readFileSync(voiceFile, 'utf-8')) as Array<{
      name: string;
      gender: 'Male' | 'Female';
    }>;
    return raw.map((v) => ({
      name: `${v.name}-${v.gender}`,
      gender: v.gender,
      label: `${v.name.replace('Neural', '')}-${v.gender}`,
    }));
  } catch {
    return [
      { name: 'en-US-AvaNeural-Female', gender: 'Female', label: 'en-US-Ava-Female' },
      { name: 'en-US-AndrewNeural-Male', gender: 'Male', label: 'en-US-Andrew-Male' },
      { name: 'zh-CN-XiaoxiaoNeural-Female', gender: 'Female', label: 'zh-CN-Xiaoxiao-Female' },
      { name: 'hi-IN-SwaraNeural-Female', gender: 'Female', label: 'hi-IN-Swara-Female' },
      { name: 'hi-IN-MadhurNeural-Male', gender: 'Male', label: 'hi-IN-Madhur-Male' },
      { name: 'en-IN-PrabhatNeural-Male', gender: 'Male', label: 'en-IN-Prabhat-Male' },
      { name: 'en-IN-NeerjaNeural-Female', gender: 'Female', label: 'en-IN-Neerja-Female' },
    ];
  }
}

function loadCuratedDeals(): DealMetadata[] {
  const file = path.join(DATA_DIR, 'curated_deals.json');
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8')) as DealMetadata[];
  } catch {
    return [];
  }
}

function loadRenderedAsins(): RenderedAsinRecord[] {
  const file = path.join(DATA_DIR, 'rendered_asins.json');
  try {
    const map = JSON.parse(fs.readFileSync(file, 'utf-8')) as Record<
      string,
      Omit<RenderedAsinRecord, 'asin'>
    >;
    return Object.entries(map)
      .map(([asin, entry]) => ({ asin, ...entry }))
      .sort((a, b) => b.rendered_at_epoch - a.rendered_at_epoch);
  } catch {
    return [];
  }
}

async function generateScriptWithOptionalGemini(
  subject: string,
  language: string,
  paragraphNumber: number,
  customRequirements: string,
  systemPrompt: string
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey });
      const prompt = [
        `Video subject: ${subject}`,
        `Paragraph count: ${paragraphNumber}`,
        language ? `Language: ${language}` : 'Language: match the video subject language',
        customRequirements ? `Extra requirements: ${customRequirements}` : '',
        'Return only the raw narration script without markdown, headings, or speaker labels.',
      ]
        .filter(Boolean)
        .join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction: systemPrompt || undefined,
        },
      });
      const text = response.text?.trim();
      if (text) return text;
    } catch (err) {
      console.warn('[MoneyPrinterTurbo] Gemini script fallback activated:', err instanceof Error ? err.message : err);
    }
  }
  return buildDeterministicScript(subject, language, paragraphNumber);
}

async function generateTermsWithOptionalGemini(
  subject: string,
  script: string,
  amount: number
): Promise<string[]> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Generate exactly ${amount} concise English stock-footage search keywords (1-3 words each) for this video.\nSubject: ${subject}\nScript: ${script}\nReturn ONLY a JSON array of strings.`,
      });
      const raw = (response.text || '').trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((v) => String(v).trim()).filter(Boolean).slice(0, amount);
      }
    } catch (err) {
      console.warn('[MoneyPrinterTurbo] Gemini terms fallback activated:', err instanceof Error ? err.message : err);
    }
  }
  return extractDeterministicTerms(subject, script, amount);
}

function pickBgmTrack(bgmType: string, bgmFile: string): string | null {
  if (bgmType === 'none') return null;
  const files = listBgmFiles();
  if (files.length === 0) return null;
  if (bgmType === 'preset' && bgmFile) {
    const found = files.find((f) => f.file === bgmFile);
    if (found) return found.file;
  }
  const idx = Math.floor(Math.random() * files.length);
  return files[idx].file;
}

function seedInitialTasks() {
  if (tasksMap.size > 0) return;

  const bgmFiles = listBgmFiles();
  const sampleBgm1 = bgmFiles[0]?.file ?? null;
  const sampleBgm2 = bgmFiles[2]?.file ?? sampleBgm1;
  const deals = loadCuratedDeals();
  const featuredDeal = deals[0];

  const demoScript =
    'Artificial intelligence is quietly transforming everyday routines from morning planning to creative studio work. Instead of spending hours on repetitive edits, creators can turn a single idea into narrated short-form stories in minutes. Start small, refine your pacing, and let smart tools handle the heavy lifting.';
  const demoTerms = ['modern workspace', 'ai technology', 'coffee morning', 'video editing', 'city skyline'];
  const demoSubs = buildSubtitles(demoScript, 1.0, 'sentence');
  const demoScenes = buildStoryboardScenes(demoTerms, demoSubs.cues, demoSubs.durationSec, 3, 'random');

  const task1: VideoTaskRecord = {
    task_id: 'demo-mpt-everyday-ai',
    state: TASK_STATE_COMPLETE,
    progress: 100,
    stage: 'completed',
    created_at: new Date(Date.now() - 1000 * 60 * 18).toISOString(),
    updated_at: new Date(Date.now() - 1000 * 60 * 17).toISOString(),
    params: {
      ...DEFAULT_VIDEO_PARAMS,
      video_subject: 'How AI is changing everyday life',
      video_script: demoScript,
      video_terms: demoTerms,
      video_aspect: '9:16',
    },
    script: demoScript,
    terms: demoTerms,
    duration_sec: demoSubs.durationSec,
    resolution: aspectToResolution('9:16'),
    bgm_track: sampleBgm1,
    subtitles: demoSubs.cues,
    srt_content: demoSubs.srt,
    scenes: demoScenes,
    videos: ['/api/v1/tasks/demo-mpt-everyday-ai/preview'],
    social_metadata: buildDeterministicSocialMetadata('How AI is changing everyday life', 'youtube'),
  };

  tasksMap.set(task1.task_id, task1);
  taskOrder.unshift(task1.task_id);

  if (featuredDeal) {
    const dealScript = `${featuredDeal.title} is now at ${featuredDeal.discount}% OFF — grab it for just ₹${featuredDeal.price} instead of ₹${featuredDeal.mrp} and save ₹${featuredDeal.savings}. Rated ${featuredDeal.rating} stars by over ${featuredDeal.reviews.toLocaleString()} buyers. Tap the BharatBazaro VIP link in description before stock sells out.`;
    const dealTerms = ['electric kettle', 'modern kitchen', 'boiling water', 'home deal', 'shopping'];
    const dealSubs = buildSubtitles(dealScript, 1.05, 'sentence');
    const dealScenes = buildStoryboardScenes(dealTerms, dealSubs.cues, dealSubs.durationSec, 3, 'sequential');

    const task2: VideoTaskRecord = {
      task_id: `deal-${featuredDeal.asin.toLowerCase()}`,
      state: TASK_STATE_COMPLETE,
      progress: 100,
      stage: 'completed',
      created_at: new Date(Date.now() - 1000 * 60 * 45).toISOString(),
      updated_at: new Date(Date.now() - 1000 * 60 * 44).toISOString(),
      params: {
        ...DEFAULT_VIDEO_PARAMS,
        video_subject: featuredDeal.title,
        video_script: dealScript,
        video_terms: dealTerms,
        video_source: 'bharatbazaro',
        video_aspect: '9:16',
        voice_name: featuredDeal.default_voice,
        bgm_type: 'preset',
        bgm_file: featuredDeal.bgm,
      },
      script: dealScript,
      terms: dealTerms,
      duration_sec: dealSubs.durationSec,
      resolution: aspectToResolution('9:16'),
      bgm_track: featuredDeal.bgm || sampleBgm2,
      subtitles: dealSubs.cues,
      srt_content: dealSubs.srt,
      scenes: dealScenes,
      videos: [`/api/v1/tasks/deal-${featuredDeal.asin.toLowerCase()}/preview`],
      social_metadata: buildDeterministicSocialMetadata(featuredDeal.title, 'youtube'),
      deal: featuredDeal,
    };
    tasksMap.set(task2.task_id, task2);
    taskOrder.unshift(task2.task_id);
  }
}

async function runTaskPipeline(taskId: string, stopAt: 'video' | 'audio' | 'subtitle') {
  const task = tasksMap.get(taskId);
  if (!task) return;

  const update = (patch: Partial<VideoTaskRecord>) => {
    const current = tasksMap.get(taskId);
    if (!current) return;
    tasksMap.set(taskId, {
      ...current,
      ...patch,
      updated_at: new Date().toISOString(),
    });
  };

  try {
    update({ progress: 15, stage: 'generating_script' });
    const script =
      task.params.video_script.trim() ||
      (await generateScriptWithOptionalGemini(
        task.params.video_subject,
        task.params.video_language,
        task.params.paragraph_number,
        task.params.video_script_prompt,
        task.params.custom_system_prompt
      ));

    await new Promise((r) => setTimeout(r, 280));
    update({ progress: 35, stage: 'extracting_terms', script });

    const terms =
      task.params.video_terms.length > 0
        ? task.params.video_terms
        : await generateTermsWithOptionalGemini(task.params.video_subject, script, 5);

    await new Promise((r) => setTimeout(r, 280));
    update({ progress: 55, stage: 'synthesizing_audio', terms });

    const { cues, srt, durationSec } = buildSubtitles(
      script,
      task.params.voice_rate,
      task.params.subtitle_display_mode
    );

    if (stopAt === 'audio') {
      update({
        state: TASK_STATE_COMPLETE,
        progress: 100,
        stage: 'completed',
        duration_sec: durationSec,
      });
      return;
    }

    await new Promise((r) => setTimeout(r, 260));
    update({
      progress: 75,
      stage: 'building_subtitles',
      subtitles: task.params.subtitle_enabled ? cues : [],
      srt_content: task.params.subtitle_enabled ? srt : '',
      duration_sec: durationSec,
    });

    if (stopAt === 'subtitle') {
      update({ state: TASK_STATE_COMPLETE, progress: 100, stage: 'completed' });
      return;
    }

    await new Promise((r) => setTimeout(r, 320));
    const scenes = buildStoryboardScenes(
      terms,
      cues,
      durationSec,
      task.params.video_clip_duration,
      task.params.video_concat_mode
    );
    const bgmTrack = pickBgmTrack(task.params.bgm_type, task.params.bgm_file);
    const socialMetadata = buildDeterministicSocialMetadata(
      task.params.video_subject || script.slice(0, 60),
      'youtube'
    );

    update({ progress: 92, stage: 'rendering_video', scenes, bgm_track: bgmTrack });
    await new Promise((r) => setTimeout(r, 260));

    const videos = Array.from({ length: Math.max(1, Math.min(5, task.params.video_count)) }, (_, i) =>
      `/api/v1/tasks/${taskId}/preview?variant=${i + 1}`
    );

    update({
      state: TASK_STATE_COMPLETE,
      progress: 100,
      stage: 'completed',
      videos,
      social_metadata: socialMetadata,
    });
  } catch (err) {
    update({
      state: TASK_STATE_FAILED,
      stage: 'failed',
      failed_stage: 'pipeline',
      error: err instanceof Error ? err.message : 'Unexpected task error',
    });
  }
}

export function createApiRouter(): Router {
  seedInitialTasks();
  const router = express.Router();

  // Optional x-api-key auth matching app/controllers/base.py
  router.use('/api/v1', (req: Request, res: Response, next) => {
    const requiredKey = (process.env.API_KEY || '').trim();
    if (!requiredKey) return next();
    const provided = String(req.headers['x-api-key'] || '').trim();
    if (provided !== requiredKey) {
      return res.status(401).json({ status: 401, message: 'unauthorized', data: null });
    }
    return next();
  });

  router.get('/ping', (_req, res) => {
    res.type('text/plain').send('pong');
  });

  router.post('/api/v1/scripts', async (req, res) => {
    const subject = String(req.body?.video_subject || '').trim();
    if (!subject) {
      return res.status(400).json({ status: 400, message: 'video_subject is required', data: null });
    }
    const language = String(req.body?.video_language || '');
    const paragraphNumber = Math.max(1, Math.min(10, Number(req.body?.paragraph_number) || 1));
    const customReq = String(req.body?.video_script_prompt || '');
    const systemPrompt = String(req.body?.custom_system_prompt || '');

    const videoScript = await generateScriptWithOptionalGemini(
      subject,
      language,
      paragraphNumber,
      customReq,
      systemPrompt
    );
    return res.json(okResponse({ video_script: videoScript }));
  });

  router.post('/api/v1/terms', async (req, res) => {
    const subject = String(req.body?.video_subject || '').trim();
    const script = String(req.body?.video_script || '').trim();
    if (!subject && !script) {
      return res.status(400).json({ status: 400, message: 'video_subject or video_script is required', data: null });
    }
    const amount = Math.max(1, Math.min(20, Number(req.body?.amount) || 5));
    const terms = await generateTermsWithOptionalGemini(subject, script, amount);
    return res.json(okResponse({ video_terms: terms }));
  });

  router.post('/api/v1/social-metadata', (req, res) => {
    const subject = String(req.body?.video_subject || '').trim();
    const platform = String(req.body?.platform || 'tiktok');
    const metadata = buildDeterministicSocialMetadata(subject, platform);
    return res.json(okResponse(metadata));
  });

  const handleCreateTask = (stopAt: 'video' | 'audio' | 'subtitle') => (req: Request, res: Response) => {
    const rawTerms = req.body?.video_terms;
    const normalizedTerms = Array.isArray(rawTerms)
      ? rawTerms.map((t) => String(t).trim()).filter(Boolean)
      : typeof rawTerms === 'string'
        ? rawTerms.split(/[,，\n]/).map((t) => t.trim()).filter(Boolean)
        : [];

    const mergedParams: VideoParams = {
      ...DEFAULT_VIDEO_PARAMS,
      ...req.body,
      video_terms: normalizedTerms,
      video_clip_duration: Number(req.body?.video_clip_duration ?? DEFAULT_VIDEO_PARAMS.video_clip_duration),
      video_count: Number(req.body?.video_count ?? DEFAULT_VIDEO_PARAMS.video_count),
      font_size: Number(req.body?.font_size ?? DEFAULT_VIDEO_PARAMS.font_size),
      stroke_width: Number(req.body?.stroke_width ?? DEFAULT_VIDEO_PARAMS.stroke_width),
      voice_volume: Number(req.body?.voice_volume ?? DEFAULT_VIDEO_PARAMS.voice_volume),
      voice_rate: Number(req.body?.voice_rate ?? DEFAULT_VIDEO_PARAMS.voice_rate),
      bgm_volume: Number(req.body?.bgm_volume ?? DEFAULT_VIDEO_PARAMS.bgm_volume),
    };

    const validation = validateVideoParams(mergedParams);
    if (!validation.valid) {
      return res.status(400).json({
        status: 400,
        message: validation.errors.join('; '),
        data: null,
      });
    }

    const taskId = crypto.randomUUID();
    const now = new Date().toISOString();
    const dealMatch = req.body?.deal as DealMetadata | undefined;

    const record: VideoTaskRecord = {
      task_id: taskId,
      state: TASK_STATE_PROCESSING,
      progress: 5,
      stage: 'queued',
      created_at: now,
      updated_at: now,
      params: mergedParams,
      script: mergedParams.video_script,
      terms: normalizedTerms,
      duration_sec: 0,
      resolution: aspectToResolution(mergedParams.video_aspect),
      bgm_track: null,
      subtitles: [],
      srt_content: '',
      scenes: [],
      videos: [],
      social_metadata: buildDeterministicSocialMetadata(mergedParams.video_subject, 'youtube'),
      deal: dealMatch,
    };

    tasksMap.set(taskId, record);
    taskOrder.unshift(taskId);

    void runTaskPipeline(taskId, stopAt);

    return res.json(okResponse({ task_id: taskId, task: record }));
  };

  router.post('/api/v1/videos', handleCreateTask('video'));
  router.post('/api/v1/audio', handleCreateTask('audio'));
  router.post('/api/v1/subtitle', handleCreateTask('subtitle'));

  router.get('/api/v1/tasks', (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.max(1, Math.min(100, Number(req.query.page_size) || 20));
    const allTasks = taskOrder
      .map((id) => tasksMap.get(id))
      .filter((t): t is VideoTaskRecord => Boolean(t));
    const start = (page - 1) * pageSize;
    const tasks = allTasks.slice(start, start + pageSize);
    return res.json(okResponse({ tasks, total: allTasks.length, page, page_size: pageSize }));
  });

  router.get('/api/v1/tasks/:taskId', (req, res) => {
    const task = tasksMap.get(req.params.taskId);
    if (!task) {
      return res.status(404).json({ status: 404, message: 'task not found', data: null });
    }
    return res.json(okResponse(task));
  });

  router.delete('/api/v1/tasks/:taskId', (req, res) => {
    const taskId = req.params.taskId;
    const task = tasksMap.get(taskId);
    if (!task) {
      return res.status(404).json({ status: 404, message: 'task not found', data: null });
    }
    if (isTaskBusy(task)) {
      return res.status(409).json({ status: 409, message: 'task is still running', data: null });
    }
    tasksMap.delete(taskId);
    const idx = taskOrder.indexOf(taskId);
    if (idx !== -1) taskOrder.splice(idx, 1);
    return res.json(okResponse(null));
  });

  router.get('/api/v1/musics', (_req, res) => {
    return res.json(okResponse({ files: listBgmFiles() }));
  });

  router.get('/api/v1/musics/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename || '');
    if (!safeName || !safeName.toLowerCase().endsWith('.mp3')) {
      return res.status(400).json({ status: 400, message: 'invalid music filename', data: null });
    }
    const target = path.resolve(SONGS_DIR, safeName);
    if (!target.startsWith(path.resolve(SONGS_DIR) + path.sep) || !fs.existsSync(target)) {
      return res.status(404).json({ status: 404, message: 'music file not found', data: null });
    }
    res.setHeader('Content-Type', 'audio/mpeg');
    return res.sendFile(target);
  });

  router.get('/api/v1/voices', (_req, res) => {
    return res.json(okResponse({ voices: loadVoices() }));
  });

  router.get('/api/v1/fonts', (_req, res) => {
    return res.json(okResponse({ fonts: listFontFiles() }));
  });

  router.get('/api/v1/deals', (_req, res) => {
    return res.json(
      okResponse({
        curated: loadCuratedDeals(),
        rendered: loadRenderedAsins(),
      })
    );
  });

  router.get('/api/v1/settings', (_req, res) => {
    return res.json(okResponse(runtimeSettings));
  });

  router.put('/api/v1/settings', (req, res) => {
    if (typeof req.body?.llm_provider === 'string') runtimeSettings.llm_provider = req.body.llm_provider;
    if (typeof req.body?.llm_model === 'string') runtimeSettings.llm_model = req.body.llm_model;
    if (req.body?.subtitle_provider === 'edge' || req.body?.subtitle_provider === 'whisper') {
      runtimeSettings.subtitle_provider = req.body.subtitle_provider;
    }
    if (typeof req.body?.video_codec === 'string') runtimeSettings.video_codec = req.body.video_codec;
    if (typeof req.body?.hide_log === 'boolean') runtimeSettings.hide_log = req.body.hide_log;
    return res.json(okResponse(runtimeSettings));
  });

  return router;
}
