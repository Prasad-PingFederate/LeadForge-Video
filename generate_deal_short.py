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
AI_BUDGET_FILE = DATA_DIR / "ai_budget.json"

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
# Active Gemini API direct video generation model (standalone Veo preview IDs retired Oct 2026)
GEMINI_VIDEO_MODEL = "gemini-omni-1.2-flash"
OPEN_SOURCE_VIDEO_MODEL = (os.environ.get("OPEN_SOURCE_VIDEO_MODEL") or "Wan-AI/Wan2.2-TI2V-5B").strip()
OPEN_SOURCE_VIDEO_FALLBACK_MODELS = (
    "Wan-AI/Wan2.2-TI2V-5B",
    "Wan-AI/Wan2.1-T2V-14B",
    "Lightricks/LTX-Video",
)
DEFAULT_HF_TALKING_SPACES = (
    "Wan-AI/Wan2.2-S2V",
    "vinthony/SadTalker",
)
DEFAULT_AI_VIDEO_PROVIDER_ORDER = "opensource,gemini"
# Hard monthly AI video spending cap defaults (₹900 INR ≈ $9.67 USD @ 93.1 INR/USD live GCP rate)
DEFAULT_AI_BUDGET_INR = 900.0
DEFAULT_AI_BUDGET_USD = 9.67
DEFAULT_INR_PER_USD = 93.1
DEFAULT_AI_VIDEO_DURATION_SEC = 8
DEFAULT_AI_VIDEO_RESOLUTION = "720p"
OMNI_VIDEO_PRICE_PER_SEC_USD: dict[str, float] = {
    "360p": 0.023,
    "720p": 0.070,
    "1080p": 0.104,
    "4k": 0.209,
}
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


def _build_isolated_product_prompt(deal: dict[str, Any]) -> str:
    """Build a strict object-only packshot prompt so image models never draw human faces or models."""
    raw_title = str(deal.get("title") or "").strip()
    low = raw_title.lower()
    object_hint = "consumer product device and retail packaging"
    if any(k in low for k in ("trimmer", "grooming", "shaver", "epilator")):
        object_hint = "cordless electric beard trimmer device with neatly arranged black comb attachments"
    elif any(k in low for k in ("power bank", "charger", "adapter", "cable")):
        object_hint = "sleek portable power bank gadget with USB-C port and battery indicator"
    elif any(k in low for k in ("earbud", "airdopes", "headphone", "neckband", "speaker")):
        object_hint = "wireless earbuds inside open charging case"
    elif any(k in low for k in ("kettle", "cooker", "fryer", "mixer", "iron", "flask", "bottle")):
        object_hint = "modern kitchen or home appliance product"
    elif any(k in low for k in ("serum", "cream", "sunscreen", "cleanser", "moisturizer", "lotion")):
        object_hint = "skincare dropper bottle or cosmetic tube packshot"
    elif any(k in low for k in ("watch", "smartwatch", "band")):
        object_hint = "smartwatch product isolated on stand"
    elif any(k in low for k in ("mouse", "keyboard", "pendrive", "drive", "ssd")):
        object_hint = "sleek computer hardware accessory"

    # Strip gendered nouns that trick image generators into drawing people's faces
    clean_title = re.sub(r"\b(men'?s|women'?s|boys?'?|girls?'?|unisex|grooming)\b", "", raw_title, flags=re.IGNORECASE)
    clean_title = re.sub(r"\s+", " ", clean_title).strip() or raw_title

    return (
        f"Isolated commercial e-commerce packshot photograph of ONLY the physical product object: "
        f"{clean_title} ({object_hint}). Centered neatly on a pure crisp white studio tabletop with soft "
        f"commercial box lighting and gentle contact shadow. Product hardware ONLY — ZERO people, ZERO human faces, "
        f"ZERO portraits, ZERO models, ZERO hands, ZERO text overlays, ZERO logos, ZERO watermarks."
    )


def generate_product_image_with_gemini(deal: dict[str, Any]) -> Image.Image | None:
    api_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    if not api_key:
        return None

    prompt = _build_isolated_product_prompt(deal)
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
    prompt = _build_isolated_product_prompt(deal)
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


