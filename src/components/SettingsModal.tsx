import { useRef, useState } from 'react';
import { Check, Download, Upload, X } from 'lucide-react';
import type { RuntimeSettings, VideoParams } from '../lib/types';
import { parseSettingsPreset } from '../lib/videoPipeline';

interface SettingsModalProps {
  open: boolean;
  settings: RuntimeSettings | null;
  currentParams: VideoParams;
  onClose: () => void;
  onSaveSettings: (patch: Partial<RuntimeSettings>) => Promise<void>;
  onImportPreset: (preset: Partial<VideoParams>) => void;
}

export function SettingsModal({
  open,
  settings,
  currentParams,
  onClose,
  onSaveSettings,
  onImportPreset,
}: SettingsModalProps) {
  const [tab, setTab] = useState<'llm' | 'preset'>('llm');
  const [llmProvider, setLlmProvider] = useState(settings?.llm_provider || 'gemini');
  const [llmModel, setLlmModel] = useState(settings?.llm_model || 'gemini-4-hydrogen');
  const [subtitleProvider, setSubtitleProvider] = useState<'edge' | 'whisper'>(
    settings?.subtitle_provider || 'edge'
  );
  const [statusMessage, setStatusMessage] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleSave = async () => {
    await onSaveSettings({
      llm_provider: llmProvider,
      llm_model: llmModel,
      subtitle_provider: subtitleProvider,
    });
    setStatusMessage('Settings saved.');
    setTimeout(() => setStatusMessage(''), 2500);
  };

  const handleExportPreset = () => {
    const payload = {
      version: '1.3.10',
      exported_at: new Date().toISOString(),
      params: currentParams,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'moneyprinterturbo-preset.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const parsed = parseSettingsPreset(text);
    if (!parsed) {
      setStatusMessage('This file is not a valid MoneyPrinterTurbo settings preset.');
      return;
    }
    onImportPreset(parsed);
    setStatusMessage('Settings preset imported.');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#e5e7eb] px-5 py-4">
          <h2 className="text-lg font-bold text-[#262730]">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="rounded-lg p-1.5 text-[#6b7280] hover:bg-[#f0f2f6] hover:text-[#262730] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex items-center gap-2 border-b border-[#e5e7eb] bg-[#fafafa] px-5 py-2.5">
          <button
            type="button"
            onClick={() => setTab('llm')}
            className={`rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
              tab === 'llm'
                ? 'bg-[#ff4b4b] text-white'
                : 'border border-[#d5d8de] bg-white text-[#555867]'
            }`}
          >
            LLM & Pipeline
          </button>
          <button
            type="button"
            onClick={() => setTab('preset')}
            className={`rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
              tab === 'preset'
                ? 'bg-[#ff4b4b] text-white'
                : 'border border-[#d5d8de] bg-white text-[#555867]'
            }`}
          >
            Settings Preset
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {tab === 'llm' ? (
            <>
              <div>
                <label htmlFor="settings-llm-provider" className="block text-sm font-medium text-[#262730]">
                  LLM Provider
                </label>
                <select
                  id="settings-llm-provider"
                  value={llmProvider}
                  onChange={(e) => setLlmProvider(e.target.value)}
                  className="mt-1.5 w-full rounded-lg bg-[#f0f2f6] px-3 py-2 text-sm text-[#262730] focus:outline-none focus:ring-2 focus:ring-[#ff4b4b]"
                >
                  <option value="gemini">Google Gemini (Server-Side)</option>
                  <option value="moonshot">Kimi / Moonshot AI</option>
                  <option value="openai">OpenAI Compatible</option>
                  <option value="deepseek">DeepSeek</option>
                </select>
              </div>

              <div>
                <label htmlFor="settings-llm-model" className="block text-sm font-medium text-[#262730]">
                  Model Name
                </label>
                <input
                  id="settings-llm-model"
                  type="text"
                  value={llmModel}
                  onChange={(e) => setLlmModel(e.target.value)}
                  className="mt-1.5 w-full rounded-lg bg-[#f0f2f6] px-3 py-2 text-sm text-[#262730] focus:outline-none focus:ring-2 focus:ring-[#ff4b4b]"
                />
              </div>

              <div>
                <label htmlFor="settings-subtitle-provider" className="block text-sm font-medium text-[#262730]">
                  Subtitle Provider
                </label>
                <select
                  id="settings-subtitle-provider"
                  value={subtitleProvider}
                  onChange={(e) => setSubtitleProvider(e.target.value as 'edge' | 'whisper')}
                  className="mt-1.5 w-full rounded-lg bg-[#f0f2f6] px-3 py-2 text-sm text-[#262730] focus:outline-none focus:ring-2 focus:ring-[#ff4b4b]"
                >
                  <option value="edge">Edge TTS Timestamps (Default)</option>
                  <option value="whisper">Whisper Alignment</option>
                </select>
              </div>

              <div className="rounded-lg border border-[#e5e7eb] bg-[#fafafa] p-3.5 text-xs text-[#4b5563]">
                <p className="font-semibold text-[#262730]">Server Environment Credentials</p>
                <p className="mt-1">
                  Provider credentials are configured securely via server environment variables (see{' '}
                  <code>.env.example</code>). When unconfigured, MoneyPrinterTurbo uses the built-in deterministic
                  script & storyboard engine so every workflow remains ready to run.
                </p>
                {settings && (
                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    <div>Gemini API: {settings.provider_status.gemini_configured ? 'Configured' : 'Built-in Fallback'}</div>
                    <div>Pexels API: {settings.provider_status.pexels_configured ? 'Configured' : 'Storyboard Mode'}</div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2">
                <span className="text-xs font-medium text-emerald-700">{statusMessage}</span>
                <button
                  type="button"
                  onClick={handleSave}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#ff4b4b] px-4 py-2 text-sm font-medium text-white hover:bg-[#e63939] cursor-pointer"
                >
                  <Check className="h-4 w-4" />
                  Save Settings
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-[#4b5563]">
                Export your current script, video, audio, and subtitle settings to a JSON file, or import a preset to
                restore them.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleExportPreset}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#d5d8de] bg-white px-4 py-2 text-sm font-medium text-[#262730] hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  Export Settings
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#d5d8de] bg-white px-4 py-2 text-sm font-medium text-[#262730] hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer"
                >
                  <Upload className="h-4 w-4" />
                  Import Settings
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={(e) => void handleImportFile(e.target.files?.[0])}
                />
              </div>
              {statusMessage && <p className="text-xs font-medium text-emerald-700">{statusMessage}</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
