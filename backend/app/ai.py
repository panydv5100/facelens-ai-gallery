"""Local AI face detection, embedding extraction, and avatar thumbnail generation."""

from dataclasses import dataclass
from pathlib import Path
import uuid

# Import config first so DEEPFACE_BACKEND_ENGINE=onnx and DEEPFACE_HOME are set
from app.config import AVATARS_DIR, DETECTOR_MODE, MAX_DETECTION_DIM, THUMBS_DIR

import cv2
import numpy as np
from PIL import Image, ImageOps
from deepface import DeepFace

MIN_DETECTION_FACE_PX = 24
MIN_FACE_CONFIDENCE = 0.85
MAX_ARCFACE_RAW_NORM = 7.5


@dataclass
class DetectedFace:
    """Represents a single detected face with embedding, bbox, and crop filename."""

    embedding: list[float]
    bbox: dict[str, int]
    crop_path: str


def _get_oriented_original_size(img: Image.Image) -> tuple[int, int]:
    """Return original (width, height) accounting for EXIF orientation without decoding pixels."""
    orig_w, orig_h = img.size
    try:
        exif = img.getexif()
        orientation = exif.get(274, 1) if exif else 1
        if orientation in (5, 6, 7, 8):
            return orig_h, orig_w
    except Exception:
        pass
    return orig_w, orig_h


def _load_fast_rgb(image_path: Path) -> tuple[Image.Image, tuple[int, int]]:
    """
    Load an image quickly for AI detection using JPEG DCT draft downscaling when oversized,
    while returning the true EXIF-oriented original dimensions for bbox mapping.
    Original images on disk are never modified.
    """
    with Image.open(image_path) as img:
        orig_size = _get_oriented_original_size(img)
        if img.format == "JPEG" and max(img.size) > MAX_DETECTION_DIM:
            img.draft("RGB", (MAX_DETECTION_DIM, MAX_DETECTION_DIM))
        transposed = ImageOps.exif_transpose(img).convert("RGB")
        if max(transposed.size) > MAX_DETECTION_DIM:
            transposed.thumbnail((MAX_DETECTION_DIM, MAX_DETECTION_DIM), Image.Resampling.BILINEAR)
        return transposed, orig_size


def _save_face_crop(rgb_image: Image.Image, bbox_in_img: dict[str, int]) -> str:
    """Crop a padded 200x200 px square face thumbnail and save it to AVATARS_DIR."""
    img_w, img_h = rgb_image.size
    x, y, w, h = bbox_in_img["x"], bbox_in_img["y"], bbox_in_img["w"], bbox_in_img["h"]

    # Add 25% padding on each side around the largest face dimension
    desired_side = int(round(max(w, h) * 1.5))
    side = max(1, min(desired_side, img_w, img_h))

    cx = x + w / 2.0
    cy = y + h / 2.0

    left = int(round(cx - side / 2.0))
    top = int(round(cy - side / 2.0))

    left = max(0, min(left, img_w - side))
    top = max(0, min(top, img_h - side))

    crop = rgb_image.crop((left, top, left + side, top + side))
    thumbnail = crop.resize((200, 200), Image.Resampling.LANCZOS)

    filename = f"face_{uuid.uuid4().hex[:12]}.jpg"
    thumbnail.save(AVATARS_DIR / filename, format="JPEG", quality=90)
    return filename


def _represent_with_backend(bgr_array: np.ndarray, detector_backend: str) -> list[dict]:
    """Run DeepFace.represent with ArcFace and the specified detector backend."""
    return DeepFace.represent(
        img_path=bgr_array,
        model_name="ArcFace",
        detector_backend=detector_backend,
        enforce_detection=True,
        align=True,
    )


def warmup_ai_models(detector_mode: str = DETECTOR_MODE) -> None:
    """Pre-load ArcFace and detector ONNX sessions in memory for instant scans."""
    try:
        DeepFace.build_model(model_name="ArcFace", task="facial_recognition")
        detector_name = "retinaface" if detector_mode == "accurate" else "yunet"
        DeepFace.build_model(model_name=detector_name, task="face_detector")
    except Exception:
        pass


