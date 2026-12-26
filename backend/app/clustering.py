"""Face embedding similarity matching, strict DBSCAN clustering, and profile cleanup."""

import json
import re
import numpy as np
from sklearn.cluster import AgglomerativeClustering
import aiosqlite

from app.config import (
    AVATARS_DIR,
    DBSCAN_EPS,
    DBSCAN_MIN_SAMPLES,
    IGNORE_RARE_THRESHOLD,
    MATCH_THRESHOLD,
)


def normalize_vector(vec: list[float] | np.ndarray) -> np.ndarray:
    """Return an L2-normalized float64 vector."""
    arr = np.asarray(vec, dtype=np.float64)
    norm = np.linalg.norm(arr)
    if norm == 0.0:
        return arr
    return arr / norm


def cosine_distance(vec_a: list[float] | np.ndarray, vec_b: list[float] | np.ndarray) -> float:
    """Compute cosine distance (1 - cosine_similarity) in [0.0, 2.0]."""
    norm_a = normalize_vector(vec_a)
    norm_b = normalize_vector(vec_b)
    if np.linalg.norm(norm_a) == 0.0 or np.linalg.norm(norm_b) == 0.0:
        return 1.0
    similarity = float(np.dot(norm_a, norm_b))
    return float(np.clip(1.0 - similarity, 0.0, 2.0))


def compute_centroid(embeddings: list[list[float]]) -> list[float]:
    """Compute L2-normalized average centroid from a list of embeddings."""
    normalized = np.array([normalize_vector(e) for e in embeddings], dtype=np.float64)
    mean_vec = np.mean(normalized, axis=0)
    centroid = normalize_vector(mean_vec)
    return [float(x) for x in centroid]


async def recompute_person_centroid(db: aiosqlite.Connection, person_id: int) -> None:
    """Recalculate and persist a person's centroid embedding from their assigned faces."""
    cursor = await db.execute(
        "SELECT embedding FROM photo_faces WHERE person_id = ?",
        (person_id,),
    )
    rows = await cursor.fetchall()
    if not rows:
        return

    embeddings = [json.loads(row["embedding"]) for row in rows]
    centroid = compute_centroid(embeddings)
    await db.execute(
        "UPDATE people SET centroid_embedding = ? WHERE id = ?",
        (json.dumps(centroid), person_id),
    )


async def _next_person_number(db: aiosqlite.Connection) -> int:
    """Determine the next sequential Person N index without colliding with existing names."""
    cursor = await db.execute("SELECT name FROM people")
    rows = await cursor.fetchall()
    max_num = 0
    for row in rows:
        match = re.match(r"^Person\s+(\d+)$", row["name"].strip())
        if match:
            max_num = max(max_num, int(match.group(1)))
    return max_num + 1


def _delete_crop_files(crop_paths: list[str], protected_paths: set[str]) -> None:
    """Delete orphan avatar crop files safely from AVATARS_DIR."""
    for crop in crop_paths:
        if not crop or crop in protected_paths:
            continue
        file_path = AVATARS_DIR / crop
        if file_path.is_file():
            try:
                file_path.unlink()
            except OSError:
                pass


async def prune_rare_unassigned_faces(
    db: aiosqlite.Connection,
    eps: float = DBSCAN_EPS,
    max_appearances: int = IGNORE_RARE_THRESHOLD,
) -> int:
    """
    Remove unassigned faces belonging to people who appear in <= max_appearances photos
    so transient background strangers do not bloat SQLite or slow future scans.
    """
    cursor = await db.execute(
        "SELECT id, photo_id, embedding, crop_path FROM photo_faces WHERE person_id IS NULL"
    )
    rows = await cursor.fetchall()
    if not rows:
        return 0

    to_delete_ids: list[int] = []
    to_delete_crops: list[str] = []

    if len(rows) == 1:
        if 1 <= max_appearances:
            to_delete_ids.append(rows[0]["id"])
            to_delete_crops.append(rows[0]["crop_path"])
    else:
        matrix = np.array(
            [normalize_vector(json.loads(r["embedding"])) for r in rows],
            dtype=np.float64,
        )
        labels = AgglomerativeClustering(
            n_clusters=None,
            metric="cosine",
            linkage="average",
            distance_threshold=eps,
        ).fit_predict(matrix)
        clusters: dict[int, list[aiosqlite.Row]] = {}
        for row, label in zip(rows, labels):
            clusters.setdefault(int(label), []).append(row)

        for members in clusters.values():
            distinct_photos = len({m["photo_id"] for m in members})
            if distinct_photos <= max_appearances:
                for m in members:
                    to_delete_ids.append(m["id"])
                    to_delete_crops.append(m["crop_path"])

    if not to_delete_ids:
        return 0

    placeholders = ",".join("?" for _ in to_delete_ids)
    await db.execute(f"DELETE FROM photo_faces WHERE id IN ({placeholders})", to_delete_ids)

    prot_cur = await db.execute("SELECT avatar_path FROM people WHERE avatar_path IS NOT NULL")
    protected = {r["avatar_path"] for r in await prot_cur.fetchall()}
    _delete_crop_files(to_delete_crops, protected)
    return len(to_delete_ids)


