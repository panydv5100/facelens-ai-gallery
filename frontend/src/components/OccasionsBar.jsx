import { useState } from 'react';
import { FolderHeart, Plus, Sparkles, X } from 'lucide-react';

const OCCASION_PRESETS = ['Haldi', 'Mehendi', 'Sangeet', 'Wedding', 'Reception'];

export default function OccasionsBar({
  collections,
  selectedCollectionId,
  viewMode,
  onSelectCollection,
  onCreateCollection,
  onDeleteCollection,
}) {
  const [creating, setCreating] = useState(false);
  const [nameInput, setNameInput] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) return;
    await onCreateCollection(trimmed);
    setNameInput('');
    setCreating(false);
  };

  return (
    <section className="mb-7">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2">
          <FolderHeart className="w-4 h-4 text-slate-500 dark:text-zinc-400" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
            Occasions & Sections {collections.length > 0 ? `(${collections.length})` : ''}
          </h2>
        </div>

        <button
          type="button"
          onClick={() => setCreating((prev) => !prev)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
        >
          <Plus className="w-3.5 h-3.5 text-blue-500" />
          <span>New Occasion</span>
        </button>
      </div>

      {creating && (
        <div className="mb-3 p-3 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 flex flex-col sm:flex-row sm:items-center gap-2.5">
          <form onSubmit={handleSubmit} className="flex items-center gap-2 flex-1">
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Occasion name (e.g. Haldi, Wedding, Sangeet...)"
              autoFocus
              className="flex-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-500/50"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition-colors"
            >
              Create
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-400 dark:text-zinc-500 flex items-center gap-1">
              <Sparkles className="w-3 h-3" /> Quick add:
            </span>
            {OCCASION_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={async () => {
                  await onCreateCollection(preset);
                  setCreating(false);
                }}
                className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-slate-100 dark:bg-zinc-800 hover:bg-blue-600 hover:text-white text-slate-700 dark:text-zinc-300 transition-colors"
              >
                + {preset}
              </button>
            ))}
          </div>
        </div>
      )}

      {collections.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {collections.map((col) => {
            const isSelected =
              viewMode === 'collection' && selectedCollectionId === col.id;
            return (
              <div
                key={col.id}
                className={`group inline-flex items-center rounded-full border transition-colors ${
                  isSelected
                    ? 'border-indigo-500 bg-indigo-600 text-white shadow-sm'
                    : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:border-indigo-400'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectCollection(col.id)}
                  className="px-3.5 py-1.5 text-xs font-medium"
                >
                  {col.name} ({col.photo_count})
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteCollection(col.id)}
                  title={`Delete ${col.name} occasion`}
                  aria-label={`Delete ${col.name}`}
                  className={`pr-2.5 pl-0.5 py-1.5 opacity-60 hover:opacity-100 transition-opacity ${
                    isSelected ? 'text-white' : 'text-slate-400 hover:text-red-500'
                  }`}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {viewMode === 'collection' && selectedCollectionId !== null && (
        <p className="mt-2 text-xs text-indigo-600 dark:text-indigo-400">
          Occasion selected — paste a folder path in the top bar and click <strong>Scan into this occasion</strong>, or use <strong>Select Photos</strong> below to add photos.
        </p>
      )}
    </section>
  );
}