def build_direct_video_script(deal: dict[str, Any], lang: str, presenter: dict[str, Any] | None = None) -> str:
    """Ultra-crisp ~10-second spoken dialogue for direct talking saleswoman AI video with native lip-sync."""
    short_title = " ".join(str(deal["title"]).split()[:5])
    price = f"{deal['price']:,}"
    discount = deal["discount"]
    host_name = (presenter or {}).get("name") or "Ananya"
    if lang == "hi":
        return (
            f"हाय दोस्तों, मैं हूँ {host_name}! यह {short_title} आज {discount} पर्सेंट ऑफ पर सिर्फ {price} रुपये में मिल रहा है — "
            f"अभी bharatbazaro.com पर चेक करें!"
        )
    return (
        f"Hey guys, I'm {host_name}! This {short_title} is {discount} percent off today at just {price} rupees — "
        f"grab the link now on bharatbazaro.com!"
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


def get_ai_video_settings() -> dict[str, Any]:
    """Read AI video generation duration, resolution, and monthly ₹/USD hard budget settings from env."""
    raw_rate = (os.environ.get("AI_VIDEO_INR_PER_USD") or "").strip()
    try:
        inr_per_usd = float(raw_rate) if raw_rate else DEFAULT_INR_PER_USD
        if inr_per_usd <= 0:
            inr_per_usd = DEFAULT_INR_PER_USD
    except ValueError:
        inr_per_usd = DEFAULT_INR_PER_USD

    raw_inr = (os.environ.get("AI_VIDEO_MONTHLY_BUDGET_INR") or "").strip()
    raw_usd = (os.environ.get("AI_VIDEO_MONTHLY_BUDGET_USD") or "").strip()

    budget_inr = DEFAULT_AI_BUDGET_INR
    if raw_inr:
        try:
            budget_inr = max(0.0, float(raw_inr))
        except ValueError:
            budget_inr = DEFAULT_AI_BUDGET_INR

    if raw_usd:
        try:
            budget_usd = max(0.0, float(raw_usd))
        except ValueError:
            budget_usd = round(budget_inr / inr_per_usd, 2)
        if not raw_inr:
            budget_inr = round(budget_usd * inr_per_usd, 2)
    else:
        budget_usd = round(budget_inr / inr_per_usd, 2) if raw_inr else DEFAULT_AI_BUDGET_USD

    raw_dur = (os.environ.get("AI_VIDEO_DURATION_SEC") or "").strip()
    try:
        duration_sec = int(raw_dur) if raw_dur else DEFAULT_AI_VIDEO_DURATION_SEC
    except ValueError:
        duration_sec = DEFAULT_AI_VIDEO_DURATION_SEC
    duration_sec = max(3, min(15, duration_sec))

    raw_res = (os.environ.get("AI_VIDEO_RESOLUTION") or DEFAULT_AI_VIDEO_RESOLUTION).strip().lower()
    resolution = raw_res if raw_res in OMNI_VIDEO_PRICE_PER_SEC_USD else DEFAULT_AI_VIDEO_RESOLUTION

    return {
        "duration_sec": duration_sec,
        "resolution": resolution,
        "budget_inr": round(budget_inr, 2),
        "budget_usd": round(budget_usd, 2),
        "inr_per_usd": round(inr_per_usd, 2),
    }


def estimate_omni_video_cost_usd(duration_sec: int, resolution: str) -> float:
    rate = OMNI_VIDEO_PRICE_PER_SEC_USD.get((resolution or "").strip().lower(), OMNI_VIDEO_PRICE_PER_SEC_USD["720p"])
    return round(max(1, int(duration_sec)) * rate, 4)


def _current_budget_month() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m")


def load_ai_budget_state(settings: dict[str, Any] | None = None) -> dict[str, Any]:
    cfg = settings or get_ai_video_settings()
    month = _current_budget_month()
    raw: dict[str, Any] = load_json(AI_BUDGET_FILE, {}) if AI_BUDGET_FILE.exists() else {}
    if not isinstance(raw, dict) or raw.get("month") != month:
        return {
            "month": month,
            "budget_inr": cfg["budget_inr"],
            "budget_usd": cfg["budget_usd"],
            "inr_per_usd": cfg["inr_per_usd"],
            "spent_usd": 0.0,
            "spent_inr": 0.0,
            "videos_generated": 0,
            "alert_80_sent": False,
            "alert_cap_sent": False,
            "history": [],
        }
    spent_usd = round(max(0.0, float(raw.get("spent_usd") or 0.0)), 4)
    return {
        "month": month,
        "budget_inr": cfg["budget_inr"],
        "budget_usd": cfg["budget_usd"],
        "inr_per_usd": cfg["inr_per_usd"],
        "spent_usd": spent_usd,
        "spent_inr": round(spent_usd * cfg["inr_per_usd"], 2),
        "videos_generated": int(raw.get("videos_generated") or 0),
        "alert_80_sent": bool(raw.get("alert_80_sent")),
        "alert_cap_sent": bool(raw.get("alert_cap_sent")),
        "history": raw.get("history") if isinstance(raw.get("history"), list) else [],
    }


def save_ai_budget_state(state: dict[str, Any]) -> None:
    AI_BUDGET_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp_file = AI_BUDGET_FILE.with_suffix(".json.tmp")
    tmp_file.write_text(json.dumps(state, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    tmp_file.replace(AI_BUDGET_FILE)


def send_telegram_budget_alert(message: str) -> bool:
    token = (os.environ.get("TELEGRAM_BOT_TOKEN") or "").strip()
    chat_id = (
        os.environ.get("TELEGRAM_STAGING_CHAT_ID")
        or os.environ.get("ADMIN_CHAT_ID")
        or ""
    ).strip()
    if not token or not chat_id:
        print(f"[budget-alert] (Telegram not configured) {message}")
        return False
    try:
        resp = requests.post(
            f"https://api.telegram.org/bot{token}/sendMessage",
            json={
                "chat_id": chat_id,
                "text": message,
                "disable_web_page_preview": True,
            },
            timeout=15,
        )
        if resp.status_code == 200:
            print("[budget-alert] Sent Telegram budget notification.")
            return True
        print(f"[warn] Telegram budget alert HTTP {resp.status_code}: {resp.text[:120]}")
    except Exception as exc:
        print(f"[warn] Telegram budget alert error: {exc}")
    return False


def check_ai_video_budget(est_cost_usd: float, settings: dict[str, Any] | None = None) -> tuple[bool, str, dict[str, Any]]:
    """
    Pre-flight hard guard BEFORE any paid Gemini Omni video API call.
    Blocks the call whenever spent_usd + est_cost_usd exceeds the configured ₹101 ($1.18) monthly cap.
    """
    cfg = settings or get_ai_video_settings()
    state = load_ai_budget_state(cfg)
    spent_usd = float(state["spent_usd"])
    budget_usd = float(state["budget_usd"])
    budget_inr = float(state["budget_inr"])
    inr_per_usd = float(state["inr_per_usd"])
    projected_usd = round(spent_usd + est_cost_usd, 4)

    if projected_usd > budget_usd + 1e-9:
        spent_inr = round(spent_usd * inr_per_usd, 1)
        next_inr = round(est_cost_usd * inr_per_usd, 1)
        reason = (
            f"Hard budget cap reached: spent ${spent_usd:.2f} (₹{spent_inr:.0f}) + "
            f"next ${est_cost_usd:.2f} (₹{next_inr:.0f}) > limit ${budget_usd:.2f} (₹{budget_inr:.0f})"
        )
        print(f"[budget] BLOCKED paid AI video call — {reason}")
        if not state.get("alert_cap_sent"):
            state["alert_cap_sent"] = True
            save_ai_budget_state(state)
            send_telegram_budget_alert(
                f"🛑 BharatBazaro AI Video Budget Cap Reached ({state['month']})\n\n"
                f"• Monthly Spend: ${spent_usd:.2f} / ${budget_usd:.2f} (₹{spent_inr:.0f} / ₹{budget_inr:.0f})\n"
                f"• Paid AI Videos Generated: {state['videos_generated']}\n"
                f"• Blocked Next Clip: ${est_cost_usd:.2f} (₹{next_inr:.0f})\n\n"
                f"Paid Gemini video calls are automatically paused for this month so you will NOT be charged extra. "
                f"Remaining shorts will use the free clean motion fallback."
            )
        return False, reason, state
    return True, "", state


def record_ai_video_spend(
    est_cost_usd: float,
    deal: dict[str, Any],
    lang: str,
    duration_sec: int,
    resolution: str,
    settings: dict[str, Any] | None = None,
) -> dict[str, Any]:
    cfg = settings or get_ai_video_settings()
    state = load_ai_budget_state(cfg)
    inr_per_usd = float(state["inr_per_usd"])
    budget_usd = float(state["budget_usd"])
    budget_inr = float(state["budget_inr"])

    new_spent_usd = round(float(state["spent_usd"]) + est_cost_usd, 4)
    new_spent_inr = round(new_spent_usd * inr_per_usd, 2)
    state["spent_usd"] = new_spent_usd
    state["spent_inr"] = new_spent_inr
    state["videos_generated"] = int(state.get("videos_generated") or 0) + 1
    history = list(state.get("history") or [])
    history.append(
        {
            "timestamp_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "asin": deal.get("asin", ""),
            "lang": lang,
            "model": GEMINI_VIDEO_MODEL,
            "duration_sec": duration_sec,
            "resolution": resolution,
            "cost_usd": round(est_cost_usd, 4),
            "cost_inr": round(est_cost_usd * inr_per_usd, 2),
        }
    )
    state["history"] = history[-50:]

    pct_used = (new_spent_usd / budget_usd * 100.0) if budget_usd > 0 else 100.0
    if pct_used >= 80.0 and not state.get("alert_80_sent"):
        state["alert_80_sent"] = True
        save_ai_budget_state(state)
        remaining_usd = max(0.0, round(budget_usd - new_spent_usd, 2))
        remaining_inr = round(remaining_usd * inr_per_usd, 0)
        send_telegram_budget_alert(
            f"⚠️ BharatBazaro AI Video Budget Alert ({pct_used:.0f}% Used)\n\n"
            f"• Monthly Spend: ${new_spent_usd:.2f} / ${budget_usd:.2f} (₹{new_spent_inr:.0f} / ₹{budget_inr:.0f})\n"
            f"• Remaining: ${remaining_usd:.2f} (₹{remaining_inr:.0f})\n"
            f"• Paid AI Videos Generated: {state['videos_generated']}\n\n"
            f"Auto-stop is active: paid calls will automatically halt before exceeding ₹{budget_inr:.0f} (${budget_usd:.2f})."
        )
    else:
        save_ai_budget_state(state)
    return state


def generate_talking_video_with_gemini(
    deal: dict[str, Any],
    presenter: dict[str, Any],
    product_img: Image.Image | None,
    script: str,
    lang: str,
    work_dir: Path,
    diag: dict[str, str] | None = None,
) -> Path | None:
    """
    Directly create a genuine 9:16 talking Indian saleswoman video via Gemini Omni Flash
    (Interactions API text-to-video — NO static image distortion, real native lip-sync, hand gestures, and product demo).
    Enforces the monthly ₹101 ($1.18 USD) hard spending cap BEFORE making any paid API request.
    """
    paid_key = (os.environ.get("GEMINI_PAID_API") or "").strip()
    api_key = paid_key or (os.environ.get("GEMINI_API_KEY") or "").strip()
    key_source = "GEMINI_PAID_API" if paid_key else "GEMINI_API_KEY"
    if not api_key or (os.environ.get("ENABLE_AI_VIDEO") or "true").strip().lower() in {"0", "false", "no"}:
        if diag is not None:
            diag["omni_note"] = "Missing GEMINI_PAID_API / GEMINI_API_KEY" if not api_key else "Disabled via ENABLE_AI_VIDEO"
        return None

    cfg = get_ai_video_settings()
    duration_sec = int(cfg["duration_sec"])
    resolution = str(cfg["resolution"])
    est_cost_usd = estimate_omni_video_cost_usd(duration_sec, resolution)

    allowed, block_reason, _budget_state = check_ai_video_budget(est_cost_usd, settings=cfg)
    if not allowed:
        if diag is not None:
            diag["omni_note"] = block_reason
        return None

    direct_script = build_direct_video_script(deal, lang, presenter=presenter)
    lang_label = "natural conversational Hindi" if lang == "hi" else "natural warm Indian English"
    director_prompt = (
        f"Authentic 9:16 vertical smartphone UGC product review video filmed in warm natural window daylight inside a cozy modern Indian home. "
        f"A friendly 25-year-old Indian woman presenter ({presenter['name']}) wearing casual everyday attire looks straight into the phone camera, "
        f"smiling warmly and speaking directly to the viewer in {lang_label} with crisp, natural synchronized lip movements, blinking, expressive eyebrows, "
        f"and lively hand gestures. She holds up a real {deal['title']} in her hand, gently tilts and showcases the product toward the camera lens so viewers clearly see it, "
        f"and enthusiastically says: \"{direct_script}\" "
        f"Natural slight handheld smartphone movement, real skin texture, clear recorded human voice audio, single continuous take, "
        f"no on-screen text, no captions, no watermarks, no camera cuts."
    )

    headers = {
        "x-goog-api-key": api_key,
        "Content-Type": "application/json",
        "User-Agent": "aistudio-build",
    }
    base_url = "https://generativelanguage.googleapis.com/v1beta/interactions"
    duration_token = f"{duration_sec}s"

    # Attempt 1: Pure Direct Text-to-Video (configured duration/resolution, synchronous)
    # Attempt 2: Pure Direct Text-to-Video (configured duration/resolution, async background polling)
    attempts: list[tuple[str, dict[str, Any], int]] = [
        (
            f"Direct {duration_token} {resolution} Text-to-Video (sync)",
            {
                "model": GEMINI_VIDEO_MODEL,
                "input": director_prompt,
                "background": False,
                "store": False,
                "stream": False,
                "response_format": {
                    "type": "video",
                    "aspect_ratio": "9:16",
                    "duration": duration_token,
                    "resolution": resolution,
                },
            },
            240,
        ),
        (
            f"Direct {duration_token} {resolution} Text-to-Video (async)",
            {
                "model": GEMINI_VIDEO_MODEL,
                "input": director_prompt,
                "background": True,
                "store": True,
                "stream": False,
                "response_format": {
                    "type": "video",
                    "aspect_ratio": "9:16",
                    "duration": duration_token,
                    "resolution": resolution,
                },
            },
            90,
        ),
    ]

    last_err = ""
    for label, payload, req_timeout in attempts:
        try:
            print(
                f"[video] Requesting {label} via {GEMINI_VIDEO_MODEL} "
                f"({presenter['name']}, {lang}, key={key_source}, est. ${est_cost_usd:.2f} / ₹{est_cost_usd * cfg['inr_per_usd']:.0f})..."
            )
            resp = requests.post(base_url, json=payload, headers=headers, timeout=req_timeout)
            if resp.status_code not in (200, 201, 202):
                err_detail = ""
                try:
                    err_json = resp.json()
                    err_detail = str((err_json.get("error") or {}).get("message") or resp.text)[:160]
                except Exception:
                    err_detail = resp.text[:160]
                last_err = f"{GEMINI_VIDEO_MODEL} HTTP {resp.status_code}: {err_detail}"
                print(f"[warn] {label} failed — {last_err}")
                # Do not retry auth / billing / permission failures
                if resp.status_code in (401, 403, 404, 429):
                    break
                continue

            body = resp.json()
            interaction_id = body.get("id") or body.get("name")
            video_part = _extract_interaction_video_part(body)

            deadline = time.time() + 260
            while video_part is None and interaction_id and time.time() < deadline:
                status = str(body.get("status") or "").strip().lower()
                if status in {"failed", "cancelled", "canceled", "error"}:
                    last_err = f"{GEMINI_VIDEO_MODEL} status={status}: {str(body.get('error') or '')[:140]}"
                    print(f"[warn] {last_err}")
                    break
                if status in {"completed", "complete", "succeeded", "idle"}:
                    break
                time.sleep(8)
                poll_resp = requests.get(f"{base_url}/{interaction_id}", headers=headers, timeout=60)
                if poll_resp.status_code != 200:
                    last_err = f"{GEMINI_VIDEO_MODEL} poll HTTP {poll_resp.status_code}"
                    print(f"[warn] {last_err}: {poll_resp.text[:180]}")
                    break
                body = poll_resp.json()
                video_part = _extract_interaction_video_part(body)

            if not video_part:
                if not last_err:
                    last_err = f"{GEMINI_VIDEO_MODEL} returned no video payload (status={body.get('status')})"
                print(f"[warn] {last_err}")
                continue

            out_mp4 = work_dir / "ai_presenter_gemini.mp4"
            if video_part.get("data"):
                out_mp4.write_bytes(base64.b64decode(video_part["data"]))
            elif video_part.get("uri"):
                dl = requests.get(video_part["uri"], headers={"x-goog-api-key": api_key, "User-Agent": "aistudio-build"}, timeout=120)
                if dl.status_code != 200 or len(dl.content) < 16384:
                    last_err = f"{GEMINI_VIDEO_MODEL} video URI download HTTP {dl.status_code}"
                    print(f"[warn] {last_err}")
                    continue
                out_mp4.write_bytes(dl.content)
            else:
                continue

            if out_mp4.exists() and out_mp4.stat().st_size > 16384:
                updated_budget = record_ai_video_spend(
                    est_cost_usd,
                    deal=deal,
                    lang=lang,
                    duration_sec=duration_sec,
                    resolution=resolution,
                    settings=cfg,
                )
                print(
                    f"[video] Generated direct real talking saleswoman video via {GEMINI_VIDEO_MODEL} "
                    f"({out_mp4.stat().st_size // 1024} KB) | Monthly spend: "
                    f"${updated_budget['spent_usd']:.2f}/${updated_budget['budget_usd']:.2f} "
                    f"(₹{updated_budget['spent_inr']:.0f}/₹{updated_budget['budget_inr']:.0f})"
                )
                if diag is not None:
                    diag["video_engine"] = f"Direct AI Video ({GEMINI_VIDEO_MODEL} {duration_token} {resolution})"
                    diag["omni_note"] = (
                        f"Spent ${est_cost_usd:.2f} (Monthly: ${updated_budget['spent_usd']:.2f}/"
                        f"${updated_budget['budget_usd']:.2f} ≈ ₹{updated_budget['spent_inr']:.0f}/₹{updated_budget['budget_inr']:.0f})"
                    )
                return out_mp4
        except Exception as exc:
            last_err = f"{GEMINI_VIDEO_MODEL} exception: {str(exc)[:140]}"
            print(f"[warn] {label} failed: {exc}")

    if diag is not None and last_err:
        diag["omni_note"] = last_err
    return None


def get_ai_video_provider_order() -> list[str]:
    """
    Determine AI video engine priority. Defaults to 'opensource,gemini' so FREE open-source
    talking-head/video models run first and preserve the paid ₹101 Gemini budget.
    """
    raw = (os.environ.get("AI_VIDEO_PROVIDER_ORDER") or DEFAULT_AI_VIDEO_PROVIDER_ORDER).strip().lower()
    order: list[str] = []
    for token in raw.split(","):
        item = token.strip()
        if item in {"opensource", "gemini"} and item not in order:
            order.append(item)
    return order or ["opensource", "gemini"]


def _extract_gradio_video_ref(result: Any) -> str | None:
    if isinstance(result, str):
        return result if result.strip() else None
    if isinstance(result, dict):
        for key in ("video", "path", "url", "name"):
            val = result.get(key)
            if isinstance(val, str) and val.strip():
                return val.strip()
            if isinstance(val, dict):
                nested = _extract_gradio_video_ref(val)
                if nested:
                    return nested
    if isinstance(result, (list, tuple)):
        for item in result:
            found = _extract_gradio_video_ref(item)
            if found and (found.lower().endswith((".mp4", ".webm", ".mov")) or "http" in found or Path(found).exists()):
                return found
    return None


def _select_gradio_talking_endpoint(api_info: dict[str, Any]) -> tuple[str | None, dict[str, Any]]:
    """
    Inspect a Gradio Space API schema and pick the endpoint that accepts BOTH an image
    and an audio file (for Speech-to-Video / Talking-Head lip-sync models).
    """
    endpoints: list[tuple[str, dict[str, Any]]] = []
    named = api_info.get("named_endpoints") if isinstance(api_info, dict) else None
    if isinstance(named, dict):
        for name, spec in named.items():
            if isinstance(spec, dict):
                endpoints.append((str(name), spec))
    unnamed = api_info.get("unnamed_endpoints") if isinstance(api_info, dict) else None
    if isinstance(unnamed, dict):
        for name, spec in unnamed.items():
            if isinstance(spec, dict):
                endpoints.append((str(name), spec))

    for ep_name, spec in endpoints:
        params = spec.get("parameters") or []
        if not isinstance(params, list) or not params:
            continue
        img_param = None
        aud_param = None
        prompt_param = None
        for p in params:
            if not isinstance(p, dict):
                continue
            pname = str(p.get("parameter_name") or p.get("label") or "").lower()
            comp = str(p.get("component") or "").lower()
            if img_param is None and (
                "image" in comp
                or any(tok in pname for tok in ("image", "img", "portrait", "source_image", "avatar", "face"))
            ):
                img_param = p
            elif aud_param is None and (
                "audio" in comp
                or any(tok in pname for tok in ("audio", "speech", "voice", "driven_audio", "wav"))
            ):
                aud_param = p
            elif prompt_param is None and ("text" in comp or "prompt" in pname):
                prompt_param = p
        if img_param and aud_param:
            return ep_name, {
                "params": params,
                "img_param": img_param,
                "aud_param": aud_param,
                "prompt_param": prompt_param,
            }
    return None, {}


def _prepare_short_wav_for_space(ffmpeg_bin: str, narration: Path, work_dir: Path, max_sec: float = 12.0) -> Path | None:
    wav_path = work_dir / "space_voice_16k.wav"
    cmd = [
        ffmpeg_bin,
        "-y",
        "-i",
        str(narration),
        "-t",
        f"{max_sec:.2f}",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "pcm_s16le",
        str(wav_path),
    ]
    try:
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        if wav_path.exists() and wav_path.stat().st_size > 4096:
            return wav_path
    except Exception:
        pass
    return None


def generate_talking_video_with_hf_spaces(
    ffmpeg_bin: str,
    deal: dict[str, Any],
    presenter: dict[str, Any],
    narration: Path | None,
    lang: str,
    work_dir: Path,
    diag: dict[str, str] | None = None,
) -> Path | None:
    """
    Tier 1A (FREE ₹0): Open-source Audio-Driven Talking Saleswoman via Hugging Face ZeroGPU Spaces
    (e.g. Wan-AI/Wan2.2-S2V, vinthony/SadTalker) using our presenter portrait + Hindi/English voiceover
    for genuine lip-sync and head motion without spending Gemini paid budget.
    """
    if (os.environ.get("ENABLE_OPENSOURCE_VIDEO") or "true").strip().lower() in {"0", "false", "no"}:
        return None
    if (os.environ.get("ENABLE_HF_SPACES") or "true").strip().lower() in {"0", "false", "no"}:
        return None

    presenter_img = presenter.get("image_path")
    if not presenter_img or not Path(presenter_img).exists() or not narration or not narration.exists():
        return None

    try:
        from gradio_client import Client, handle_file  # type: ignore
    except Exception:
        if diag is not None:
            diag["opensource_space_note"] = "gradio_client not installed"
        return None

    wav_path = _prepare_short_wav_for_space(ffmpeg_bin, narration, work_dir, max_sec=12.0)
    if not wav_path:
        return None

    raw_spaces = (os.environ.get("HF_TALKING_SPACES") or "").strip()
    spaces = [s.strip() for s in raw_spaces.split(",") if s.strip()] if raw_spaces else list(DEFAULT_HF_TALKING_SPACES)
    hf_token = (os.environ.get("HF_TOKEN") or "").strip() or None
    space_timeout = max(20, min(180, int(os.environ.get("HF_SPACE_TIMEOUT_SEC") or "45")))

    prompt_text = (
        f"Friendly young Indian woman presenter ({presenter['name']}) speaking naturally into a smartphone camera "
        f"in warm window daylight, explaining a great deal on {deal['title']} with lively facial expressions and head gestures."
    )

    last_err = ""
    for space_id in spaces:
        result_box: dict[str, Any] = {}
        active_refs: dict[str, Any] = {}

        def _invoke_space(target_space: str = space_id) -> None:
            client = None
            try:
                client = Client(target_space, token=hf_token, verbose=False)
                active_refs["client"] = client
                api_info = client.view_api(return_format="dict")
                ep_name, meta = _select_gradio_talking_endpoint(api_info)
                if not ep_name:
                    result_box["error"] = f"{target_space}: no image+audio endpoint found"
                    return

                img_key = meta["img_param"].get("parameter_name")
                aud_key = meta["aud_param"].get("parameter_name")
                prompt_key = meta["prompt_param"].get("parameter_name") if meta.get("prompt_param") else None

                kwargs: dict[str, Any] = {}
                can_use_kwargs = bool(img_key and aud_key)
                if can_use_kwargs:
                    for p in meta["params"]:
                        pname = p.get("parameter_name")
                        if not pname:
                            continue
                        if pname == img_key:
                            kwargs[pname] = handle_file(str(presenter_img))
                        elif pname == aud_key:
                            kwargs[pname] = handle_file(str(wav_path))
                        elif prompt_key and pname == prompt_key:
                            kwargs[pname] = prompt_text
                        elif p.get("parameter_has_default"):
                            kwargs[pname] = p.get("parameter_default")

                if hasattr(client, "submit"):
                    if ep_name.startswith("/"):
                        job = client.submit(api_name=ep_name, **kwargs) if can_use_kwargs else client.submit(
                            handle_file(str(presenter_img)),
                            handle_file(str(wav_path)),
                            api_name=ep_name,
                        )
                    else:
                        job = client.submit(fn_index=int(ep_name), **kwargs) if (can_use_kwargs and ep_name.isdigit()) else client.submit(
                            handle_file(str(presenter_img)),
                            handle_file(str(wav_path)),
                        )
                    active_refs["job"] = job
                    pred = job.result(timeout=space_timeout)
                elif ep_name.startswith("/"):
                    pred = client.predict(api_name=ep_name, **kwargs) if can_use_kwargs else client.predict(
                        handle_file(str(presenter_img)),
                        handle_file(str(wav_path)),
                        api_name=ep_name,
                    )
                else:
                    pred = client.predict(fn_index=int(ep_name), **kwargs) if (can_use_kwargs and ep_name.isdigit()) else client.predict(
                        handle_file(str(presenter_img)),
                        handle_file(str(wav_path)),
                    )
                result_box["result"] = pred
            except Exception as exc:
                result_box["error"] = f"{target_space}: {str(exc)[:140]}"
            finally:
                if client is not None and hasattr(client, "close"):
                    try:
                        client.close()
                    except Exception:
                        pass

        import threading

        print(f"[video] Trying FREE open-source talking Space ({space_id}, {presenter['name']}, {lang})...")
        worker = threading.Thread(target=_invoke_space, daemon=True)
        worker.start()
        worker.join(timeout=space_timeout)
        if worker.is_alive():
            job = active_refs.get("job")
            if job is not None and hasattr(job, "cancel"):
                try:
                    job.cancel()
                except Exception:
                    pass
            client = active_refs.get("client")
            if client is not None and hasattr(client, "close"):
                try:
                    client.close()
                except Exception:
                    pass
            last_err = f"{space_id}: timed out after {space_timeout}s"
            print(f"[info] {last_err}")
            continue
        if result_box.get("error"):
            last_err = str(result_box["error"])
            print(f"[info] {last_err}")
            continue

        video_ref = _extract_gradio_video_ref(result_box.get("result"))
        if not video_ref:
            last_err = f"{space_id}: returned no video file"
            print(f"[info] {last_err}")
            continue

        out_mp4 = work_dir / "ai_presenter_hf_space.mp4"
        try:
            if video_ref.startswith(("http://", "https://")):
                dl = requests.get(video_ref, timeout=90)
                if dl.status_code == 200 and len(dl.content) > 16384:
                    out_mp4.write_bytes(dl.content)
            else:
                src_path = Path(video_ref)
                if src_path.exists() and src_path.stat().st_size > 16384:
                    shutil.copy2(src_path, out_mp4)
        except Exception as exc:
            last_err = f"{space_id} download error: {str(exc)[:100]}"
            continue

        if out_mp4.exists() and out_mp4.stat().st_size > 16384:
            print(f"[video] Generated FREE open-source talking video via HF Space {space_id} ({out_mp4.stat().st_size // 1024} KB)")
            if diag is not None:
                diag["video_engine"] = f"Open-Source Talking Space ({space_id})"
                diag["opensource_space_note"] = f"FREE ₹0 via {space_id}"
            return out_mp4

    if diag is not None and last_err:
        diag["opensource_space_note"] = last_err
    return None


def generate_talking_video_with_opensource_hf(
    deal: dict[str, Any],
    presenter: dict[str, Any],
    product_img: Image.Image | None,
    work_dir: Path,
    diag: dict[str, str] | None = None,
) -> Path | None:
    """
    Tier 1B (FREE HF Monthly Credits): Open-source direct Text-to-Video via Hugging Face
    Inference Providers (Wan2.2-TI2V-5B / Wan2.1-T2V-14B / LTX-Video via InferenceClient).
    """
    if (os.environ.get("ENABLE_OPENSOURCE_VIDEO") or "true").strip().lower() in {"0", "false", "no"}:
        return None
    hf_token = (os.environ.get("HF_TOKEN") or "").strip()
    if not hf_token:
        if diag is not None:
            diag["hf_note"] = "Skipped HF InferenceClient (HF_TOKEN not set)"
        return None

    prompt = (
        f"Vertical 9:16 smartphone UGC product review video in soft natural daylight inside a modern Indian home. "
        f"A friendly 25-year-old Indian woman ({presenter['name']}) smiles warmly and talks enthusiastically into the camera "
        f"with natural lip movements, blinking, and expressive hand gestures while holding up and showing "
        f"a {deal['title']} toward the lens. Natural handheld motion, realistic skin texture, no on-screen text."
    )

    candidate_models: list[str] = []
    for m in (OPEN_SOURCE_VIDEO_MODEL, *OPEN_SOURCE_VIDEO_FALLBACK_MODELS):
        if m and m not in candidate_models:
            candidate_models.append(m)

    last_err = ""
    # Path 1: Official huggingface_hub.InferenceClient (supports provider="auto" -> fal-ai / replicate / novita / wavespeed)
    try:
        from huggingface_hub import InferenceClient  # type: ignore

        hf_provider = (os.environ.get("HF_VIDEO_PROVIDER") or "auto").strip() or "auto"
        client = InferenceClient(provider=hf_provider, api_key=hf_token, timeout=220)
        for model_id in candidate_models:
            try:
                print(f"[video] Trying open-source video via HF InferenceClient ({model_id}, provider={hf_provider})...")
                video_obj = client.text_to_video(prompt=prompt, model=model_id)
                video_bytes = video_obj if isinstance(video_obj, (bytes, bytearray)) else video_obj.read()
                if video_bytes and len(video_bytes) > 16384:
                    out_mp4 = work_dir / "ai_presenter_opensource.mp4"
                    out_mp4.write_bytes(bytes(video_bytes))
                    print(
                        f"[video] Generated FREE open-source video via {model_id} "
                        f"({out_mp4.stat().st_size // 1024} KB)"
                    )
                    if diag is not None:
                        diag["video_engine"] = f"Open-Source Direct Video ({model_id})"
                        diag["hf_note"] = f"FREE HF credits via {model_id} ({hf_provider})"
                    return out_mp4
            except Exception as exc:
                last_err = f"HF {model_id}: {str(exc)[:140]}"
                print(f"[info] {last_err}")
    except ImportError:
        # Path 2: Lightweight direct HTTP fallback when huggingface_hub isn't installed
        for model_id in candidate_models:
            try:
                url = f"https://router.huggingface.co/hf-inference/models/{model_id}"
                print(f"[video] Trying open-source direct text-to-video ({model_id})...")
                resp = requests.post(
                    url,
                    headers={"Authorization": f"Bearer {hf_token}", "Content-Type": "application/json"},
                    json={"inputs": prompt},
                    timeout=180,
                )
                if resp.status_code == 200 and len(resp.content) > 16384 and "video" in (resp.headers.get("content-type") or ""):
                    out_mp4 = work_dir / "ai_presenter_opensource.mp4"
                    out_mp4.write_bytes(resp.content)
                    print(f"[video] Generated open-source video via {model_id} ({len(resp.content) // 1024} KB)")
                    if diag is not None:
                        diag["video_engine"] = f"Open-Source Direct Video ({model_id})"
                        diag["hf_note"] = f"FREE HF router via {model_id}"
                    return out_mp4
                last_err = f"HF {model_id} HTTP {resp.status_code}"
                print(f"[info] {last_err}")
            except Exception as exc:
                last_err = f"HF {model_id}: {str(exc)[:120]}"
                print(f"[info] {last_err}")

    if diag is not None and last_err:
        diag["hf_note"] = last_err
    return None


def render_clean_motion_showcase_video(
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
    Clean, zero-artifact broadcast showcase fallback (when cloud AI video APIs are unavailable/unbilled).
    NEVER draws fake mouth ovals or eye overlays on human faces — renders crisp smooth camera motion,
    floating real isolated product showcase, Act 2 full-screen product spotlight + untouched presenter PiP,
    live voice-reactive waveform, and studio female voiceover.
    """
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
    return output_mp4.exists() and output_mp4.stat().st_size > 16384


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

        ai_video: Path | None = None
        direct_narration: Path | None = None
        provider_order = get_ai_video_provider_order()
        print(f"[video] AI provider order: {' -> '.join(provider_order)}")

        for provider in provider_order:
            if ai_video is not None:
                break
            if provider == "opensource":
                # Tier 1A (FREE ₹0): Audio-driven talking-head open-source HF ZeroGPU Spaces (Wan2.2-S2V / SadTalker)
                direct_narration = direct_narration or synthesize_voiceover(
                    build_direct_video_script(deal, lang, presenter=presenter), deal, lang, work_dir
                )
                ai_video = generate_talking_video_with_hf_spaces(
                    ffmpeg_bin, deal, presenter, direct_narration, lang, work_dir, diag=diag
                )
                # Tier 1B (FREE HF Credits): Open-source direct Text-to-Video via HF InferenceClient (Wan2.2 / LTX-Video)
                if ai_video is None:
                    ai_video = generate_talking_video_with_opensource_hf(deal, presenter, product_img, work_dir, diag=diag)
            elif provider == "gemini":
                # Tier 2 (Paid ₹101 Hard Cap): Direct Gemini Omni Flash Text-to-Video (native lip-sync + hand gestures)
                ai_video = generate_talking_video_with_gemini(deal, presenter, product_img, script, lang, work_dir, diag=diag)

        if ai_video is not None:
            hud_overlay = render_ai_video_hud_overlay(deal, presenter, product_img, work_dir)
            if has_audio_stream(ai_video):
                narration = None
            else:
                narration = direct_narration or synthesize_voiceover(
                    build_direct_video_script(deal, lang, presenter=presenter), deal, lang, work_dir
                )
            compose_ai_video_ffmpeg(ffmpeg_bin, ai_video, hud_overlay, narration, bgm, output_mp4)
        else:
            # Tier 3: Clean, zero-artifact studio showcase fallback (NO fake mouth/eye painting!)
            diag["video_engine"] = "Clean Studio Motion Fallback (Direct AI Video unavailable)"
            narration = synthesize_voiceover(script, deal, lang, work_dir)
            duration_sec = probe_duration(ffmpeg_bin, narration) if narration else 15.0
            render_clean_motion_showcase_video(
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

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    output_txt.write_text(caption, encoding="utf-8")
    if summary_rows is not None:
        summary_rows.append(diag)
    return output_mp4, output_txt


def write_github_step_summary(rows: list[dict[str, str]]) -> None:
    summary_path = (os.environ.get("GITHUB_STEP_SUMMARY") or "").strip()
    if not summary_path or not rows:
        return
    budget = load_ai_budget_state()
    lines = [
        "### BharatBazaro 9:16 Deal Shorts Render Report",
        "",
        (
            f"**Monthly AI Video Budget ({budget['month']}):** "
            f"`${budget['spent_usd']:.2f} / ${budget['budget_usd']:.2f}` "
            f"(`₹{budget['spent_inr']:.0f} / ₹{budget['budget_inr']:.0f}` hard cap, "
            f"{budget['videos_generated']} paid AI video(s) rendered)"
        ),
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


def parse_lang_plan(plan_arg: str, max_videos: int = 0) -> list[str]:
    """
    Parse a daily language quota plan such as 'hi:2,en:1' or 'hi,hi,en'
    into an ordered list of video language slots (e.g. ['hi', 'hi', 'en']).
    """
    slots: list[str] = []
    for raw_token in (plan_arg or "").split(","):
        token = raw_token.strip().lower()
        if not token:
            continue
        if ":" in token:
            lang_code, count_str = token.split(":", 1)
            lang_code = lang_code.strip()
            if lang_code not in {"hi", "en"}:
                continue
            try:
                count = max(0, int(count_str.strip()))
            except ValueError:
                count = 1
            slots.extend([lang_code] * count)
        elif token in {"hi", "en"}:
            slots.append(token)
    if max_videos > 0 and slots:
        if len(slots) >= max_videos:
            return slots[:max_videos]
        # Repeat pattern cleanly if user manually asks for more than len(slots)
        base = list(slots)
        while len(slots) < max_videos:
            slots.append(base[len(slots) % len(base)])
    return slots


def main() -> int:
    parser = argparse.ArgumentParser(description="Render 9:16 BharatBazaro Deal Shorts")
    parser.add_argument("--from-queue", action="store_true", help="Render top eligible deals from queue/curated list")
    parser.add_argument("--asin", type=str, default="", help="Render a specific ASIN")
    parser.add_argument("--lang", type=str, default="", choices=["", "en", "hi"], help="Render a single narration language")
    parser.add_argument(
        "--langs",
        type=str,
        default="",
        help="Comma-separated narration languages per deal (e.g. hi,en)",
    )
    parser.add_argument(
        "--lang-plan",
        type=str,
        default="",
        help="Daily language quota across queue deals (e.g. hi:2,en:1 for 2 Hindi + 1 English = 3 videos total)",
    )
    parser.add_argument("--max-deals", type=int, default=3, help="Maximum number of deals to render")
    parser.add_argument("--max-videos", type=int, default=0, help="Hard cap on total videos rendered in this run")
    parser.add_argument("--force", action="store_true", help="Re-render deals even if rendered within last 7 days")
    args = parser.parse_args()

    deals = load_all_deals()
    if not deals:
        print("[info] No deals found in data/deal_queue.json or data/curated_deals.json.")
        return 0

    rendered_state: dict[str, Any] = load_json(RENDERED_ASINS_FILE, {})
    now_epoch = int(time.time())
    ffmpeg_bin = find_ffmpeg()

    plan_slots = parse_lang_plan(args.lang_plan, max_videos=max(0, args.max_videos)) if args.lang_plan.strip() else []
    needed_deals = len(plan_slots) if plan_slots else max(1, args.max_deals)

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
            if len(targets) >= needed_deals:
                break

    if not targets:
        print("[info] All deals in queue were already rendered within the last 7 days. Pass --force to re-render.")
        return 0

    # Build ordered (deal, lang) render jobs
    render_jobs: list[tuple[dict[str, Any], str]] = []
    if plan_slots and not args.asin:
        seen_pairs: set[tuple[str, str]] = set()
        for idx, lang in enumerate(plan_slots):
            deal = targets[idx % len(targets)]
            pair = (deal["asin"], lang)
            if pair in seen_pairs:
                # Try to find another target deal not yet rendered in this language
                alt = next((d for d in targets if (d["asin"], lang) not in seen_pairs), None)
                if alt is None:
                    continue
                deal = alt
                pair = (deal["asin"], lang)
            seen_pairs.add(pair)
            render_jobs.append((deal, lang))
    else:
        for deal in targets:
            target_langs = parse_languages(args.lang, args.langs, args.from_queue, deal.get("default_lang") or "hi")
            for lang in target_langs:
                if args.max_videos > 0 and len(render_jobs) >= args.max_videos:
                    break
                render_jobs.append((deal, lang))
            if args.max_videos > 0 and len(render_jobs) >= args.max_videos:
                break

    rendered_count = 0
    lang_counts = {"hi": 0, "en": 0}
    summary_rows: list[dict[str, str]] = []
    per_deal_results: dict[str, dict[str, Any]] = {}

    for deal, lang in render_jobs:
        print(f"[render] Starting {deal['asin']} ({lang}): {deal['title']}")
        mp4_path, txt_path = render_deal(deal, lang, ffmpeg_bin, summary_rows=summary_rows)
        rendered_count += 1
        lang_counts[lang] = lang_counts.get(lang, 0) + 1
        print(f"[done] Rendered {mp4_path} and {txt_path}")

        asin = deal["asin"]
        bucket = per_deal_results.setdefault(asin, {"deal": deal, "languages": [], "video_files": []})
        if lang not in bucket["languages"]:
            bucket["languages"].append(lang)
        bucket["video_files"].append(mp4_path.name)

        now_dt = datetime.now(timezone.utc)
        deal_diags = [r for r in summary_rows if r.get("asin") == asin]
        last_diag = deal_diags[-1] if deal_diags else {}
        diag_notes = "; ".join(v for k, v in last_diag.items() if k.endswith("_note") and v)
        rendered_state[asin] = {
            "rendered_at_epoch": int(now_dt.timestamp()),
            "rendered_at_iso": now_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "title": deal["title"],
            "languages": list(bucket["languages"]),
            "video_file": bucket["video_files"][-1],
            "video_files": list(bucket["video_files"]),
            "video_engine": last_diag.get("video_engine", ""),
            "product_source": last_diag.get("product_source", ""),
            "api_notes": diag_notes or "OK",
        }
        save_rendered_state(rendered_state)

    write_github_step_summary(summary_rows)
    print(
        f"[summary] Successfully rendered {rendered_count} BharatBazaro short(s): "
        f"{lang_counts['hi']} Hindi, {lang_counts['en']} English."
    )
    return 0


if __name__ == "__main__":
    exit_code = main()
    # Flush all logs and exit immediately so lingering gradio_client/ThreadPoolExecutor
    # background threads cannot hang GitHub Actions after rendering completes.
    try:
        sys.stdout.flush()
        sys.stderr.flush()
    finally:
        os._exit(int(exit_code))
