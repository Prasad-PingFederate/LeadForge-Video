import { useState } from 'react';
import { ArrowUpRight, Play, Sparkles, X } from 'lucide-react';
import type { DealMetadata, RenderedAsinRecord } from '../lib/types';

interface DealShortsModalProps {
  open: boolean;
  curated: DealMetadata[];
  rendered: RenderedAsinRecord[];
  onClose: () => void;
  onLoadDeal: (deal: DealMetadata) => void;
  onGenerateDeal: (deal: DealMetadata) => void;
}

export function DealShortsModal({
  open,
  curated,
  rendered,
  onClose,
  onLoadDeal,
  onGenerateDeal,
}: DealShortsModalProps) {
  const [tab, setTab] = useState<'curated' | 'rendered'>('curated');

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="BharatBazaro Deal Shorts"
    >
      <div className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#e5e7eb] px-5 py-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-[#ea580c]" />
            <div>
              <h2 className="text-lg font-bold text-[#262730]">BharatBazaro Deal Shorts Studio</h2>
              <p className="text-xs text-[#6b7280]">
                Vertical 9:16 Amazon affiliate shorts with Indian Edge TTS voices & bundled BGM
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Deal Shorts"
            className="rounded-lg p-1.5 text-[#6b7280] hover:bg-[#f0f2f6] hover:text-[#262730] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex items-center gap-2 border-b border-[#e5e7eb] bg-[#fafafa] px-5 py-2.5">
          <button
            type="button"
            onClick={() => setTab('curated')}
            className={`rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
              tab === 'curated'
                ? 'bg-[#ff4b4b] text-white'
                : 'border border-[#d5d8de] bg-white text-[#555867]'
            }`}
          >
            Curated Deals ({curated.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('rendered')}
            className={`rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
              tab === 'rendered'
                ? 'bg-[#ff4b4b] text-white'
                : 'border border-[#d5d8de] bg-white text-[#555867]'
            }`}
          >
            Rendered ASIN History ({rendered.length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'curated' ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {curated.map((deal) => (
                <div
                  key={deal.asin}
                  className="flex flex-col justify-between rounded-lg border border-[#e5e7eb] p-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="rounded px-2 py-0.5 text-[11px] font-bold text-white"
                        style={{ backgroundColor: deal.theme.headerHex }}
                      >
                        {deal.discount}% OFF
                      </span>
                      <span className="font-mono text-xs text-[#6b7280]">{deal.asin}</span>
                    </div>
                    <h3 className="mt-2 text-sm font-bold text-[#262730]">{deal.title}</h3>
                    <p className="mt-1 text-xs text-[#6b7280]">
                      {deal.category} · ★ {deal.rating} ({deal.reviews.toLocaleString()} reviews)
                    </p>
                    <div className="mt-2.5 flex items-baseline gap-2">
                      <span className="text-lg font-bold text-[#262730]">
                        ₹{deal.price.toLocaleString('en-IN')}
                      </span>
                      <span className="text-xs text-[#6b7280] line-through">
                        ₹{deal.mrp.toLocaleString('en-IN')}
                      </span>
                      <span className="text-xs font-semibold text-emerald-700">
                        Save ₹{deal.savings.toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onLoadDeal(deal)}
                      className="flex-1 rounded-md border border-[#d5d8de] bg-white px-3 py-1.5 text-xs font-medium text-[#262730] hover:border-[#ff4b4b] hover:text-[#ff4b4b] cursor-pointer"
                    >
                      Load into Studio
                    </button>
                    <button
                      type="button"
                      onClick={() => onGenerateDeal(deal)}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-[#ff4b4b] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#e63939] cursor-pointer"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Generate Short
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="divide-y divide-[#e5e7eb] rounded-lg border border-[#e5e7eb]">
              {rendered.map((item) => (
                <div
                  key={item.asin}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#ea580c]">
                        {item.asin}
                      </span>
                      <span className="truncate font-medium text-[#262730]">{item.title}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#6b7280]">
                      {item.video_file} · Rendered {new Date(item.rendered_at_iso).toLocaleDateString()}
                    </p>
                  </div>
                  <a
                    href={`https://www.amazon.in/dp/${item.asin}?tag=dammaiprasad-21`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0068c9] hover:underline"
                  >
                    ASIN Link
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
