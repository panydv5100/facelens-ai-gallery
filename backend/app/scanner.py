"""Folder and upload scanning pipeline with occasion linking, moved-file healing, and cancellation."""

import asyncio
from datetime import datetime, timezone
import json
from pathlib import Path
from typing import Any

from app.ai import detect_and_embed_faces, ensure_photo_thumbnail
from app.clustering import assign_new_and_unassigned_faces
from app.config import (
    ALLOWED_IMAGE_EXTENSIONS,
    AVATARS_DIR,
    DBSCAN_EPS,
    DBSCAN_MIN_SAMPLES,
    DETECTOR_MODE,
    THUMBS_DIR,
)
from app.database import get_db

_scan_lock = asyncio.Lock()

scan_state: dict[str, Any] = {
    "running": False,
    "cancel_requested": False,
    "stage": "idle",
    "source": None,
    "collection_id": None,
    "detector_mode": DETECTOR_MODE,
    "min_samples": DBSCAN_MIN_SAMPLES,
    "total": 0,
    "processed": 0,
    "scanned_photos": 0,
    "skipped": 0,
    "new_faces": 0,
    "current_file": None,
    "started_at": None,
    "errors": [],
}


def request_stop_scan() -> dict[str, Any]:
    """Signal the active scan loop to stop after the current image finishes."""
    if scan_state["running"]:
        scan_state["cancel_requested"] = True
        scan_state["stage"] = "stopping"
    return dict(scan_state)


def collect_images_from_folder(folder_path: Path) -> list[Path]:
    """Recursively collect supported image files inside a folder, excluding app storage."""
    avatars_resolved = AVATARS_DIR.resolve()
    thumbs_resolved = THUMBS_DIR.resolve()
    images: list[Path] = []
    for path in folder_path.rglob("*"):
        if not path.is_file():
            continue
        resolved = path.resolve()
        if avatars_resolved in resolved.parents or thumbs_resolved in resolved.parents:
            continue
        if path.suffix.lower() in ALLOWED_IMAGE_EXTENSIONS:
            images.append(resolved)
    images.sort(key=lambda p: str(p).lower())
    return images


