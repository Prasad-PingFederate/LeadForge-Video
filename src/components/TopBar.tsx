import { ChevronDown, ListChecks, Settings, Sparkles } from 'lucide-react';
import type { UILanguage } from '../lib/i18n';
import { I18N } from '../lib/i18n';

interface TopBarProps {
  lang: UILanguage;
  onLangChange: (lang: UILanguage) => void;
  taskCount: number;
  runningCount: number;
  onOpenTasks: () => void;
  onOpenDeals: () => void;
  onOpenSettings: () => void;
}

export function TopBar({
  lang,
  onLangChange,
  taskCount,
  runningCount,
  onOpenTasks,
  onOpenDeals,
  onOpenSettings,
}: TopBarProps) {
  const t = I18N[lang];

  return (
    <header className="flex flex-wrap items-center justify-between gap-4 pb-5 pt-2">
      <div className="flex items-baseline gap-2.5 min-w-0">
        <h1 className="text-[2.15rem] sm:text-[2.6rem] font-bold tracking-tight text-[#262730] leading-none">
          MoneyPrinterTurbo
        </h1>
        <span className="text-sm font-semibold text-[#262730]/65 whitespace-nowrap">
          v1.3.10
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={onOpenTasks}
          className="inline-flex items-center gap-2 rounded-lg border border-[#d5d8de] bg-white px-3.5 py-2 text-sm font-medium text-[#262730] transition-colors hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer"
        >
          <ListChecks className="h-4 w-4 shrink-0" />
          <span>{t.taskManager}</span>
          {runningCount > 0 ? (
            <span className="rounded bg-[#ff4b4b] px-1.5 py-0.5 text-xs font-semibold text-white">
              {runningCount}
            </span>
          ) : (
            <span className="text-xs text-[#6b7280]">({taskCount})</span>
          )}
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </button>

        <button
          type="button"
          onClick={onOpenDeals}
          className="inline-flex items-center gap-2 rounded-lg border border-[#d5d8de] bg-white px-3.5 py-2 text-sm font-medium text-[#262730] transition-colors hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer"
        >
          <Sparkles className="h-4 w-4 shrink-0 text-[#ea580c]" />
          <span>{t.dealShorts}</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="inline-flex items-center gap-2 rounded-lg border border-[#d5d8de] bg-white px-3.5 py-2 text-sm font-medium text-[#262730] transition-colors hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer"
        >
          <Settings className="h-4 w-4 shrink-0" />
          <span>{t.settings}</span>
        </button>

        <div className="relative">
          <label htmlFor="ui-language-select" className="sr-only">
            UI Language
          </label>
          <select
            id="ui-language-select"
            aria-label="UI Language"
            value={lang}
            onChange={(e) => onLangChange(e.target.value as UILanguage)}
            className="h-[38px] appearance-none rounded-lg border border-transparent bg-[#f0f2f6] pl-3.5 pr-9 text-sm font-medium text-[#262730] focus:border-[#ff4b4b] focus:bg-white focus:outline-none cursor-pointer"
          >
            <option value="en">English</option>
            <option value="zh">简体中文</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#555867]" />
        </div>
      </div>
    </header>
  );
}
