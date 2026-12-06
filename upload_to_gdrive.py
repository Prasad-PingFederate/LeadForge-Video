#!/usr/bin/env python3
"""Upload rendered BharatBazaro Deal Shorts from output/ to Google Drive."""

from __future__ import annotations

import os
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
OUTPUT_DIR = ROOT_DIR / "output"


def main() -> int:
    client_id = (os.environ.get("GOOGLE_DRIVE_CLIENT_ID") or "").strip()
    client_secret = (os.environ.get("GOOGLE_DRIVE_CLIENT_SECRET") or "").strip()
    refresh_token = (os.environ.get("GOOGLE_DRIVE_REFRESH_TOKEN") or "").strip()
    folder_id = (os.environ.get("GOOGLE_DRIVE_FOLDER_ID") or "").strip()

    if not all([client_id, client_secret, refresh_token, folder_id]):
        print("[gdrive] Google Drive secrets not fully configured; skipping upload.")
        return 0

    if not OUTPUT_DIR.exists():
        print("[gdrive] No output/ directory found; nothing to upload.")
        return 0

    files = sorted(
        [
            p
            for p in OUTPUT_DIR.glob("bharatbazaro_*")
            if p.suffix.lower() in {".mp4", ".txt"}
            and "_clip_" not in p.name
            and "_visual" not in p.name
        ]
    )
    if not files:
        print("[gdrive] No rendered shorts found in output/; nothing to upload.")
        return 0

    from google.auth.transport.requests import Request
    from google.oauth2.credentials import Credentials
    from googleapiclient.discovery import build
    from googleapiclient.http import MediaFileUpload

    creds = Credentials(
        token=None,
        refresh_token=refresh_token,
        token_uri="https://oauth2.googleapis.com/token",
        client_id=client_id,
        client_secret=client_secret,
        scopes=["https://www.googleapis.com/auth/drive.file"],
    )
    creds.refresh(Request())

    service = build("drive", "v3", credentials=creds, cache_discovery=False)

    uploaded = 0
    for file_path in files:
        mime_type = "video/mp4" if file_path.suffix.lower() == ".mp4" else "text/plain"
        escaped_name = file_path.name.replace("'", "\\'")
        query = f"name='{escaped_name}' and '{folder_id}' in parents and trashed=false"
        existing = service.files().list(q=query, fields="files(id, name)").execute().get("files", [])

        media = MediaFileUpload(str(file_path), mimetype=mime_type, resumable=True)
        if existing:
            file_id = existing[0]["id"]
            service.files().update(fileId=file_id, media_body=media).execute()
            print(f"[gdrive] Updated existing file: {file_path.name} ({file_id})")
        else:
            metadata = {"name": file_path.name, "parents": [folder_id]}
            created = service.files().create(body=metadata, media_body=media, fields="id").execute()
            print(f"[gdrive] Uploaded new file: {file_path.name} ({created.get('id')})")
        uploaded += 1

    print(f"[gdrive] Finished syncing {uploaded} artifact(s) to Google Drive.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