async def assign_new_and_unassigned_faces(
    db: aiosqlite.Connection,
    newly_inserted_face_ids: list[int],
    min_samples: int = DBSCAN_MIN_SAMPLES,
    eps: float = DBSCAN_EPS,
    match_threshold: float = MATCH_THRESHOLD,
    prune_rare: bool | None = None,
) -> dict[str, int]:
    """
    1. Match newly inserted faces against existing people centroids (distance < match_threshold).
    2. Cluster unassigned faces with DBSCAN(eps, min_samples) ensuring >= min_samples distinct photos.
    3. Optionally prune rare strangers appearing in <= IGNORE_RARE_THRESHOLD photos.
    """
    assigned_existing = 0
    touched_people: set[int] = set()

    if newly_inserted_face_ids:
        cursor = await db.execute(
            "SELECT id, centroid_embedding FROM people ORDER BY id ASC"
        )
        people_rows = await cursor.fetchall()
        people_centroids = [
            (row["id"], normalize_vector(json.loads(row["centroid_embedding"])))
            for row in people_rows
        ]

        if people_centroids:
            placeholders = ",".join("?" for _ in newly_inserted_face_ids)
            face_cursor = await db.execute(
                f"SELECT id, embedding FROM photo_faces WHERE id IN ({placeholders})",
                newly_inserted_face_ids,
            )
            new_faces = await face_cursor.fetchall()

            for face in new_faces:
                emb = json.loads(face["embedding"])
                best_person_id = None
                best_dist = match_threshold

                for person_id, centroid_vec in people_centroids:
                    dist = cosine_distance(emb, centroid_vec)
                    if dist < best_dist:
                        best_dist = dist
                        best_person_id = person_id

                if best_person_id is not None:
                    await db.execute(
                        "UPDATE photo_faces SET person_id = ? WHERE id = ?",
                        (best_person_id, face["id"]),
                    )
                    touched_people.add(best_person_id)
                    assigned_existing += 1

        for person_id in touched_people:
            await recompute_person_centroid(db, person_id)

    # Cluster remaining unassigned faces
    unassigned_cursor = await db.execute(
        "SELECT id, photo_id, embedding, bbox, crop_path FROM photo_faces WHERE person_id IS NULL ORDER BY id ASC"
    )
    unassigned_rows = await unassigned_cursor.fetchall()

    new_people_count = 0
    clustered_faces_count = 0

    if len(unassigned_rows) >= min_samples:
        matrix = np.array(
            [normalize_vector(json.loads(row["embedding"])) for row in unassigned_rows],
            dtype=np.float64,
        )
        labels = AgglomerativeClustering(
            n_clusters=None,
            metric="cosine",
            linkage="average",
            distance_threshold=eps,
        ).fit_predict(matrix)

        clusters: dict[int, list[aiosqlite.Row]] = {}
        for row, label in zip(unassigned_rows, labels):
            clusters.setdefault(int(label), []).append(row)

        next_num = await _next_person_number(db)
        for label in sorted(clusters.keys()):
            members = clusters[label]
            # Enforce minimum distinct photo appearances so repeated detections in fewer photos don't qualify
            if len({m["photo_id"] for m in members}) < min_samples:
                continue

            member_embeddings = [json.loads(m["embedding"]) for m in members]
            centroid = compute_centroid(member_embeddings)

            best_member = max(
                members,
                key=lambda m: (json.loads(m["bbox"])["w"] * json.loads(m["bbox"])["h"]),
            )
            person_name = f"Person {next_num}"
            next_num += 1

            insert_cur = await db.execute(
                """
                INSERT INTO people (name, avatar_path, centroid_embedding, is_named)
                VALUES (?, ?, ?, 0)
                """,
                (person_name, best_member["crop_path"], json.dumps(centroid)),
            )
            new_person_id = insert_cur.lastrowid

            member_ids = [m["id"] for m in members]
            placeholders = ",".join("?" for _ in member_ids)
            await db.execute(
                f"UPDATE photo_faces SET person_id = ? WHERE id IN ({placeholders})",
                [new_person_id, *member_ids],
            )
            new_people_count += 1
            clustered_faces_count += len(members)

    # Auto-prune rare faces (<= 10 appearances) when running with family threshold (>= 15)
    should_prune = prune_rare if prune_rare is not None else (min_samples >= 15)
    pruned_faces = 0
    if should_prune:
        pruned_faces = await prune_rare_unassigned_faces(
            db,
            eps=eps,
            max_appearances=min(IGNORE_RARE_THRESHOLD, max(1, min_samples - 1)),
        )

    rem_cur = await db.execute("SELECT COUNT(*) AS cnt FROM photo_faces WHERE person_id IS NULL")
    rem_row = await rem_cur.fetchone()
    remaining_unassigned = int(rem_row["cnt"]) if rem_row else 0

    await db.commit()
    return {
        "assigned_existing_faces": assigned_existing,
        "new_people": new_people_count,
        "clustered_faces": clustered_faces_count,
        "pruned_rare_faces": pruned_faces,
        "unassigned_faces": remaining_unassigned,
    }


