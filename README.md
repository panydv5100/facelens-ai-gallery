# FaceLens — 100% Local AI Face-Scanned Photo Gallery

**FaceLens** is a privacy-first, 100% offline desktop & web photo gallery powered by local facial recognition (**ArcFace + YuNet/RetinaFace via ONNX Runtime**) and intelligent clustering (**Agglomerative Cosine Clustering**). Built to organize thousands of high-resolution DSLR and event photographs locally on your own machine—zero cloud uploads, zero paid APIs.

---

## Key Features

- **100% Local AI Face Recognition Pipeline**
  - Extracts 512-dimensional **ArcFace** facial embeddings using **YuNet (ONNX)** for fast CPU inference (or **RetinaFace** for high-recall group detection).
  - Handles EXIF orientation and fast JPEG DCT draft decoding (`Image.draft`) so 10 MB+ DSLR photos scan rapidly while keeping original disk files untouched.
  - Crops padded `200×200 px` circular face avatars and caches lightweight `480px` grid thumbnails for smooth browsing across thousands of photos.
- **Smart Family-First Clustering & Incremental Matching**
  - Uses non-chaining cosine `AgglomerativeClustering(linkage="average")` with strict thresholds (`eps=0.35`) so unrelated people don't merge into mixed clusters.
  - Configurable minimum photo frequency (`30–50+` photos for recurring family/event members, with automatic pruning of `<= 10` transient background strangers).
  - Supports **incremental scanning** (skips already-scanned paths, heals moved file paths automatically, and matches new faces against existing person centroids).
- **Rich Gallery Management & Photo Editing**
  - **People Albums:** Horizontal scrollable avatar strip (`110×110 px`), inline name editing, profile picture selection from individual face crops, cluster **Merge With...**, and **Bulk Face Cleanup** (delete, split into new person, or move misclassified faces).
  - **Manual Face Tagging & Unassigned Promotion:** Promote unassigned face crops or drag a manual face box directly in the Lightbox to extract an embedding and auto-match recurring appearances across your gallery.
  - **Occasions & Favourites:** Apple Photos–style heart **Favourites**, custom **Occasions / Sections** (e.g., *Haldi*, *Sangeet*, *Wedding*, *Reception*), batch multi-select tagging, and scan-directly-into-occasion workflows.
  - **Non-Destructive UI & Lightbox Editor:** Dark/Light theme, full-resolution Lightbox with hover bounding-box highlights, keyboard navigation, **90° Rotate**, and interactive **Drag-to-Crop**.
- **Standalone & Pen-Drive Portable**
  - FastAPI serves the built React SPA directly on a single port (`127.0.0.1:8000`) with Windows one-click app-window launchers (`Launch FaceLens.bat`, `FaceLens.vbs`, `Stop FaceLens.bat`) and a clean event-copy helper (`Create New Gallery Copy.bat`).

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Backend & AI** | Python, FastAPI, Uvicorn, DeepFace, ONNX Runtime, OpenCV (YuNet), Pillow, scikit-learn, NumPy, aiosqlite, SQLite |
| **Frontend** | React 18, Vite, Tailwind CSS, Lucide Icons |

---

## Project Structure

```text
face-gallery-app/
├── backend/
│   ├── app/
│   │   ├── ai.py           # Fast JPEG decode, YuNet/RetinaFace + ArcFace ONNX pipeline, crop/rotate
│   │   ├── clustering.py   # Cosine matching, AgglomerativeClustering, rare-face pruning, split/move
│   │   ├── config.py       # Portable paths, thresholds, and environment configuration
│   │   ├── database.py     # SQLite schema (photos, people, photo_faces, collections)
│   │   ├── main.py         # FastAPI REST endpoints, secure media serving, SPA static host
│   │   └── scanner.py      # Async folder/upload scanner with progress, stop support & path healing
│   ├── .env.example
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/     # TopBar, PeopleStrip, OccasionsBar, PersonHeader, UnassignedPanel, PhotoGrid, Lightbox
│   │   ├── api.js
│   │   └── App.jsx
│   ├── package.json
│   └── vite.config.js
├── assets/                 # App icon (facelens.ico)
├── Launch FaceLens.bat     # Single-click standalone desktop app launcher
├── FaceLens.vbs            # Silent windowless launcher
├── Stop FaceLens.bat       # Clean shutdown script
└── Create New Gallery Copy.bat
```

---

## Local Setup

### 1. Backend Setup
```bash
cd backend
cp .env.example .env
python -m venv .venv
# Windows:
.\.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### 2. Frontend Setup
```bash
cd frontend
npm install
npm run dev      # Development server on http://localhost:5173
# Or build for standalone single-server mode:
npm run build    # Served automatically by FastAPI at http://127.0.0.1:8000
```

> **Note on Privacy:** All personal databases (`gallery.db`), face crops (`avatars/`), thumbnails (`thumbs/`), uploaded photos (`uploads/`), `.env`, and AI model weights (`weights/`) are strictly excluded via `.gitignore` and never tracked in version control.
