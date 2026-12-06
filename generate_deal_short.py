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
import hashlib
import io
import json
import math
import os
import random
import re
import shutil
import subprocess
import sys
import tempfile
import textwrap
import time
import urllib.parse
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

ROOT_DIR = Path(__file__).resolve().parent
DATA_DIR = ROOT_DIR / "data"
OUTPUT_DIR = ROOT_DIR / "output"
SONGS_DIR = ROOT_DIR / "resource" / "songs"
FONTS_DIR = ROOT_DIR / "resource" / "fonts"
IMAGES_DIR = ROOT_DIR / "src" / "assets" / "images"

CURATED_DEALS_FILE = DATA_DIR / "curated_deals.json"
DEAL_QUEUE_FILE = DATA_DIR / "deal_queue.json"
RENDERED_ASINS_FILE = DATA_DIR / "rendered_asins.json"

PRESENTER_PROFILES: list[dict[str, Any]] = [
    {
        "id": "ananya",
        "name": "Ananya",
        "role": "Skincare & Beauty Host",
        "pattern": "ugc_creator_ananya_*.jpg",
        "keywords": ("beauty", "skincare", "serum", "face", "skin", "cosmetic", "sunscreen", "moisturizer", "grooming"),
    },
    {
        "id": "meera",
        "name": "Meera",
        "role": "Beauty & Wellness Host",
        "pattern": "ugc_creator_meera_*.jpg",
        "keywords": ("wellness", "health", "personal", "care", "ayurveda", "glow", "hair", "vitamins"),
    },
    {
        "id": "priya",
        "name": "Priya",
        "role": "Lifestyle & Deals Host",
        "pattern": "ugc_creator_priya_*.jpg",
        "keywords": ("fashion", "home", "kitchen", "lifestyle", "appliance", "bag", "watch", "wear", "decor"),
    },
    {
        "id": "kavya",
        "name": "Kavya",
        "role": "Tech & Smart Finds Host",
        "pattern": "ugc_creator_kavya_*.jpg",
        "keywords": ("electronics", "audio", "tech", "gadget", "earbud", "headphone", "power", "smart", "charger", "trimmer"),
    },
]

BRAND_DOMAIN = "bharatbazaro.com"
DEDUP_WINDOW_SECONDS = 7 * 24 * 3600
GEMINI_TTS_MODEL = "gemini-3.8-flash-tts"
GEMINI_IMAGE_MODELS = ("gemini-2.5-flash-image", "gemini-3.1-flash-lite-image")
GEMINI_IMAGEN_MODELS = ("imagen-4.0-fast-generate-001", "imagen-3.0-generate-002")
GEMINI_VIDEO_MODEL = "gemini-omni-1.2-flash"
GEMINI_VEO_MODELS = ("veo-3.1-fast-generate-preview", "veo-3.1-generate-preview")
OPEN_SOURCE_VIDEO_MODEL = (os.environ.get("OPEN_SOURCE_VIDEO_MODEL") or "Wan-AI/Wan2.1-I2V-14B-480P").strip()
PRODUCT_CACHE_DIR = Path(tempfile.gettempdir()) / "bharatbazaro_product_cache"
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
    # Prioritize DejaVuSans so Indian Rupee (₹) and star (★) glyphs always render crisply.
    candidates = [
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
        Path("/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"),
        FONTS_DIR / ("BeVietnamPro-Bold.ttf" if bold else "BeVietnamPro-Medium.ttf"),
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
        "image_url": str(raw.get("image_url") or "").strip(),
        "default_lang": str(raw.get("default_lang") or "en").strip().lower(),
        "default_voice": str(raw.get("default_voice") or "en-IN-NeerjaNeural").strip(),
        "bgm": str(raw.get("bgm") or "").strip(),
        "theme": {
            "bgHex": str(theme_raw.get("bgHex") or "#0f172a"),
            "headerHex": str(theme_raw.get("headerHex") or "#ea580c"),
            "accentHex": str(theme_raw.get("accentHex") or "#fbbf24"),
            "headerText": str(theme_raw.get("headerText") or "BHARATBAZARO DEAL ALERT"),
            "hookBadge": str(theme_raw.get("hookBadge") or f"{discount}% OFF LIMITED DEAL"),
        },
    }


def _resolve_asset_by_glob(pattern: str) -> Path | None:
    if not IMAGES_DIR.exists():
        return None
    matches = sorted(IMAGES_DIR.glob(pattern))
    return matches[0] if matches else None


def pick_presenter(deal: dict[str, Any]) -> dict[str, Any]:
    haystack = f"{deal.get('category', '')} {deal.get('title', '')}".lower()
    matched: list[dict[str, Any]] = []
    for profile in PRESENTER_PROFILES:
        if any(kw in haystack for kw in profile["keywords"]):
            matched.append(profile)

    pool = matched if matched else PRESENTER_PROFILES
    digest = int(hashlib.sha256(str(deal.get("asin", "DEAL")).encode("utf-8")).hexdigest()[:8], 16)
    chosen = dict(pool[digest % len(pool)])
    chosen["image_path"] = _resolve_asset_by_glob(chosen["pattern"])
    return chosen


def _download_image(url: str, timeout: int = 8) -> Image.Image | None:
    if not url or not url.startswith(("http://", "https://")):
        return None
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
        ),
        "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
    }
    try:
        resp = requests.get(url, headers=headers, timeout=timeout)
        if resp.status_code != 200 or len(resp.content) < 2048:
            return None
        img = Image.open(io.BytesIO(resp.content)).convert("RGBA")
        if min(img.size) < 160:
            return None
        return img
    except Exception:
        return None


def fetch_product_image_from_bing(deal: dict[str, Any]) -> Image.Image | None:
    """Fetch a real e-commerce product photograph via public Bing Image Search (no API key needed)."""
    title = str(deal.get("title") or "").strip()
    if not title:
        return None
    query = urllib.parse.quote(f"{title} amazon india product")
    url = f"https://www.bing.com/images/search?q={query}&form=HDRSC2"
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
        ),
        "Accept-Language": "en-IN,en;q=0.9",
    }
    preferred_hosts = (
        "m.media-amazon.com",
        "images-na.ssl-images-amazon.com",
        "images-eu.ssl-images-amazon.com",
        "rukminim",
        "flipkart",
        "nykaa",
        "croma",
        "jiomart",
        "tatacliq",
        "reliancedigital",
        "1mg",
        "purplle",
        "portronics",
        "philips",
        "beminimalist",
        "dotandkey",
        "plumgoodness",
        "lakme",
        "myntra",
    )
    skip_tokens = (
        "logo",
        "banner",
        "icon",
        "sprite",
        "placeholder",
        "youtube",
        "ytimg",
        "aplus-media",
        "brand-story",
        ".svg",
    )
    try:
        resp = requests.get(url, headers=headers, timeout=8)
        if resp.status_code != 200 or not resp.text:
            return None
        # Pair each murl with its caption so datacenter trending feeds (off-topic images) are strictly rejected
        pairs = re.findall(r'murl&quot;:&quot;(https?://[^&]+?)&quot;.*?t&quot;:&quot;([^&]*?)&quot;', resp.text)
        if not pairs:
            pairs = [(u, "") for u in re.findall(r'"murl":"(https?://[^"]+?)"', resp.text)]
        stop_words = {"with", "from", "fast", "multi", "inch", "pack", "dual", "plus", "ultra", "litre", "black", "white"}
        keywords = [
            w.lower()
            for w in re.findall(r"[A-Za-z]{4,}", title)
            if w.lower() not in stop_words
        ]
        min_hits = 2 if len(keywords) >= 2 else 1
        candidates: list[tuple[int, int, str]] = []
        seen: set[str] = set()
        for raw_u, raw_cap in pairs:
            clean = raw_u.replace("\\/", "/").strip()
            low = clean.lower()
            if clean in seen or any(tok in low for tok in skip_tokens):
                continue
            seen.add(clean)
            hay = f"{raw_cap} {clean}".lower()
            hits = sum(1 for kw in keywords if kw in hay)
            if hits < min_hits:
                continue
            if "m.media-amazon.com/images/i/" in low:
                priority = 0
            elif any(h in low for h in preferred_hosts):
                priority = 1
            else:
                priority = 2
            candidates.append((priority, -hits, clean))
        candidates.sort(key=lambda item: (item[0], item[1]))
        for _, _, img_url in candidates[:10]:
            img = _download_image(img_url, timeout=7)
            if img is not None and min(img.size) >= 200:
                aspect = img.width / max(1.0, float(img.height))
                if 0.55 <= aspect <= 1.85:
                    print(f"[visual] Fetched keyword-verified real studio product photo via Bing for {deal['asin']}")
                    return img
    except Exception as exc:
        print(f"[info] Bing product photo search skipped for {deal['asin']}: {exc}")
    return None


def generate_product_image_with_gemini(deal: dict[str, Any]) -> Image.Image | None:
    api_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    if not api_key:
        return None

    prompt = (
        f"Clean high-resolution studio e-commerce product photograph of {deal['title']} "
        f"({deal['category']}), centered on a pure crisp white background, realistic industrial design "
        f"and packaging details, soft commercial studio lighting with gentle natural contact shadow, "
        f"razor sharp focus, no text overlays, no price badges, no watermarks, no hands."
    )
    for model_name in GEMINI_IMAGE_MODELS:
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{model_name}:generateContent?key={api_key}"
        )
        payload: dict[str, Any] = {
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {
                "responseModalities": ["IMAGE", "TEXT"],
                "imageConfig": {
                    "aspectRatio": "1:1",
                },
            },
        }
        try:
            resp = requests.post(
                url,
                json=payload,
                headers={"User-Agent": "aistudio-build", "Content-Type": "application/json"},
                timeout=60,
            )
            if resp.status_code != 200:
                print(f"[warn] {model_name} product image HTTP {resp.status_code}: {resp.text[:180]}")
                continue
            body = resp.json()
            parts = body.get("candidates", [{}])[0].get("content", {}).get("parts", [])
            for part in parts:
                inline = part.get("inlineData") or {}
                b64 = inline.get("data")
                if b64:
                    img = Image.open(io.BytesIO(base64.b64decode(b64))).convert("RGBA")
                    if min(img.size) >= 160:
                        print(f"[visual] Generated studio product photo via {model_name} for {deal['asin']}")
                        return img
        except Exception as exc:
            print(f"[warn] {model_name} studio product image generation failed: {exc}")

    # Fallback: Public Google AI Studio Imagen 4 / Imagen 3 :predict endpoint
    for imagen_model in GEMINI_IMAGEN_MODELS:
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{imagen_model}:predict?key={api_key}"
        )
        payload = {
            "instances": [{"prompt": prompt}],
            "parameters": {"sampleCount": 1, "aspectRatio": "1:1"},
        }
        try:
            resp = requests.post(
                url,
                json=payload,
                headers={"User-Agent": "aistudio-build", "Content-Type": "application/json"},
                timeout=60,
            )
            if resp.status_code != 200:
                print(f"[warn] {imagen_model} product image HTTP {resp.status_code}: {resp.text[:160]}")
                continue
            preds = resp.json().get("predictions") or []
            for pred in preds:
                b64 = pred.get("bytesBase64Encoded") if isinstance(pred, dict) else None
                if b64:
                    img = Image.open(io.BytesIO(base64.b64decode(b64))).convert("RGBA")
                    if min(img.size) >= 160:
                        print(f"[visual] Generated studio product photo via {imagen_model} for {deal['asin']}")
                        return img
        except Exception as exc:
            print(f"[warn] {imagen_model} studio product image generation failed: {exc}")
    return None


