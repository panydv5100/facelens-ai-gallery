/**
 * API client helpers for the local AI Face-Scanned Photo Gallery backend.
 */

async function request(url, options = {}) {
  const response = await fetch(url, options);
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    const message =
      (typeof data === 'object' && data?.detail) ||
      (typeof data === 'string' && data) ||
      `Request failed (${response.status})`;
    throw new Error(message);
  }
  return data;
}

export function fetchConfig() {
  return request('/api/config');
}

export function fetchScanStatus() {
  return request('/api/scan/status');
}

export function stopScan() {
  return request('/api/scan/stop', {
    method: 'POST',
  });
}

export function scanFolder(
  folderPath,
  { detectorMode = 'fast', minSamples = 30, pruneRare = true, collectionId = null } = {}
) {
  return request('/api/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      folder_path: folderPath,
      detector_mode: detectorMode,
      min_samples: minSamples,
      prune_rare: pruneRare,
      collection_id: collectionId,
    }),
  });
}

export function uploadAndScanPhotos(
  fileList,
  { detectorMode = 'fast', minSamples = 30, pruneRare = true, collectionId = null } = {}
) {
  const formData = new FormData();
  for (const file of fileList) {
    formData.append('files', file);
  }
  formData.append('detector_mode', detectorMode);
  formData.append('min_samples', String(minSamples));
  formData.append('prune_rare', String(pruneRare));
  if (collectionId !== null && collectionId !== undefined) {
    formData.append('collection_id', String(collectionId));
  }
  return request('/api/scan', {
    method: 'POST',
    body: formData,
  });
}

export function reclusterUnassigned({ minSamples = 30, eps = 0.35, pruneRare = false } = {}) {
  return request('/api/recluster', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      min_samples: minSamples,
      eps,
      prune_rare: pruneRare,
    }),
  });
}

export function pruneRareFaces() {
  return request('/api/prune-rare', {
    method: 'POST',
  });
}

export function fetchPeople() {
  return request('/api/people');
}

export function fetchPhotos({ unassigned = false, favorites = false, collectionId = null } = {}) {
  const params = new URLSearchParams();
  if (unassigned) params.set('unassigned', 'true');
  if (favorites) params.set('favorites', 'true');
  if (collectionId !== null && collectionId !== undefined) {
    params.set('collection_id', String(collectionId));
  }
  const qs = params.toString();
  return request(`/api/photos${qs ? `?${qs}` : ''}`);
}

export function fetchPersonPhotos(personId) {
  return request(`/api/people/${personId}/photos`);
}

export function updatePerson(personId, payload) {
  return request(`/api/people/${personId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function bulkFaceAction(personId, payload) {
  return request(`/api/people/${personId}/faces/bulk-action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function deleteFaceFromPerson(personId, faceId) {
  return request(`/api/people/${personId}/faces/${faceId}`, {
    method: 'DELETE',
  });
}

export function mergePeople(sourceId, targetId) {
  return request('/api/people/merge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source_id: sourceId, target_id: targetId }),
  });
}

export function toggleFavorite(photoId, isFavorite = null) {
  return request(`/api/photos/${photoId}/favorite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(isFavorite === null ? {} : { is_favorite: isFavorite }),
  });
}

export function fetchCollections() {
  return request('/api/collections');
}

export function createCollection(name) {
  return request('/api/collections', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
}

export function deleteCollection(collectionId) {
  return request(`/api/collections/${collectionId}`, {
    method: 'DELETE',
  });
}

export function addPhotosToCollection(collectionId, photoIds) {
  return request(`/api/collections/${collectionId}/photos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ photo_ids: photoIds }),
  });
}

export function removePhotoFromCollection(collectionId, photoId) {
  return request(`/api/collections/${collectionId}/photos/${photoId}`, {
    method: 'DELETE',
  });
}

export function fetchUnassignedFaces() {
  return request('/api/unassigned-faces');
}

export function promoteFaces(payload) {
  return request('/api/faces/promote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function addManualFace(photoId, payload) {
  return request(`/api/photos/${photoId}/manual-face`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function transformPhoto(photoId, payload) {
  return request(`/api/photos/${photoId}/transform`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}