async def apply_face_bulk_action(
    db: aiosqlite.Connection,
    person_id: int,
    face_ids: list[int],
    action: str,
    target_person_id: int | None = None,
) -> dict:
    """
    Remove, unassign, split into a new person, or move selected face_ids out of person_id.
    Automatically updates centroids, refreshes profile avatars, or removes empty profiles.
    """
    if not face_ids:
        raise ValueError("No face IDs provided.")

    person_cur = await db.execute(
        "SELECT id, avatar_path FROM people WHERE id = ?",
        (person_id,),
    )
    person_row = await person_cur.fetchone()
    if not person_row:
        raise LookupError("Person not found.")

    placeholders = ",".join("?" for _ in face_ids)
    faces_cur = await db.execute(
        f"""
        SELECT id, embedding, bbox, crop_path
        FROM photo_faces
        WHERE person_id = ? AND id IN ({placeholders})
        """,
        [person_id, *face_ids],
    )
    target_faces = await faces_cur.fetchall()
    if not target_faces:
        raise LookupError("None of the specified faces belong to this person.")

    valid_ids = [r["id"] for r in target_faces]
    valid_ph = ",".join("?" for _ in valid_ids)
    created_person_id = None

    if action == "delete":
        await db.execute(f"DELETE FROM photo_faces WHERE id IN ({valid_ph})", valid_ids)
        prot_cur = await db.execute(
            "SELECT avatar_path FROM people WHERE id != ? AND avatar_path IS NOT NULL",
            (person_id,),
        )
        protected = {r["avatar_path"] for r in await prot_cur.fetchall()}
        _delete_crop_files([r["crop_path"] for r in target_faces], protected)

    elif action == "unassign":
        await db.execute(
            f"UPDATE photo_faces SET person_id = NULL WHERE id IN ({valid_ph})",
            valid_ids,
        )

    elif action == "split":
        embeddings = [json.loads(r["embedding"]) for r in target_faces]
        centroid = compute_centroid(embeddings)
        best_face = max(
            target_faces,
            key=lambda m: (json.loads(m["bbox"])["w"] * json.loads(m["bbox"])["h"]),
        )
        next_num = await _next_person_number(db)
        ins = await db.execute(
            """
            INSERT INTO people (name, avatar_path, centroid_embedding, is_named)
            VALUES (?, ?, ?, 0)
            """,
            (f"Person {next_num}", best_face["crop_path"], json.dumps(centroid)),
        )
        created_person_id = ins.lastrowid
        await db.execute(
            f"UPDATE photo_faces SET person_id = ? WHERE id IN ({valid_ph})",
            [created_person_id, *valid_ids],
        )

    elif action == "move":
        if target_person_id is None or target_person_id == person_id:
            raise ValueError("A different target_person_id is required for move.")
        tgt_cur = await db.execute("SELECT id FROM people WHERE id = ?", (target_person_id,))
        if not await tgt_cur.fetchone():
            raise LookupError("Target person not found.")
        await db.execute(
            f"UPDATE photo_faces SET person_id = ? WHERE id IN ({valid_ph})",
            [target_person_id, *valid_ids],
        )
        await recompute_person_centroid(db, target_person_id)

    else:
        raise ValueError(f"Unsupported action: {action}")

    # Refresh or delete source person depending on remaining faces
    rem_cur = await db.execute(
        "SELECT id, bbox, crop_path FROM photo_faces WHERE person_id = ?",
        (person_id,),
    )
    remaining_faces = await rem_cur.fetchall()

    source_deleted = False
    if not remaining_faces:
        await db.execute("DELETE FROM people WHERE id = ?", (person_id,))
        source_deleted = True
    else:
        await recompute_person_centroid(db, person_id)
        remaining_crops = {r["crop_path"] for r in remaining_faces}
        if person_row["avatar_path"] not in remaining_crops:
            best_rem = max(
                remaining_faces,
                key=lambda m: (json.loads(m["bbox"])["w"] * json.loads(m["bbox"])["h"]),
            )
            await db.execute(
                "UPDATE people SET avatar_path = ? WHERE id = ?",
                (best_rem["crop_path"], person_id),
            )

    await db.commit()
    return {
        "action": action,
        "affected_faces": len(valid_ids),
        "source_deleted": source_deleted,
        "created_person_id": created_person_id,
    }