async def scan_image_paths(
    image_paths: list[Path],
    source_label: str | None = None,
    detector_mode: str = DETECTOR_MODE,
    min_samples: int = DBSCAN_MIN_SAMPLES,
    prune_rare: bool | None = None,
    collection_id: int | None = None,
) -> dict[str, Any]:
    """Scan local image paths, extract faces, link to optional occasion, and run clustering."""
    if _scan_lock.locked():
        raise RuntimeError("A scan is already in progress. Please wait or click Stop Scan.")

    async with _scan_lock:
        scan_state.update(
            {
                "running": True,
                "cancel_requested": False,
                "stage": "scanning",
                "source": source_label,
                "collection_id": collection_id,
                "detector_mode": detector_mode,
                "min_samples": min_samples,
                "total": len(image_paths),
                "processed": 0,
                "scanned_photos": 0,
                "skipped": 0,
                "new_faces": 0,
                "current_file": None,
                "started_at": datetime.now(timezone.utc).isoformat(),
                "errors": [],
            }
        )

        scanned_photos = 0
        skipped_photos = 0
        collection_linked = 0
        newly_inserted_face_ids: list[int] = []
        errors: list[dict[str, str]] = []
        was_cancelled = False

        try:
            async with get_db() as db:
                cursor = await db.execute("SELECT id, file_path, filename FROM photos")
                all_existing = await cursor.fetchall()
                existing_by_path = {row["file_path"]: row["id"] for row in all_existing}
                missing_by_name: dict[str, int] = {}
                for row in all_existing:
                    if not Path(row["file_path"]).is_file():
                        missing_by_name.setdefault(row["filename"].lower(), row["id"])

                for idx, img_path in enumerate(image_paths, start=1):
                    if scan_state["cancel_requested"]:
                        was_cancelled = True
                        break

                    resolved_str = str(img_path.resolve())
                    scan_state["current_file"] = img_path.name

                    # Case 1: Already scanned at exact path
                    if resolved_str in existing_by_path:
                        photo_id = existing_by_path[resolved_str]
                        if collection_id is not None:
                            cur = await db.execute(
                                "INSERT OR IGNORE INTO collection_photos (collection_id, photo_id) VALUES (?, ?)",
                                (collection_id, photo_id),
                            )
                            collection_linked += cur.rowcount
                        skipped_photos += 1
                        scan_state["skipped"] = skipped_photos
                        scan_state["processed"] = idx
                        continue

                    # Case 2: Photo was moved on disk (e.g., folder reorganized) — heal path in place
                    moved_id = missing_by_name.pop(img_path.name.lower(), None)
                    if moved_id is not None:
                        await db.execute(
                            "UPDATE photos SET file_path = ? WHERE id = ?",
                            (resolved_str, moved_id),
                        )
                        existing_by_path[resolved_str] = moved_id
                        if collection_id is not None:
                            cur = await db.execute(
                                "INSERT OR IGNORE INTO collection_photos (collection_id, photo_id) VALUES (?, ?)",
                                (collection_id, moved_id),
                            )
                            collection_linked += cur.rowcount
                        skipped_photos += 1
                        scan_state["skipped"] = skipped_photos
                        scan_state["processed"] = idx
                        continue

                    # Case 3: Brand new photo
                    try:
                        detected_faces = await asyncio.to_thread(
                            detect_and_embed_faces, img_path, detector_mode
                        )
                    except Exception as exc:
                        err = {"file": img_path.name, "error": str(exc)}
                        errors.append(err)
                        scan_state["errors"] = errors
                        scan_state["processed"] = idx
                        continue

                    scanned_at = datetime.now(timezone.utc).isoformat()
                    photo_cur = await db.execute(
                        """
                        INSERT INTO photos (file_path, filename, scanned_at)
                        VALUES (?, ?, ?)
                        """,
                        (resolved_str, img_path.name, scanned_at),
                    )
                    photo_id = photo_cur.lastrowid
                    existing_by_path[resolved_str] = photo_id
                    scanned_photos += 1
                    scan_state["scanned_photos"] = scanned_photos

                    # Cache fast grid thumbnail in background thread
                    try:
                        await asyncio.to_thread(ensure_photo_thumbnail, photo_id, img_path)
                    except Exception:
                        pass

                    if collection_id is not None:
                        cur = await db.execute(
                            "INSERT OR IGNORE INTO collection_photos (collection_id, photo_id) VALUES (?, ?)",
                            (collection_id, photo_id),
                        )
                        collection_linked += cur.rowcount

                    for face in detected_faces:
                        face_cur = await db.execute(
                            """
                            INSERT INTO photo_faces (photo_id, person_id, embedding, bbox, crop_path)
                            VALUES (?, NULL, ?, ?, ?)
                            """,
                            (
                                photo_id,
                                json.dumps(face.embedding),
                                json.dumps(face.bbox),
                                face.crop_path,
                            ),
                        )
                        newly_inserted_face_ids.append(face_cur.lastrowid)

                    await db.commit()
                    scan_state["new_faces"] = len(newly_inserted_face_ids)
                    scan_state["processed"] = idx

                await db.commit()
                scan_state["stage"] = "clustering"
                scan_state["current_file"] = None
                clustering_stats = await assign_new_and_unassigned_faces(
                    db,
                    newly_inserted_face_ids,
                    min_samples=min_samples,
                    eps=DBSCAN_EPS,
                    prune_rare=prune_rare,
                )

            final_status = "cancelled" if was_cancelled else "completed"
            scan_state["stage"] = final_status
            return {
                "status": final_status,
                "cancelled": was_cancelled,
                "total_found": len(image_paths),
                "scanned_photos": scanned_photos,
                "skipped_photos": skipped_photos,
                "collection_linked": collection_linked,
                "new_faces": len(newly_inserted_face_ids),
                "errors": errors,
                **clustering_stats,
            }
        finally:
            scan_state["running"] = False
            scan_state["cancel_requested"] = False
            scan_state["current_file"] = None
            scan_state["collection_id"] = None
            if scan_state["stage"] in ("scanning", "stopping", "clustering"):
                scan_state["stage"] = "idle"