def generate_product_image_with_pollinations(deal: dict[str, Any]) -> Image.Image | None:
    """Free open-source FLUX product photo fallback (zero API key required)."""
    prompt = (
        f"studio ecommerce product photo of {deal['title']}, {deal['category']}, "
        f"centered on pure crisp white background, sharp commercial product photography, no text, no watermark"
    )
    seed = int(hashlib.sha256(str(deal.get("asin", "DEAL")).encode("utf-8")).hexdigest()[:6], 16)
    url = (
        f"https://image.pollinations.ai/prompt/{urllib.parse.quote(prompt)}"
        f"?width=768&height=768&nologo=true&seed={seed}"
    )
    img = _download_image(url, timeout=25)
    if img is not None:
        print(f"[visual] Generated free open-source FLUX product photo via Pollinations for {deal['asin']}")
        return img
    return None


def _save_cached_product_image(asin: str, img: Image.Image) -> None:
    if not asin or asin == "UNKNOWN":
        return
    try:
        PRODUCT_CACHE_DIR.mkdir(parents=True, exist_ok=True)
        img.save(PRODUCT_CACHE_DIR / f"{asin}_product.png", format="PNG")
    except Exception:
        pass


def fetch_product_image(deal: dict[str, Any], diag: dict[str, str] | None = None) -> Image.Image | None:
    asin = str(deal.get("asin") or "").strip().upper()

    def _mark(src: str) -> None:
        if diag is not None:
            diag["product_source"] = src

    # 0. Per-run cache so Hindi & English renders of the same deal share the identical product photo
    if asin and asin != "UNKNOWN":
        cached = PRODUCT_CACHE_DIR / f"{asin}_product.png"
        if cached.exists():
            try:
                _mark("Cached Real Product Photo")
                return Image.open(cached).convert("RGBA")
            except Exception:
                pass

    # 1. Explicit deal image_url if supplied
    direct_url = str(deal.get("image_url") or "").strip()
    if direct_url:
        img = _download_image(direct_url, timeout=8)
        if img is not None:
            print(f"[visual] Loaded product photo from deal image_url for {asin}")
            _save_cached_product_image(asin, img)
            _mark("Deal Image URL")
            return img

    # 2. Live Amazon India product photo lookup (fast timeout, graceful fallback if CI IP is blocked)
    if asin and asin != "UNKNOWN":
        try:
            page_headers = {
                "User-Agent": (
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                    "(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
                ),
                "Accept-Language": "en-IN,en;q=0.9",
            }
            resp = requests.get(f"https://www.amazon.in/dp/{asin}", headers=page_headers, timeout=4)
            if resp.status_code == 200 and resp.text:
                html = resp.text
                patterns = [
                    r'"hiRes"\s*:\s*"(https://m\.media-amazon\.com/images/I/[^"]+)"',
                    r'"large"\s*:\s*"(https://m\.media-amazon\.com/images/I/[^"]+)"',
                    r'data-old-hires="(https://m\.media-amazon\.com/images/I/[^"]+)"',
                    r'property="og:image"\s+content="(https://[^"]+)"',
                ]
                for pat in patterns:
                    found = re.search(pat, html)
                    if found:
                        candidate_url = found.group(1).replace("\\u002F", "/")
                        if "captcha" in candidate_url.lower() or "sprite" in candidate_url.lower():
                            continue
                        img = _download_image(candidate_url, timeout=8)
                        if img is not None:
                            print(f"[visual] Fetched live Amazon product photo for {asin}")
                            _save_cached_product_image(asin, img)
                            _mark("Amazon India Live")
                            return img
        except Exception as exc:
            print(f"[info] Amazon product photo lookup skipped for {asin}: {exc}")

    # 3. Gemini / Imagen studio product photography (tries gemini-2.5-flash-image, gemini-3.1-flash-lite-image, imagen-4)
    gemini_img = generate_product_image_with_gemini(deal)
    if gemini_img is not None:
        _save_cached_product_image(asin, gemini_img)
        _mark("Gemini / Imagen Studio Photo")
        return gemini_img

    # 4. Keyword-verified real e-commerce product photo via Bing Image Search
    bing_img = fetch_product_image_from_bing(deal)
    if bing_img is not None:
        _save_cached_product_image(asin, bing_img)
        _mark("Bing Verified Product Photo")
        return bing_img

    # 5. Free open-source FLUX studio product photo via Pollinations.ai (zero API key)
    poll_img = generate_product_image_with_pollinations(deal)
    if poll_img is not None:
        _save_cached_product_image(asin, poll_img)
        _mark("Pollinations Open-Source FLUX")
        return poll_img

    # 6. Bundled beauty/skincare studio cutaway fallback for beauty deals
    haystack = f"{deal.get('category', '')} {deal.get('title', '')}".lower()
    if any(k in haystack for k in ("beauty", "skincare", "serum", "face", "sunscreen", "moisturizer", "cosmetic", "glow")):
        pattern = "ugc_product_serum_closeup_*.jpg" if "serum" in haystack else "ugc_product_skincare_flatlay_*.jpg"
        fallback_path = _resolve_asset_by_glob(pattern) or _resolve_asset_by_glob("ugc_product_*.jpg")
        if fallback_path and fallback_path.exists():
            try:
                print(f"[visual] Using bundled beauty product cutaway ({fallback_path.name})")
                _mark("Bundled Beauty Cutaway")
                return Image.open(fallback_path).convert("RGBA")
            except Exception:
                pass

    _mark("Styled Product Card")
    return None


def build_script(deal: dict[str, Any], lang: str, presenter: dict[str, Any] | None = None) -> str:
    title = deal["title"]
    price = f"{deal['price']:,}"
    mrp = f"{deal['mrp']:,}"
    savings = f"{deal['savings']:,}"
    discount = deal["discount"]
    rating = deal["rating"]
    host_name = (presenter or {}).get("name") or "Ananya"

    # Concise ~14-second natural spoken UGC pitch designed to sync cleanly with 15s talking video clips.
    if lang == "hi":
        return (
            f"नमस्ते दोस्तों, मैं हूँ {host_name}! यह {title} देखिए — आज पूरे {discount} प्रतिशत छूट पर सिर्फ {price} रुपये में मिल रहा है, "
            f"मतलब सीधे {savings} रुपये की बचत! {rating} स्टार रेटिंग है — अभी bharatbazaro.com पर जाकर यह डील ग्रैब करें!"
        )
    return (
        f"Hi friends, I'm {host_name}! Look at this {title} — flat {discount} percent off today for just {price} rupees instead of {mrp}, "
        f"saving {savings} rupees! Rated {rating} stars — grab it right now on bharatbazaro.com!"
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

    # Use expressive female voices for both Hindi and English so the narration always
    # matches our on-screen Indian AI saleswoman presenter.
    voice_name = "Kore" if lang == "hi" else "Zephyr"
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{GEMINI_TTS_MODEL}:generateContent?key={api_key}"
    )
    style_prompt = (
        "Warm, friendly, expressive Indian woman product presenter showcasing an amazing BharatBazaro deal to a friend with natural Hindi pronunciation and energetic pacing"
        if lang == "hi"
        else "Warm, friendly, expressive Indian woman product presenter showcasing an amazing BharatBazaro deal with natural Indian-English warmth and crisp conversational pacing"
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
    male_voices = ("Prabhat", "Madhur", "Guy", "Andrew", "Christopher")
    if (
        not edge_voice
        or "Neural" not in edge_voice
        or not edge_voice.startswith(expected_prefix)
        or any(mv in edge_voice for mv in male_voices)
    ):
        edge_voice = "hi-IN-SwaraNeural" if lang == "hi" else "en-IN-NeerjaNeural"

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


def fit_cover(img: Image.Image, target_w: int, target_h: int, anchor_y: float = 0.22) -> Image.Image:
    resampling = getattr(Image, "Resampling", Image).LANCZOS
    fitted = ImageOps.fit(img.convert("RGBA"), (target_w, target_h), method=resampling, centering=(0.5, anchor_y))
    return fitted


def make_rounded_image(img: Image.Image, radius: int) -> Image.Image:
    rgba = img.convert("RGBA")
    mask = Image.new("L", rgba.size, 0)
    mdraw = ImageDraw.Draw(mask)
    mdraw.rounded_rectangle([0, 0, rgba.width, rgba.height], radius=radius, fill=255)
    out = Image.new("RGBA", rgba.size, (0, 0, 0, 0))
    out.paste(rgba, (0, 0), mask)
    return out


def make_circular_avatar(
    img: Image.Image,
    size: int,
    border_rgb: tuple[int, int, int],
    border_w: int = 8,
) -> Image.Image:
    inner = max(32, size - border_w * 2)
    portrait = fit_cover(img, inner, inner, anchor_y=0.18)
    mask = Image.new("L", (inner, inner), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, inner, inner], fill=255)

    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    cdraw = ImageDraw.Draw(canvas)
    cdraw.ellipse([0, 0, size - 1, size - 1], fill=(*border_rgb, 255))
    cdraw.ellipse([border_w - 2, border_w - 2, size - border_w + 1, size - border_w + 1], fill=(15, 23, 42, 255))
    canvas.paste(portrait, (border_w, border_w), mask)
    return canvas


def fit_contain_studio_card(
    product_img: Image.Image,
    box_w: int,
    box_h: int,
    pad: int = 24,
    radius: int = 34,
) -> Image.Image:
    card = Image.new("RGBA", (box_w, box_h), (255, 255, 255, 250))
    resampling = getattr(Image, "Resampling", Image).LANCZOS
    max_w = max(40, box_w - pad * 2)
    max_h = max(40, box_h - pad * 2)
    copy_img = product_img.convert("RGBA").copy()
    copy_img.thumbnail((max_w, max_h), resampling)
    px = (box_w - copy_img.width) // 2
    py = (box_h - copy_img.height) // 2
    card.paste(copy_img, (px, py), copy_img)
    return make_rounded_image(card, radius=radius)


def apply_vertical_scrim(
    canvas: Image.Image,
    y_start: int,
    y_end: int,
    top_alpha: int,
    bottom_alpha: int,
    rgb: tuple[int, int, int] = (7, 10, 18),
) -> Image.Image:
    scrim = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(scrim)
    span = max(1, y_end - y_start)
    for y in range(y_start, min(canvas.height, y_end), 4):
        ratio = (y - y_start) / span
        alpha = int(top_alpha + (bottom_alpha - top_alpha) * ratio)
        sdraw.rectangle([0, y, canvas.width, min(y_end, y + 4)], fill=(*rgb, max(0, min(255, alpha))))
    return Image.alpha_composite(canvas, scrim)


def draw_presenter_badge(
    draw: ImageDraw.ImageDraw,
    presenter: dict[str, Any],
    accent_rgb: tuple[int, int, int],
    x: int = 48,
    y: int = 162,
) -> None:
    label = f"{presenter['name']}  ·  {presenter['role']}"
    font = load_font(28, bold=True)
    bbox = draw.textbbox((0, 0), label, font=font)
    tw = bbox[2] - bbox[0]
    pad_x = 26
    box_w = min(WIDTH - x - 48, tw + pad_x * 2 + 24)
    draw.rounded_rectangle(
        [x, y, x + box_w, y + 60],
        radius=30,
        fill=(10, 14, 24, 212),
        outline=(255, 255, 255, 110),
        width=2,
    )
    draw.ellipse([x + 20, y + 21, x + 38, y + 39], fill=(*accent_rgb, 255))
    draw.text((x + 50, y + 14), label, font=font, fill=(255, 255, 255, 255))


