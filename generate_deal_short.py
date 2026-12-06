#!/usr/bin/env python3
"""
BharatBazaro 9:16 Deal Shorts Generator (LeadForge-Video)

Features:
- Prominent bharatbazaro.com branding (top glass badge, bottom CTA ribbon, end card & captions)
- Gemini 3.8 Flash TTS narration when GEMINI_API_KEY is configured, with automatic
  fallback to Microsoft Edge TTS (edge-tts) and gTTS so scheduled CI jobs never break
- High-contrast 1080x1920 Pillow visual cards with Ken Burns zoompan motion & cross-fade transitions
- Bundled royalty-free BGM auto-ducked beneath narration with smooth fade-in/fade-out
- Deduplication tracking via data/rendered_asins.json
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import json
import os
import random
import re
import shutil
import subprocess
import sys
import tempfile
import textwrap
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT_DIR = Path(__file__).resolve().parent
DATA_DIR = ROOT_DIR / "data"
OUTPUT_DIR = ROOT_DIR / "output"
SONGS_DIR = ROOT_DIR / "resource" / "songs"
FONTS_DIR = ROOT_DIR / "resource" / "fonts"

CURATED_DEALS_FILE = DATA_DIR / "curated_deals.json"
DEAL_QUEUE_FILE = DATA_DIR / "deal_queue.json"
RENDERED_ASINS_FILE = DATA_DIR / "rendered_asins.json"

BRAND_DOMAIN = "bharatbazaro.com"
DEDUP_WINDOW_SECONDS = 7 * 24 * 3600
GEMINI_TTS_MODEL = "gemini-3.8-flash-tts"
WIDTH, HEIGHT = 1080, 1920


def hex_to_rgb(hex_color: str, fallback: tuple[int, int, int] = (15, 23, 42)) -> tuple[int, int, int]:
    cleaned = (hex_color or "").strip().lstrip("#")
    if len(cleaned) == 6:
        try:
            return (int(cleaned[0:2], 16), int(cleaned[2:4], 16), int(cleaned[4:6], 16))
        except ValueError:
            pass
    return fallback


def find_ffmpeg() -> str:
    system_ffmpeg = shutil.which("ffmpeg")
    if system_ffmpeg:
        return system_ffmpeg
    try:
        import imageio_ffmpeg  # type: ignore

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return "ffmpeg"


def load_font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        FONTS_DIR / ("BeVietnamPro-Bold.ttf" if bold else "BeVietnamPro-Medium.ttf"),
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
        Path("/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"),
        Path("/System/Library/Fonts/Supplemental/Arial Bold.ttf"),
        Path("C:/Windows/Fonts/arialbd.ttf" if bold else "C:/Windows/Fonts/arial.ttf"),
    ]
    for path in candidates:
        if path.exists():
            try:
                return ImageFont.truetype(str(path), size=size)
            except Exception:
                continue
    return ImageFont.load_default()


def load_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        print(f"[warn] Could not parse {path}: {exc}")
        return default


def load_all_deals() -> list[dict[str, Any]]:
    deals: list[dict[str, Any]] = []
    seen: set[str] = set()
    for source in (DEAL_QUEUE_FILE, CURATED_DEALS_FILE):
        raw = load_json(source, [])
        items = raw.get("deals", []) if isinstance(raw, dict) else raw
        if not isinstance(items, list):
            continue
        for item in items:
            if not isinstance(item, dict):
                continue
            asin = str(item.get("asin") or "").strip().upper()
            if not asin or asin in seen:
                continue
            seen.add(asin)
            deals.append(normalize_deal(item))
    return deals


def normalize_deal(raw: dict[str, Any]) -> dict[str, Any]:
    asin = str(raw.get("asin") or "UNKNOWN").strip().upper()
    price = int(raw.get("price") or 999)
    mrp = int(raw.get("mrp") or max(price + 300, int(price * 1.4)))
    savings = int(raw.get("savings") or max(0, mrp - price))
    discount = int(raw.get("discount") or (round((savings / mrp) * 100) if mrp > 0 else 25))
    theme_raw = raw.get("theme") if isinstance(raw.get("theme"), dict) else {}
    return {
        "asin": asin,
        "title": str(raw.get("title") or f"Top Amazon India Deal ({asin})").strip(),
        "category": str(raw.get("category") or "Trending Deals").strip(),
        "mrp": mrp,
        "price": price,
        "discount": discount,
        "savings": savings,
        "rating": float(raw.get("rating") or 4.3),
        "reviews": int(raw.get("reviews") or 5000),
        "affiliate_url": str(
            raw.get("affiliate_url") or f"https://www.amazon.in/dp/{asin}?tag=dammaiprasad-21"
        ).strip(),
        "default_lang": str(raw.get("default_lang") or "en").strip().lower(),
        "default_voice": str(raw.get("default_voice") or "en-IN-PrabhatNeural").strip(),
        "bgm": str(raw.get("bgm") or "").strip(),
        "theme": {
            "bgHex": str(theme_raw.get("bgHex") or "#0f172a"),
            "headerHex": str(theme_raw.get("headerHex") or "#ea580c"),
            "accentHex": str(theme_raw.get("accentHex") or "#fbbf24"),
            "headerText": str(theme_raw.get("headerText") or "BHARATBAZARO DEAL ALERT"),
            "hookBadge": str(theme_raw.get("hookBadge") or f"{discount}% OFF LIMITED DEAL"),
        },
    }


def build_script(deal: dict[str, Any], lang: str) -> str:
    title = deal["title"]
    price = f"{deal['price']:,}"
    mrp = f"{deal['mrp']:,}"
    savings = f"{deal['savings']:,}"
    discount = deal["discount"]
    rating = deal["rating"]
    reviews = f"{deal['reviews']:,}"

    if lang == "hi":
        return (
            f"आज का धमाकेदार डील अलर्ट! {title} अब मिल रहा है फ्लैट {discount} प्रतिशत छूट पर। "
            f"इसका एमआरपी {mrp} रुपये है, लेकिन आज आप इसे सिर्फ {price} रुपये में ले सकते हैं और सीधे {savings} रुपये बचा सकते हैं। "
            f"इस प्रोडक्ट को {reviews} से ज्यादा ग्राहकों ने {rating} स्टार रेटिंग दी है। "
            f"स्टॉक खत्म होने से पहले अभी bharatbazaro.com पर जाएं और यह शानदार डील ग्रैब करें!"
        )
    return (
        f"Massive price drop alert! {title} is now at {discount} percent off. "
        f"Grab it today for just {price} rupees instead of {mrp} rupees and save flat {savings} rupees. "
        f"Rated {rating} stars by over {reviews} verified buyers. "
        f"Visit bharatbazaro.com right now before this deal sells out!"
    )


def build_caption(deal: dict[str, Any], lang: str) -> str:
    return (
        f"🔥 {deal['discount']}% OFF — {deal['title']}\n\n"
        f"💰 Deal Price: ₹{deal['price']:,} (MRP ₹{deal['mrp']:,} · Save ₹{deal['savings']:,})\n"
        f"⭐ Rating: {deal['rating']}/5 ({deal['reviews']:,}+ reviews)\n"
        f"🌐 More verified deals: https://{BRAND_DOMAIN}\n"
        f"🛒 Direct Link: {deal['affiliate_url']}\n\n"
        f"#BharatBazaro #AmazonDealsIndia #Shorts #Reels #DealAlert #{deal['asin']}\n"
    )


def synthesize_with_gemini_tts(script: str, lang: str, out_path: Path) -> bool:
    api_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    if not api_key:
        return False

    voice_name = "Kore" if lang == "hi" else "Puck"
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{GEMINI_TTS_MODEL}:generateContent?key={api_key}"
    )
    style_prompt = (
        "Energetic, warm Hindi deal showcase host for BharatBazaro with clear natural pronunciation"
        if lang == "hi"
        else "Energetic, persuasive English BharatBazaro deal showcase host with crisp pacing"
    )
    payload = {
        "contents": [
            {
                "role": "user",
                "parts": [
                    {
                        "text": script,
                        "speechMetadata": {
                            "style": style_prompt
                        },
                    }
                ],
            }
        ],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {
                    "prebuiltVoiceConfig": {
                        "voiceName": voice_name,
                    }
                }
            },
        },
    }

    try:
        resp = requests.post(
            url,
            json=payload,
            headers={"User-Agent": "aistudio-build", "Content-Type": "application/json"},
            timeout=90,
        )
        if resp.status_code != 200:
            print(f"[warn] Gemini TTS HTTP {resp.status_code}: {resp.text[:220]}")
            return False

        body = resp.json()
        parts = body.get("candidates", [{}])[0].get("content", {}).get("parts", [])
        for part in parts:
            inline = part.get("inlineData") or {}
            b64 = inline.get("data")
            if b64:
                raw_audio = base64.b64decode(b64)
                mime_type = str(inline.get("mimeType") or "").lower()
                if raw_audio[:4] != b"RIFF" and ("pcm" in mime_type or "l16" in mime_type):
                    import wave

                    rate_match = re.search(r"rate=(\d+)", mime_type)
                    sample_rate = int(rate_match.group(1)) if rate_match else 24000
                    with wave.open(str(out_path), "wb") as wav_file:
                        wav_file.setnchannels(1)
                        wav_file.setsampwidth(2)
                        wav_file.setframerate(sample_rate)
                        wav_file.writeframes(raw_audio)
                else:
                    out_path.write_bytes(raw_audio)
                print(f"[tts] Synthesized {lang} narration via {GEMINI_TTS_MODEL} ({voice_name})")
                return True
    except Exception as exc:
        print(f"[warn] Gemini TTS failed, falling back to Edge TTS: {exc}")
    return False


async def _edge_tts_save(script: str, voice: str, out_path: Path) -> None:
    import edge_tts  # type: ignore

    communicate = edge_tts.Communicate(script, voice=voice, rate="+4%")
    await communicate.save(str(out_path))


def synthesize_voiceover(script: str, deal: dict[str, Any], lang: str, work_dir: Path) -> Path | None:
    wav_path = work_dir / "narration.wav"
    if synthesize_with_gemini_tts(script, lang, wav_path):
        return wav_path

    mp3_path = work_dir / "narration.mp3"
    raw_voice = deal.get("default_voice", "")
    edge_voice = raw_voice.replace("-Female", "").replace("-Male", "").strip()
    expected_prefix = "hi-IN-" if lang == "hi" else "en-"
    if not edge_voice or "Neural" not in edge_voice or not edge_voice.startswith(expected_prefix):
        edge_voice = "hi-IN-SwaraNeural" if lang == "hi" else "en-IN-PrabhatNeural"

    try:
        asyncio.run(_edge_tts_save(script, edge_voice, mp3_path))
        if mp3_path.exists() and mp3_path.stat().st_size > 1024:
            print(f"[tts] Synthesized {lang} narration via Edge TTS ({edge_voice})")
            return mp3_path
    except Exception as exc:
        print(f"[warn] Edge TTS failed, trying gTTS: {exc}")

    try:
        from gtts import gTTS  # type: ignore

        tts = gTTS(text=script, lang="hi" if lang == "hi" else "en", tld="co.in")
        tts.save(str(mp3_path))
        if mp3_path.exists() and mp3_path.stat().st_size > 1024:
            print("[tts] Synthesized narration via gTTS fallback")
            return mp3_path
    except Exception as exc:
        print(f"[warn] gTTS failed: {exc}")

    return None


def probe_duration(ffmpeg_bin: str, media_path: Path) -> float:
    ffprobe = shutil.which("ffprobe")
    if ffprobe:
        try:
            out = subprocess.check_output(
                [
                    ffprobe,
                    "-v",
                    "error",
                    "-show_entries",
                    "format=duration",
                    "-of",
                    "default=noprint_wrappers=1:nokey=1",
                    str(media_path),
                ],
                stderr=subprocess.DEVNULL,
                text=True,
            ).strip()
            val = float(out)
            if val > 1.0:
                return val
        except Exception:
            pass

    # Fallback: estimate from WAV length or return 16s default
    if media_path.suffix.lower() == ".wav" and media_path.exists():
        size = media_path.stat().st_size
        if size > 44:
            return max(6.0, round((size - 44) / (24000 * 2), 2))
    return 16.0


def draw_gradient_backdrop(bg_rgb: tuple[int, int, int], accent_rgb: tuple[int, int, int]) -> Image.Image:
    base = Image.new("RGB", (WIDTH, HEIGHT), bg_rgb)
    draw = ImageDraw.Draw(base)
    dark = (max(6, bg_rgb[0] // 4), max(6, bg_rgb[1] // 4), max(10, bg_rgb[2] // 4))
    for y in range(0, HEIGHT, 4):
        ratio = y / HEIGHT
        r = int(bg_rgb[0] * (1 - ratio) + dark[0] * ratio)
        g = int(bg_rgb[1] * (1 - ratio) + dark[1] * ratio)
        b = int(bg_rgb[2] * (1 - ratio) + dark[2] * ratio)
        draw.rectangle([0, y, WIDTH, y + 4], fill=(r, g, b))

    # Ambient bokeh glow circles for visual depth
    overlay = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    odraw = ImageDraw.Draw(overlay)
    odraw.ellipse([-160, 220, 520, 900], fill=(*accent_rgb, 48))
    odraw.ellipse([640, 1140, 1280, 1780], fill=(*accent_rgb, 40))
    odraw.ellipse([180, 1340, 480, 1640], fill=(255, 255, 255, 22))
    overlay = overlay.filter(ImageFilter.GaussianBlur(radius=65))
    return Image.alpha_composite(base.convert("RGBA"), overlay)


def draw_branding_chrome(img: Image.Image, deal: dict[str, Any], slide_idx: int, total_slides: int) -> None:
    draw = ImageDraw.Draw(img)
    header_rgb = hex_to_rgb(deal["theme"]["headerHex"], (234, 88, 12))
    accent_rgb = hex_to_rgb(deal["theme"]["accentHex"], (251, 191, 36))

    # Top bar
    draw.rectangle([0, 0, WIDTH, 136], fill=(*header_rgb, 245))
    header_font = load_font(34, bold=True)
    draw.text((48, 48), deal["theme"]["headerText"][:28], font=header_font, fill=(255, 255, 255, 255))

    # Top-right bharatbazaro.com pill watermark
    brand_font = load_font(32, bold=True)
    pill_box = [WIDTH - 410, 34, WIDTH - 36, 102]
    draw.rounded_rectangle(pill_box, radius=34, fill=(10, 14, 24, 215), outline=(255, 255, 255, 110), width=2)
    draw.ellipse([WIDTH - 384, 58, WIDTH - 364, 78], fill=(*accent_rgb, 255))
    draw.text((WIDTH - 348, 48), BRAND_DOMAIN, font=brand_font, fill=(255, 255, 255, 255))

    # Bottom persistent CTA ribbon featuring bharatbazaro.com
    cta_box = [96, HEIGHT - 178, WIDTH - 96, HEIGHT - 82]
    draw.rounded_rectangle(cta_box, radius=48, fill=(10, 14, 24, 232), outline=(*accent_rgb, 255), width=4)
    cta_font = load_font(38, bold=True)
    cta_text = f"Shop Verified Deals · {BRAND_DOMAIN}"
    bbox = draw.textbbox((0, 0), cta_text, font=cta_font)
    tw = bbox[2] - bbox[0]
    draw.text(((WIDTH - tw) // 2, HEIGHT - 152), cta_text, font=cta_font, fill=(255, 255, 255, 255))

    # Bottom progress indicator
    progress_w = int(WIDTH * ((slide_idx + 1) / total_slides))
    draw.rectangle([0, HEIGHT - 14, WIDTH, HEIGHT], fill=(255, 255, 255, 45))
    draw.rectangle([0, HEIGHT - 14, progress_w, HEIGHT], fill=(*accent_rgb, 255))


def draw_centered_wrapped(
    draw: ImageDraw.ImageDraw,
    text: str,
    y_start: int,
    font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    fill: tuple[int, int, int, int],
    max_chars: int = 26,
    line_gap: int = 16,
) -> int:
    lines = textwrap.wrap(text, width=max_chars)
    y = y_start
    for line in lines:
        bbox = draw.textbbox((0, 0), line, font=font)
        w = bbox[2] - bbox[0]
        h = bbox[3] - bbox[1]
        draw.text(((WIDTH - w) // 2, y), line, font=font, fill=fill)
        y += h + line_gap
    return y


def render_deal_slides(deal: dict[str, Any], work_dir: Path) -> list[Path]:
    bg_rgb = hex_to_rgb(deal["theme"]["bgHex"], (15, 23, 42))
    accent_rgb = hex_to_rgb(deal["theme"]["accentHex"], (251, 191, 36))
    header_rgb = hex_to_rgb(deal["theme"]["headerHex"], (234, 88, 12))

    slide_paths: list[Path] = []
    total_slides = 4

    for idx in range(total_slides):
        img = draw_gradient_backdrop(bg_rgb, accent_rgb)
        draw = ImageDraw.Draw(img)

        # Central frosted card
        card_box = [72, 240, WIDTH - 72, HEIGHT - 280]
        draw.rounded_rectangle(card_box, radius=44, fill=(18, 24, 38, 195), outline=(255, 255, 255, 55), width=3)

        if idx == 0:
            # Slide 1: Mega Discount Hook
            badge_font = load_font(38, bold=True)
            badge_text = f"⚡ {deal['theme']['hookBadge']}"
            draw.rounded_rectangle([180, 310, WIDTH - 180, 396], radius=43, fill=(*header_rgb, 255))
            draw_centered_wrapped(draw, badge_text, 330, badge_font, (255, 255, 255, 255), max_chars=26)

            big_font = load_font(150, bold=True)
            draw_centered_wrapped(draw, f"{deal['discount']}% OFF", 480, big_font, (*accent_rgb, 255), max_chars=12)

            title_font = load_font(56, bold=True)
            draw_centered_wrapped(draw, deal["title"], 740, title_font, (255, 255, 255, 255), max_chars=22, line_gap=22)

            sub_font = load_font(38, bold=False)
            draw_centered_wrapped(draw, deal["category"], 1180, sub_font, (203, 213, 225, 255), max_chars=30)

        elif idx == 1:
            # Slide 2: Price Drop Reveal
            label_font = load_font(44, bold=True)
            draw_centered_wrapped(draw, "TODAY'S DEAL PRICE", 340, label_font, (*accent_rgb, 255), max_chars=24)

            price_font = load_font(148, bold=True)
            draw_centered_wrapped(draw, f"₹{deal['price']:,}", 470, price_font, (255, 255, 255, 255), max_chars=14)

            mrp_font = load_font(52, bold=False)
            mrp_text = f"MRP: ₹{deal['mrp']:,}"
            draw_centered_wrapped(draw, mrp_text, 690, mrp_font, (148, 163, 184, 255), max_chars=20)
            draw.line([(330, 725), (WIDTH - 330, 725)], fill=(248, 113, 113, 255), width=7)

            save_box = [170, 840, WIDTH - 170, 980]
            draw.rounded_rectangle(save_box, radius=32, fill=(16, 185, 129, 240))
            save_font = load_font(56, bold=True)
            draw_centered_wrapped(draw, f"YOU SAVE ₹{deal['savings']:,}", 876, save_font, (255, 255, 255, 255), max_chars=22)

            title_font = load_font(44, bold=True)
            draw_centered_wrapped(draw, deal["title"], 1090, title_font, (226, 232, 240, 255), max_chars=26, line_gap=18)

        elif idx == 2:
            # Slide 3: Verified Social Proof
            label_font = load_font(44, bold=True)
            draw_centered_wrapped(draw, "VERIFIED BUYER RATING", 340, label_font, (*accent_rgb, 255), max_chars=26)

            star_font = load_font(138, bold=True)
            draw_centered_wrapped(draw, f"★ {deal['rating']} / 5", 490, star_font, (250, 204, 21, 255), max_chars=14)

            rev_font = load_font(54, bold=True)
            draw_centered_wrapped(
                draw,
                f"{deal['reviews']:,}+ Happy Buyers",
                730,
                rev_font,
                (255, 255, 255, 255),
                max_chars=22,
            )

            pill_box = [170, 910, WIDTH - 170, 1030]
            draw.rounded_rectangle(pill_box, radius=30, fill=(255, 255, 255, 28), outline=(*accent_rgb, 220), width=3)
            cat_font = load_font(42, bold=True)
            draw_centered_wrapped(draw, f"Category: {deal['category']}", 944, cat_font, (255, 255, 255, 255), max_chars=28)

            sub_font = load_font(40, bold=False)
            draw_centered_wrapped(
                draw,
                f"Curated Daily on {BRAND_DOMAIN}",
                1140,
                sub_font,
                (203, 213, 225, 255),
                max_chars=30,
            )

        else:
            # Slide 4: bharatbazaro.com Spotlight End Card
            top_font = load_font(46, bold=True)
            draw_centered_wrapped(draw, "LIMITED TIME OFFER", 350, top_font, (*accent_rgb, 255), max_chars=24)

            domain_box = [110, 500, WIDTH - 110, 680]
            draw.rounded_rectangle(domain_box, radius=42, fill=(*header_rgb, 255), outline=(255, 255, 255, 180), width=4)
            domain_font = load_font(78, bold=True)
            draw_centered_wrapped(draw, BRAND_DOMAIN, 544, domain_font, (255, 255, 255, 255), max_chars=20)

            price_font = load_font(60, bold=True)
            draw_centered_wrapped(
                draw,
                f"₹{deal['price']:,}  •  {deal['discount']}% OFF",
                790,
                price_font,
                (250, 204, 21, 255),
                max_chars=22,
            )

            cta_sub_font = load_font(44, bold=True)
            draw_centered_wrapped(
                draw,
                "Check Description or Bio Link Now",
                940,
                cta_sub_font,
                (255, 255, 255, 255),
                max_chars=24,
                line_gap=18,
            )

            asin_font = load_font(34, bold=False)
            draw_centered_wrapped(draw, f"ASIN: {deal['asin']}", 1160, asin_font, (148, 163, 184, 255), max_chars=26)

        draw_branding_chrome(img, deal, idx, total_slides)
        slide_file = work_dir / f"slide_{idx}.png"
        img.convert("RGB").save(slide_file, format="PNG")
        slide_paths.append(slide_file)

    return slide_paths


def pick_bgm_path(preferred: str) -> Path | None:
    if not SONGS_DIR.exists():
        return None
    if preferred:
        candidate = SONGS_DIR / Path(preferred).name
        if candidate.exists():
            return candidate
    tracks = sorted(SONGS_DIR.glob("*.mp3"))
    return random.choice(tracks) if tracks else None


def compose_video_ffmpeg(
    ffmpeg_bin: str,
    slides: list[Path],
    narration: Path | None,
    bgm: Path | None,
    duration_sec: float,
    output_mp4: Path,
    work_dir: Path,
) -> None:
    total_dur = max(10.0, round(duration_sec + 1.2, 2))
    xfade_dur = 0.45
    n = len(slides)
    slide_dur = round((total_dur + xfade_dur * (n - 1)) / n, 3)

    # Render each slide with smooth Ken Burns zoom motion into an intermediate clip
    clip_paths: list[Path] = []
    frames_per_clip = max(30, int(slide_dur * 30))
    for i, slide in enumerate(slides):
        clip = work_dir / f"clip_{i}.mp4"
        zoom_expr = (
            f"zoompan=z='min(zoom+0.0007,1.08)':d={frames_per_clip}:"
            f"x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s={WIDTH}x{HEIGHT}:fps=30"
        )
        subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                "-i",
                str(slide),
                "-vf",
                f"{zoom_expr},format=yuv420p",
                "-t",
                str(slide_dur),
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-pix_fmt",
                "yuv420p",
                str(clip),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )
        clip_paths.append(clip)

    # Cross-fade all clips into a single smooth visual track
    visual_mp4 = work_dir / "visual.mp4"
    cmd: list[str] = [ffmpeg_bin, "-y"]
    for c in clip_paths:
        cmd.extend(["-i", str(c)])

    filter_parts: list[str] = []
    prev_label = "[0:v]"
    offset = max(0.5, slide_dur - xfade_dur)
    for i in range(1, n):
        out_label = f"[v{i}]" if i < n - 1 else "[vout]"
        filter_parts.append(
            f"{prev_label}[{i}:v]xfade=transition=fade:duration={xfade_dur}:offset={offset:.3f}{out_label}"
        )
        prev_label = out_label
        offset += max(0.5, slide_dur - xfade_dur)

    cmd.extend(
        [
            "-filter_complex",
            ";".join(filter_parts),
            "-map",
            "[vout]",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            str(visual_mp4),
        ]
    )
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)

    # Mux visual + narration + auto-ducked BGM
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    fade_out_start = max(0.5, total_dur - 1.2)

    if narration and narration.exists() and bgm and bgm.exists():
        audio_filter = (
            f"[1:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=1.15[voice];"
            f"[2:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=0.14,"
            f"afade=t=in:st=0:d=0.6,afade=t=out:st={fade_out_start:.2f}:d=1.2[bgm];"
            f"[voice][bgm]amix=inputs=2:duration=first:dropout_transition=2[aout]"
        )
        mux_cmd = [
            ffmpeg_bin,
            "-y",
            "-i",
            str(visual_mp4),
            "-i",
            str(narration),
            "-stream_loop",
            "-1",
            "-i",
            str(bgm),
            "-filter_complex",
            audio_filter,
            "-map",
            "0:v:0",
            "-map",
            "[aout]",
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            "-shortest",
            str(output_mp4),
        ]
    elif narration and narration.exists():
        mux_cmd = [
            ffmpeg_bin,
            "-y",
            "-i",
            str(visual_mp4),
            "-i",
            str(narration),
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            "-shortest",
            str(output_mp4),
        ]
    elif bgm and bgm.exists():
        mux_cmd = [
            ffmpeg_bin,
            "-y",
            "-i",
            str(visual_mp4),
            "-stream_loop",
            "-1",
            "-i",
            str(bgm),
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-af",
            f"volume=0.25,afade=t=in:st=0:d=0.6,afade=t=out:st={fade_out_start:.2f}:d=1.2",
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            "-shortest",
            str(output_mp4),
        ]
    else:
        mux_cmd = [
            ffmpeg_bin,
            "-y",
            "-i",
            str(visual_mp4),
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=44100:cl=stereo",
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            "-shortest",
            "-movflags",
            "+faststart",
            str(output_mp4),
        ]

    subprocess.run(mux_cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)


def render_deal(deal: dict[str, Any], lang: str, ffmpeg_bin: str) -> tuple[Path, Path]:
    script = build_script(deal, lang)
    caption = build_caption(deal, lang)

    base_name = f"bharatbazaro_{deal['asin']}_{lang}"
    output_mp4 = OUTPUT_DIR / f"{base_name}.mp4"
    output_txt = OUTPUT_DIR / f"{base_name}.txt"

    with tempfile.TemporaryDirectory(prefix="bharatbazaro_") as tmp:
        work_dir = Path(tmp)
        narration = synthesize_voiceover(script, deal, lang, work_dir)
        duration_sec = probe_duration(ffmpeg_bin, narration) if narration else 16.0
        slides = render_deal_slides(deal, work_dir)
        bgm = pick_bgm_path(deal.get("bgm", ""))
        compose_video_ffmpeg(ffmpeg_bin, slides, narration, bgm, duration_sec, output_mp4, work_dir)

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    output_txt.write_text(caption, encoding="utf-8")
    return output_mp4, output_txt


def save_rendered_state(rendered: dict[str, Any]) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp_file = RENDERED_ASINS_FILE.with_suffix(".json.tmp")
    tmp_file.write_text(json.dumps(rendered, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    tmp_file.replace(RENDERED_ASINS_FILE)


def parse_languages(lang_arg: str, langs_arg: str, from_queue: bool, default_lang: str) -> list[str]:
    if lang_arg in {"hi", "en"}:
        return [lang_arg]
    if langs_arg.strip():
        parsed: list[str] = []
        for token in langs_arg.split(","):
            code = token.strip().lower()
            if code in {"hi", "en"} and code not in parsed:
                parsed.append(code)
        if parsed:
            return parsed
    if from_queue:
        return ["hi", "en"]
    fallback = default_lang if default_lang in {"hi", "en"} else "hi"
    return [fallback]


def main() -> int:
    parser = argparse.ArgumentParser(description="Render 9:16 BharatBazaro Deal Shorts")
    parser.add_argument("--from-queue", action="store_true", help="Render top eligible deals from queue/curated list")
    parser.add_argument("--asin", type=str, default="", help="Render a specific ASIN")
    parser.add_argument("--lang", type=str, default="", choices=["", "en", "hi"], help="Render a single narration language")
    parser.add_argument(
        "--langs",
        type=str,
        default="",
        help="Comma-separated narration languages per deal (e.g. hi,en for 3 Hindi + 3 English = 6 videos)",
    )
    parser.add_argument("--max-deals", type=int, default=3, help="Maximum number of deals to render")
    parser.add_argument("--force", action="store_true", help="Re-render deals even if rendered within last 7 days")
    args = parser.parse_args()

    deals = load_all_deals()
    if not deals:
        print("[info] No deals found in data/deal_queue.json or data/curated_deals.json.")
        return 0

    rendered_state: dict[str, Any] = load_json(RENDERED_ASINS_FILE, {})
    now_epoch = int(time.time())
    ffmpeg_bin = find_ffmpeg()

    targets: list[dict[str, Any]] = []
    if args.asin:
        asin_upper = args.asin.strip().upper()
        match = next((d for d in deals if d["asin"] == asin_upper), None)
        if not match:
            print(f"[error] ASIN {asin_upper} not found in deal catalog.", file=sys.stderr)
            return 1
        targets = [match]
    else:
        for deal in deals:
            entry = rendered_state.get(deal["asin"])
            if not args.force and isinstance(entry, dict):
                last_epoch = int(entry.get("rendered_at_epoch") or 0)
                if now_epoch - last_epoch < DEDUP_WINDOW_SECONDS:
                    continue
            targets.append(deal)
            if len(targets) >= max(1, args.max_deals):
                break

    if not targets:
        print("[info] All deals in queue were already rendered within the last 7 days. Pass --force to re-render.")
        return 0

    rendered_count = 0
    lang_counts = {"hi": 0, "en": 0}
    for deal in targets:
        target_langs = parse_languages(args.lang, args.langs, args.from_queue, deal.get("default_lang") or "hi")
        video_files: list[str] = []
        for lang in target_langs:
            print(f"[render] Starting {deal['asin']} ({lang}): {deal['title']}")
            mp4_path, txt_path = render_deal(deal, lang, ffmpeg_bin)
            video_files.append(mp4_path.name)
            rendered_count += 1
            lang_counts[lang] = lang_counts.get(lang, 0) + 1
            print(f"[done] Rendered {mp4_path} and {txt_path}")

        now_dt = datetime.now(timezone.utc)
        rendered_state[deal["asin"]] = {
            "rendered_at_epoch": int(now_dt.timestamp()),
            "rendered_at_iso": now_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "title": deal["title"],
            "languages": target_langs,
            "video_file": video_files[-1],
            "video_files": video_files,
        }
        save_rendered_state(rendered_state)

    print(
        f"[summary] Successfully rendered {rendered_count} BharatBazaro short(s): "
        f"{lang_counts['hi']} Hindi, {lang_counts['en']} English."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