async def promote_faces_to_person(
    db: aiosqlite.Connection,
    face_ids: list[int],
    name: str | None = None,
    target_person_id: int | None = None,
    auto_match: bool = True,
    match_threshold: float = MATCH_THRESHOLD,
) -> dict:
    """
    Create a new person (or assign to target_person_id) from unassigned/selected faces,
    and optionally auto-match similar unassigned faces across all photos.
    """
    if not face_ids:
        raise ValueError("No face IDs provided.")

    placeholders = ",".join("?" for _ in face_ids)
    cur = await db.execute(
        f"SELECT id, embedding, bbox, crop_path FROM photo_faces WHERE id IN ({placeholders})",
        face_ids,
    )
    seed_faces = await cur.fetchall()
    if not seed_faces:
        raise LookupError("Selected faces not found.")

    seed_embeddings = [json.loads(r["embedding"]) for r in seed_faces]

    if target_person_id is not None:
        p_cur = await db.execute("SELECT id, name FROM people WHERE id = ?", (target_person_id,))
        p_row = await p_cur.fetchone()
        if not p_row:
            raise LookupError("Target person not found.")
        person_id = target_person_id
        await db.execute(
            f"UPDATE photo_faces SET person_id = ? WHERE id IN ({placeholders})",
            [person_id, *face_ids],
        )
        await recompute_person_centroid(db, person_id)
    else:
        cleaned_name = name.strip() if name else ""
        is_named = 1 if cleaned_name else 0
        if not cleaned_name:
            cleaned_name = f"Person {await _next_person_number(db)}"

        centroid = compute_centroid(seed_embeddings)
        best_face = max(
            seed_faces,
            key=lambda m: (json.loads(m["bbox"])["w"] * json.loads(m["bbox"])["h"]),
        )
        ins = await db.execute(
            """
            INSERT INTO people (name, avatar_path, centroid_embedding, is_named)
            VALUES (?, ?, ?, ?)
            """,
            (cleaned_name, best_face["crop_path"], json.dumps(centroid), is_named),
        )
        person_id = ins.lastrowid
        await db.execute(
            f"UPDATE photo_faces SET person_id = ? WHERE id IN ({placeholders})",
            [person_id, *face_ids],
        )

    auto_matched = 0
    if auto_match:
        p_cur = await db.execute(
            "SELECT centroid_embedding FROM people WHERE id = ?",
            (person_id,),
        )
        p_row = await p_cur.fetchone()
        centroid_vec = normalize_vector(json.loads(p_row["centroid_embedding"]))
        effective_threshold = max(match_threshold, 0.38)

        un_cur = await db.execute(
            "SELECT id, embedding FROM photo_faces WHERE person_id IS NULL"
        )
        unassigned_rows = await un_cur.fetchall()
        matched_ids: list[int] = []
        for u in unassigned_rows:
            dist = cosine_distance(json.loads(u["embedding"]), centroid_vec)
            if dist < effective_threshold:
                matched_ids.append(u["id"])

        if matched_ids:
            m_ph = ",".join("?" for _ in matched_ids)
            await db.execute(
                f"UPDATE photo_faces SET person_id = ? WHERE id IN ({m_ph})",
                [person_id, *matched_ids],
            )
            auto_matched = len(matched_ids)
            await recompute_person_centroid(db, person_id)

    await db.commit()
    return {
        "person_id": person_id,
        "seed_faces": len(seed_faces),
        "auto_matched_faces": auto_matched,
    }
