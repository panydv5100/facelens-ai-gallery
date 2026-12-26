"""Application configuration and portable filesystem paths."""

import os
from pathlib import Path
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent
FRONTEND_DIST_DIR = PROJECT_ROOT / "frontend" / "dist"

load_dotenv(BACKEND_DIR / ".env")

STORAGE_DIR = BACKEND_DIR / "storage"
AVATARS_DIR = STORAGE_DIR / "avatars"
THUMBS_DIR = STORAGE_DIR / "thumbs"
UPLOADS_DIR = STORAGE_DIR / "uploads"
WEIGHTS_HOME_DIR = STORAGE_DIR / "weights"
DB_PATH = STORAGE_DIR / "gallery.db"

# Ensure ONNX backend & portable local weights folder are active before importing DeepFace
os.environ.setdefault("DEEPFACE_BACKEND_ENGINE", os.getenv("DEEPFACE_BACKEND_ENGINE", "onnx"))
os.environ.setdefault("DEEPFACE_HOME", str(WEIGHTS_HOME_DIR))

ALLOWED_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}

_env_default_folder = os.getenv("DEFAULT_SCAN_FOLDER", "").strip()
DEFAULT_SCAN_FOLDER = _env_default_folder or str(Path.home() / "Pictures")

HOST = os.getenv("HOST", "127.0.0.1")
PORT = int(os.getenv("PORT", "8000"))
CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://127.0.0.1:8000,http://localhost:8000",
    ).split(",")
    if origin.strip()
]

DBSCAN_EPS = float(os.getenv("DBSCAN_EPS", "0.35"))
DBSCAN_MIN_SAMPLES = int(os.getenv("DBSCAN_MIN_SAMPLES", "30"))
MATCH_THRESHOLD = float(os.getenv("MATCH_THRESHOLD", "0.35"))
CORE_CENTROID_THRESHOLD = float(os.getenv("CORE_CENTROID_THRESHOLD", "0.28"))
IGNORE_RARE_THRESHOLD = int(os.getenv("IGNORE_RARE_THRESHOLD", "10"))
DETECTOR_MODE = os.getenv("DETECTOR_MODE", "fast").strip().lower()
MAX_DETECTION_DIM = int(os.getenv("MAX_DETECTION_DIM", "1280"))


def ensure_storage_dirs() -> None:
    """Create local storage directories if they do not yet exist."""
    STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    AVATARS_DIR.mkdir(parents=True, exist_ok=True)
    THUMBS_DIR.mkdir(parents=True, exist_ok=True)
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    (WEIGHTS_HOME_DIR / ".deepface" / "weights").mkdir(parents=True, exist_ok=True)
