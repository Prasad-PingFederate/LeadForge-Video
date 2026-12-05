import { useState } from 'react';
import { Play, RefreshCw, Trash2, X } from 'lucide-react';
import type { UILanguage } from '../lib/i18n';
import { I18N } from '../lib/i18n';
import {
  TASK_STATE_COMPLETE,
  TASK_STATE_FAILED,
  TASK_STATE_PROCESSING,
  type VideoTaskRecord,
} from '../lib/types';

interface TaskManagerModalProps {
  open: boolean;
  lang: UILanguage;
  tasks: VideoTaskRecord[];
  onClose: () => void;
  onPlay: (task: VideoTaskRecord) => void;
  onRegenerate: (task: VideoTaskRecord) => void;
  onDelete: (taskId: string) => void;
}

type StatusFilter = 'all' | 'complete' | 'processing' | 'failed';

export function TaskManagerModal({
  open,
  lang,
  tasks,
  onClose,
  onPlay,
  onRegenerate,
  onDelete,
}: TaskManagerModalProps) {
  const [filter, setFilter] = useState<StatusFilter>('all');
  const t = I18N[lang];

  if (!open) return null;

  const filtered = tasks.filter((task) => {
    if (filter === 'all') return true;
    if (filter === 'complete') return task.state === TASK_STATE_COMPLETE;
    if (filter === 'processing') return task.state === TASK_STATE_PROCESSING;
    return task.state === TASK_STATE_FAILED;
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t.taskManager}
    >
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#e5e7eb] px-5 py-4">
          <h2 className="text-lg font-bold text-[#262730]">{t.taskManager}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="rounded-lg p-1.5 text-[#6b7280] hover:bg-[#f0f2f6] hover:text-[#262730] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex items-center gap-2 border-b border-[#e5e7eb] bg-[#fafafa] px-5 py-2.5">
          {(['all', 'complete', 'processing', 'failed'] as StatusFilter[]).map((key) => {
            const label =
              key === 'all'
                ? t.allTasks
                : key === 'complete'
                  ? t.statusCompleted
                  : key === 'processing'
                    ? t.statusProcessing
                    : t.statusFailed;
            const active = filter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#ff4b4b] text-white'
                    : 'bg-white text-[#555867] border border-[#d5d8de] hover:border-[#ff4b4b]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {filtered.length === 0 ? (
            <p className="py-12 text-center text-sm text-[#6b7280]">{t.noTasksYet}</p>
          ) : (
            <div className="space-y-3">
              {filtered.map((task) => {
                const isDone = task.state === TASK_STATE_COMPLETE;
                const isFailed = task.state === TASK_STATE_FAILED;
                const isRunning = task.state === TASK_STATE_PROCESSING;

                return (
                  <div
                    key={task.task_id}
                    className="rounded-lg border border-[#e5e7eb] bg-white p-4 transition-colors hover:border-[#cbd5e1]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-semibold text-[#262730]">
                            {task.params.video_subject || task.script.slice(0, 48)}
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                              isDone
                                ? 'bg-emerald-50 text-emerald-700'
                                : isFailed
                                  ? 'bg-red-50 text-red-700'
                                  : 'bg-amber-50 text-amber-700'
                            }`}
                          >
                            {isDone
                              ? t.statusCompleted
                              : isFailed
                                ? t.statusFailed
                                : `${t.statusProcessing} (${task.progress}%)`}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[#6b7280]">
                          {task.params.video_aspect} · {task.params.video_source} ·{' '}
                          {task.duration_sec > 0 ? `${task.duration_sec.toFixed(1)}s` : task.stage} ·{' '}
                          {new Date(task.updated_at).toLocaleTimeString()}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {isDone && (
                          <button
                            type="button"
                            onClick={() => onPlay(task)}
                            className="inline-flex items-center gap-1 rounded-md bg-[#ff4b4b] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#e63939] cursor-pointer"
                          >
                            <Play className="h-3.5 w-3.5" />
                            {t.play}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onRegenerate(task)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#d5d8de] bg-white px-2.5 py-1.5 text-xs font-medium text-[#262730] hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          {t.regenerate}
                        </button>
                        <button
                          type="button"
                          disabled={isRunning}
                          onClick={() => onDelete(task.task_id)}
                          aria-label={`${t.delete} ${task.params.video_subject || task.task_id}`}
                          className="inline-flex items-center gap-1 rounded-md border border-[#d5d8de] bg-white px-2.5 py-1.5 text-xs font-medium text-[#6b7280] hover:border-red-400 hover:text-red-600 disabled:opacity-40 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {isRunning && (
                      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#f0f2f6]">
                        <div
                          className="h-full bg-[#ff4b4b] transition-all duration-300"
                          style={{ width: `${task.progress}%` }}
                        />
                      </div>
                    )}
                    {isFailed && task.error && (
                      <p className="mt-2 text-xs text-red-600">{task.error}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
