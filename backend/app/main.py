"""FastAPI application for the local AI Face-Scanned Photo Gallery."""

import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import json
from pathlib import Path
import shutil
from typing import Literal, Optional
import uuid

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.ai import (
    ensure_photo_thumbnail,
    extract_manual_face_embedding,
    transform_photo_file,
    warmup_ai_models,
)
from app.clustering import (
    apply_face_bulk_action,
    assign_new_and_unassigned_faces,
    promote_faces_to_person,
    prune_rare_unassigned_faces,
    recompute_person_centroid,
)
from app.config import (
    ALLOWED_IMAGE_EXTENSIONS,
    AVATARS_DIR,
    CORS_ORIGINS,
    DBSCAN_EPS,
    DBSCAN_MIN_SAMPLES,
    DEFAULT_SCAN_FOLDER,
    DETECTOR_MODE,
    FRONTEND_DIST_DIR,
    IGNORE_RARE_THRESHOLD,
    PROJECT_ROOT,
    THUMBS_DIR,
    UPLOADS_DIR,
    ensure_storage_dirs,
)
from app.database import get_db, init_db
from app.scanner import (
    collect_images_from_folder,
    request_stop_scan,
    scan_image_paths,
    scan_state,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Ensure SQLite database, storage folders, and warm ONNX AI models on startup."""
    await init_db()
    asyncio.create_task(asyncio.to_thread(warmup_ai_models, DETECTOR_MODE))
    yield


ensure_storage_dirs()

app = FastAPI(
    title="FaceLens — Local AI Photo Gallery",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Serve 200x200 face avatar crops safely from AVATARS_DIR
app.mount("/avatars", StaticFiles(directory=str(AVATARS_DIR)), name="avatars")


class PersonUpdateRequest(BaseModel):
    """Request payload for updating a person's name or avatar crop."""

    name: Optional[str] = None
    avatar_path: Optional[str] = None
    face_id: Optional[int] = None


class MergePeopleRequest(BaseModel):
    """Request payload for merging source_id into target_id."""

    source_id: int
    target_id: int


class BulkFaceActionRequest(BaseModel):
    """Request payload for removing, splitting, or moving faces out of a person profile."""

    face_ids: list[int] = Field(min_length=1)
    action: Literal["delete", "unassign", "split", "move"]
    target_person_id: Optional[int] = None


class ReclusterRequest(BaseModel):
    """Request payload for re-clustering unassigned faces or pruning rare strangers."""

    min_samples: int = Field(default=DBSCAN_MIN_SAMPLES, ge=2, le=200)
    eps: float = Field(default=DBSCAN_EPS, gt=0.1, lt=1.0)
    prune_rare: bool = False


class FavoriteToggleRequest(BaseModel):
    """Request payload for setting or toggling a photo's favourite heart state."""

    is_favorite: Optional[bool] = None


class CollectionCreateRequest(BaseModel):
    """Request payload for creating an occasion/section collection."""

    name: str = Field(min_length=1, max_length=80)


class CollectionPhotosRequest(BaseModel):
    """Request payload for adding photos to an occasion/section."""

    photo_ids: list[int] = Field(min_length=1)


class PromoteFacesRequest(BaseModel):
    """Request payload for promoting unassigned faces to a new or existing person."""

    face_ids: list[int] = Field(min_length=1)
    name: Optional[str] = None
    target_person_id: Optional[int] = None
    auto_match: bool = True


class ManualFaceRequest(BaseModel):
    """Request payload for manually tagging a face box on a photo."""

    x: int = Field(ge=0)
    y: int = Field(ge=0)
    w: int = Field(gt=8)
    h: int = Field(gt=8)
    name: Optional[str] = None
    target_person_id: Optional[int] = None
    auto_match: bool = True


class CropBoxPayload(BaseModel):
    """Crop rectangle in current photo pixel coordinates (after rotation)."""

    x: int = Field(ge=0)
    y: int = Field(ge=0)
    w: int = Field(gt=15)
    h: int = Field(gt=15)


class PhotoTransformRequest(BaseModel):
    """Request payload for rotating and/or cropping a photo."""

    rotate_deg: int = 0
    crop: Optional[CropBoxPayload] = None


def _resolve_photo_disk_path(file_path_str: str) -> Path:
    """Resolve an original or relocated external-drive/pen-drive photo path safely."""
    photo_path = Path(file_path_str)
    if photo_path.is_file():
        return photo_path

    parts = photo_path.parts
    if "face-gallery-app" in parts:
        rel = Path(*parts[parts.index("face-gallery-app") + 1 :])
        candidate = PROJECT_ROOT / rel
        if candidate.is_file():
            return candidate

    upload_candidate = UPLOADS_DIR / photo_path.name
    if upload_candidate.is_file():
        return upload_candidate

    # Check if an external drive mounted on a different drive letter (e.g. E: -> F:)
    if photo_path.drive and len(parts) > 1:
        rel_after_drive = Path(*parts[1:])
        for letter in "DEFGHIJKLMNOPQRSTUVWXYZC":
            alt = Path(f"{letter}:\\") / rel_after_drive
            if alt.is_file():
                return alt

    return photo_path


def _transform_bbox(
    bbox: dict[str, int],
    old_w: int,
    old_h: int,
    rotate_deg: int,
    crop: Optional[CropBoxPayload],
) -> dict[str, int] | None:
    """Adjust a face bounding box after clockwise rotation and optional crop."""
    x, y, w, h = bbox["x"], bbox["y"], bbox["w"], bbox["h"]
    rot = rotate_deg % 360
    if rot == 90:
        nx, ny, nw, nh = old_h - (y + h), x, h, w
        cur_w, cur_h = old_h, old_w
    elif rot == 180:
        nx, ny, nw, nh = old_w - (x + w), old_h - (y + h), w, h
        cur_w, cur_h = old_w, old_h
    elif rot == 270:
        nx, ny, nw, nh = y, old_w - (x + w), h, w
        cur_w, cur_h = old_h, old_w
    else:
        nx, ny, nw, nh = x, y, w, h
        cur_w, cur_h = old_w, old_h

    if crop is not None:
        x1 = max(crop.x, nx)
        y1 = max(crop.y, ny)
        x2 = min(crop.x + crop.w, nx + nw)
        y2 = min(crop.y + crop.h, ny + nh)
        if x2 - x1 <= 8 or y2 - y1 <= 8:
            return None
        nx, ny, nw, nh = x1 - crop.x, y1 - crop.y, x2 - x1, y2 - y1
    else:
        nx = max(0, nx)
        ny = max(0, ny)
        nw = min(nw, cur_w - nx)
        nh = min(nh, cur_h - ny)

    return {"x": int(nx), "y": int(ny), "w": int(nw), "h": int(nh)}


async def _fetch_collections_for_photos(db, photo_ids: list[int]) -> dict[int, list[dict]]:
    """Load all occasion/section tags assigned to a set of photo IDs."""
    if not photo_ids:
        return {}
    placeholders = ",".join("?" for _ in photo_ids)
    cursor = await db.execute(
        f"""
        SELECT cp.photo_id, c.id, c.name
        FROM collection_photos cp
        INNER JOIN collections c ON c.id = cp.collection_id
        WHERE cp.photo_id IN ({placeholders})
        ORDER BY c.name ASC
        """,
        photo_ids,
    )
    rows = await cursor.fetchall()
    grouped: dict[int, list[dict]] = {pid: [] for pid in photo_ids}
    for row in rows:
        grouped[row["photo_id"]].append({"id": row["id"], "name": row["name"]})
    return grouped


def _format_person_row(row) -> dict:
    """Serialize a person database row into an API response dict."""
    avatar_path = row["avatar_path"]
    return {
        "id": row["id"],
        "name": row["name"],
        "avatar_path": avatar_path,
        "avatar_url": f"/avatars/{avatar_path}" if avatar_path else None,
        "photo_count": int(row["photo_count"]) if "photo_count" in row.keys() else 0,
        "face_count": int(row["face_count"]) if "face_count" in row.keys() else 0,
        "is_named": bool(row["is_named"]),
    }


async def _fetch_person_with_counts(db, person_id: int) -> dict | None:
    """Fetch a single person along with their distinct photo and face counts."""
    cursor = await db.execute(
        """
        SELECT
            p.id,
            p.name,
            p.avatar_path,
            p.is_named,
            COUNT(DISTINCT pf.photo_id) AS photo_count,
            COUNT(pf.id) AS face_count
        FROM people p
        LEFT JOIN photo_faces pf ON pf.person_id = p.id
        WHERE p.id = ?
        GROUP BY p.id
        """,
        (person_id,),
    )
    row = await cursor.fetchone()
    return _format_person_row(row) if row else None


async def _fetch_faces_for_photos(db, photo_ids: list[int]) -> dict[int, list[dict]]:
    """Load all detected faces and associated person metadata for a set of photo IDs."""
    if not photo_ids:
        return {}
    placeholders = ",".join("?" for _ in photo_ids)
    cursor = await db.execute(
        f"""
        SELECT
            pf.id AS face_id,
            pf.photo_id,
            pf.person_id,
            pf.bbox,
            pf.crop_path,
            p.name AS person_name,
            p.avatar_path AS person_avatar_path
        FROM photo_faces pf
        LEFT JOIN people p ON p.id = pf.person_id
        WHERE pf.photo_id IN ({placeholders})
        ORDER BY pf.id ASC
        """,
        photo_ids,
    )
    rows = await cursor.fetchall()
    grouped: dict[int, list[dict]] = {pid: [] for pid in photo_ids}
    for row in rows:
        grouped[row["photo_id"]].append(
            {
                "face_id": row["face_id"],
                "person_id": row["person_id"],
                "person_name": row["person_name"] or "Unassigned",
                "avatar_url": (
                    f"/avatars/{row['person_avatar_path']}"
                    if row["person_avatar_path"]
                    else f"/avatars/{row['crop_path']}"
                ),
                "crop_url": f"/avatars/{row['crop_path']}",
                "avatar_path": row["crop_path"],
                "bbox": json.loads(row["bbox"]),
            }
        )
    return grouped


@app.get("/api/health")
async def health_check():
    """Simple liveness probe."""
    return {"status": "ok"}


@app.get("/api/config")
async def get_config():
    """Return UI defaults configured via .env."""
    return {
        "default_scan_folder": DEFAULT_SCAN_FOLDER,
        "min_samples": DBSCAN_MIN_SAMPLES,
        "eps": DBSCAN_EPS,
        "ignore_rare_threshold": IGNORE_RARE_THRESHOLD,
        "detector_mode": DETECTOR_MODE,
    }


@app.get("/api/scan/status")
async def get_scan_status():
    """Return live progress for any active or recent scan job."""
    return scan_state


@app.post("/api/scan/stop")
async def stop_scan():
    """Request graceful cancellation of any currently running scan."""
    return request_stop_scan()


@app.post("/api/scan")
async def scan_photos(request: Request):
    """
    Scan a local folder path or uploaded image files, extract face embeddings,
    and update people clusters.
    """
    content_type = request.headers.get("content-type", "").lower()

    if "multipart/form-data" in content_type:
        form = await request.form()
        uploaded_files = form.getlist("files")
        if not uploaded_files:
            raise HTTPException(status_code=400, detail="No files uploaded.")

        detector_mode = str(form.get("detector_mode") or DETECTOR_MODE).strip().lower()
        if detector_mode not in ("fast", "accurate"):
            detector_mode = DETECTOR_MODE
        try:
            min_samples = max(2, int(form.get("min_samples") or DBSCAN_MIN_SAMPLES))
        except (TypeError, ValueError):
            min_samples = DBSCAN_MIN_SAMPLES
        prune_raw = form.get("prune_rare")
        prune_rare = (
            str(prune_raw).lower() in ("true", "1", "yes")
            if prune_raw is not None
            else None
        )
        col_raw = form.get("collection_id")
        try:
            collection_id = int(col_raw) if col_raw not in (None, "", "null") else None
        except (TypeError, ValueError):
            collection_id = None

        saved_paths: list[Path] = []
        for upload in uploaded_files:
            filename = getattr(upload, "filename", None)
            if not filename:
                continue
            safe_name = Path(filename).name
            suffix = Path(safe_name).suffix.lower()
            if suffix not in ALLOWED_IMAGE_EXTENSIONS:
                continue

            dest_name = f"{uuid.uuid4().hex[:8]}_{safe_name}"
            dest_path = (UPLOADS_DIR / dest_name).resolve()
            with dest_path.open("wb") as buffer:
                shutil.copyfileobj(upload.file, buffer)
            saved_paths.append(dest_path)

        if not saved_paths:
            raise HTTPException(
                status_code=400,
                detail="No supported image files (.jpg, .jpeg, .png, .webp) found in upload.",
            )

        try:
            return await scan_image_paths(
                saved_paths,
                source_label=f"{len(saved_paths)} uploaded files",
                detector_mode=detector_mode,
                min_samples=min_samples,
                prune_rare=prune_rare,
                collection_id=collection_id,
            )
        except RuntimeError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

    folder_str = DEFAULT_SCAN_FOLDER
    detector_mode = DETECTOR_MODE
    min_samples = DBSCAN_MIN_SAMPLES
    prune_rare: bool | None = None
    collection_id: Optional[int] = None

    body_bytes = await request.body()
    if body_bytes:
        try:
            payload = json.loads(body_bytes)
        except json.JSONDecodeError as exc:
            raise HTTPException(status_code=400, detail="Invalid JSON payload.") from exc
        if isinstance(payload, dict):
            if payload.get("folder_path"):
                folder_str = str(payload["folder_path"]).strip()
            if payload.get("detector_mode") in ("fast", "accurate"):
                detector_mode = payload["detector_mode"]
            if payload.get("min_samples") is not None:
                min_samples = max(2, int(payload["min_samples"]))
            if payload.get("prune_rare") is not None:
                prune_rare = bool(payload["prune_rare"])
            if payload.get("collection_id") is not None:
                collection_id = int(payload["collection_id"])

    folder_path = Path(folder_str).expanduser()
    if not folder_path.exists() or not folder_path.is_dir():
        raise HTTPException(
            status_code=400,
            detail=f"Folder does not exist or is not a directory: {folder_str}",
        )

    image_paths = collect_images_from_folder(folder_path)
    try:
        result = await scan_image_paths(
            image_paths,
            source_label=str(folder_path.resolve()),
            detector_mode=detector_mode,
            min_samples=min_samples,
            prune_rare=prune_rare,
            collection_id=collection_id,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    result["folder_path"] = str(folder_path.resolve())
    return result


@app.post("/api/recluster")
async def recluster_unassigned(payload: ReclusterRequest):
    """Re-run clustering on unassigned faces with a custom min_samples/eps or prune rare faces."""
    if scan_state["running"]:
        raise HTTPException(status_code=409, detail="Cannot recluster while a scan is running.")

    async with get_db() as db:
        stats = await assign_new_and_unassigned_faces(
            db,
            newly_inserted_face_ids=[],
            min_samples=payload.min_samples,
            eps=payload.eps,
            prune_rare=payload.prune_rare,
        )
        return {"status": "completed", **stats}


@app.post("/api/prune-rare")
async def prune_rare():
    """Manually remove unassigned faces appearing in <= IGNORE_RARE_THRESHOLD photos."""
    if scan_state["running"]:
        raise HTTPException(status_code=409, detail="Cannot prune while a scan is running.")
    async with get_db() as db:
        pruned = await prune_rare_unassigned_faces(db)
        await db.commit()
        return {"pruned_rare_faces": pruned}


@app.get("/api/people")
async def list_people():
    """Return all clustered/named people with photo counts and avatar URLs."""
    async with get_db() as db:
        cursor = await db.execute(
            """
            SELECT
                p.id,
                p.name,
                p.avatar_path,
                p.is_named,
                COUNT(DISTINCT pf.photo_id) AS photo_count,
                COUNT(pf.id) AS face_count
            FROM people p
            LEFT JOIN photo_faces pf ON pf.person_id = p.id
            GROUP BY p.id
            ORDER BY p.is_named DESC, photo_count DESC, p.id ASC
            """
        )
        rows = await cursor.fetchall()
        return [_format_person_row(row) for row in rows]


@app.get("/api/people/{person_id}/photos")
async def get_person_photos(person_id: int):
    """Return a person's profile, all linked photos (with face tags), and face crops."""
    async with get_db() as db:
        person = await _fetch_person_with_counts(db, person_id)
        if not person:
            raise HTTPException(status_code=404, detail="Person not found.")

        photo_cursor = await db.execute(
            """
            SELECT DISTINCT ph.id, ph.file_path, ph.filename, ph.scanned_at, ph.is_favorite
            FROM photos ph
            INNER JOIN photo_faces pf ON pf.photo_id = ph.id
            WHERE pf.person_id = ?
            ORDER BY ph.id DESC
            """,
            (person_id,),
        )
        photo_rows = await photo_cursor.fetchall()
        photo_ids = [row["id"] for row in photo_rows]
        faces_by_photo = await _fetch_faces_for_photos(db, photo_ids)
        collections_by_photo = await _fetch_collections_for_photos(db, photo_ids)

        photos = [
            {
                "id": row["id"],
                "filename": row["filename"],
                "file_path": row["file_path"],
                "photo_url": f"/photos/{row['id']}",
                "scanned_at": row["scanned_at"],
                "is_favorite": bool(row["is_favorite"]),
                "collections": collections_by_photo.get(row["id"], []),
                "faces": faces_by_photo.get(row["id"], []),
            }
            for row in photo_rows
        ]

        crop_cursor = await db.execute(
            """
            SELECT id AS face_id, photo_id, crop_path
            FROM photo_faces
            WHERE person_id = ?
            ORDER BY id DESC
            """,
            (person_id,),
        )
        crop_rows = await crop_cursor.fetchall()
        face_crops = [
            {
                "face_id": row["face_id"],
                "photo_id": row["photo_id"],
                "avatar_path": row["crop_path"],
                "crop_url": f"/avatars/{row['crop_path']}",
                "is_current_avatar": row["crop_path"] == person["avatar_path"],
            }
            for row in crop_rows
        ]

        return {
            "person": person,
            "photos": photos,
            "face_crops": face_crops,
        }


@app.get("/api/photos")
async def list_photos(
    unassigned: bool = Query(default=False),
    favorites: bool = Query(default=False),
    collection_id: Optional[int] = Query(default=None),
):
    """Return scanned photos filtered by unassigned, favorites, or occasion collection."""
    async with get_db() as db:
        if collection_id is not None:
            cursor = await db.execute(
                """
                SELECT DISTINCT ph.id, ph.file_path, ph.filename, ph.scanned_at, ph.is_favorite
                FROM photos ph
                INNER JOIN collection_photos cp ON cp.photo_id = ph.id
                WHERE cp.collection_id = ?
                ORDER BY ph.id DESC
                """,
                (collection_id,),
            )
        elif favorites:
            cursor = await db.execute(
                """
                SELECT id, file_path, filename, scanned_at, is_favorite
                FROM photos
                WHERE is_favorite = 1
                ORDER BY id DESC
                """
            )
        elif unassigned:
            cursor = await db.execute(
                """
                SELECT DISTINCT ph.id, ph.file_path, ph.filename, ph.scanned_at, ph.is_favorite
                FROM photos ph
                INNER JOIN photo_faces pf ON pf.photo_id = ph.id
                WHERE pf.person_id IS NULL
                ORDER BY ph.id DESC
                """
            )
        else:
            cursor = await db.execute(
                """
                SELECT id, file_path, filename, scanned_at, is_favorite
                FROM photos
                ORDER BY id DESC
                """
            )
        photo_rows = await cursor.fetchall()
        photo_ids = [row["id"] for row in photo_rows]
        faces_by_photo = await _fetch_faces_for_photos(db, photo_ids)
        collections_by_photo = await _fetch_collections_for_photos(db, photo_ids)

        unassigned_cur = await db.execute(
            "SELECT COUNT(*) AS cnt FROM photo_faces WHERE person_id IS NULL"
        )
        unassigned_row = await unassigned_cur.fetchone()

        total_cur = await db.execute("SELECT COUNT(*) AS cnt FROM photos")
        total_row = await total_cur.fetchone()

        fav_cur = await db.execute("SELECT COUNT(*) AS cnt FROM photos WHERE is_favorite = 1")
        fav_row = await fav_cur.fetchone()

        photos = [
            {
                "id": row["id"],
                "filename": row["filename"],
                "file_path": row["file_path"],
                "photo_url": f"/photos/{row['id']}",
                "scanned_at": row["scanned_at"],
                "is_favorite": bool(row["is_favorite"]),
                "collections": collections_by_photo.get(row["id"], []),
                "faces": faces_by_photo.get(row["id"], []),
            }
            for row in photo_rows
        ]

        return {
            "photos": photos,
            "total_photos": int(total_row["cnt"]) if total_row else 0,
            "favorites_count": int(fav_row["cnt"]) if fav_row else 0,
            "unassigned_faces_count": int(unassigned_row["cnt"]) if unassigned_row else 0,
        }


@app.post("/api/photos/{photo_id}/favorite")
async def toggle_photo_favorite(
    photo_id: int,
    payload: Optional[FavoriteToggleRequest] = None,
):
    """Toggle or set the favourite heart state of a photo (Apple Photos style)."""
    async with get_db() as db:
        cur = await db.execute("SELECT id, is_favorite FROM photos WHERE id = ?", (photo_id,))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Photo not found.")

        next_state = (
            bool(payload.is_favorite)
            if payload is not None and payload.is_favorite is not None
            else not bool(row["is_favorite"])
        )
        await db.execute(
            "UPDATE photos SET is_favorite = ? WHERE id = ?",
            (1 if next_state else 0, photo_id),
        )
        await db.commit()
        return {"photo_id": photo_id, "is_favorite": next_state}


@app.get("/api/collections")
async def list_collections():
    """Return all occasion/section collections (e.g., Haldi, Wedding, Sangeet)."""
    async with get_db() as db:
        cursor = await db.execute(
            """
            SELECT
                c.id,
                c.name,
                c.created_at,
                COUNT(cp.photo_id) AS photo_count,
                MAX(cp.photo_id) AS latest_photo_id
            FROM collections c
            LEFT JOIN collection_photos cp ON cp.collection_id = c.id
            GROUP BY c.id
            ORDER BY c.name COLLATE NOCASE ASC
            """
        )
        rows = await cursor.fetchall()
        return [
            {
                "id": row["id"],
                "name": row["name"],
                "created_at": row["created_at"],
                "photo_count": int(row["photo_count"]),
                "cover_photo_url": (
                    f"/photos/{row['latest_photo_id']}"
                    if row["latest_photo_id"]
                    else None
                ),
            }
            for row in rows
        ]


@app.post("/api/collections")
async def create_collection(payload: CollectionCreateRequest):
    """Create a new occasion/section collection."""
    cleaned = payload.name.strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="Occasion name cannot be empty.")

    async with get_db() as db:
        existing = await db.execute(
            "SELECT id, name, created_at FROM collections WHERE LOWER(name) = LOWER(?)",
            (cleaned,),
        )
        row = await existing.fetchone()
        if row:
            return {
                "id": row["id"],
                "name": row["name"],
                "created_at": row["created_at"],
                "photo_count": 0,
            }

        created_at = datetime.now(timezone.utc).isoformat()
        cur = await db.execute(
            "INSERT INTO collections (name, created_at) VALUES (?, ?)",
            (cleaned, created_at),
        )
        await db.commit()
        return {
            "id": cur.lastrowid,
            "name": cleaned,
            "created_at": created_at,
            "photo_count": 0,
        }


@app.delete("/api/collections/{collection_id}")
async def delete_collection(collection_id: int):
    """Delete an occasion/section without deleting the photos inside it."""
    async with get_db() as db:
        cur = await db.execute("DELETE FROM collections WHERE id = ?", (collection_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Occasion not found.")
        await db.commit()
        return {"deleted_collection_id": collection_id}


@app.post("/api/collections/{collection_id}/photos")
async def add_photos_to_collection(collection_id: int, payload: CollectionPhotosRequest):
    """Add one or more photos to an occasion/section."""
    async with get_db() as db:
        c_cur = await db.execute("SELECT id FROM collections WHERE id = ?", (collection_id,))
        if not await c_cur.fetchone():
            raise HTTPException(status_code=404, detail="Occasion not found.")

        added = 0
        for pid in payload.photo_ids:
            cur = await db.execute(
                "INSERT OR IGNORE INTO collection_photos (collection_id, photo_id) VALUES (?, ?)",
                (collection_id, pid),
            )
            added += cur.rowcount
        await db.commit()
        return {"collection_id": collection_id, "added_count": added}


@app.delete("/api/collections/{collection_id}/photos/{photo_id}")
async def remove_photo_from_collection(collection_id: int, photo_id: int):
    """Remove a photo from an occasion/section."""
    async with get_db() as db:
        await db.execute(
            "DELETE FROM collection_photos WHERE collection_id = ? AND photo_id = ?",
            (collection_id, photo_id),
        )
        await db.commit()
        return {"collection_id": collection_id, "photo_id": photo_id}


@app.get("/api/unassigned-faces")
async def list_unassigned_faces():
    """Return all currently unassigned face crops so users can promote recurring people manually."""
    async with get_db() as db:
        cursor = await db.execute(
            """
            SELECT
                pf.id AS face_id,
                pf.photo_id,
                pf.crop_path,
                pf.bbox,
                ph.filename
            FROM photo_faces pf
            INNER JOIN photos ph ON ph.id = pf.photo_id
            WHERE pf.person_id IS NULL
            ORDER BY pf.id DESC
            """
        )
        rows = await cursor.fetchall()
        return [
            {
                "face_id": row["face_id"],
                "photo_id": row["photo_id"],
                "crop_url": f"/avatars/{row['crop_path']}",
                "photo_url": f"/photos/{row['photo_id']}",
                "filename": row["filename"],
                "bbox": json.loads(row["bbox"]),
            }
            for row in rows
        ]


@app.post("/api/faces/promote")
async def promote_unassigned_faces(payload: PromoteFacesRequest):
    """Promote unassigned faces into a new person or assign to an existing person + auto-match."""
    async with get_db() as db:
        try:
            res = await promote_faces_to_person(
                db,
                face_ids=payload.face_ids,
                name=payload.name,
                target_person_id=payload.target_person_id,
                auto_match=payload.auto_match,
            )
            person = await _fetch_person_with_counts(db, res["person_id"])
            return {**res, "person": person}
        except LookupError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/photos/{photo_id}/manual-face")
async def add_manual_face(photo_id: int, payload: ManualFaceRequest):
    """
    Manually tag a face bounding box on a photo, extract its ArcFace embedding,
    assign/create a person, and optionally auto-match recurring unassigned faces.
    """
    async with get_db() as db:
        p_cur = await db.execute("SELECT id, file_path FROM photos WHERE id = ?", (photo_id,))
        p_row = await p_cur.fetchone()
        if not p_row:
            raise HTTPException(status_code=404, detail="Photo not found.")

        disk_path = _resolve_photo_disk_path(p_row["file_path"])
        if not disk_path.is_file():
            raise HTTPException(status_code=404, detail="Photo file missing on disk.")

        detected = await asyncio.to_thread(
            extract_manual_face_embedding,
            disk_path,
            {"x": payload.x, "y": payload.y, "w": payload.w, "h": payload.h},
        )

        face_cur = await db.execute(
            """
            INSERT INTO photo_faces (photo_id, person_id, embedding, bbox, crop_path)
            VALUES (?, NULL, ?, ?, ?)
            """,
            (
                photo_id,
                json.dumps(detected.embedding),
                json.dumps(detected.bbox),
                detected.crop_path,
            ),
        )
        new_face_id = face_cur.lastrowid

        try:
            res = await promote_faces_to_person(
                db,
                face_ids=[new_face_id],
                name=payload.name,
                target_person_id=payload.target_person_id,
                auto_match=payload.auto_match,
            )
        except (LookupError, ValueError) as exc:
            await db.rollback()
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        person = await _fetch_person_with_counts(db, res["person_id"])
        return {**res, "face_id": new_face_id, "person": person}


@app.post("/api/photos/{photo_id}/transform")
async def transform_photo(photo_id: int, payload: PhotoTransformRequest):
    """Rotate (0/90/180/270) and/or crop a photo in place and adjust stored face boxes."""
    async with get_db() as db:
        p_cur = await db.execute("SELECT id, file_path FROM photos WHERE id = ?", (photo_id,))
        p_row = await p_cur.fetchone()
        if not p_row:
            raise HTTPException(status_code=404, detail="Photo not found.")

        disk_path = _resolve_photo_disk_path(p_row["file_path"])
        if not disk_path.is_file():
            raise HTTPException(status_code=404, detail="Photo file missing on disk.")

        crop_dict = payload.crop.model_dump() if payload.crop else None
        old_w, old_h, new_w, new_h = await asyncio.to_thread(
            transform_photo_file,
            disk_path,
            payload.rotate_deg,
            crop_dict,
        )

        # Update stored face bounding boxes so hover overlays remain accurate
        faces_cur = await db.execute(
            "SELECT id, bbox FROM photo_faces WHERE photo_id = ?",
            (photo_id,),
        )
        face_rows = await faces_cur.fetchall()
        for f in face_rows:
            updated_box = _transform_bbox(
                json.loads(f["bbox"]),
                old_w,
                old_h,
                payload.rotate_deg,
                payload.crop,
            )
            if updated_box is not None:
                await db.execute(
                    "UPDATE photo_faces SET bbox = ? WHERE id = ?",
                    (json.dumps(updated_box), f["id"]),
                )

        await db.commit()
        (THUMBS_DIR / f"{photo_id}.jpg").unlink(missing_ok=True)
        return {"photo_id": photo_id, "width": new_w, "height": new_h}


@app.patch("/api/people/{person_id}")
async def update_person(person_id: int, payload: PersonUpdateRequest):
    """Update a person's name and/or avatar_path."""
    async with get_db() as db:
        person = await _fetch_person_with_counts(db, person_id)
        if not person:
            raise HTTPException(status_code=404, detail="Person not found.")

        updates: list[str] = []
        params: list = []

        if payload.name is not None:
            cleaned_name = payload.name.strip()
            if not cleaned_name:
                raise HTTPException(status_code=400, detail="Name cannot be empty.")
            updates.append("name = ?")
            params.append(cleaned_name)
            updates.append("is_named = 1")

        chosen_avatar: Optional[str] = None
        if payload.face_id is not None:
            face_cur = await db.execute(
                "SELECT crop_path FROM photo_faces WHERE id = ?",
                (payload.face_id,),
            )
            face_row = await face_cur.fetchone()
            if not face_row:
                raise HTTPException(status_code=404, detail="Face crop not found.")
            chosen_avatar = face_row["crop_path"]
        elif payload.avatar_path is not None:
            safe_avatar = Path(payload.avatar_path).name
            if safe_avatar != payload.avatar_path or not (AVATARS_DIR / safe_avatar).is_file():
                raise HTTPException(status_code=400, detail="Invalid avatar_path.")
            chosen_avatar = safe_avatar

        if chosen_avatar is not None:
            updates.append("avatar_path = ?")
            params.append(chosen_avatar)

        if updates:
            params.append(person_id)
            await db.execute(
                f"UPDATE people SET {', '.join(updates)} WHERE id = ?",
                params,
            )
            await db.commit()

        updated = await _fetch_person_with_counts(db, person_id)
        return updated


@app.post("/api/people/{person_id}/faces/bulk-action")
async def bulk_face_action(person_id: int, payload: BulkFaceActionRequest):
    """Delete, unassign, split, or move selected faces out of a person's profile."""
    async with get_db() as db:
        try:
            result = await apply_face_bulk_action(
                db,
                person_id=person_id,
                face_ids=payload.face_ids,
                action=payload.action,
                target_person_id=payload.target_person_id,
            )
        except LookupError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return result


@app.delete("/api/people/{person_id}/faces/{face_id}")
async def delete_face_from_person(person_id: int, face_id: int):
    """Remove a single misclassified face detection from a person's profile."""
    async with get_db() as db:
        try:
            return await apply_face_bulk_action(
                db,
                person_id=person_id,
                face_ids=[face_id],
                action="delete",
            )
        except LookupError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/people/merge")
async def merge_people(payload: MergePeopleRequest):
    """Merge source_id into target_id, reassign faces, recalculate centroid, delete source."""
    if payload.source_id == payload.target_id:
        raise HTTPException(status_code=400, detail="source_id and target_id must differ.")

    async with get_db() as db:
        source = await _fetch_person_with_counts(db, payload.source_id)
        target = await _fetch_person_with_counts(db, payload.target_id)
        if not source or not target:
            raise HTTPException(status_code=404, detail="Source or target person not found.")

        count_cur = await db.execute(
            "SELECT COUNT(*) AS cnt FROM photo_faces WHERE person_id = ?",
            (payload.source_id,),
        )
        count_row = await count_cur.fetchone()
        reassigned_faces = int(count_row["cnt"]) if count_row else 0

        await db.execute(
            "UPDATE photo_faces SET person_id = ? WHERE person_id = ?",
            (payload.target_id, payload.source_id),
        )
        await recompute_person_centroid(db, payload.target_id)

        if not target["avatar_path"] and source["avatar_path"]:
            await db.execute(
                "UPDATE people SET avatar_path = ? WHERE id = ?",
                (source["avatar_path"], payload.target_id),
            )

        await db.execute("DELETE FROM people WHERE id = ?", (payload.source_id,))
        await db.commit()

        updated_target = await _fetch_person_with_counts(db, payload.target_id)
        return {
            "merged_into": updated_target,
            "deleted_person_id": payload.source_id,
            "reassigned_faces": reassigned_faces,
        }


@app.get("/photos/{photo_id}")
async def serve_photo(photo_id: int, thumb: bool = Query(default=False)):
    """Serve an original scanned photo or a fast cached 480px grid thumbnail."""
    if thumb:
        cached_thumb = THUMBS_DIR / f"{photo_id}.jpg"
        if cached_thumb.is_file():
            return FileResponse(path=cached_thumb)

    async with get_db() as db:
        cursor = await db.execute(
            "SELECT file_path, filename FROM photos WHERE id = ?",
            (photo_id,),
        )
        row = await cursor.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Photo not found.")

        photo_path = _resolve_photo_disk_path(row["file_path"])

        if (
            not photo_path.is_file()
            or photo_path.suffix.lower() not in ALLOWED_IMAGE_EXTENSIONS
        ):
            raise HTTPException(status_code=404, detail="Photo file missing on disk.")

        if thumb:
            try:
                thumb_path = await asyncio.to_thread(ensure_photo_thumbnail, photo_id, photo_path)
                return FileResponse(path=thumb_path)
            except Exception:
                pass

        return FileResponse(path=photo_path, filename=row["filename"])


# Serve built frontend/dist/ directly in standalone portable mode
if FRONTEND_DIST_DIR.is_dir():
    assets_dir = FRONTEND_DIST_DIR / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend-assets")

    @app.get("/{full_path:path}", response_class=HTMLResponse)
    async def serve_spa(full_path: str):
        """Serve built React SPA index.html for standalone portable app mode."""
        if full_path.startswith(("api/", "avatars/", "photos/")):
            raise HTTPException(status_code=404, detail="Not found.")
        candidate = (FRONTEND_DIST_DIR / full_path).resolve()
        if full_path and candidate.is_file() and FRONTEND_DIST_DIR.resolve() in candidate.parents:
            return FileResponse(candidate)
        return FileResponse(FRONTEND_DIST_DIR / "index.html")
