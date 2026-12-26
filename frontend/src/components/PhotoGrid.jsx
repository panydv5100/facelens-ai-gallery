import { useState } from 'react';
import { Check, FolderHeart, Heart, ImageOff, ScanFace, X } from 'lucide-react';

export default function PhotoGrid({
  photos,
  loading,
  photoVersionMap = {},
  collections = [],
  selectionMode,
  selectedPhotoIds,
  onToggleSelectionMode,
  onToggleSelectPhoto,
  onSelectAllPhotos,
  onClearSelectedPhotos,
  onBatchAddToCollection,
  onBatchFavorite,
  onToggleFavorite,
  onOpenPhoto,
  emptyTitle,
  emptySubtitle,
}) {
  if (loading) {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
        {Array.from({ length: 10 }).map((_, idx) => (
          <div
            key={idx}
            className="aspect-square rounded-xl bg-slate-200 dark:bg-zinc-800/80 animate-pulse"
          />
        ))}
      </div>
    );
  }

  if (!photos || photos.length === 0) {
    return (
      <div className="rounded-3xl border border-dashed border-slate-300 dark:border-zinc-800 bg-white/60 dark:bg-zinc-900/40 py-20 px-6 text-center">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-slate-100 dark:bg-zinc-800 flex items-center justify-center text-slate-400 dark:text-zinc-500 mb-4">
          <ImageOff className="w-7 h-7" />
        </div>
        <h3 className="text-lg font-semibold text-slate-800 dark:text-zinc-200">
          {emptyTitle || 'No photos in this view'}
        </h3>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-zinc-400 max-w-md mx-auto">
          {emptySubtitle ||
            'Enter a local folder path above and click "Scan Folder", or click "Upload Photos" to run local AI face detection.'}
        </p>
      </div>
    );
  }

  return (
    <div>
      {/* Batch Selection Toolbar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleSelectionMode}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
              selectionMode
                ? 'border-blue-500 bg-blue-600 text-white'
                : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
          >
            <Check className="w-3.5 h-3.5" />
            <span>{selectionMode ? 'Done Selecting' : 'Select Photos'}</span>
          </button>

          {selectionMode && (
            <>
              <button
                type="button"
                onClick={onSelectAllPhotos}
                className="px-2.5 py-1.5 rounded-xl text-xs font-medium border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800"
              >
                Select All ({photos.length})
              </button>
              {selectedPhotoIds.length > 0 && (
                <button
                  type="button"
                  onClick={onClearSelectedPhotos}
                  className="p-1.5 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800"
                  title="Clear selection"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          )}
        </div>

        {selectionMode && selectedPhotoIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
              {selectedPhotoIds.length} selected
            </span>

            <button
              type="button"
              onClick={onBatchFavorite}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium transition-colors"
            >
              <Heart className="w-3.5 h-3.5 fill-current" />
              <span>Add to Favourites</span>
            </button>

            {collections.length > 0 && (
              <div className="relative inline-flex items-center">
                <FolderHeart className="w-3.5 h-3.5 text-indigo-500 absolute left-2.5 pointer-events-none" />
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) {
                      onBatchAddToCollection(Number(e.target.value));
                    }
                  }}
                  className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-slate-700 dark:text-zinc-200"
                >
                  <option value="">Add to Occasion...</option>
                  {collections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="columns-2 sm:columns-3 md:columns-4 lg:columns-5 gap-3">
        {photos.map((photo, index) => {
          const isSelected = selectedPhotoIds.includes(photo.id);
          const version = photoVersionMap[photo.id];
          const src = version
            ? `${photo.photo_url}?thumb=1&v=${version}`
            : `${photo.photo_url}?thumb=1`;

          return (
            <PhotoCard
              key={photo.id}
              photo={photo}
              index={index}
              src={src}
              isSelected={isSelected}
              selectionMode={selectionMode}
              onToggleSelectPhoto={onToggleSelectPhoto}
              onOpenPhoto={onOpenPhoto}
              onToggleFavorite={onToggleFavorite}
            />
          );
        })}
      </div>
    </div>
  );
}

function PhotoCard({
  photo,
  index,
  src,
  isSelected,
  selectionMode,
  onToggleSelectPhoto,
  onOpenPhoto,
  onToggleFavorite,
}) {
  const [failed, setFailed] = useState(false);

  return (
    <div
      className={`group relative mb-3 break-inside-avoid rounded-xl overflow-hidden bg-slate-200 dark:bg-zinc-900 transition-all ${
        isSelected ? 'ring-3 ring-blue-500' : ''
      }`}
    >
      <button
        type="button"
        onClick={() =>
          selectionMode ? onToggleSelectPhoto(photo.id) : onOpenPhoto(index)
        }
        className="block w-full focus:outline-none"
      >
        {failed ? (
          <div className="aspect-[4/3] w-full flex flex-col items-center justify-center gap-1.5 bg-slate-200 dark:bg-zinc-900 text-slate-400 dark:text-zinc-500 p-4">
            <ImageOff className="w-6 h-6" />
            <span className="text-[11px] truncate max-w-full">{photo.filename}</span>
          </div>
        ) : (
          <img
            src={src}
            alt={photo.filename}
            loading="lazy"
            onError={() => setFailed(true)}
            className="w-full h-auto object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        )}
      </button>

      {/* Selection checkbox in select mode */}
      {selectionMode && (
        <button
          type="button"
          onClick={() => onToggleSelectPhoto(photo.id)}
          aria-label="Select photo"
          className={`absolute top-2 left-2 z-10 w-6 h-6 rounded-full border-2 flex items-center justify-center transition-colors ${
            isSelected
              ? 'bg-blue-600 border-blue-600 text-white'
              : 'bg-black/45 border-white/80 text-transparent'
          }`}
        >
          <Check className="w-3.5 h-3.5" />
        </button>
      )}

      {/* Apple Photos–style Heart Favourite button */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggleFavorite(photo.id, !photo.is_favorite);
        }}
        aria-label={
          photo.is_favorite ? 'Remove from favourites' : 'Add to favourites'
        }
        title={photo.is_favorite ? 'Unfavourite' : 'Favourite'}
        className={`absolute top-2 right-2 z-10 p-1.5 rounded-full backdrop-blur-sm transition-all ${
          photo.is_favorite
            ? 'bg-black/45 text-rose-500 opacity-100'
            : 'bg-black/45 text-white/90 opacity-0 group-hover:opacity-100 hover:text-rose-400'
        }`}
      >
        <Heart
          className={`w-4 h-4 ${photo.is_favorite ? 'fill-current' : ''}`}
        />
      </button>

      {/* Bottom hover overlay: filename, occasion tags, face count */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200 p-2.5 text-left">
        {photo.collections && photo.collections.length > 0 && (
          <div className="flex flex-wrap gap-1 mb-1">
            {photo.collections.slice(0, 2).map((col) => (
              <span
                key={col.id}
                className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-indigo-600/85 text-white"
              >
                {col.name}
              </span>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-white truncate">
            {photo.filename}
          </span>
          {photo.faces && photo.faces.length > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-white/90 bg-black/50 backdrop-blur-sm px-2 py-0.5 rounded-full shrink-0">
              <ScanFace className="w-3 h-3" />
              {photo.faces.length}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
