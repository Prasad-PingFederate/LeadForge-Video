#!/usr/bin/env python3
"""Deliver rendered BharatBazaro Deal Shorts from output/ to Telegram staging."""

from __future__ import annotations

import os
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
OUTPUT_DIR = ROOT_DIR / "output"


def main() -> int:
    bot_token = (os.environ.get("TELEGRAM_BOT_TOKEN") or "").strip()
    chat_id = (os.environ.get("TELEGRAM_STAGING_CHAT_ID") or "").strip()
    max_deliver = max(1, int(os.environ.get("MAX_DELIVER_SHORTS") or "3"))

    if not bot_token or not chat_id:
        print("[telegram] TELEGRAM_BOT_TOKEN or TELEGRAM_STAGING_CHAT_ID not configured; skipping delivery.")
        return 0

    if not OUTPUT_DIR.exists():
        print("[telegram] No output/ directory found; nothing to deliver.")
        return 0

    videos = sorted(
        [
            p
            for p in OUTPUT_DIR.glob("bharatbazaro_*.mp4")
            if "_clip_" not in p.name and "_visual" not in p.name
        ],
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )[:max_deliver]

    if not videos:
        print("[telegram] No rendered .mp4 videos found to deliver.")
        return 0

    import requests

    url = f"https://api.telegram.org/bot{bot_token}/sendVideo"
    delivered = 0
    for mp4_path in videos:
        caption_file = mp4_path.with_suffix(".txt")
        caption = (
            caption_file.read_text(encoding="utf-8").strip()[:1000]
            if caption_file.exists()
            else f"New Deal Short ready — visit bharatbazaro.com ({mp4_path.name})"
        )
        with mp4_path.open("rb") as video_handle:
            resp = requests.post(
                url,
                data={
                    "chat_id": chat_id,
                    "caption": caption,
                    "supports_streaming": "true",
                },
                files={"video": (mp4_path.name, video_handle, "video/mp4")},
                timeout=120,
            )
        if resp.ok:
            delivered += 1
            print(f"[telegram] Delivered {mp4_path.name} to chat {chat_id}")
        else:
            print(f"[telegram] Failed to deliver {mp4_path.name}: HTTP {resp.status_code} {resp.text[:200]}")

    print(f"[telegram] Delivered {delivered}/{len(videos)} short(s).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
