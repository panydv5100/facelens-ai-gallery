"""SQLite database initialization, migrations, and connection helpers."""

from contextlib import asynccontextmanager
import aiosqlite
from app.config import DB_PATH, ensure_storage_dirs


SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    file_path TEXT NOT NULL UNIQUE,
    filename TEXT NOT NULL,
    scanned_at TEXT NOT NULL,
    is_favorite BOOLEAN NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS people (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    avatar_path TEXT,
    centroid_embedding TEXT NOT NULL,
    is_named BOOLEAN NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS photo_faces (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    photo_id INTEGER NOT NULL,
    person_id INTEGER,
    embedding TEXT NOT NULL,
    bbox TEXT NOT NULL,
    crop_path TEXT NOT NULL,
    FOREIGN KEY (photo_id) REFERENCES photos(id) ON DELETE CASCADE,
    FOREIGN KEY (person_id) REFERENCES people(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS collections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS collection_photos (
    collection_id INTEGER NOT NULL,
    photo_id INTEGER NOT NULL,
    PRIMARY KEY (collection_id, photo_id),
    FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE,
    FOREIGN KEY (photo_id) REFERENCES photos(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_photo_faces_photo_id ON photo_faces(photo_id);
CREATE INDEX IF NOT EXISTS idx_photo_faces_person_id ON photo_faces(person_id);
CREATE INDEX IF NOT EXISTS idx_collection_photos_photo_id ON collection_photos(photo_id);
"""


async def init_db() -> None:
    """Initialize SQLite schema, run additive migrations, and create storage folders."""
    ensure_storage_dirs()
    async with aiosqlite.connect(DB_PATH) as db:
        await db.executescript(SCHEMA_SQL)

        # Safe migration for existing gallery.db without is_favorite column
        cursor = await db.execute("PRAGMA table_info(photos)")
        cols = {row[1] for row in await cursor.fetchall()}
        if "is_favorite" not in cols:
            await db.execute(
                "ALTER TABLE photos ADD COLUMN is_favorite BOOLEAN NOT NULL DEFAULT 0"
            )

        await db.commit()


@asynccontextmanager
async def get_db():
    """Yield an aiosqlite connection configured with Row factory and foreign keys."""
    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        await db.execute("PRAGMA foreign_keys = ON;")
        yield db