def ensure_photo_thumbnail(photo_id: int, image_path: Path, max_dim: int = 480) -> Path:
    """Create and cache a lightweight 480px JPEG thumbnail for fast grid browsing."""
    THUMBS_DIR.mkdir(parents=True, exist_ok=True)
    thumb_path = THUMBS_DIR / f"{photo_id}.jpg"
    if thumb_path.is_file():
        return thumb_path

    with Image.open(image_path) as img:
        if img.format == "JPEG" and max(img.size) > max_dim:
            img.draft("RGB", (max_dim * 2, max_dim * 2))
        transposed = ImageOps.exif_transpose(img).convert("RGB")
        transposed.thumbnail((max_dim, max_dim), Image.Resampling.BILINEAR)
        transposed.save(thumb_path, format="JPEG", quality=82)
    return thumb_path


def detect_and_embed_faces(
    image_path: Path,
    detector_mode: str = DETECTOR_MODE,
) -> list[DetectedFace]:
    """
    Detect foreground faces and extract 512-dim ArcFace embeddings.
    Uses CNN detectors only (YuNet / RetinaFace) to avoid OpenCV Haar false positives.
    """
    det_image, (orig_w, orig_h) = _load_fast_rgb(image_path)
    det_w, det_h = det_image.size
    scale_x = orig_w / float(det_w)
    scale_y = orig_h / float(det_h)
    bgr_array = cv2.cvtColor(np.array(det_image), cv2.COLOR_RGB2BGR)

    backends = (
        ["retinaface", "yunet"]
        if detector_mode == "accurate"
        else ["yunet"]
    )

    representations: list[dict] = []
    for backend in backends:
        try:
            representations = _represent_with_backend(bgr_array, backend)
            if representations:
                break
        except ValueError:
            continue

    if not representations:
        return []

    detected: list[DetectedFace] = []
    for item in representations:
        embedding = item.get("embedding")
        area = item.get("facial_area") or {}
        conf = item.get("face_confidence")
        if not embedding:
            continue

        if conf is not None and float(conf) < MIN_FACE_CONFIDENCE:
            continue

        # Reject ArcFace out-of-distribution / non-face background embeddings
        raw_norm = float(np.linalg.norm(np.asarray(embedding, dtype=np.float64)))
        if raw_norm > MAX_ARCFACE_RAW_NORM or raw_norm == 0.0:
            continue

        dx = max(0, int(area.get("x", 0)))
        dy = max(0, int(area.get("y", 0)))
        dw = min(int(area.get("w", 0)), det_w - dx)
        dh = min(int(area.get("h", 0)), det_h - dy)

        # Skip tiny distant background faces or implausible full-frame boxes
        if dw < MIN_DETECTION_FACE_PX or dh < MIN_DETECTION_FACE_PX:
            continue
        if dw > det_w * 0.75 and dh > det_h * 0.75:
            continue

        orig_x = max(0, int(round(dx * scale_x)))
        orig_y = max(0, int(round(dy * scale_y)))
        orig_bw = min(int(round(dw * scale_x)), orig_w - orig_x)
        orig_bh = min(int(round(dh * scale_y)), orig_h - orig_y)
        if orig_bw <= 8 or orig_bh <= 8:
            continue

        crop_filename = _save_face_crop(det_image, {"x": dx, "y": dy, "w": dw, "h": dh})
        detected.append(
            DetectedFace(
                embedding=[float(v) for v in embedding],
                bbox={"x": orig_x, "y": orig_y, "w": orig_bw, "h": orig_bh},
                crop_path=crop_filename,
            )
        )

    return detected


