import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import {
  addManualFace,
  addPhotosToCollection,
  bulkFaceAction,
  createCollection,
  deleteCollection,
  deleteFaceFromPerson,
  fetchCollections,
  fetchConfig,
  fetchPeople,
  fetchPersonPhotos,
  fetchPhotos,
  fetchScanStatus,
  fetchUnassignedFaces,
  mergePeople,
  promoteFaces,
  pruneRareFaces,
  reclusterUnassigned,
  removePhotoFromCollection,
  scanFolder,
  stopScan,
  toggleFavorite,
  transformPhoto,
  updatePerson,
  uploadAndScanPhotos,
} from './api';
import TopBar from './components/TopBar';
import PeopleStrip from './components/PeopleStrip';
import OccasionsBar from './components/OccasionsBar';
import PersonHeader from './components/PersonHeader';
import UnassignedPanel from './components/UnassignedPanel';
import PhotoGrid from './components/PhotoGrid';
import Lightbox from './components/Lightbox';

export default function App() {
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem('facelens-theme');
    return saved ? saved === 'dark' : true;
  });

  const [folderPath, setFolderPath] = useState('');
  const [detectorMode, setDetectorMode] = useState('fast');
  const [minSamples, setMinSamples] = useState(30);
  const [pruneRare, setPruneRare] = useState(true);

  const [people, setPeople] = useState([]);
  const [collections, setCollections] = useState([]);
  const [unassignedFaces, setUnassignedFaces] = useState([]);
  const [photos, setPhotos] = useState([]);
  const [totalPhotos, setTotalPhotos] = useState(0);
  const [favoritesCount, setFavoritesCount] = useState(0);
  const [unassignedCount, setUnassignedCount] = useState(0);

  // 'all' | 'person' | 'unassigned' | 'favorites' | 'collection'
  const [viewMode, setViewMode] = useState('all');
  const [selectedPersonId, setSelectedPersonId] = useState(null);
  const [selectedCollectionId, setSelectedCollectionId] = useState(null);
  const [activePerson, setActivePerson] = useState(null);
  const [personFaceCrops, setPersonFaceCrops] = useState([]);

  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedPhotoIds, setSelectedPhotoIds] = useState([]);
  const [photoVersionMap, setPhotoVersionMap] = useState({});

  const [loadingPhotos, setLoadingPhotos] = useState(true);
  const [isScanning, setIsScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState(null);
  const sawRunningRef = useRef(false);
  const [banner, setBanner] = useState(null);
  const [lightboxIndex, setLightboxIndex] = useState(null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('facelens-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  const loadGalleryData = useCallback(
    async (mode = 'all', personId = null, collectionId = null) => {
      setLoadingPhotos(true);
      try {
        const [peopleData, collectionsData, allPhotosMeta] = await Promise.all([
          fetchPeople(),
          fetchCollections(),
          fetchPhotos(),
        ]);
        setPeople(peopleData);
        setCollections(collectionsData);
        setTotalPhotos(allPhotosMeta.total_photos);
        setFavoritesCount(allPhotosMeta.favorites_count || 0);
        setUnassignedCount(allPhotosMeta.unassigned_faces_count);

        if (mode === 'person' && personId !== null) {
          try {
            const personData = await fetchPersonPhotos(personId);
            setActivePerson(personData.person);
            setPhotos(personData.photos);
            setPersonFaceCrops(personData.face_crops);
            setUnassignedFaces([]);
            return;
          } catch {
            setViewMode('all');
            setSelectedPersonId(null);
          }
        }

        setActivePerson(null);
        setPersonFaceCrops([]);

        if (mode === 'unassigned') {
          const [unassignedData, faceList] = await Promise.all([
            fetchPhotos({ unassigned: true }),
            fetchUnassignedFaces(),
          ]);
          setPhotos(unassignedData.photos);
          setUnassignedFaces(faceList);
        } else if (mode === 'favorites') {
          const favData = await fetchPhotos({ favorites: true });
          setPhotos(favData.photos);
          setUnassignedFaces([]);
        } else if (mode === 'collection' && collectionId !== null) {
          const colData = await fetchPhotos({ collectionId });
          setPhotos(colData.photos);
          setUnassignedFaces([]);
        } else {
          setPhotos(allPhotosMeta.photos);
          setUnassignedFaces([]);
        }
      } catch (err) {
        setBanner({ type: 'error', text: err.message });
      } finally {
        setLoadingPhotos(false);
      }
    },
    []
  );

  useEffect(() => {
    fetchConfig()
      .then((cfg) => {
        if (cfg?.default_scan_folder) setFolderPath(cfg.default_scan_folder);
        if (cfg?.detector_mode) setDetectorMode(cfg.detector_mode);
        if (cfg?.min_samples) {
          setMinSamples(cfg.min_samples);
          setPruneRare(cfg.min_samples >= 15);
        }
      })
      .catch(() => {});

    fetchScanStatus()
      .then((status) => {
        if (status?.running) {
          sawRunningRef.current = true;
          setScanStatus(status);
          setIsScanning(true);
        }
      })
      .catch(() => {});

    loadGalleryData('all', null, null);
  }, [loadGalleryData]);

  useEffect(() => {
    if (!isScanning) {
      sawRunningRef.current = false;
      return;
    }
    let active = true;
    const interval = setInterval(async () => {
      try {
        const status = await fetchScanStatus();
        if (!active) return;
        setScanStatus(status);
        if (status?.running) {
          sawRunningRef.current = true;
        } else if (sawRunningRef.current) {
          sawRunningRef.current = false;
          setIsScanning(false);
          loadGalleryData(viewMode, selectedPersonId, selectedCollectionId);
        }
      } catch {
        // Ignore transient polling errors
      }
    }, 650);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [isScanning, loadGalleryData, viewMode, selectedPersonId, selectedCollectionId]);

  const refreshCurrentView = () =>
    loadGalleryData(viewMode, selectedPersonId, selectedCollectionId);

  const handleMinSamplesChange = (val) => {
    setMinSamples(val);
    setPruneRare(val >= 15);
  };

  const handleScanResult = async (result) => {
    const label = result.cancelled ? 'Scan stopped early' : 'Scan complete';
    const prunedMsg = result.pruned_rare_faces
      ? `, ${result.pruned_rare_faces} rare strangers ignored`
      : '';
    const colMsg = result.collection_linked
      ? `, added ${result.collection_linked} to occasion`
      : '';
    setBanner({
      type: 'success',
      text: `${label}: ${result.scanned_photos} new photos (${result.skipped_photos} already scanned), ${result.new_faces} faces detected, ${result.new_people} new people formed${prunedMsg}${colMsg}.`,
    });
    await refreshCurrentView();
  };

  const handleScanFolder = async () => {
    setBanner(null);
    setIsScanning(true);
    setScanStatus(null);
    const activeColId = viewMode === 'collection' ? selectedCollectionId : null;
    try {
      const result = await scanFolder(folderPath, {
        detectorMode,
        minSamples,
        pruneRare,
        collectionId: activeColId,
      });
      await handleScanResult(result);
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setIsScanning(false);
      setScanStatus(null);
    }
  };

  const handleStopScan = async () => {
    try {
      const status = await stopScan();
      setScanStatus(status);
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleUploadFiles = async (files) => {
    setBanner(null);
    setIsScanning(true);
    setScanStatus(null);
    const activeColId = viewMode === 'collection' ? selectedCollectionId : null;
    try {
      const result = await uploadAndScanPhotos(files, {
        detectorMode,
        minSamples,
        pruneRare,
        collectionId: activeColId,
      });
      await handleScanResult(result);
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setIsScanning(false);
      setScanStatus(null);
    }
  };

  const handleRecluster = async () => {
    try {
      const res = await reclusterUnassigned({ minSamples, pruneRare });
      setBanner({
        type: 'success',
        text: `Re-clustered unassigned faces (min ${minSamples} photos): ${res.new_people} new people formed, ${res.pruned_rare_faces || 0} rare faces ignored.`,
      });
      await refreshCurrentView();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handlePruneRareNow = async () => {
    try {
      const res = await pruneRareFaces();
      setBanner({
        type: 'success',
        text: `Cleaned up ${res.pruned_rare_faces} rare stranger face detections (≤ 10 photos).`,
      });
      await refreshCurrentView();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const switchView = (mode, personId = null, collectionId = null) => {
    setViewMode(mode);
    setSelectedPersonId(personId);
    setSelectedCollectionId(collectionId);
    setSelectedPhotoIds([]);
    loadGalleryData(mode, personId, collectionId);
  };

  const handleUpdateName = async (personId, newName) => {
    try {
      await updatePerson(personId, { name: newName });
      await loadGalleryData('person', personId, null);
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleSetProfilePic = async (personId, avatarPath) => {
    try {
      await updatePerson(personId, { avatar_path: avatarPath });
      await loadGalleryData('person', personId, null);
      setBanner({ type: 'success', text: 'Updated profile picture.' });
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleMergeWith = async (sourceId, targetId) => {
    try {
      const res = await mergePeople(sourceId, targetId);
      switchView('person', targetId, null);
      setBanner({
        type: 'success',
        text: `Merged ${res.reassigned_faces} faces into ${res.merged_into.name}.`,
      });
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleBulkFaceAction = async (personId, payload) => {
    try {
      const res = await bulkFaceAction(personId, payload);
      if (res.action === 'split' && res.created_person_id) {
        setBanner({
          type: 'success',
          text: `Split ${res.affected_faces} faces into a new person profile.`,
        });
      } else if (res.action === 'move') {
        setBanner({
          type: 'success',
          text: `Moved ${res.affected_faces} faces to target person.`,
        });
      } else {
        setBanner({
          type: 'success',
          text: `Removed ${res.affected_faces} face${res.affected_faces === 1 ? '' : 's'} from this profile.`,
        });
      }

      if (res.source_deleted) {
        switchView('all', null, null);
      } else {
        await refreshCurrentView();
      }
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleRemoveFaceFromLightbox = async (personId, faceId) => {
    try {
      await deleteFaceFromPerson(personId, faceId);
      setLightboxIndex(null);
      await refreshCurrentView();
      setBanner({ type: 'success', text: 'Removed face tag from person profile.' });
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleToggleFavorite = async (photoId, nextState) => {
    try {
      const res = await toggleFavorite(photoId, nextState);
      setPhotos((prev) => {
        const updated = prev.map((p) =>
          p.id === photoId ? { ...p, is_favorite: res.is_favorite } : p
        );
        return viewMode === 'favorites' && !res.is_favorite
          ? updated.filter((p) => p.id !== photoId)
          : updated;
      });
      setFavoritesCount((c) => Math.max(0, c + (res.is_favorite ? 1 : -1)));
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleCreateCollection = async (name) => {
    try {
      const created = await createCollection(name);
      const updated = await fetchCollections();
      setCollections(updated);
      setBanner({ type: 'success', text: `Occasion "${created.name}" ready.` });
      return created;
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
      return null;
    }
  };

  const handleDeleteCollection = async (collectionId) => {
    try {
      await deleteCollection(collectionId);
      if (viewMode === 'collection' && selectedCollectionId === collectionId) {
        switchView('all', null, null);
      } else {
        await refreshCurrentView();
      }
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleTogglePhotoCollection = async (collectionId, photoId, shouldAdd) => {
    try {
      if (shouldAdd) {
        await addPhotosToCollection(collectionId, [photoId]);
      } else {
        await removePhotoFromCollection(collectionId, photoId);
      }
      await refreshCurrentView();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleBatchAddToCollection = async (collectionId) => {
    if (selectedPhotoIds.length === 0) return;
    try {
      await addPhotosToCollection(collectionId, selectedPhotoIds);
      setSelectionMode(false);
      setSelectedPhotoIds([]);
      await refreshCurrentView();
      setBanner({ type: 'success', text: 'Added selected photos to occasion.' });
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleBatchFavorite = async () => {
    if (selectedPhotoIds.length === 0) return;
    try {
      await Promise.all(selectedPhotoIds.map((pid) => toggleFavorite(pid, true)));
      setSelectionMode(false);
      setSelectedPhotoIds([]);
      await refreshCurrentView();
      setBanner({ type: 'success', text: 'Added selected photos to Favourites.' });
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handlePromoteFaces = async (payload) => {
    try {
      const res = await promoteFaces(payload);
      const matchedMsg = res.auto_matched_faces
        ? ` and auto-matched ${res.auto_matched_faces} recurring faces`
        : '';
      setBanner({
        type: 'success',
        text: `Added "${res.person?.name || 'Person'}" (${res.seed_faces} selected${matchedMsg}).`,
      });
      await refreshCurrentView();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleAddManualFace = async (photoId, payload) => {
    try {
      const res = await addManualFace(photoId, payload);
      const matchedMsg = res.auto_matched_faces
        ? ` + auto-matched ${res.auto_matched_faces} recurring photos`
        : '';
      setBanner({
        type: 'success',
        text: `Tagged "${res.person?.name || 'Person'}"${matchedMsg}.`,
      });
      await refreshCurrentView();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleTransformPhoto = async (photoId, payload) => {
    try {
      await transformPhoto(photoId, payload);
      setPhotoVersionMap((prev) => ({ ...prev, [photoId]: Date.now() }));
      await refreshCurrentView();
      setBanner({ type: 'success', text: 'Saved photo edit.' });
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const activeCollection = collections.find((c) => c.id === selectedCollectionId);

  let sectionHeading = `All Photos (${photos.length})`;
  if (viewMode === 'person' && activePerson) {
    sectionHeading = `${activePerson.name}'s Photos (${photos.length})`;
  } else if (viewMode === 'favorites') {
    sectionHeading = `Favourites (${photos.length})`;
  } else if (viewMode === 'unassigned') {
    sectionHeading = `Photos with Unassigned Faces (${photos.length})`;
  } else if (viewMode === 'collection' && activeCollection) {
    sectionHeading = `${activeCollection.name} (${photos.length})`;
  }

  return (
    <div className="min-h-screen flex flex-col">
      <TopBar
        folderPath={folderPath}
        onFolderPathChange={setFolderPath}
        onScanFolder={handleScanFolder}
        onStopScan={handleStopScan}
        onUploadFiles={handleUploadFiles}
        detectorMode={detectorMode}
        onDetectorModeChange={setDetectorMode}
        minSamples={minSamples}
        onMinSamplesChange={handleMinSamplesChange}
        pruneRare={pruneRare}
        onPruneRareChange={setPruneRare}
        onRecluster={handleRecluster}
        onPruneRareNow={handlePruneRareNow}
        isScanning={isScanning}
        scanStatus={scanStatus}
        activeCollection={viewMode === 'collection' ? activeCollection : null}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((prev) => !prev)}
        onResetView={() => switchView('all', null, null)}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {banner && (
          <div
            className={`mb-6 rounded-2xl border px-4 py-3 flex items-start justify-between gap-3 text-sm ${
              banner.type === 'error'
                ? 'border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                : 'border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {banner.type === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span>{banner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              aria-label="Dismiss notification"
              className="p-0.5 opacity-70 hover:opacity-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <PeopleStrip
          people={people}
          selectedPersonId={selectedPersonId}
          viewMode={viewMode}
          totalPhotos={totalPhotos}
          favoritesCount={favoritesCount}
          unassignedCount={unassignedCount}
          onSelectAll={() => switchView('all', null, null)}
          onSelectFavorites={() => switchView('favorites', null, null)}
          onSelectUnassigned={() => switchView('unassigned', null, null)}
          onSelectPerson={(pid) => switchView('person', pid, null)}
        />

        <OccasionsBar
          collections={collections}
          selectedCollectionId={selectedCollectionId}
          viewMode={viewMode}
          onSelectCollection={(cid) => switchView('collection', null, cid)}
          onCreateCollection={handleCreateCollection}
          onDeleteCollection={handleDeleteCollection}
        />

        {viewMode === 'person' && activePerson && (
          <PersonHeader
            person={activePerson}
            faceCrops={personFaceCrops}
            allPeople={people}
            onBack={() => switchView('all', null, null)}
            onUpdateName={handleUpdateName}
            onSetProfilePic={handleSetProfilePic}
            onMergeWith={handleMergeWith}
            onBulkFaceAction={handleBulkFaceAction}
          />
        )}

        {viewMode === 'unassigned' && (
          <UnassignedPanel
            faces={unassignedFaces}
            people={people}
            onPromoteFaces={handlePromoteFaces}
          />
        )}

        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
              {sectionHeading}
            </h2>
          </div>

          <PhotoGrid
            photos={photos}
            loading={loadingPhotos}
            photoVersionMap={photoVersionMap}
            collections={collections}
            selectionMode={selectionMode}
            selectedPhotoIds={selectedPhotoIds}
            onToggleSelectionMode={() => {
              setSelectionMode((prev) => !prev);
              setSelectedPhotoIds([]);
            }}
            onToggleSelectPhoto={(pid) =>
              setSelectedPhotoIds((prev) =>
                prev.includes(pid) ? prev.filter((x) => x !== pid) : [...prev, pid]
              )
            }
            onSelectAllPhotos={() => setSelectedPhotoIds(photos.map((p) => p.id))}
            onClearSelectedPhotos={() => setSelectedPhotoIds([])}
            onBatchAddToCollection={handleBatchAddToCollection}
            onBatchFavorite={handleBatchFavorite}
            onToggleFavorite={handleToggleFavorite}
            onOpenPhoto={(idx) => setLightboxIndex(idx)}
          />
        </section>
      </main>

      <Lightbox
        photos={photos}
        activeIndex={lightboxIndex}
        photoVersionMap={photoVersionMap}
        people={people}
        collections={collections}
        onClose={() => setLightboxIndex(null)}
        onNavigate={(idx) => setLightboxIndex(idx)}
        onSelectPerson={(pid) => switchView('person', pid, null)}
        onRemoveFaceFromPerson={handleRemoveFaceFromLightbox}
        onToggleFavorite={handleToggleFavorite}
        onTogglePhotoCollection={handleTogglePhotoCollection}
        onCreateCollection={handleCreateCollection}
        onPromoteFaces={handlePromoteFaces}
        onAddManualFace={handleAddManualFace}
        onTransformPhoto={handleTransformPhoto}
      />
    </div>
  );
}