def draw_product_showcase_box(
    canvas: Image.Image,
    product_img: Image.Image | None,
    deal: dict[str, Any],
    box: tuple[int, int, int, int],
    accent_rgb: tuple[int, int, int],
    header_rgb: tuple[int, int, int],
    show_discount_tag: bool = True,
) -> None:
    x1, y1, x2, y2 = box
    w, h = x2 - x1, y2 - y1
    draw = ImageDraw.Draw(canvas)

    # Soft shadow + border frame
    draw.rounded_rectangle([x1 - 6, y1 - 6, x2 + 6, y2 + 6], radius=40, fill=(0, 0, 0, 130))
    if product_img is not None:
        studio = fit_contain_studio_card(product_img, w, h, pad=max(16, min(w, h) // 14), radius=34)
        canvas.alpha_composite(studio, (x1, y1))
        draw.rounded_rectangle([x1, y1, x2, y2], radius=34, outline=(*accent_rgb, 235), width=4)
    else:
        # Styled high-contrast product card when live photo isn't reachable
        draw.rounded_rectangle(
            [x1, y1, x2, y2],
            radius=34,
            fill=(15, 23, 42, 238),
            outline=(*accent_rgb, 240),
            width=4,
        )
        tag_font = load_font(max(24, min(34, w // 14)), bold=True)
        cat_text = deal["category"].upper()[:24]
        tb = draw.textbbox((0, 0), cat_text, font=tag_font)
        draw.text((x1 + (w - (tb[2] - tb[0])) // 2, y1 + h // 6), cat_text, font=tag_font, fill=(*accent_rgb, 255))

        t_font = load_font(max(26, min(44, w // 12)), bold=True)
        wrapped = textwrap.wrap(deal["title"], width=max(14, w // 26))[:4]
        ty = y1 + h // 3
        for line in wrapped:
            lb = draw.textbbox((0, 0), line, font=t_font)
            draw.text((x1 + (w - (lb[2] - lb[0])) // 2, ty), line, font=t_font, fill=(255, 255, 255, 255))
            ty += (lb[3] - lb[1]) + 12

        p_font = load_font(max(30, min(52, w // 10)), bold=True)
        p_text = f"₹{deal['price']:,}"
        pb = draw.textbbox((0, 0), p_text, font=p_font)
        draw.text((x1 + (w - (pb[2] - pb[0])) // 2, y2 - h // 5), p_text, font=p_font, fill=(52, 211, 153, 255))

    if show_discount_tag:
        badge_text = f"-{deal['discount']}%"
        bfont = load_font(30, bold=True)
        bb = draw.textbbox((0, 0), badge_text, font=bfont)
        bw = (bb[2] - bb[0]) + 34
        bh = 52
        bx1, by1 = x2 - bw - 14, y1 + 14
        draw.rounded_rectangle([bx1, by1, bx1 + bw, by1 + bh], radius=26, fill=(*header_rgb, 248))
        draw.text((bx1 + 17, by1 + 9), badge_text, font=bfont, fill=(255, 255, 255, 255))


_UNSET: Any = object()


def render_deal_slides(
    deal: dict[str, Any],
    work_dir: Path,
    presenter: dict[str, Any] | None = None,
    product_img: Any = _UNSET,
) -> list[Path]:
    bg_rgb = hex_to_rgb(deal["theme"]["bgHex"], (15, 23, 42))
    accent_rgb = hex_to_rgb(deal["theme"]["accentHex"], (251, 191, 36))
    header_rgb = hex_to_rgb(deal["theme"]["headerHex"], (234, 88, 12))

    presenter_info = presenter or pick_presenter(deal)
    avatar_img: Image.Image | None = None
    avatar_path = presenter_info.get("image_path")
    if isinstance(avatar_path, Path) and avatar_path.exists():
        try:
            avatar_img = Image.open(avatar_path).convert("RGBA")
            print(f"[visual] Casting Indian AI saleswoman: {presenter_info['name']} ({avatar_path.name})")
        except Exception as exc:
            print(f"[warn] Could not load presenter portrait {avatar_path}: {exc}")

    if product_img is _UNSET:
        product_img = fetch_product_image(deal)

    slide_paths: list[Path] = []
    total_slides = 4

    for idx in range(total_slides):
        if idx == 0:
            # Slide 1: Full-bleed Indian AI saleswoman + Floating Product Spotlight Card
            if avatar_img is not None:
                img = fit_cover(avatar_img, WIDTH, HEIGHT, anchor_y=0.20)
                img = apply_vertical_scrim(img, 120, 420, top_alpha=155, bottom_alpha=0)
                img = apply_vertical_scrim(img, 860, HEIGHT, top_alpha=0, bottom_alpha=242)
            else:
                img = draw_gradient_backdrop(bg_rgb, accent_rgb)

            draw = ImageDraw.Draw(img)
            draw_presenter_badge(draw, presenter_info, accent_rgb, x=48, y=164)

            # Floating real product showcase inset at upper-right so viewer sees creator + product immediately
            draw_product_showcase_box(
                img,
                product_img,
                deal,
                (632, 244, WIDTH - 44, 668),
                accent_rgb,
                header_rgb,
                show_discount_tag=True,
            )

            # Lower hook panel (kept cleanly above y=1630 for the live waveform bar)
            badge_font = load_font(34, bold=True)
            badge_text = f"⚡ {deal['theme']['hookBadge'][:28]}"
            draw.rounded_rectangle([168, 1020, WIDTH - 168, 1098], radius=39, fill=(*header_rgb, 245))
            draw_centered_wrapped(draw, badge_text, 1038, badge_font, (255, 255, 255, 255), max_chars=28)

            big_font = load_font(134, bold=True)
            draw_centered_wrapped(draw, f"{deal['discount']}% OFF", 1126, big_font, (*accent_rgb, 255), max_chars=12)

            title_font = load_font(50, bold=True)
            title_end_y = draw_centered_wrapped(
                draw,
                deal["title"][:68],
                1308,
                title_font,
                (255, 255, 255, 255),
                max_chars=25,
                line_gap=16,
            )
            sub_font = load_font(34, bold=False)
            draw_centered_wrapped(
                draw,
                f"{deal['category']}  ·  ₹{deal['price']:,}",
                min(1552, title_end_y + 18),
                sub_font,
                (226, 232, 240, 255),
                max_chars=34,
            )

        elif idx == 1:
            # Slide 2: Large Product Close-Up Spotlight + Saleswoman PiP + Price Drop Reveal
            img = draw_gradient_backdrop(bg_rgb, accent_rgb)
            draw = ImageDraw.Draw(img)

            # Large studio product showcase box
            draw_product_showcase_box(
                img,
                product_img,
                deal,
                (84, 186, WIDTH - 84, 926),
                accent_rgb,
                header_rgb,
                show_discount_tag=True,
            )

            # Circular Indian AI saleswoman PiP overlapping bottom-right of product showcase
            if avatar_img is not None:
                pip = make_circular_avatar(avatar_img, size=278, border_rgb=accent_rgb, border_w=9)
                img.alpha_composite(pip, (WIDTH - 328, 694))
                pip_name = presenter_info["name"]
                pfont = load_font(26, bold=True)
                pb = draw.textbbox((0, 0), pip_name, font=pfont)
                pw = (pb[2] - pb[0]) + 36
                px = WIDTH - 189 - pw // 2
                draw.rounded_rectangle([px, 944, px + pw, 988], radius=22, fill=(10, 14, 24, 235), outline=(*accent_rgb, 255), width=2)
                draw.text((px + 18, 952), pip_name, font=pfont, fill=(255, 255, 255, 255))

            # Price Reveal Glass Card (y=1016..1618)
            draw.rounded_rectangle(
                [76, 1016, WIDTH - 76, 1618],
                radius=40,
                fill=(15, 23, 42, 224),
                outline=(255, 255, 255, 65),
                width=3,
            )
            label_font = load_font(38, bold=True)
            draw_centered_wrapped(draw, "TODAY'S DEAL PRICE", 1052, label_font, (*accent_rgb, 255), max_chars=24)

            price_font = load_font(126, bold=True)
            draw_centered_wrapped(draw, f"₹{deal['price']:,}", 1118, price_font, (255, 255, 255, 255), max_chars=14)

            mrp_font = load_font(46, bold=False)
            draw_centered_wrapped(draw, f"MRP: ₹{deal['mrp']:,}", 1286, mrp_font, (148, 163, 184, 255), max_chars=20)
            draw.line([(345, 1316), (WIDTH - 345, 1316)], fill=(248, 113, 113, 255), width=6)

            save_box = [170, 1384, WIDTH - 170, 1496]
            draw.rounded_rectangle(save_box, radius=32, fill=(16, 185, 129, 242))
            save_font = load_font(50, bold=True)
            draw_centered_wrapped(draw, f"YOU SAVE ₹{deal['savings']:,}", 1412, save_font, (255, 255, 255, 255), max_chars=22)

            sub_font = load_font(32, bold=False)
            draw_centered_wrapped(draw, deal["title"][:44], 1534, sub_font, (226, 232, 240, 255), max_chars=34)

        elif idx == 2:
            # Slide 3: Split Saleswoman Portrait + Verified Social Proof & Product Thumbnail
            img = draw_gradient_backdrop(bg_rgb, accent_rgb)
            draw = ImageDraw.Draw(img)

            if avatar_img is not None:
                portrait = make_rounded_image(fit_cover(avatar_img, WIDTH - 128, 820, anchor_y=0.18), radius=42)
                img.alpha_composite(portrait, (64, 174))
                draw.rounded_rectangle([64, 174, WIDTH - 64, 994], radius=42, outline=(255, 255, 255, 80), width=3)
                draw_presenter_badge(draw, presenter_info, accent_rgb, x=92, y=202)
            else:
                draw.rounded_rectangle([64, 174, WIDTH - 64, 994], radius=42, fill=(18, 24, 38, 200), outline=(255, 255, 255, 65), width=3)

            # Lower Verified Social Proof Panel (y=1030..1618)
            draw.rounded_rectangle(
                [64, 1030, WIDTH - 64, 1618],
                radius=40,
                fill=(15, 23, 42, 230),
                outline=(*accent_rgb, 180),
                width=3,
            )

            # Left product thumbnail inside review card
            thumb_box = (104, 1118, 356, 1370)
            draw_product_showcase_box(img, product_img, deal, thumb_box, accent_rgb, header_rgb, show_discount_tag=False)

            # Right rating & buyer trust stack
            rx = 394
            lbl_font = load_font(34, bold=True)
            draw.text((rx, 1086), "VERIFIED BUYER RATING", font=lbl_font, fill=(*accent_rgb, 255))

            star_font = load_font(96, bold=True)
            draw.text((rx, 1148), f"★ {deal['rating']} / 5", font=star_font, fill=(250, 204, 21, 255))

            rev_font = load_font(44, bold=True)
            draw.text((rx, 1280), f"{deal['reviews']:,}+ Happy Buyers", font=rev_font, fill=(255, 255, 255, 255))

            cat_font = load_font(32, bold=False)
            draw.text((rx, 1352), deal["category"][:26], font=cat_font, fill=(203, 213, 225, 255))

            # Full-width product title footer inside panel
            title_font = load_font(36, bold=True)
            draw_centered_wrapped(draw, deal["title"][:62], 1446, title_font, (255, 255, 255, 255), max_chars=32, line_gap=12)

        else:
            # Slide 4: Saleswoman Closing CTA + Floating Product Summary + bharatbazaro.com
            if avatar_img is not None:
                img = fit_cover(avatar_img, WIDTH, HEIGHT, anchor_y=0.22)
                img = apply_vertical_scrim(img, 120, 380, top_alpha=150, bottom_alpha=0)
                img = apply_vertical_scrim(img, 760, HEIGHT, top_alpha=0, bottom_alpha=245)
            else:
                img = draw_gradient_backdrop(bg_rgb, accent_rgb)

            draw = ImageDraw.Draw(img)
            draw_presenter_badge(draw, presenter_info, accent_rgb, x=48, y=164)

            # Floating Product Summary Strip (y=936..1216)
            draw.rounded_rectangle(
                [76, 936, WIDTH - 76, 1216],
                radius=38,
                fill=(15, 23, 42, 232),
                outline=(255, 255, 255, 90),
                width=3,
            )
            draw_product_showcase_box(img, product_img, deal, (108, 968, 324, 1184), accent_rgb, header_rgb, show_discount_tag=False)

            sx = 358
            t_font = load_font(38, bold=True)
            ty = 982
            for line in textwrap.wrap(deal["title"][:56], width=22)[:2]:
                draw.text((sx, ty), line, font=t_font, fill=(255, 255, 255, 255))
                ty += 48
            pr_font = load_font(54, bold=True)
            draw.text((sx, 1106), f"₹{deal['price']:,}  ·  {deal['discount']}% OFF", font=pr_font, fill=(250, 204, 21, 255))

            # Bold bharatbazaro.com CTA Button
            domain_box = [96, 1268, WIDTH - 96, 1424]
            draw.rounded_rectangle(domain_box, radius=42, fill=(*header_rgb, 255), outline=(255, 255, 255, 190), width=4)
            domain_font = load_font(72, bold=True)
            draw_centered_wrapped(draw, BRAND_DOMAIN, 1304, domain_font, (255, 255, 255, 255), max_chars=20)

            cta_sub_font = load_font(40, bold=True)
            draw_centered_wrapped(draw, "Grab This Deal via Bio or Description Link", 1468, cta_sub_font, (255, 255, 255, 255), max_chars=34)

            asin_font = load_font(30, bold=False)
            draw_centered_wrapped(draw, f"Verified Pick by {presenter_info['name']}  ·  ASIN: {deal['asin']}", 1546, asin_font, (203, 213, 225, 255), max_chars=40)

        slide_file = work_dir / f"slide_{idx}.png"
        img.convert("RGB").save(slide_file, format="PNG")
        slide_paths.append(slide_file)

    return slide_paths


def render_branding_chrome_overlay(deal: dict[str, Any], work_dir: Path) -> Path:
    """Render a transparent 1080x1920 branding HUD overlaid AFTER zoompan so bars never crop."""
    overlay = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    draw_branding_chrome(overlay, deal, 3, 4)
    out_path = work_dir / "chrome_overlay.png"
    overlay.save(out_path, format="PNG")
    return out_path


def render_ai_video_hud_overlay(
    deal: dict[str, Any],
    presenter: dict[str, Any],
    product_img: Image.Image | None,
    work_dir: Path,
) -> Path:
    """Render a crisp, unobstructed HUD overlay for animated talking-presenter AI videos."""
    overlay = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    header_rgb = hex_to_rgb(deal["theme"]["headerHex"], (234, 88, 12))
    accent_rgb = hex_to_rgb(deal["theme"]["accentHex"], (251, 191, 36))

    # Top compact branding bar (y=0..112) — never cropped because it overlays the scaled AI clip
    draw.rectangle([0, 0, WIDTH, 112], fill=(*header_rgb, 232))
    header_font = load_font(31, bold=True)
    draw.text((40, 38), deal["theme"]["headerText"][:28], font=header_font, fill=(255, 255, 255, 255))

    brand_font = load_font(30, bold=True)
    draw.rounded_rectangle([WIDTH - 394, 24, WIDTH - 28, 88], radius=32, fill=(10, 14, 24, 224), outline=(255, 255, 255, 130), width=2)
    draw.ellipse([WIDTH - 368, 46, WIDTH - 350, 64], fill=(*accent_rgb, 255))
    draw.text((WIDTH - 334, 37), BRAND_DOMAIN, font=brand_font, fill=(255, 255, 255, 255))

    # Compact presenter nameplate (top-left) + discount badge (top-right); keeps center 100% open!
    draw_presenter_badge(draw, presenter, accent_rgb, x=36, y=128)
    disc_text = f"-{deal['discount']}% OFF"
    dfont = load_font(32, bold=True)
    db = draw.textbbox((0, 0), disc_text, font=dfont)
    dw = (db[2] - db[0]) + 42
    draw.rounded_rectangle([WIDTH - dw - 36, 128, WIDTH - 36, 188], radius=30, fill=(*header_rgb, 244), outline=(255, 255, 255, 160), width=2)
    draw.text((WIDTH - dw - 15, 139), disc_text, font=dfont, fill=(255, 255, 255, 255))

    # Compact frosted lower-third product deal strip (y=1476..1716) so talking face & hand demo stay clear
    draw.rounded_rectangle(
        [40, 1476, WIDTH - 40, 1716],
        radius=36,
        fill=(10, 14, 24, 218),
        outline=(*accent_rgb, 200),
        width=3,
    )
    draw_product_showcase_box(
        overlay,
        product_img,
        deal,
        (64, 1500, 256, 1692),
        accent_rgb,
        header_rgb,
        show_discount_tag=False,
    )

    tx = 282
    t_font = load_font(34, bold=True)
    ty = 1496
    for line in textwrap.wrap(deal["title"][:58], width=28)[:2]:
        draw.text((tx, ty), line, font=t_font, fill=(255, 255, 255, 255))
        ty += 42

    p_font = load_font(56, bold=True)
    price_str = f"₹{deal['price']:,}"
    draw.text((tx, 1584), price_str, font=p_font, fill=(250, 204, 21, 255))
    pb = draw.textbbox((tx, 1584), price_str, font=p_font)

    mrp_font = load_font(34, bold=False)
    mrp_x = pb[2] + 20
    mrp_str = f"MRP ₹{deal['mrp']:,}"
    draw.text((mrp_x, 1602), mrp_str, font=mrp_font, fill=(148, 163, 184, 255))
    mb = draw.textbbox((mrp_x, 1602), mrp_str, font=mrp_font)
    mid_y = (mb[1] + mb[3]) // 2
    draw.line([(mb[0] - 4, mid_y), (mb[2] + 4, mid_y)], fill=(248, 113, 113, 255), width=4)

    meta_font = load_font(30, bold=True)
    draw.text(
        (tx, 1656),
        f"SAVE ₹{deal['savings']:,}  ·  ★ {deal['rating']}/5 ({deal['reviews']:,}+)",
        font=meta_font,
        fill=(52, 211, 153, 255),
    )

    # Bottom persistent CTA ribbon (y=1746..1842)
    draw.rounded_rectangle([72, HEIGHT - 174, WIDTH - 72, HEIGHT - 78], radius=48, fill=(10, 14, 24, 236), outline=(*accent_rgb, 255), width=4)
    cta_font = load_font(36, bold=True)
    cta_text = f"Shop Verified Deals · {BRAND_DOMAIN}"
    cb = draw.textbbox((0, 0), cta_text, font=cta_font)
    draw.text(((WIDTH - (cb[2] - cb[0])) // 2, HEIGHT - 148), cta_text, font=cta_font, fill=(255, 255, 255, 255))
    draw.rectangle([0, HEIGHT - 12, WIDTH, HEIGHT], fill=(*accent_rgb, 255))

    out_path = work_dir / "ai_hud_overlay.png"
    overlay.save(out_path, format="PNG")
    return out_path


def _extract_interaction_video_part(body: dict[str, Any]) -> dict[str, Any] | None:
    if not isinstance(body, dict):
        return None
    direct = body.get("output_video")
    if isinstance(direct, dict) and (direct.get("data") or direct.get("uri")):
        return direct
    for container_key in ("steps", "outputs"):
        items = body.get(container_key)
        if not isinstance(items, list):
            continue
        for item in reversed(items):
            if not isinstance(item, dict):
                continue
            if item.get("type") == "video" and (item.get("data") or item.get("uri")):
                return item
            content = item.get("content")
            if isinstance(content, list):
                for part in reversed(content):
                    if isinstance(part, dict) and part.get("type") == "video" and (part.get("data") or part.get("uri")):
                        return part
    return None


def _encode_pil_to_b64(img: Image.Image, max_side: int = 768, fmt: str = "PNG") -> tuple[str, str]:
    copy_img = img.convert("RGB") if fmt.upper() == "JPEG" else img.convert("RGBA")
    resampling = getattr(Image, "Resampling", Image).LANCZOS
    copy_img.thumbnail((max_side, max_side), resampling)
    buf = io.BytesIO()
    if fmt.upper() == "JPEG":
        copy_img.save(buf, format="JPEG", quality=88)
        return base64.b64encode(buf.getvalue()).decode("ascii"), "image/jpeg"
    copy_img.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii"), "image/png"


def generate_talking_video_with_veo(
    deal: dict[str, Any],
    presenter: dict[str, Any],
    product_img: Image.Image | None,
    script: str,
    lang: str,
    work_dir: Path,
    diag: dict[str, str] | None = None,
) -> Path | None:
    """Generate a real 9:16 talking + gesturing + product-demo clip via public Google AI Studio Veo 3.1 API."""
    api_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    if not api_key or (os.environ.get("ENABLE_AI_VIDEO") or "true").strip().lower() in {"0", "false", "no"}:
        return None

    avatar_path = presenter.get("image_path")
    if not (isinstance(avatar_path, Path) and avatar_path.exists()):
        return None

    try:
        avatar_b64, avatar_mime = _encode_pil_to_b64(Image.open(avatar_path), max_side=768, fmt="JPEG")
    except Exception as exc:
        print(f"[warn] Could not encode presenter portrait for Veo: {exc}")
        return None

    lang_label = "natural warm Hindi" if lang == "hi" else "natural warm Indian English"
    prompt = (
        f"Authentic 9:16 vertical smartphone UGC product review video in soft natural daylight. "
        f"The exact Indian woman ({presenter['name']}) from the image looks straight into the camera, "
        f"smiling warmly, speaking enthusiastically in {lang_label} with realistic synchronized lip movements, "
        f"blinking, nodding, and expressive hand gestures while holding up and demonstrating {deal['title']} "
        f"({deal['category']}) toward the lens. She says: \"{script}\" "
        f"Slight natural handheld phone shake, real skin texture, crisp audio, no text overlays, no watermarks."
    )
    headers = {
        "x-goog-api-key": api_key,
        "Content-Type": "application/json",
        "User-Agent": "aistudio-build",
    }

    for veo_model in GEMINI_VEO_MODELS:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{veo_model}:predictLongRunning"
        payload = {
            "instances": [
                {
                    "prompt": prompt,
                    "image": {
                        "bytesBase64Encoded": avatar_b64,
                        "mimeType": avatar_mime,
                    },
                }
            ],
            "parameters": {
                "aspectRatio": "9:16",
                "resolution": "720p",
                "durationSeconds": 8,
                "sampleCount": 1,
                "personGeneration": "allow_adult",
            },
        }
        try:
            print(f"[video] Requesting animated talking presenter clip via {veo_model} ({presenter['name']}, {lang})...")
            resp = requests.post(url, json=payload, headers=headers, timeout=60)
            if resp.status_code not in (200, 201, 202):
                msg = f"{veo_model}: HTTP {resp.status_code}"
                print(f"[warn] {msg} — {resp.text[:220]}")
                if diag is not None:
                    diag["veo_note"] = msg
                continue

            op_body = resp.json()
            op_name = str(op_body.get("name") or "").strip()
            deadline = time.time() + 260
            while not op_body.get("done") and op_name and time.time() < deadline:
                time.sleep(8)
                poll_url = (
                    op_name
                    if op_name.startswith("http")
                    else f"https://generativelanguage.googleapis.com/v1beta/{op_name.lstrip('/')}"
                )
                poll_resp = requests.get(poll_url, headers=headers, timeout=60)
                if poll_resp.status_code != 200:
                    print(f"[warn] {veo_model} poll HTTP {poll_resp.status_code}: {poll_resp.text[:180]}")
                    break
                op_body = poll_resp.json()

            if op_body.get("error"):
                print(f"[warn] {veo_model} operation error: {str(op_body['error'])[:220]}")
                continue

            resp_obj = op_body.get("response") or {}
            gen_resp = resp_obj.get("generateVideoResponse") or resp_obj
            samples = gen_resp.get("generatedSamples") or gen_resp.get("videos") or []
            if not samples:
                print(f"[warn] {veo_model} returned no video samples.")
                continue

            vid = samples[0].get("video") if isinstance(samples[0], dict) else {}
            if not isinstance(vid, dict):
                vid = samples[0] if isinstance(samples[0], dict) else {}
            out_mp4 = work_dir / f"ai_presenter_{veo_model.replace('.', '_')}.mp4"
            if vid.get("bytesBase64Encoded"):
                out_mp4.write_bytes(base64.b64decode(vid["bytesBase64Encoded"]))
            elif vid.get("uri"):
                dl = requests.get(
                    vid["uri"],
                    headers={"x-goog-api-key": api_key, "User-Agent": "aistudio-build"},
                    timeout=120,
                )
                if dl.status_code != 200 or len(dl.content) < 16384:
                    print(f"[warn] {veo_model} video URI download failed (HTTP {dl.status_code})")
                    continue
                out_mp4.write_bytes(dl.content)
            else:
                continue

            if out_mp4.exists() and out_mp4.stat().st_size > 16384:
                print(f"[video] Generated animated talking clip via {veo_model} ({out_mp4.stat().st_size // 1024} KB)")
                if diag is not None:
                    diag["video_engine"] = f"Gemini {veo_model}"
                return out_mp4
        except Exception as exc:
            print(f"[warn] {veo_model} failed: {exc}")
    return None


def generate_talking_video_with_gemini(
    deal: dict[str, Any],
    presenter: dict[str, Any],
    product_img: Image.Image | None,
    script: str,
    lang: str,
    work_dir: Path,
    diag: dict[str, str] | None = None,
) -> Path | None:
    """Generate a real 15s 9:16 talking + gesturing + product-demo video via Gemini Omni Flash."""
    api_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    if not api_key or (os.environ.get("ENABLE_AI_VIDEO") or "true").strip().lower() in {"0", "false", "no"}:
        return None

    avatar_path = presenter.get("image_path")
    input_parts: list[dict[str, Any]] = []
    has_avatar = isinstance(avatar_path, Path) and avatar_path.exists()
    if has_avatar:
        try:
            avatar_b64, avatar_mime = _encode_pil_to_b64(Image.open(avatar_path), max_side=768, fmt="JPEG")
            input_parts.append({"type": "image", "mime_type": avatar_mime, "data": avatar_b64})
        except Exception as exc:
            print(f"[warn] Could not encode presenter portrait for video generation: {exc}")
            has_avatar = False

    has_product = product_img is not None
    if product_img is not None:
        try:
            prod_b64, prod_mime = _encode_pil_to_b64(product_img, max_side=768, fmt="PNG")
            input_parts.append({"type": "image", "mime_type": prod_mime, "data": prod_b64})
        except Exception as exc:
            print(f"[warn] Could not encode product photo for video generation: {exc}")
            has_product = False

    lang_label = "natural conversational Hindi" if lang == "hi" else "natural warm Indian English"
    product_ref_clause = (
        f"holding up, rotating, and demonstrating the exact {deal['title']} shown in the second reference image"
        if (has_avatar and has_product)
        else f"holding up and demonstrating a realistic {deal['title']} ({deal['category']})"
    )
    avatar_ref_clause = (
        f"The exact Indian woman ({presenter['name']}) from the first reference image"
        if has_avatar
        else f"A friendly young Indian woman ({presenter['name']})"
    )

    director_prompt = (
        f"Authentic 9:16 vertical smartphone UGC product review video in soft natural window daylight. "
        f"{avatar_ref_clause} looks directly into the phone camera in a cozy modern Indian room. "
        f"She speaks warmly and enthusiastically in {lang_label} with realistic, synchronized lip movements, "
        f"natural blinking, smiling facial expressions, and expressive hand gestures while {product_ref_clause}. "
        f"Midway through the clip she lifts the product closer toward the lens so viewers clearly see its design "
        f"and quality, nodding and gesturing excitedly. She says clearly: \"{script}\" "
        f"Subtle natural handheld phone movement, realistic skin texture, crisp clear voice audio, "
        f"no on-screen text, no captions, no logos, no watermarks, no camera cuts."
    )
    input_parts.append({"type": "text", "text": director_prompt})

    headers = {
        "x-goog-api-key": api_key,
        "Content-Type": "application/json",
        "User-Agent": "aistudio-build",
    }
    payload = {
        "model": GEMINI_VIDEO_MODEL,
        "input": input_parts,
        "background": True,
        "store": True,
        "stream": False,
        "response_format": {
            "type": "video",
            "aspect_ratio": "9:16",
            "duration": "15s",
            "resolution": "720p",
        },
    }

    base_url = "https://generativelanguage.googleapis.com/v1beta/interactions"
    try:
        print(f"[video] Requesting 15s animated talking presenter clip via {GEMINI_VIDEO_MODEL} ({presenter['name']}, {lang})...")
        resp = requests.post(base_url, json=payload, headers=headers, timeout=90)
        if resp.status_code not in (200, 201, 202):
            msg = f"{GEMINI_VIDEO_MODEL}: HTTP {resp.status_code}"
            print(f"[warn] {msg} — {resp.text[:260]}")
            if diag is not None:
                diag["omni_note"] = msg
            return None

        body = resp.json()
        interaction_id = body.get("id") or body.get("name")
        video_part = _extract_interaction_video_part(body)

        deadline = time.time() + 300
        while video_part is None and interaction_id and time.time() < deadline:
            status = str(body.get("status") or "").strip().lower()
            if status in {"failed", "cancelled", "canceled", "error"}:
                print(f"[warn] {GEMINI_VIDEO_MODEL} interaction {interaction_id} ended with status={status}: {str(body.get('error') or '')[:200]}")
                return None
            if status in {"completed", "complete", "succeeded", "idle"}:
                break
            time.sleep(8)
            poll_resp = requests.get(f"{base_url}/{interaction_id}", headers=headers, timeout=60)
            if poll_resp.status_code != 200:
                print(f"[warn] {GEMINI_VIDEO_MODEL} poll HTTP {poll_resp.status_code}: {poll_resp.text[:200]}")
                return None
            body = poll_resp.json()
            video_part = _extract_interaction_video_part(body)

        if not video_part:
            print(f"[warn] {GEMINI_VIDEO_MODEL} completed without a video payload (status={body.get('status')}).")
            return None

        out_mp4 = work_dir / "ai_presenter_gemini.mp4"
        if video_part.get("data"):
            out_mp4.write_bytes(base64.b64decode(video_part["data"]))
        elif video_part.get("uri"):
            dl = requests.get(video_part["uri"], headers={"x-goog-api-key": api_key, "User-Agent": "aistudio-build"}, timeout=120)
            if dl.status_code != 200 or len(dl.content) < 16384:
                print(f"[warn] Failed to download {GEMINI_VIDEO_MODEL} video URI (HTTP {dl.status_code})")
                return None
            out_mp4.write_bytes(dl.content)
        else:
            return None

        if out_mp4.exists() and out_mp4.stat().st_size > 16384:
            print(f"[video] Generated animated talking presenter video via {GEMINI_VIDEO_MODEL} ({out_mp4.stat().st_size // 1024} KB)")
            if diag is not None:
                diag["video_engine"] = f"Gemini {GEMINI_VIDEO_MODEL}"
            return out_mp4
    except Exception as exc:
        print(f"[warn] {GEMINI_VIDEO_MODEL} generation failed: {exc}")
    return None


def _extract_audio_envelope(ffmpeg_bin: str, audio_path: Path | None, fps: int, total_frames: int) -> list[float]:
    """Compute smoothed per-frame speech loudness [0..1] for audio-driven lip-sync."""
    if not audio_path or not audio_path.exists():
        return [max(0.0, 0.55 * abs(math.sin(i * 0.34)) * (0.6 + 0.4 * math.sin(i * 0.11))) for i in range(total_frames)]
    try:
        raw = subprocess.check_output(
            [
                ffmpeg_bin,
                "-v",
                "error",
                "-i",
                str(audio_path),
                "-ac",
                "1",
                "-ar",
                "16000",
                "-f",
                "s16le",
                "pipe:1",
            ],
            stderr=subprocess.DEVNULL,
        )
        import numpy as np  # type: ignore

        samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
        if samples.size == 0:
            raise ValueError("empty audio")
        spf = max(1, int(16000 / fps))
        raw_env: list[float] = []
        for f in range(total_frames):
            s0 = f * spf
            chunk = samples[s0 : s0 + spf]
            rms = float(np.sqrt(np.mean(chunk * chunk))) if chunk.size > 0 else 0.0
            raw_env.append(rms)
        p95 = max(0.02, float(np.percentile(raw_env, 95)))
        env: list[float] = []
        prev = 0.0
        for v in raw_env:
            norm = min(1.0, max(0.0, (v / p95) ** 0.72))
            if norm < 0.08:
                norm = 0.0
            smooth = prev * 0.42 + norm * 0.58
            env.append(smooth)
            prev = smooth
        return env
    except Exception:
        return [max(0.0, 0.55 * abs(math.sin(i * 0.34))) for i in range(total_frames)]


def render_local_talking_presenter_video(
    ffmpeg_bin: str,
    deal: dict[str, Any],
    presenter: dict[str, Any],
    product_img: Image.Image | None,
    narration: Path | None,
    bgm: Path | None,
    duration_sec: float,
    output_mp4: Path,
    work_dir: Path,
) -> bool:
    """
    Free open-source local talking-avatar + animated product-demo renderer (OpenCV + NumPy + Pillow + FFmpeg).
    Guarantees real syllable-synced lip movements, natural eye blinking, organic head nod/breathing,
    and a 3-act animated product demo showcase directly on CPU with zero API dependencies!
    """
    try:
        import cv2  # type: ignore
        import numpy as np  # type: ignore
    except ImportError:
        return False

    avatar_path = presenter.get("image_path")
    if not (isinstance(avatar_path, Path) and avatar_path.exists()):
        return False

    fps = 25
    total_dur = max(10.0, round(duration_sec + 1.0, 2))
    total_frames = max(fps * 10, int(total_dur * fps))
    envelope = _extract_audio_envelope(ffmpeg_bin, narration, fps, total_frames)

    bg_rgb = hex_to_rgb(deal["theme"]["bgHex"], (15, 23, 42))
    accent_rgb = hex_to_rgb(deal["theme"]["accentHex"], (251, 191, 36))
    header_rgb = hex_to_rgb(deal["theme"]["headerHex"], (234, 88, 12))

    # Prepare base full-bleed portrait (slightly oversampled 1140x2026 for smooth tilt/sway without black borders)
    pad_w, pad_h = WIDTH + 60, HEIGHT + 106
    avatar_pil = Image.open(avatar_path).convert("RGBA")
    portrait_pil = fit_cover(avatar_pil, pad_w, pad_h, anchor_y=0.20).convert("RGB")
    portrait_np = np.array(portrait_pil, dtype=np.uint8)

    # Detect exact face box via OpenCV open-source Haar Cascade
    gray = cv2.cvtColor(portrait_np, cv2.COLOR_RGB2GRAY)
    face_box = (int(pad_w * 0.27), int(pad_h * 0.19), int(pad_w * 0.46), int(pad_w * 0.52))
    try:
        cascade = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
        faces = cascade.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(160, 160))
        if len(faces) > 0:
            fx, fy, fw, fh = max(faces, key=lambda r: int(r[2]) * int(r[3]))
            face_box = (int(fx), int(fy), int(fw), int(fh))
    except Exception:
        pass

    fx, fy, fw, fh = face_box
    mouth_cx = int(fx + fw * 0.50)
    mouth_cy = int(fy + fh * 0.745)
    mouth_rx = max(24, int(fw * 0.175))
    mouth_ry = max(16, int(fh * 0.085))
    eye_y = int(fy + fh * 0.39)
    eye_lx = int(fx + fw * 0.33)
    eye_rx = int(fx + fw * 0.67)
    eye_w = max(18, int(fw * 0.115))
    eye_h = max(9, int(fh * 0.042))

    # Pre-compute reusable local patch coordinate grids for fast CPU lip-warp
    patch_x1 = max(0, mouth_cx - int(mouth_rx * 1.9))
    patch_x2 = min(pad_w, mouth_cx + int(mouth_rx * 1.9))
    patch_y1 = max(0, mouth_cy - int(mouth_ry * 1.6))
    patch_y2 = min(pad_h, mouth_cy + int(mouth_ry * 3.2))
    base_patch = portrait_np[patch_y1:patch_y2, patch_x1:patch_x2].copy()
    ph, pw = base_patch.shape[:2]
    yy, xx = np.mgrid[0:ph, 0:pw].astype(np.float32)
    rel_x = (xx - (mouth_cx - patch_x1)) / max(1.0, float(mouth_rx))
    rel_y = (yy - (mouth_cy - patch_y1)) / max(1.0, float(mouth_ry))
    lower_lip_weight = np.exp(-0.5 * (rel_x / 1.05) ** 2) * np.exp(-0.5 * ((rel_y - 0.85) / 1.15) ** 2)
    lower_lip_weight = np.where(rel_y > -0.15, lower_lip_weight, 0.0).astype(np.float32)

    # Pre-render reusable static RGBA assets: compact 340x340 studio product card so presenter's eyes stay 100% clear
    prod_float_w, prod_float_h = 340, 340
    prod_float_canvas = Image.new("RGBA", (prod_float_w, prod_float_h), (0, 0, 0, 0))
    draw_product_showcase_box(
        prod_float_canvas,
        product_img,
        deal,
        (10, 10, prod_float_w - 10, prod_float_h - 10),
        accent_rgb,
        header_rgb,
        show_discount_tag=True,
    )
    prod_float_rgba = np.array(prod_float_canvas, dtype=np.uint8)

    # Act 2 studio backdrop with large price-reveal card (product image animates smoothly in upper stage!)
    act2_bg = draw_gradient_backdrop(bg_rgb, accent_rgb)
    a2_draw = ImageDraw.Draw(act2_bg)
    a2_draw.rounded_rectangle(
        [72, 1006, WIDTH - 72, 1612],
        radius=40,
        fill=(15, 23, 42, 228),
        outline=(255, 255, 255, 70),
        width=3,
    )
    draw_centered_wrapped(a2_draw, "TODAY'S DEAL PRICE", 1044, load_font(36, bold=True), (*accent_rgb, 255), max_chars=24)
    draw_centered_wrapped(a2_draw, f"₹{deal['price']:,}", 1110, load_font(124, bold=True), (255, 255, 255, 255), max_chars=14)
    draw_centered_wrapped(a2_draw, f"MRP: ₹{deal['mrp']:,}", 1276, load_font(44, bold=False), (148, 163, 184, 255), max_chars=20)
    a2_draw.line([(345, 1304), (WIDTH - 345, 1304)], fill=(248, 113, 113, 255), width=6)
    a2_draw.rounded_rectangle([168, 1370, WIDTH - 168, 1482], radius=32, fill=(16, 185, 129, 244))
    draw_centered_wrapped(a2_draw, f"YOU SAVE ₹{deal['savings']:,}", 1398, load_font(48, bold=True), (255, 255, 255, 255), max_chars=22)
    draw_centered_wrapped(
        a2_draw,
        f"★ {deal['rating']}/5  ·  {deal['reviews']:,}+ Happy Buyers",
        1520,
        load_font(34, bold=True),
        (250, 204, 21, 255),
        max_chars=34,
    )
    act2_bg_np = np.array(act2_bg.convert("RGB"), dtype=np.uint8)

    # Large product showcase image for Act 2 dynamic zoom/float demo
    act2_prod_w, act2_prod_h = 840, 720
    act2_prod_canvas = Image.new("RGBA", (act2_prod_w, act2_prod_h), (0, 0, 0, 0))
    draw_product_showcase_box(
        act2_prod_canvas,
        product_img,
        deal,
        (14, 14, act2_prod_w - 14, act2_prod_h - 14),
        accent_rgb,
        header_rgb,
        show_discount_tag=True,
    )
    act2_prod_rgba = np.array(act2_prod_canvas, dtype=np.uint8)

    # Act 1 & Act 3 transparent HUD overlays (scrim + hook/CTA text + uncropped top/bottom branding)
    act1_hud = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    act1_hud = apply_vertical_scrim(act1_hud, 1020, HEIGHT, top_alpha=0, bottom_alpha=235)
    d1 = ImageDraw.Draw(act1_hud)
    draw_presenter_badge(d1, presenter, accent_rgb, x=44, y=156)
    d1.rounded_rectangle([164, 1140, WIDTH - 164, 1212], radius=36, fill=(*header_rgb, 245))
    draw_centered_wrapped(d1, f"⚡ {deal['theme']['hookBadge'][:28]}", 1157, load_font(32, bold=True), (255, 255, 255, 255), max_chars=28)
    draw_centered_wrapped(d1, f"{deal['discount']}% OFF", 1234, load_font(122, bold=True), (*accent_rgb, 255), max_chars=12)
    draw_centered_wrapped(d1, deal["title"][:62], 1404, load_font(44, bold=True), (255, 255, 255, 255), max_chars=28, line_gap=14)
    draw_centered_wrapped(d1, f"Now ₹{deal['price']:,}  ·  Save ₹{deal['savings']:,}", 1554, load_font(36, bold=True), (52, 211, 153, 255), max_chars=34)
    draw_branding_chrome(act1_hud, deal, 0, 3)
    act1_hud_np = np.array(act1_hud, dtype=np.uint8)

    act2_hud = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    draw_branding_chrome(act2_hud, deal, 1, 3)
    act2_hud_np = np.array(act2_hud, dtype=np.uint8)

    act3_hud = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    act3_hud = apply_vertical_scrim(act3_hud, 960, HEIGHT, top_alpha=0, bottom_alpha=240)
    d3 = ImageDraw.Draw(act3_hud)
    draw_presenter_badge(d3, presenter, accent_rgb, x=44, y=156)
    d3.rounded_rectangle([96, 1256, WIDTH - 96, 1410], radius=42, fill=(*header_rgb, 255), outline=(255, 255, 255, 200), width=4)
    draw_centered_wrapped(d3, BRAND_DOMAIN, 1292, load_font(70, bold=True), (255, 255, 255, 255), max_chars=20)
    draw_centered_wrapped(d3, f"₹{deal['price']:,}  ·  {deal['discount']}% OFF  ·  Link in Bio!", 1446, load_font(42, bold=True), (250, 204, 21, 255), max_chars=32)
    draw_centered_wrapped(d3, f"Reviewed by {presenter['name']}  ·  Verified Amazon Deal", 1530, load_font(32, bold=False), (226, 232, 240, 255), max_chars=40)
    draw_branding_chrome(act3_hud, deal, 2, 3)
    act3_hud_np = np.array(act3_hud, dtype=np.uint8)

    # Pre-compute circular alpha mask for Act 2 talking PiP presenter
    pip_size = 286
    pip_inner = pip_size - 18
    pip_mask = np.zeros((pip_inner, pip_inner), dtype=np.float32)
    cv2.circle(pip_mask, (pip_inner // 2, pip_inner // 2), pip_inner // 2, 1.0, -1, cv2.LINE_AA)
    pip_ring = np.zeros((pip_size, pip_size, 4), dtype=np.uint8)
    cv2.circle(pip_ring, (pip_size // 2, pip_size // 2), pip_size // 2 - 1, (*accent_rgb, 255), -1, cv2.LINE_AA)
    cv2.circle(pip_ring, (pip_size // 2, pip_size // 2), pip_inner // 2 + 1, (15, 23, 42, 255), -1, cv2.LINE_AA)

    def _alpha_blit(dst: Any, src_rgba: Any, x: int, y: int) -> None:
        sh, sw = src_rgba.shape[:2]
        dh, dw = dst.shape[:2]
        x1, y1 = max(0, x), max(0, y)
        x2, y2 = min(dw, x + sw), min(dh, y + sh)
        if x1 >= x2 or y1 >= y2:
            return
        sx1, sy1 = x1 - x, y1 - y
        sx2, sy2 = sx1 + (x2 - x1), sy1 + (y2 - y1)
        crop = src_rgba[sy1:sy2, sx1:sx2]
        alpha = (crop[:, :, 3:4].astype(np.float32)) / 255.0
        inv = 1.0 - alpha
        dst[y1:y2, x1:x2] = (crop[:, :, :3].astype(np.float32) * alpha + dst[y1:y2, x1:x2].astype(np.float32) * inv).astype(np.uint8)

    def _animate_portrait_frame(f_idx: int) -> Any:
        t = f_idx / float(fps)
        amp = envelope[f_idx]
        frame = portrait_np.copy()

        # 1. Syllable-synchronized lip & jaw animation
        open_px = amp * max(11.0, float(mouth_ry) * 1.08)
        if open_px > 0.6:
            map_x = xx
            map_y = yy - lower_lip_weight * open_px
            warped = cv2.remap(base_patch, map_x, map_y, interpolation=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
            # Soft natural shaded inner mouth cavity proportional to open_px
            cav_rx = max(8, int(mouth_rx * (0.58 + 0.24 * amp)))
            cav_ry = max(2, int(open_px * 0.50))
            cav_cx = mouth_cx - patch_x1
            cav_cy = int((mouth_cy - patch_y1) + open_px * 0.28)
            cav_mask = np.zeros((ph, pw), dtype=np.float32)
            cv2.ellipse(cav_mask, (cav_cx, cav_cy), (cav_rx, cav_ry), 0, 0, 360, 1.0, -1, cv2.LINE_AA)
            cav_mask = cv2.GaussianBlur(cav_mask, (0, 0), sigmaX=2.2) * min(0.76, 0.35 + amp * 0.45)
            dark_mouth = np.array([34, 18, 22], dtype=np.float32)
            cm3 = cav_mask[:, :, None]
            warped = (warped.astype(np.float32) * (1.0 - cm3) + dark_mouth * cm3).astype(np.uint8)
            frame[patch_y1:patch_y2, patch_x1:patch_x2] = warped

        # 2. Natural periodic eye blinking every ~3.2s
        blink_cycle = t % 3.2
        blink_amt = 0.0
        if 2.95 <= blink_cycle <= 3.13:
            blink_amt = math.sin(((blink_cycle - 2.95) / 0.18) * math.pi)
        if blink_amt > 0.12:
            for ex in (eye_lx, eye_rx):
                lid_h = max(3, int(eye_h * (0.45 + 0.85 * blink_amt)))
                ey1, ey2 = max(0, eye_y - eye_h - 4), min(pad_h, eye_y + eye_h + 4)
                ex1, ex2 = max(0, ex - eye_w - 4), min(pad_w, ex + eye_w + 4)
                skin_sample = frame[max(0, eye_y - eye_h - 8) : max(1, eye_y - eye_h - 2), ex1:ex2]
                skin_col = tuple(int(c) for c in np.median(skin_sample.reshape(-1, 3), axis=0)) if skin_sample.size > 0 else (175, 132, 108)
                overlay_eye = frame[ey1:ey2, ex1:ex2].copy()
                cv2.ellipse(
                    overlay_eye,
                    (ex - ex1, eye_y - ey1),
                    (eye_w, lid_h),
                    0,
                    0,
                    360,
                    skin_col,
                    -1,
                    cv2.LINE_AA,
                )
                cv2.ellipse(
                    overlay_eye,
                    (ex - ex1, eye_y - ey1 + int(lid_h * 0.25)),
                    (eye_w, max(1, int(lid_h * 0.2))),
                    0,
                    10,
                    170,
                    (48, 34, 30),
                    2,
                    cv2.LINE_AA,
                )
                blend = min(0.92, blink_amt)
                frame[ey1:ey2, ex1:ex2] = (
                    overlay_eye.astype(np.float32) * blend + frame[ey1:ey2, ex1:ex2].astype(np.float32) * (1.0 - blend)
                ).astype(np.uint8)

        # 3. Organic head tilt, speaking nod, breathing, and handheld camera micro-motion
        angle = 0.95 * math.sin(t * 1.15) + 0.45 * math.sin(t * 2.4) * amp
        zoom = 1.015 + 0.014 * math.sin(t * 0.55) + 0.008 * amp
        dx = 12.0 * math.sin(t * 0.85)
        dy = 9.0 * math.sin(t * 1.55) - 6.0 * amp
        mat = cv2.getRotationMatrix2D((pad_w / 2.0, pad_h * 0.35), angle, zoom)
        mat[0, 2] += dx - (pad_w - WIDTH) / 2.0
        mat[1, 2] += dy - (pad_h - HEIGHT) / 2.0
        return cv2.warpAffine(frame, mat, (WIDTH, HEIGHT), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT101)

    # Stream animated RGB24 frames directly into FFmpeg rawvideo stdin
    visual_mp4 = work_dir / "talking_visual.mp4"
    print(f"[video] Rendering {total_frames} frames ({total_dur:.1f}s @ {fps}fps) via OpenCV/NumPy Lip-Sync Presenter Engine...")
    proc = subprocess.Popen(
        [
            ffmpeg_bin,
            "-y",
            "-f",
            "rawvideo",
            "-vcodec",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-s",
            f"{WIDTH}x{HEIGHT}",
            "-r",
            str(fps),
            "-i",
            "pipe:0",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            str(visual_mp4),
        ],
        stdin=subprocess.PIPE,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )
    assert proc.stdin is not None

    act1_end = int(total_frames * 0.38)
    act2_end = int(total_frames * 0.72)

    try:
        for f_idx in range(total_frames):
            t = f_idx / float(fps)
            amp = envelope[f_idx]
            talking_frame = _animate_portrait_frame(f_idx)

            if f_idx < act1_end:
                # Act 1: Full-screen talking saleswoman + floating real product showcase sliding in
                out_frame = talking_frame
                slide_in = min(1.0, f_idx / float(max(1, int(fps * 0.55))))
                ease = 1.0 - (1.0 - slide_in) ** 3
                px = int(WIDTH - prod_float_w - 28 + (1.0 - ease) * 380)
                py = int(224 + 9.0 * math.sin(t * 2.2))
                _alpha_blit(out_frame, prod_float_rgba, px, py)
                _alpha_blit(out_frame, act1_hud_np, 0, 0)
            elif f_idx < act2_end:
                # Act 2: Large animated Product Close-Up Demo + live lip-syncing Indian saleswoman PiP!
                out_frame = act2_bg_np.copy()
                local_t = (f_idx - act1_end) / float(fps)
                scale = 0.96 + 0.055 * math.sin(local_t * 1.1)
                sw = int(act2_prod_w * scale)
                sh = int(act2_prod_h * scale)
                scaled_prod = cv2.resize(act2_prod_rgba, (sw, sh), interpolation=cv2.INTER_LINEAR)
                px = (WIDTH - sw) // 2
                py = 196 + (act2_prod_h - sh) // 2 + int(8.0 * math.sin(local_t * 2.0))
                _alpha_blit(out_frame, scaled_prod, px, py)

                # Extract face-centered live talking PiP from talking_frame so she keeps lip-syncing & blinking!
                face_cx = int(fx + fw * 0.50 - (pad_w - WIDTH) / 2.0)
                face_cy = int(fy + fh * 0.48 - (pad_h - HEIGHT) / 2.0)
                crop_side = max(460, min(720, int(max(fw, fh) * 1.65)))
                crop_x1 = max(0, min(WIDTH - crop_side, face_cx - crop_side // 2))
                crop_y1 = max(0, min(HEIGHT - crop_side, face_cy - crop_side // 2))
                pip_face = cv2.resize(
                    talking_frame[crop_y1 : crop_y1 + crop_side, crop_x1 : crop_x1 + crop_side],
                    (pip_inner, pip_inner),
                    interpolation=cv2.INTER_LINEAR,
                )
                pip_x = WIDTH - pip_size - 38
                pip_y = 696 + int(5.0 * math.sin(local_t * 2.4) - 4.0 * amp)
                _alpha_blit(out_frame, pip_ring, pip_x, pip_y)
                ix, iy = pip_x + 9, pip_y + 9
                m3 = pip_mask[:, :, None]
                out_frame[iy : iy + pip_inner, ix : ix + pip_inner] = (
                    pip_face.astype(np.float32) * m3
                    + out_frame[iy : iy + pip_inner, ix : ix + pip_inner].astype(np.float32) * (1.0 - m3)
                ).astype(np.uint8)
                _alpha_blit(out_frame, act2_hud_np, 0, 0)
            else:
                # Act 3: Full-screen talking saleswoman closing CTA + floating real product card
                out_frame = talking_frame
                local_t = (f_idx - act2_end) / float(fps)
                px = int(WIDTH - prod_float_w - 28)
                py = int(224 + 8.0 * math.sin(local_t * 2.1))
                _alpha_blit(out_frame, prod_float_rgba, px, py)
                _alpha_blit(out_frame, act3_hud_np, 0, 0)

            proc.stdin.write(out_frame.tobytes())
    finally:
        try:
            proc.stdin.close()
        except Exception:
            pass
        stderr_out = proc.stderr.read().decode("utf-8", "ignore") if proc.stderr else ""
        ret = proc.wait()
        if ret != 0:
            print(f"[warn] Local talking presenter FFmpeg pipe error ({ret}): {stderr_out[:240]}")
            return False

    # Mux animated lip-synced video + voice-reactive waveform + female voiceover + auto-ducked BGM
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    fade_out_start = max(0.5, total_dur - 1.2)
    if narration and narration.exists() and bgm and bgm.exists():
        mux_filter = (
            f"[1:a]asplit=2[voice_mix][voice_wave];"
            f"[voice_wave]aformat=channel_layouts=mono,"
            f"showwaves=s=480x56:mode=cline:colors=0xfbbf24|0xffffff:rate={fps},format=rgba[wave];"
            f"[0:v][wave]overlay=(W-w)/2:H-254:shortest=1[vfinal];"
            f"[voice_mix]aformat=sample_rates=44100:channel_layouts=stereo,volume=1.18[voice];"
            f"[2:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=0.12,"
            f"afade=t=in:st=0:d=0.6,afade=t=out:st={fade_out_start:.2f}:d=1.2[bgm];"
            f"[voice][bgm]amix=inputs=2:duration=first:dropout_transition=2[aout]"
        )
        mux_cmd = [
            ffmpeg_bin, "-y",
            "-i", str(visual_mp4),
            "-i", str(narration),
            "-stream_loop", "-1", "-i", str(bgm),
            "-filter_complex", mux_filter,
            "-map", "[vfinal]", "-map", "[aout]",
            "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-shortest",
            str(output_mp4),
        ]
    elif narration and narration.exists():
        mux_filter = (
            f"[1:a]asplit=2[voice_out][voice_wave];"
            f"[voice_wave]aformat=channel_layouts=mono,"
            f"showwaves=s=480x56:mode=cline:colors=0xfbbf24|0xffffff:rate={fps},format=rgba[wave];"
            f"[0:v][wave]overlay=(W-w)/2:H-254:shortest=1[vfinal]"
        )
        mux_cmd = [
            ffmpeg_bin, "-y",
            "-i", str(visual_mp4),
            "-i", str(narration),
            "-filter_complex", mux_filter,
            "-map", "[vfinal]", "-map", "[voice_out]",
            "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-shortest",
            str(output_mp4),
        ]
    else:
        mux_cmd = [
            ffmpeg_bin, "-y",
            "-i", str(visual_mp4),
            "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
            "-map", "0:v:0", "-map", "1:a:0",
            "-c:v", "copy", "-c:a", "aac", "-shortest", "-movflags", "+faststart",
            str(output_mp4),
        ]
    subprocess.run(mux_cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    return output_mp4.exists() and output_mp4.stat().st_size > 16384


def generate_talking_video_with_opensource_hf(
    deal: dict[str, Any],
    presenter: dict[str, Any],
    product_img: Image.Image | None,
    work_dir: Path,
) -> Path | None:
    """Optional Tier-2 free open-source image-to-video fallback (e.g., Wan2.1 I2V via Hugging Face Router)."""
    hf_token = (os.environ.get("HF_TOKEN") or "").strip()
    if not hf_token:
        return None

    avatar_path = presenter.get("image_path")
    if not (isinstance(avatar_path, Path) and avatar_path.exists()):
        return None

    try:
        # Compose a clean 9:16 starter keyframe with presenter + product inset for I2V animation
        keyframe = fit_cover(Image.open(avatar_path), 540, 960, anchor_y=0.20)
        if product_img is not None:
            thumb = fit_contain_studio_card(product_img, 190, 190, pad=14, radius=22)
            keyframe.alpha_composite(thumb, (326, 560))
        buf = io.BytesIO()
        keyframe.convert("RGB").save(buf, format="JPEG", quality=88)
        img_b64 = base64.b64encode(buf.getvalue()).decode("ascii")

        url = f"https://router.huggingface.co/hf-inference/models/{OPEN_SOURCE_VIDEO_MODEL}"
        prompt = (
            f"The Indian woman speaks warmly to the camera with natural lip movement, smiling, blinking, "
            f"gentle hand gestures and head movement while presenting {deal['title']}, slight handheld camera motion."
        )
        print(f"[video] Trying open-source I2V fallback ({OPEN_SOURCE_VIDEO_MODEL})...")
        resp = requests.post(
            url,
            headers={"Authorization": f"Bearer {hf_token}", "Content-Type": "application/json"},
            json={"inputs": img_b64, "parameters": {"prompt": prompt}},
            timeout=180,
        )
        if resp.status_code == 200 and len(resp.content) > 16384 and "video" in (resp.headers.get("content-type") or ""):
            out_mp4 = work_dir / "ai_presenter_opensource.mp4"
            out_mp4.write_bytes(resp.content)
            print(f"[video] Generated open-source animated clip via {OPEN_SOURCE_VIDEO_MODEL} ({len(resp.content) // 1024} KB)")
            return out_mp4
        print(f"[info] Open-source I2V skipped (HTTP {resp.status_code})")
    except Exception as exc:
        print(f"[info] Open-source I2V fallback skipped: {exc}")
    return None


def has_audio_stream(media_path: Path) -> bool:
    ffprobe = shutil.which("ffprobe")
    if not ffprobe or not media_path.exists():
        return False
    try:
        out = subprocess.check_output(
            [
                ffprobe,
                "-v",
                "error",
                "-select_streams",
                "a:0",
                "-show_entries",
                "stream=codec_type",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(media_path),
            ],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
        return out == "audio"
    except Exception:
        return False


def compose_ai_video_ffmpeg(
    ffmpeg_bin: str,
    ai_video: Path,
    hud_overlay: Path,
    narration: Path | None,
    bgm: Path | None,
    output_mp4: Path,
) -> None:
    """Composite crisp uncropped HUD overlay + lip-synced audio (or TTS) + ducked BGM onto an animated AI clip."""
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    native_audio = has_audio_stream(ai_video)
    clip_dur = probe_duration(ffmpeg_bin, ai_video)

    if native_audio:
        # Preserve native lip-synced voice from Gemini Omni Flash and duck BGM softly beneath it!
        fade_out_start = max(0.5, clip_dur - 1.2)
        if bgm and bgm.exists():
            mux_filter = (
                f"[0:v]scale={WIDTH}:{HEIGHT}:force_original_aspect_ratio=increase,"
                f"crop={WIDTH}:{HEIGHT},fps=30,format=rgba[bg];"
                f"[bg][1:v]overlay=0:0,format=yuv420p[vfinal];"
                f"[0:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=1.15[voice];"
                f"[2:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=0.10,"
                f"afade=t=in:st=0:d=0.6,afade=t=out:st={fade_out_start:.2f}:d=1.2[bgm];"
                f"[voice][bgm]amix=inputs=2:duration=first:dropout_transition=2[aout]"
            )
            cmd = [
                ffmpeg_bin,
                "-y",
                "-i",
                str(ai_video),
                "-i",
                str(hud_overlay),
                "-stream_loop",
                "-1",
                "-i",
                str(bgm),
                "-filter_complex",
                mux_filter,
                "-map",
                "[vfinal]",
                "-map",
                "[aout]",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-pix_fmt",
                "yuv420p",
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
            mux_filter = (
                f"[0:v]scale={WIDTH}:{HEIGHT}:force_original_aspect_ratio=increase,"
                f"crop={WIDTH}:{HEIGHT},fps=30,format=rgba[bg];"
                f"[bg][1:v]overlay=0:0,format=yuv420p[vfinal]"
            )
            cmd = [
                ffmpeg_bin,
                "-y",
                "-i",
                str(ai_video),
                "-i",
                str(hud_overlay),
                "-filter_complex",
                mux_filter,
                "-map",
                "[vfinal]",
                "-map",
                "0:a:0",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-movflags",
                "+faststart",
                "-shortest",
                str(output_mp4),
            ]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        return

    # Silent animated video clip (e.g. I2V): attach female TTS voiceover + optional BGM
    voice_dur = probe_duration(ffmpeg_bin, narration) if (narration and narration.exists()) else clip_dur
    target_dur = max(clip_dur, round(voice_dur + 0.8, 2))
    fade_out_start = max(0.5, target_dur - 1.2)

    if narration and narration.exists() and bgm and bgm.exists():
        mux_filter = (
            f"[0:v]scale={WIDTH}:{HEIGHT}:force_original_aspect_ratio=increase,"
            f"crop={WIDTH}:{HEIGHT},fps=30,format=rgba[bg];"
            f"[bg][1:v]overlay=0:0,format=yuv420p[vfinal];"
            f"[2:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=1.18[voice];"
            f"[3:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=0.11,"
            f"afade=t=in:st=0:d=0.6,afade=t=out:st={fade_out_start:.2f}:d=1.2[bgm];"
            f"[voice][bgm]amix=inputs=2:duration=first:dropout_transition=2[aout]"
        )
        cmd = [
            ffmpeg_bin,
            "-y",
            "-stream_loop",
            "-1",
            "-i",
            str(ai_video),
            "-i",
            str(hud_overlay),
            "-i",
            str(narration),
            "-stream_loop",
            "-1",
            "-i",
            str(bgm),
            "-filter_complex",
            mux_filter,
            "-map",
            "[vfinal]",
            "-map",
            "[aout]",
            "-t",
            f"{target_dur:.2f}",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            str(output_mp4),
        ]
    elif narration and narration.exists():
        mux_filter = (
            f"[0:v]scale={WIDTH}:{HEIGHT}:force_original_aspect_ratio=increase,"
            f"crop={WIDTH}:{HEIGHT},fps=30,format=rgba[bg];"
            f"[bg][1:v]overlay=0:0,format=yuv420p[vfinal]"
        )
        cmd = [
            ffmpeg_bin,
            "-y",
            "-stream_loop",
            "-1",
            "-i",
            str(ai_video),
            "-i",
            str(hud_overlay),
            "-i",
            str(narration),
            "-filter_complex",
            mux_filter,
            "-map",
            "[vfinal]",
            "-map",
            "2:a:0",
            "-t",
            f"{target_dur:.2f}",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            str(output_mp4),
        ]
    else:
        mux_filter = (
            f"[0:v]scale={WIDTH}:{HEIGHT}:force_original_aspect_ratio=increase,"
            f"crop={WIDTH}:{HEIGHT},fps=30,format=rgba[bg];"
            f"[bg][1:v]overlay=0:0,format=yuv420p[vfinal]"
        )
        cmd = [
            ffmpeg_bin,
            "-y",
            "-i",
            str(ai_video),
            "-i",
            str(hud_overlay),
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=44100:cl=stereo",
            "-filter_complex",
            mux_filter,
            "-map",
            "[vfinal]",
            "-map",
            "2:a:0",
            "-t",
            f"{clip_dur:.2f}",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-movflags",
            "+faststart",
            str(output_mp4),
        ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)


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
    chrome_overlay: Path | None = None,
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
            f"zoompan=z='min(zoom+0.0006,1.06)':d={frames_per_clip}:"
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

    # Cross-fade all clips and overlay uncropped branding chrome AFTER zoompan
    visual_mp4 = work_dir / "visual.mp4"
    cmd: list[str] = [ffmpeg_bin, "-y"]
    for c in clip_paths:
        cmd.extend(["-i", str(c)])
    if chrome_overlay and chrome_overlay.exists():
        cmd.extend(["-i", str(chrome_overlay)])

    filter_parts: list[str] = []
    prev_label = "[0:v]"
    offset = max(0.5, slide_dur - xfade_dur)
    for i in range(1, n):
        out_label = f"[v{i}]" if i < n - 1 else "[vxfade]"
        filter_parts.append(
            f"{prev_label}[{i}:v]xfade=transition=fade:duration={xfade_dur}:offset={offset:.3f}{out_label}"
        )
        prev_label = out_label
        offset += max(0.5, slide_dur - xfade_dur)

    if chrome_overlay and chrome_overlay.exists():
        filter_parts.append(f"[vxfade][{n}:v]overlay=0:0,format=yuv420p[vout]")
    else:
        filter_parts.append("[vxfade]format=yuv420p[vout]")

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
        mux_filter = (
            f"[1:a]asplit=2[voice_mix][voice_wave];"
            f"[voice_wave]aformat=channel_layouts=mono,"
            f"showwaves=s=480x58:mode=cline:colors=0xfbbf24|0xffffff:rate=30,format=rgba[wave];"
            f"[0:v][wave]overlay=(W-w)/2:H-254:shortest=1[vfinal];"
            f"[voice_mix]aformat=sample_rates=44100:channel_layouts=stereo,volume=1.18[voice];"
            f"[2:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=0.12,"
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
            mux_filter,
            "-map",
            "[vfinal]",
            "-map",
            "[aout]",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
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
        mux_filter = (
            f"[1:a]asplit=2[voice_out][voice_wave];"
            f"[voice_wave]aformat=channel_layouts=mono,"
            f"showwaves=s=480x58:mode=cline:colors=0xfbbf24|0xffffff:rate=30,format=rgba[wave];"
            f"[0:v][wave]overlay=(W-w)/2:H-254:shortest=1[vfinal]"
        )
        mux_cmd = [
            ffmpeg_bin,
            "-y",
            "-i",
            str(visual_mp4),
            "-i",
            str(narration),
            "-filter_complex",
            mux_filter,
            "-map",
            "[vfinal]",
            "-map",
            "[voice_out]",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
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


def render_deal(
    deal: dict[str, Any],
    lang: str,
    ffmpeg_bin: str,
    summary_rows: list[dict[str, str]] | None = None,
) -> tuple[Path, Path]:
    presenter = pick_presenter(deal)
    script = build_script(deal, lang, presenter=presenter)
    caption = build_caption(deal, lang)
    diag: dict[str, str] = {
        "asin": deal["asin"],
        "lang": lang,
        "presenter": presenter["name"],
        "product_source": "Unknown",
        "video_engine": "Unknown",
    }

    base_name = f"bharatbazaro_{deal['asin']}_{lang}"
    output_mp4 = OUTPUT_DIR / f"{base_name}.mp4"
    output_txt = OUTPUT_DIR / f"{base_name}.txt"

    with tempfile.TemporaryDirectory(prefix="bharatbazaro_") as tmp:
        work_dir = Path(tmp)
        product_img = fetch_product_image(deal, diag=diag)
        bgm = pick_bgm_path(deal.get("bgm", ""))

        # Tier 1A: Public Google AI Studio Veo 3.1 talking + gesturing + product-demo clip
        ai_video = generate_talking_video_with_veo(deal, presenter, product_img, script, lang, work_dir, diag=diag)
        # Tier 1B: Gemini Omni Flash Interactions API 15s dual-reference clip
        if ai_video is None:
            ai_video = generate_talking_video_with_gemini(deal, presenter, product_img, script, lang, work_dir, diag=diag)
        # Tier 2: Optional free open-source I2V model fallback (Wan2.1 via Hugging Face Router)
        if ai_video is None:
            ai_video = generate_talking_video_with_opensource_hf(deal, presenter, product_img, work_dir)
            if ai_video is not None:
                diag["video_engine"] = f"Open-Source {OPEN_SOURCE_VIDEO_MODEL}"

        if ai_video is not None:
            hud_overlay = render_ai_video_hud_overlay(deal, presenter, product_img, work_dir)
            narration = None if has_audio_stream(ai_video) else synthesize_voiceover(script, deal, lang, work_dir)
            compose_ai_video_ffmpeg(ffmpeg_bin, ai_video, hud_overlay, narration, bgm, output_mp4)
        else:
            # Tier 3: Free Local Open-Source OpenCV/NumPy Audio-Driven Lip-Sync + Blinking + Animated Product Demo!
            narration = synthesize_voiceover(script, deal, lang, work_dir)
            duration_sec = probe_duration(ffmpeg_bin, narration) if narration else 15.0
            local_ok = render_local_talking_presenter_video(
                ffmpeg_bin,
                deal,
                presenter,
                product_img,
                narration,
                bgm,
                duration_sec,
                output_mp4,
                work_dir,
            )
            if local_ok:
                diag["video_engine"] = "Open-Source Local Lip-Sync + Product Demo"
            else:
                # Tier 4: Emergency studio slide fallback
                diag["video_engine"] = "Studio Slides Fallback"
                slides = render_deal_slides(deal, work_dir, presenter=presenter, product_img=product_img)
                chrome_overlay = render_branding_chrome_overlay(deal, work_dir)
                compose_video_ffmpeg(
                    ffmpeg_bin,
                    slides,
                    narration,
                    bgm,
                    duration_sec,
                    output_mp4,
                    work_dir,
                    chrome_overlay=chrome_overlay,
                )

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    output_txt.write_text(caption, encoding="utf-8")
    if summary_rows is not None:
        summary_rows.append(diag)
    return output_mp4, output_txt


def write_github_step_summary(rows: list[dict[str, str]]) -> None:
    summary_path = (os.environ.get("GITHUB_STEP_SUMMARY") or "").strip()
    if not summary_path or not rows:
        return
    lines = [
        "### BharatBazaro 9:16 Deal Shorts Render Report",
        "",
        "| ASIN | Lang | Presenter | Product Photo Source | Video Animation Engine | Notes |",
        "| :--- | :--- | :--- | :--- | :--- | :--- |",
    ]
    for r in rows:
        notes = "; ".join(v for k, v in r.items() if k.endswith("_note") and v) or "OK"
        lines.append(
            f"| `{r.get('asin', '')}` | `{r.get('lang', '')}` | {r.get('presenter', '')} | "
            f"{r.get('product_source', '')} | {r.get('video_engine', '')} | {notes} |"
        )
    lines.append("")
    try:
        with open(summary_path, "a", encoding="utf-8") as fh:
            fh.write("\n".join(lines) + "\n")
    except Exception:
        pass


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
    summary_rows: list[dict[str, str]] = []
    for deal in targets:
        target_langs = parse_languages(args.lang, args.langs, args.from_queue, deal.get("default_lang") or "hi")
        video_files: list[str] = []
        for lang in target_langs:
            print(f"[render] Starting {deal['asin']} ({lang}): {deal['title']}")
            mp4_path, txt_path = render_deal(deal, lang, ffmpeg_bin, summary_rows=summary_rows)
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

    write_github_step_summary(summary_rows)
    print(
        f"[summary] Successfully rendered {rendered_count} BharatBazaro short(s): "
        f"{lang_counts['hi']} Hindi, {lang_counts['en']} English."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
