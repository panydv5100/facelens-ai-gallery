import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Crop,
  FolderHeart,
  FolderOpen,
  Heart,
  Plus,
  RotateCcw,
  RotateCw,
  Save,
  ScanFace,
  Sparkles,
  User,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';

export default function Lightbox({
  photos,
  activeIndex,
  photoVersionMap = {},
  people = [],
  collections = [],
  onClose,
  onNavigate,
  onSelectPerson,
  onRemoveFaceFromPerson,
  onToggleFavorite,
  onTogglePhotoCollection,
  onCreateCollection,
  onPromoteFaces,
  onAddManualFace,
  onTransformPhoto,
}) {
  const [hoveredFaceId, setHoveredFaceId] = useState(null);
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });

  // Edit / interaction modes: 'view' | 'crop' | 'tag-face'
  const [mode, setMode] = useState('view');
  const [pendingRotation, setPendingRotation] = useState(0);
  const [savingTransform, setSavingTransform] = useState(false);

  // Drag rectangle in normalized [0..1] image coordinates
  const imgRef = useRef(null);
  const [dragStart, setDragStart] = useState(null);
  const [drawBox, setDrawBox] = useState(null); // { x, y, w, h } in [0..1]

  // Manual face tagging form state
  const [tagName, setTagName] = useState('');
  const [tagTargetPersonId, setTagTargetPersonId] = useState('');
  const [tagAutoMatch, setTagAutoMatch] = useState(true);
  const [savingTag, setSavingTag] = useState(false);

  // Unassigned face quick-promote state
  const [promotingFaceId, setPromotingFaceId] = useState(null);
  const [promoteName, setPromoteName] = useState('');

  // Quick new occasion inline input
  const [newOccasionName, setNewOccasionName] = useState('');

  const photo = activeIndex !== null ? photos[activeIndex] : null;

  useEffect(() => {
    setHoveredFaceId(null);
    setNaturalSize({ width: 0, height: 0 });
    setMode('view');
    setPendingRotation(0);
    setDragStart(null);
    setDrawBox(null);
    setTagName('');
    setTagTargetPersonId('');
    setPromotingFaceId(null);
    setPromoteName('');
  }, [photo?.id]);

  useEffect(() => {
    if (activeIndex === null) return;

    const handleKeyDown = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        return;
      }
      if (e.key === 'Escape') {
        if (mode !== 'view') {
          setMode('view');
          setDrawBox(null);
        } else {
          onClose();
        }
      } else if (e.key === 'ArrowLeft' && activeIndex > 0 && mode === 'view') {
        onNavigate(activeIndex - 1);
      } else if (e.key === 'ArrowRight' && activeIndex < photos.length - 1 && mode === 'view') {
        onNavigate(activeIndex + 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeIndex, photos.length, mode, onClose, onNavigate]);

  if (activeIndex === null || !photo) return null;

  const hasPrev = activeIndex > 0;
  const hasNext = activeIndex < photos.length - 1;
  const hoveredFace = photo.faces?.find((f) => f.face_id === hoveredFaceId);
  const version = photoVersionMap[photo.id];
  const imgSrc = version ? `${photo.photo_url}?v=${version}` : photo.photo_url;

  const getRelativePoint = (e) => {
    const rect = imgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handlePointerDown = (e) => {
    if (mode === 'view' || pendingRotation !== 0) return;
    e.preventDefault();
    const pt = getRelativePoint(e);
    if (!pt) return;
    setDragStart(pt);
    setDrawBox({ x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const handlePointerMove = (e) => {
    if (!dragStart || mode === 'view') return;
    const pt = getRelativePoint(e);
    if (!pt) return;
    const x = Math.min(dragStart.x, pt.x);
    const y = Math.min(dragStart.y, pt.y);
    const w = Math.abs(pt.x - dragStart.x);
    const h = Math.abs(pt.y - dragStart.y);
    setDrawBox({ x, y, w, h });
  };

  const handlePointerUp = () => {
    setDragStart(null);
  };

  const pixelBoxFromNormalized = () => {
    if (!drawBox || naturalSize.width === 0 || naturalSize.height === 0) return null;
    const x = Math.round(drawBox.x * naturalSize.width);
    const y = Math.round(drawBox.y * naturalSize.height);
    const w = Math.round(drawBox.w * naturalSize.width);
    const h = Math.round(drawBox.h * naturalSize.height);
    if (w < 16 || h < 16) return null;
    return { x, y, w, h };
  };

  const handleSaveRotation = async () => {
    const rot = ((pendingRotation % 360) + 360) % 360;
    if (rot === 0 || savingTransform) return;
    setSavingTransform(true);
    try {
      await onTransformPhoto(photo.id, { rotate_deg: rot });
      setPendingRotation(0);
    } finally {
      setSavingTransform(false);
    }
  };

  const handleSaveCrop = async () => {
    const crop = pixelBoxFromNormalized();
    if (!crop || savingTransform) return;
    setSavingTransform(true);
    try {
      await onTransformPhoto(photo.id, { rotate_deg: 0, crop });
      setMode('view');
      setDrawBox(null);
    } finally {
      setSavingTransform(false);
    }
  };

  const handleSaveManualTag = async (e) => {
    e.preventDefault();
    const box = pixelBoxFromNormalized();
    if (!box || savingTag) return;
    setSavingTag(true);
    try {
      await onAddManualFace(photo.id, {
        ...box,
        name: tagTargetPersonId ? null : tagName.trim() || null,
        target_person_id: tagTargetPersonId ? Number(tagTargetPersonId) : null,
        auto_match: tagAutoMatch,
      });
      setMode('view');
      setDrawBox(null);
      setTagName('');
      setTagTargetPersonId('');
    } finally {
      setSavingTag(false);
    }
  };

  const photoCollectionIds = new Set((photo.collections || []).map((c) => c.id));
  const pixelPreview = pixelBoxFromNormalized();

  return (
    <div
      className="fixed inset-0 z-50 bg-black/95 backdrop-blur-sm flex flex-col lg:flex-row"
      role="dialog"
      aria-modal="true"
    >
      {/* Main image stage */}
      <div className="relative flex-1 flex flex-col min-h-0 overflow-hidden">
        {/* Top Lightbox Edit / Action Toolbar */}
        <div className="relative z-20 flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-gradient-to-b from-black/80 to-transparent">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleFavorite(photo.id, !photo.is_favorite)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                photo.is_favorite
                  ? 'bg-rose-600 text-white'
                  : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${photo.is_favorite ? 'fill-current' : ''}`} />
              <span>{photo.is_favorite ? 'Favourited' : 'Favourite'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMode('view');
                setDrawBox(null);
                setPendingRotation((r) => (r - 90 + 360) % 360);
              }}
              title="Rotate Left 90°"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Rotate L</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMode('view');
                setDrawBox(null);
                setPendingRotation((r) => (r + 90) % 360);
              }}
              title="Rotate Right 90°"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition-colors"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Rotate R</span>
            </button>

            {pendingRotation !== 0 && (
              <button
                type="button"
                disabled={savingTransform}
                onClick={handleSaveRotation}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingTransform ? 'Saving...' : `Save Rotation (${pendingRotation}°)`}</span>
              </button>
            )}

            <button
              type="button"
              disabled={pendingRotation !== 0}
              onClick={() => {
                setDrawBox(null);
                setMode((m) => (m === 'crop' ? 'view' : 'crop'));
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors disabled:opacity-40 ${
                mode === 'crop'
                  ? 'bg-amber-500 text-black'
                  : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              <Crop className="w-3.5 h-3.5" />
              <span>{mode === 'crop' ? 'Cancel Crop' : 'Crop'}</span>
            </button>

            <button
              type="button"
              disabled={pendingRotation !== 0}
              onClick={() => {
                setDrawBox(null);
                setMode((m) => (m === 'tag-face' ? 'view' : 'tag-face'));
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors disabled:opacity-40 ${
                mode === 'tag-face'
                  ? 'bg-blue-500 text-white'
                  : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{mode === 'tag-face' ? 'Cancel Tag' : 'Tag Face Manually'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close lightbox"
            className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode hint banner */}
        {mode !== 'view' && (
          <div className="mx-auto mb-2 px-4 py-1.5 rounded-full bg-black/75 border border-white/15 text-xs text-zinc-200 flex items-center gap-3 z-20">
            <span>
              {mode === 'crop'
                ? 'Drag across the photo to select the crop area'
                : 'Drag a box around a person’s face on the photo'}
            </span>
            {mode === 'crop' && pixelPreview && (
              <>
                <span className="text-amber-400 tabular-nums">
                  {pixelPreview.w} × {pixelPreview.h} px
                </span>
                <button
                  type="button"
                  disabled={savingTransform}
                  onClick={handleSaveCrop}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                >
                  <Check className="w-3 h-3" />
                  <span>{savingTransform ? 'Saving...' : 'Save Crop'}</span>
                </button>
              </>
            )}
          </div>
        )}

        {/* Image Stage */}
        <div className="relative flex-1 flex items-center justify-center p-4 sm:p-6 min-h-0">
          {hasPrev && mode === 'view' && (
            <button
              type="button"
              onClick={() => onNavigate(activeIndex - 1)}
              aria-label="Previous photo"
              className="absolute left-4 top-1/2 -translate-y-1/2 z-20 p-3 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          )}

          {hasNext && mode === 'view' && (
            <button
              type="button"
              onClick={() => onNavigate(activeIndex + 1)}
              aria-label="Next photo"
              className="absolute right-4 top-1/2 -translate-y-1/2 z-20 p-3 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          )}

          <div
            onMouseDown={handlePointerDown}
            onMouseMove={handlePointerMove}
            onMouseUp={handlePointerUp}
            className={`relative inline-block max-w-full max-h-full select-none ${
              mode !== 'view' ? 'cursor-crosshair' : ''
            }`}
          >
            <img
              ref={imgRef}
              src={imgSrc}
              alt={photo.filename}
              draggable={false}
              onLoad={(e) =>
                setNaturalSize({
                  width: e.currentTarget.naturalWidth,
                  height: e.currentTarget.naturalHeight,
                })
              }
              style={{
                transform: pendingRotation ? `rotate(${pendingRotation}deg)` : undefined,
              }}
              className="max-w-full max-h-[70vh] lg:max-h-[82vh] object-contain rounded-lg transition-transform duration-200"
            />

            {/* Highlight hovered face bbox */}
            {mode === 'view' &&
              pendingRotation === 0 &&
              hoveredFace?.bbox &&
              naturalSize.width > 0 &&
              naturalSize.height > 0 && (
                <div
                  className="pointer-events-none absolute border-2 border-blue-400 rounded-md shadow-[0_0_0_9999px_rgba(0,0,0,0.35)] transition-all duration-150"
                  style={{
                    left: `${(hoveredFace.bbox.x / naturalSize.width) * 100}%`,
                    top: `${(hoveredFace.bbox.y / naturalSize.height) * 100}%`,
                    width: `${(hoveredFace.bbox.w / naturalSize.width) * 100}%`,
                    height: `${(hoveredFace.bbox.h / naturalSize.height) * 100}%`,
                  }}
                />
              )}

            {/* Drawn crop / manual-face rectangle */}
            {drawBox && drawBox.w > 0.01 && drawBox.h > 0.01 && (
              <div
                className={`pointer-events-none absolute border-2 shadow-[0_0_0_9999px_rgba(0,0,0,0.5)] ${
                  mode === 'crop'
                    ? 'border-amber-400'
                    : 'border-blue-400 rounded-md'
                }`}
                style={{
                  left: `${drawBox.x * 100}%`,
                  top: `${drawBox.y * 100}%`,
                  width: `${drawBox.w * 100}%`,
                  height: `${drawBox.h * 100}%`,
                }}
              />
            )}
          </div>
        </div>
      </div>

      {/* Info, Manual Face Tag, Occasions & Tagged People Sidebar */}
      <aside className="w-full lg:w-80 xl:w-96 border-t lg:border-t-0 lg:border-l border-zinc-800 bg-zinc-950/95 p-5 flex flex-col gap-5 max-h-[42vh] lg:max-h-full overflow-y-auto shrink-0">
        <div>
          <p className="text-sm font-semibold text-zinc-100 truncate">
            {photo.filename}
          </p>
          <p className="mt-1 text-xs text-zinc-400 flex items-start gap-1.5 break-all">
            <FolderOpen className="w-3.5 h-3.5 mt-0.5 shrink-0 text-zinc-500" />
            <span>{photo.file_path}</span>
          </p>
        </div>

        {/* Manual Face Tagging Form when box is drawn */}
        {mode === 'tag-face' && pixelPreview && (
          <form
            onSubmit={handleSaveManualTag}
            className="rounded-xl border border-blue-500/50 bg-blue-950/30 p-3 flex flex-col gap-2.5"
          >
            <p className="text-xs font-semibold text-blue-300 flex items-center gap-1.5">
              <UserPlus className="w-3.5 h-3.5" />
              <span>Save Selected Face ({pixelPreview.w}×{pixelPreview.h})</span>
            </p>

            <input
              type="text"
              value={tagName}
              onChange={(e) => {
                setTagName(e.target.value);
                if (e.target.value) setTagTargetPersonId('');
              }}
              placeholder="New person name (e.g. Riya)"
              className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-700 bg-zinc-900 text-zinc-100"
            />

            {people.length > 0 && (
              <select
                value={tagTargetPersonId}
                onChange={(e) => setTagTargetPersonId(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-700 bg-zinc-900 text-zinc-200"
              >
                <option value="">Or assign to existing person...</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}

            <label className="inline-flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={tagAutoMatch}
                onChange={(e) => setTagAutoMatch(e.target.checked)}
                className="rounded border-zinc-600 text-blue-500"
              />
              <Sparkles className="w-3.5 h-3.5 text-blue-400" />
              <span>Auto-match across recurring photos</span>
            </label>

            <button
              type="submit"
              disabled={savingTag}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium disabled:opacity-50"
            >
              {savingTag ? 'Extracting & Matching...' : 'Add Person Tag'}
            </button>
          </form>
        )}

        {/* Occasions / Sections picker */}
        <div>
          <div className="flex items-center gap-2 mb-2.5">
            <FolderHeart className="w-4 h-4 text-indigo-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Occasions / Sections
            </h3>
          </div>

          <div className="flex flex-wrap gap-1.5 mb-2">
            {collections.map((col) => {
              const active = photoCollectionIds.has(col.id);
              return (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => onTogglePhotoCollection(col.id, photo.id, !active)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                    active
                      ? 'border-indigo-500 bg-indigo-600 text-white'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-indigo-400'
                  }`}
                >
                  {active && <Check className="w-3 h-3" />}
                  <span>{col.name}</span>
                </button>
              );
            })}
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const trimmed = newOccasionName.trim();
              if (!trimmed) return;
              const created = await onCreateCollection(trimmed);
              if (created?.id) {
                await onTogglePhotoCollection(created.id, photo.id, true);
              }
              setNewOccasionName('');
            }}
            className="flex items-center gap-1.5"
          >
            <input
              type="text"
              value={newOccasionName}
              onChange={(e) => setNewOccasionName(e.target.value)}
              placeholder="+ Add occasion (Haldi, Wedding...)"
              className="flex-1 px-2.5 py-1 text-xs rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-200 placeholder:text-zinc-500"
            />
            <button
              type="submit"
              className="p-1.5 rounded-lg bg-zinc-800 hover:bg-indigo-600 text-zinc-200 transition-colors"
              title="Create & tag occasion"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>

        {/* People in this photo */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <ScanFace className="w-4 h-4 text-blue-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              People in this photo ({photo.faces?.length || 0})
            </h3>
          </div>

          {!photo.faces || photo.faces.length === 0 ? (
            <p className="text-xs text-zinc-500">
              No faces detected yet. Click <strong>Tag Face Manually</strong> above to mark someone.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {photo.faces.map((face) => {
                const isAssigned = Boolean(face.person_id);
                const isPromoting = promotingFaceId === face.face_id;
                return (
                  <div
                    key={face.face_id}
                    onMouseEnter={() => setHoveredFaceId(face.face_id)}
                    onMouseLeave={() => setHoveredFaceId(null)}
                    className={`rounded-xl border p-2 transition-colors ${
                      isAssigned
                        ? 'border-zinc-800 bg-zinc-900/70 hover:bg-zinc-800 hover:border-blue-500/50'
                        : 'border-amber-900/50 bg-zinc-900/50'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!isAssigned}
                        onClick={() => {
                          if (face.person_id) {
                            onClose();
                            onSelectPerson(face.person_id);
                          }
                        }}
                        className="flex-1 min-w-0 flex items-center gap-3 text-left disabled:cursor-default"
                      >
                        <img
                          src={face.crop_url}
                          alt={face.person_name}
                          className="w-11 h-11 rounded-full object-cover bg-zinc-800 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-zinc-100 truncate">
                            {face.person_name}
                          </p>
                          <p className="text-[11px] text-zinc-400">
                            {isAssigned
                              ? 'Click to open album'
                              : 'Unassigned face'}
                          </p>
                        </div>
                        {isAssigned && (
                          <User className="w-4 h-4 text-zinc-500 shrink-0" />
                        )}
                      </button>

                      {isAssigned ? (
                        onRemoveFaceFromPerson && (
                          <button
                            type="button"
                            onClick={() => onRemoveFaceFromPerson(face.person_id, face.face_id)}
                            title="Remove wrong person tag from this profile"
                            aria-label="Remove tag"
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-red-950/40 transition-colors shrink-0"
                          >
                            <UserX className="w-4 h-4" />
                          </button>
                        )
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setPromotingFaceId(isPromoting ? null : face.face_id);
                            setPromoteName('');
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium shrink-0"
                        >
                          <UserPlus className="w-3 h-3" />
                          <span>Add Person</span>
                        </button>
                      )}
                    </div>

                    {/* Inline promote form for unassigned face */}
                    {!isAssigned && isPromoting && (
                      <div className="mt-2 pt-2 border-t border-zinc-800 flex flex-col gap-1.5">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={promoteName}
                            onChange={(e) => setPromoteName(e.target.value)}
                            placeholder="Name (optional)"
                            className="flex-1 px-2 py-1 text-xs rounded-lg border border-zinc-700 bg-zinc-950 text-zinc-100"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              await onPromoteFaces({
                                face_ids: [face.face_id],
                                name: promoteName.trim() || null,
                                auto_match: true,
                              });
                              setPromotingFaceId(null);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
                          >
                            Save & Match
                          </button>
                        </div>

                        {people.length > 0 && (
                          <select
                            value=""
                            onChange={async (e) => {
                              if (!e.target.value) return;
                              await onPromoteFaces({
                                face_ids: [face.face_id],
                                target_person_id: Number(e.target.value),
                                auto_match: true,
                              });
                              setPromotingFaceId(null);
                            }}
                            className="px-2 py-1 text-xs rounded-lg border border-zinc-700 bg-zinc-950 text-zinc-300"
                          >
                            <option value="">Or assign to existing person...</option>
                            {people.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
