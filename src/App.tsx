import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Play } from 'lucide-react';
import { AudioPanel } from './components/AudioPanel';
import { DealShortsModal } from './components/DealShortsModal';
import { ScriptPanel } from './components/ScriptPanel';
import { SettingsModal } from './components/SettingsModal';
import { SubtitlePanel } from './components/SubtitlePanel';
import { TaskManagerModal } from './components/TaskManagerModal';
import { TopBar } from './components/TopBar';
import { UgcStudio } from './components/UgcStudio';
import { VideoPanel } from './components/VideoPanel';
import { VideoPreviewModal } from './components/VideoPreviewModal';
import { I18N, type UILanguage } from './lib/i18n';
import {
  TASK_STATE_COMPLETE,
  TASK_STATE_FAILED,
  TASK_STATE_PROCESSING,
  type BgmFileInfo,
  type DealMetadata,
  type RenderedAsinRecord,
  type RuntimeSettings,
  type UgcCreatorConfig,
  type VideoParams,
  type VideoTaskRecord,
  type VoiceOption,
} from './lib/types';
import {
  DEFAULT_SUBTITLE_SETTINGS,
  DEFAULT_VIDEO_PARAMS,
  validateVideoParams,
} from './lib/videoPipeline';

export default function App() {
  const [workspaceMode, setWorkspaceMode] = useState<'ugc' | 'studio'>('ugc');
  const [lang, setLang] = useState<UILanguage>('en');
  const [params, setParams] = useState<VideoParams>(DEFAULT_VIDEO_PARAMS);
  const [keywordsText, setKeywordsText] = useState('');
  const [activeDeal, setActiveDeal] = useState<DealMetadata | undefined>(undefined);

  const [voices, setVoices] = useState<VoiceOption[]>([
    { name: 'Kore', gender: 'Female', label: 'Kore — Bright Studio (Female)', provider: 'gemini' },
    { name: 'Puck', gender: 'Male', label: 'Puck — Energetic Creator (Male)', provider: 'gemini' },
    { name: 'Zephyr', gender: 'Female', label: 'Zephyr — Warm Storyteller (Female)', provider: 'gemini' },
    { name: 'Fenrir', gender: 'Male', label: 'Fenrir — Deep Cinematic (Male)', provider: 'gemini' },
    { name: 'Charon', gender: 'Male', label: 'Charon — Crisp Documentary (Male)', provider: 'gemini' },
    { name: 'en-US-AvaNeural-Female', gender: 'Female', label: 'en-US-Ava-Female', provider: 'azure' },
    { name: 'zh-CN-XiaoxiaoNeural-Female', gender: 'Female', label: 'zh-CN-Xiaoxiao-Female', provider: 'azure' },
    { name: 'hi-IN-SwaraNeural-Female', gender: 'Female', label: 'hi-IN-Swara-Female', provider: 'azure' },
    { name: 'en-IN-PrabhatNeural-Male', gender: 'Male', label: 'en-IN-Prabhat-Male', provider: 'azure' },
  ]);
  const [bgmFiles, setBgmFiles] = useState<BgmFileInfo[]>([]);
  const [fonts, setFonts] = useState<string[]>(['MicrosoftYaHeiBold.ttc', 'STHeitiMedium.ttc']);
  const [tasks, setTasks] = useState<VideoTaskRecord[]>([]);
  const [curatedDeals, setCuratedDeals] = useState<DealMetadata[]>([]);
  const [renderedAsins, setRenderedAsins] = useState<RenderedAsinRecord[]>([]);
  const [settings, setSettings] = useState<RuntimeSettings | null>(null);

  const [generatingScript, setGeneratingScript] = useState(false);
  const [generatingKeywords, setGeneratingKeywords] = useState(false);
  const [submittingVideo, setSubmittingVideo] = useState(false);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [tasksOpen, setTasksOpen] = useState(false);
  const [dealsOpen, setDealsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [previewTask, setPreviewTask] = useState<VideoTaskRecord | null>(null);

  const pollTimerRef = useRef<number | null>(null);
  const t = I18N[lang];

  const refreshTasks = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/tasks?page=1&page_size=50');
      const json = await res.json();
      if (json?.data?.tasks) {
        setTasks(json.data.tasks as VideoTaskRecord[]);
      }
    } catch {
      // Ignore transient network errors during poll
    }
  }, []);

  useEffect(() => {
    const loadInitial = async () => {
      try {
        const [voicesRes, bgmRes, fontsRes, dealsRes, settingsRes] = await Promise.all([
          fetch('/api/v1/voices').then((r) => r.json()),
          fetch('/api/v1/musics').then((r) => r.json()),
          fetch('/api/v1/fonts').then((r) => r.json()),
          fetch('/api/v1/deals').then((r) => r.json()),
          fetch('/api/v1/settings').then((r) => r.json()),
        ]);

        if (Array.isArray(voicesRes?.data?.voices) && voicesRes.data.voices.length > 0) {
          const allVoices = voicesRes.data.voices as VoiceOption[];
          const geminiVoices = allVoices.filter((v) => v.provider === 'gemini');
          const otherVoices = allVoices.filter((v) => v.provider !== 'gemini');
          const priorityPrefixes = ['en-US-', 'en-IN-', 'hi-IN-', 'zh-CN-'];
          const prioritized = [
            ...geminiVoices,
            ...otherVoices.filter((v) => priorityPrefixes.some((p) => v.name.startsWith(p))),
            ...otherVoices.filter((v) => !priorityPrefixes.some((p) => v.name.startsWith(p))),
          ];
          setVoices(prioritized);
        }
        if (Array.isArray(bgmRes?.data?.files)) {
          setBgmFiles(bgmRes.data.files as BgmFileInfo[]);
        }
        if (Array.isArray(fontsRes?.data?.fonts) && fontsRes.data.fonts.length > 0) {
          setFonts(fontsRes.data.fonts as string[]);
        }
        if (dealsRes?.data) {
          setCuratedDeals(dealsRes.data.curated || []);
          setRenderedAsins(dealsRes.data.rendered || []);
        }
        if (settingsRes?.data) {
          setSettings(settingsRes.data as RuntimeSettings);
        }
      } catch {
        // Keep initial defaults if fetch fails
      }
      await refreshTasks();
    };
    void loadInitial();
  }, [refreshTasks]);

  const runningCount = tasks.filter((item) => item.state === TASK_STATE_PROCESSING).length;
  const activeTask = activeTaskId ? tasks.find((item) => item.task_id === activeTaskId) || null : null;

  useEffect(() => {
    if (runningCount > 0) {
      pollTimerRef.current = window.setInterval(() => {
        void refreshTasks();
      }, 450);
    }
    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [runningCount, refreshTasks]);

  const updateParam = <K extends keyof VideoParams>(key: K, value: VideoParams[K]) => {
    setParams((prev) => ({ ...prev, [key]: value }));
    if (key === 'video_subject' || key === 'video_script') {
      setErrorBanner(null);
    }
  };

  const handleGenerateScriptAndKeywords = async () => {
    if (!params.video_subject.trim()) {
      setErrorBanner('Please enter the video subject first.');
      return;
    }
    setErrorBanner(null);
    setGeneratingScript(true);
    try {
      const scriptRes = await fetch('/api/v1/scripts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          video_subject: params.video_subject,
          video_language: params.video_language,
          paragraph_number: params.paragraph_number,
          video_script_prompt: params.video_script_prompt,
          custom_system_prompt: params.custom_system_prompt,
        }),
      });
      const scriptJson = await scriptRes.json();
      const generatedScript = scriptJson?.data?.video_script || '';
      if (generatedScript) {
        setParams((prev) => ({ ...prev, video_script: generatedScript }));
      }

      const termsRes = await fetch('/api/v1/terms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          video_subject: params.video_subject,
          video_script: generatedScript,
          amount: 5,
        }),
      });
      const termsJson = await termsRes.json();
      const generatedTerms = (termsJson?.data?.video_terms || []) as string[];
      if (generatedTerms.length > 0) {
        setKeywordsText(generatedTerms.join(', '));
      }
    } catch {
      setErrorBanner('Could not generate script and keywords. Please try again.');
    } finally {
      setGeneratingScript(false);
    }
  };

  const handleGenerateKeywordsOnly = async () => {
    if (!params.video_script.trim() && !params.video_subject.trim()) {
      setErrorBanner('Please enter a video subject or video script first.');
      return;
    }
    setErrorBanner(null);
    setGeneratingKeywords(true);
    try {
      const res = await fetch('/api/v1/terms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          video_subject: params.video_subject,
          video_script: params.video_script,
          amount: 5,
        }),
      });
      const json = await res.json();
      const terms = (json?.data?.video_terms || []) as string[];
      if (terms.length > 0) {
        setKeywordsText(terms.join(', '));
      }
    } catch {
      setErrorBanner('Could not generate keywords. Please try again.');
    } finally {
      setGeneratingKeywords(false);
    }
  };

  const submitVideoTask = async (
    overrideParams?: Partial<VideoParams>,
    deal?: DealMetadata,
    ugcCreator?: UgcCreatorConfig
  ) => {
    const merged: VideoParams = {
      ...params,
      ...overrideParams,
      video_terms:
        overrideParams?.video_terms ??
        keywordsText
          .split(/[,，\n]/)
          .map((s) => s.trim())
          .filter(Boolean),
    };

    const validation = validateVideoParams(merged);
    if (!validation.valid) {
      setErrorBanner(validation.errors[0]);
      return;
    }

    setErrorBanner(null);
    setSubmittingVideo(true);
    try {
      const res = await fetch('/api/v1/videos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...merged,
          deal: ugcCreator ? undefined : (deal ?? activeDeal),
          ugc_creator: ugcCreator,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorBanner(json?.message || 'Failed to start video generation task.');
        return;
      }
      const newTaskId = json?.data?.task_id as string;
      setActiveTaskId(newTaskId);
      await refreshTasks();
    } catch {
      setErrorBanner('Failed to reach video generation API.');
    } finally {
      setSubmittingVideo(false);
    }
  };

  const handleLoadDeal = (deal: DealMetadata) => {
    const dealScript = `${deal.title} is now at ${deal.discount}% OFF — grab it for ₹${deal.price.toLocaleString('en-IN')} instead of ₹${deal.mrp.toLocaleString('en-IN')} and save ₹${deal.savings.toLocaleString('en-IN')}. Rated ${deal.rating} stars by over ${deal.reviews.toLocaleString()} buyers. Visit bharatbazaro.com now before stock runs out.`;
    const dealKeywords = [deal.category.toLowerCase(), 'product showcase', 'deal alert', 'fast delivery', 'five star review'];
    setActiveDeal(deal);
    setParams((prev) => ({
      ...prev,
      video_subject: deal.title,
      video_script: dealScript,
      video_language: deal.default_lang,
      video_source: 'bharatbazaro',
      video_aspect: '9:16',
      tts_server: 'gemini-3.8-flash-tts',
      voice_name: 'Kore',
      visual_fx_preset: 'vibrant_deal',
      video_transition_mode: 'SlideIn',
      subtitle_animation: 'karaoke_glow',
      brand_watermark_enabled: true,
      brand_watermark_text: 'bharatbazaro.com',
      bgm_type: 'preset',
      bgm_file: deal.bgm,
    }));
    setKeywordsText(dealKeywords.join(', '));
    setDealsOpen(false);
    setErrorBanner(null);
  };

  const handleGenerateDeal = (deal: DealMetadata) => {
    const dealScript = `${deal.title} is now at ${deal.discount}% OFF — grab it for ₹${deal.price.toLocaleString('en-IN')} instead of ₹${deal.mrp.toLocaleString('en-IN')} and save ₹${deal.savings.toLocaleString('en-IN')}. Rated ${deal.rating} stars by over ${deal.reviews.toLocaleString()} buyers. Visit bharatbazaro.com before stock runs out.`;
    const dealKeywords = [deal.category.toLowerCase(), 'product showcase', 'deal alert', 'bharatbazaro deal'];
    handleLoadDeal(deal);
    void submitVideoTask(
      {
        video_subject: deal.title,
        video_script: dealScript,
        video_terms: dealKeywords,
        video_language: deal.default_lang,
        video_source: 'bharatbazaro',
        video_aspect: '9:16',
        tts_server: 'gemini-3.8-flash-tts',
        voice_name: 'Kore',
        visual_fx_preset: 'vibrant_deal',
        video_transition_mode: 'SlideIn',
        subtitle_animation: 'karaoke_glow',
        brand_watermark_enabled: true,
        brand_watermark_text: 'bharatbazaro.com',
        bgm_type: 'preset',
        bgm_file: deal.bgm,
      },
      deal
    );
  };

  const handleDeleteTask = async (taskId: string) => {
    const res = await fetch(`/api/v1/tasks/${encodeURIComponent(taskId)}`, { method: 'DELETE' });
    if (res.ok) {
      if (activeTaskId === taskId) setActiveTaskId(null);
      await refreshTasks();
    }
  };

  const handleRegenerateTask = (task: VideoTaskRecord) => {
    setParams(task.params);
    setKeywordsText(task.terms.join(', '));
    setActiveDeal(task.deal);
    setTasksOpen(false);
  };

  const handleSaveSettings = async (patch: Partial<RuntimeSettings>) => {
    const res = await fetch('/api/v1/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const json = await res.json();
    if (json?.data) {
      setSettings(json.data as RuntimeSettings);
    }
  };

  return (
    <div className="min-h-screen bg-white text-[#262730]">
      <div className="mx-auto max-w-[1440px] px-4 pb-10 pt-3 sm:px-6">
        <TopBar
          lang={lang}
          onLangChange={setLang}
          taskCount={tasks.length}
          runningCount={runningCount}
          onOpenTasks={() => setTasksOpen(true)}
          onOpenDeals={() => setDealsOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        <main className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e7eb] pb-3">
            <div
              role="tablist"
              aria-label="Workspace Mode"
              className="inline-flex items-center gap-1 rounded-lg bg-[#f0f2f6] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={workspaceMode === 'ugc'}
                onClick={() => setWorkspaceMode('ugc')}
                className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  workspaceMode === 'ugc'
                    ? 'bg-white text-[#1f2430] shadow-xs'
                    : 'text-[#555867] hover:text-[#1f2430]'
                }`}
              >
                UGC Beauty &amp; Review Studio
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={workspaceMode === 'studio'}
                onClick={() => setWorkspaceMode('studio')}
                className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  workspaceMode === 'studio'
                    ? 'bg-white text-[#1f2430] shadow-xs'
                    : 'text-[#555867] hover:text-[#1f2430]'
                }`}
              >
                Deal &amp; Video Studio
              </button>
            </div>
            <p className="text-xs text-[#6b7280]">
              bharatbazaro.com · 9:16 Indian Creator Reviews &amp; Daily Deal Shorts
            </p>
          </div>

          {errorBanner && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorBanner}</span>
            </div>
          )}

          {activeTask && (
            <section
              aria-live="polite"
              className="rounded-xl border border-[#e5e7eb] bg-[#fafafa] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  {activeTask.state === TASK_STATE_COMPLETE ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  ) : activeTask.state === TASK_STATE_FAILED ? (
                    <AlertCircle className="h-5 w-5 text-red-600" />
                  ) : (
                    <Loader2 className="h-5 w-5 animate-spin text-[#ff4b4b]" />
                  )}
                  <div>
                    <p className="text-sm font-semibold text-[#262730]">
                      {activeTask.params.video_subject || 'Video Generation Task'}
                    </p>
                    <p className="text-xs text-[#6b7280]">
                      Stage: {activeTask.stage.replace(/_/g, ' ')} · Progress: {activeTask.progress}%
                      {activeTask.duration_sec > 0 ? ` · ${activeTask.duration_sec.toFixed(1)}s` : ''}
                    </p>
                  </div>
                </div>

                {activeTask.state === TASK_STATE_COMPLETE && (
                  <button
                    type="button"
                    onClick={() => setPreviewTask(activeTask)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#ff4b4b] px-4 py-2 text-sm font-medium text-white hover:bg-[#e63939] cursor-pointer"
                  >
                    <Play className="h-4 w-4" />
                    Preview Generated Video
                  </button>
                )}
              </div>

              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#e5e7eb]">
                <div
                  className={`h-full transition-all duration-300 ${
                    activeTask.state === TASK_STATE_COMPLETE ? 'bg-emerald-500' : 'bg-[#ff4b4b]'
                  }`}
                  style={{ width: `${activeTask.progress}%` }}
                />
              </div>
            </section>
          )}

          {workspaceMode === 'ugc' ? (
            <UgcStudio
              bgmFiles={bgmFiles}
              submittingVideo={submittingVideo}
              onGenerateUgcVideo={(overrideParams, ugcCreator) => {
                void submitVideoTask(overrideParams, undefined, ugcCreator);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          ) : (
            <>
              <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
                <ScriptPanel
                  lang={lang}
                  params={params}
                  keywordsText={keywordsText}
                  onChange={updateParam}
                  onKeywordsTextChange={setKeywordsText}
                  onGenerateScriptAndKeywords={handleGenerateScriptAndKeywords}
                  onGenerateKeywordsOnly={handleGenerateKeywordsOnly}
                  generatingScript={generatingScript}
                  generatingKeywords={generatingKeywords}
                />

                <VideoPanel lang={lang} params={params} onChange={updateParam} />

                <AudioPanel
                  lang={lang}
                  params={params}
                  voices={voices}
                  bgmFiles={bgmFiles}
                  onChange={updateParam}
                />

                <SubtitlePanel
                  lang={lang}
                  params={params}
                  fonts={fonts}
                  onChange={updateParam}
                  onRestoreDefaults={() =>
                    setParams((prev) => ({ ...prev, ...DEFAULT_SUBTITLE_SETTINGS }))
                  }
                />
              </div>

              <button
                type="button"
                disabled={submittingVideo}
                onClick={() => void submitVideoTask()}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#ff4b4b] px-6 py-3 text-[15px] font-semibold text-white shadow-xs transition-colors hover:bg-[#e63939] disabled:opacity-60 cursor-pointer"
              >
                {submittingVideo && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{submittingVideo ? t.generatingVideo : t.generateVideo}</span>
              </button>
            </>
          )}
        </main>
      </div>

      <TaskManagerModal
        open={tasksOpen}
        lang={lang}
        tasks={tasks}
        onClose={() => setTasksOpen(false)}
        onPlay={(task) => {
          setTasksOpen(false);
          setPreviewTask(task);
        }}
        onRegenerate={handleRegenerateTask}
        onDelete={(id) => void handleDeleteTask(id)}
      />

      <DealShortsModal
        open={dealsOpen}
        curated={curatedDeals}
        rendered={renderedAsins}
        onClose={() => setDealsOpen(false)}
        onLoadDeal={handleLoadDeal}
        onGenerateDeal={handleGenerateDeal}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        currentParams={params}
        onClose={() => setSettingsOpen(false)}
        onSaveSettings={handleSaveSettings}
        onImportPreset={(preset) => {
          setParams((prev) => ({ ...prev, ...preset }));
          if (Array.isArray(preset.video_terms)) {
            setKeywordsText(preset.video_terms.join(', '));
          }
        }}
      />

      <VideoPreviewModal
        task={previewTask}
        onClose={() => setPreviewTask(null)}
        onTaskUpdated={(updated) => {
          setPreviewTask(updated);
          setTasks((prev) => prev.map((item) => (item.task_id === updated.task_id ? updated : item)));
        }}
      />
    </div>
  );
}