def extract_manual_face_embedding(
    image_path: Path,
    bbox: dict[str, int],
) -> DetectedFace:
    """
    Crop a manually drawn face box from the original image, save a 200x200 avatar,
    and compute a 512-dim ArcFace embedding (using YuNet alignment if possible, else direct).
    """
    with Image.open(image_path) as raw:
        rgb_image = ImageOps.exif_transpose(raw).convert("RGB")

    img_w, img_h = rgb_image.size
    x = max(0, min(int(bbox["x"]), img_w - 1))
    y = max(0, min(int(bbox["y"]), img_h - 1))
    w = max(12, min(int(bbox["w"]), img_w - x))
    h = max(12, min(int(bbox["h"]), img_h - y))
    clean_bbox = {"x": x, "y": y, "w": w, "h": h}

    # Padded crop for detector-aligned ArcFace embedding
    pad_x = int(round(w * 0.35))
    pad_y = int(round(h * 0.35))
    px1 = max(0, x - pad_x)
    py1 = max(0, y - pad_y)
    px2 = min(img_w, x + w + pad_x)
    py2 = min(img_h, y + h + pad_y)

    padded_crop = rgb_image.crop((px1, py1, px2, py2))
    padded_bgr = cv2.cvtColor(np.array(padded_crop), cv2.COLOR_RGB2BGR)

    embedding: list[float] | None = None
    for backend in ("yunet", "opencv"):
        try:
            reps = DeepFace.represent(
                img_path=padded_bgr,
                model_name="ArcFace",
                detector_backend=backend,
                enforce_detection=True,
                align=True,
            )
            if reps and reps[0].get("embedding"):
                embedding = [float(v) for v in reps[0]["embedding"]]
                break
        except ValueError:
            continue

    if embedding is None:
        tight_crop = rgb_image.crop((x, y, x + w, y + h))
        tight_bgr = cv2.cvtColor(np.array(tight_crop), cv2.COLOR_RGB2BGR)
        reps = DeepFace.represent(
            img_path=tight_bgr,
            model_name="ArcFace",
            detector_backend="skip",
            enforce_detection=False,
        )
        embedding = [float(v) for v in reps[0]["embedding"]]

    crop_filename = _save_face_crop(rgb_image, clean_bbox)
    return DetectedFace(embedding=embedding, bbox=clean_bbox, crop_path=crop_filename)


def transform_photo_file(
    image_path: Path,
    rotate_deg: int = 0,
    crop_box: dict[str, int] | None = None,
) -> tuple[int, int, int, int]:
    """
    Rotate (clockwise 0/90/180/270) and/or crop a photo cleanly at full quality.
    Returns (old_w, old_h, new_w, new_h).
    """
    with Image.open(image_path) as raw:
        img = ImageOps.exif_transpose(raw)
        if img.mode not in ("RGB", "RGBA"):
            img = img.convert("RGB")
        old_w, old_h = img.size

        norm_rot = rotate_deg % 360
        if norm_rot == 90:
            img = img.transpose(Image.Transpose.ROTATE_270)
        elif norm_rot == 180:
            img = img.transpose(Image.Transpose.ROTATE_180)
        elif norm_rot == 270:
            img = img.transpose(Image.Transpose.ROTATE_90)

        if crop_box is not None:
            cur_w, cur_h = img.size
            cx = max(0, min(int(crop_box["x"]), cur_w - 1))
            cy = max(0, min(int(crop_box["y"]), cur_h - 1))
            cw = max(16, min(int(crop_box["w"]), cur_w - cx))
            ch = max(16, min(int(crop_box["h"]), cur_h - cy))
            img = img.crop((cx, cy, cx + cw, cy + ch))

        new_w, new_h = img.size
        suffix = image_path.suffix.lower()
        if suffix in (".jpg", ".jpeg"):
            if img.mode == "RGBA":
                img = img.convert("RGB")
            img.save(image_path, format="JPEG", quality=95, subsampling=0)
        elif suffix == ".png":
            img.save(image_path, format="PNG")
        elif suffix == ".webp":
            img.save(image_path, format="WEBP", quality=95)
        else:
            img.save(image_path)

        return old_w, old_h, new_w, new_h
