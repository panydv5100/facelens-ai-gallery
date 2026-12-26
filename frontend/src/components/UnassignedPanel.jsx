import { useState } from 'react';
import { Check, Sparkles, UserPlus } from 'lucide-react';

export default function UnassignedPanel({
  faces,
  people,
  onPromoteFaces,
}) {
  const [selectedIds, setSelectedIds] = useState([]);
  const [newName, setNewName] = useState('');
  const [targetPersonId, setTargetPersonId] = useState('');
  const [autoMatch, setAutoMatch] = useState(true);
  const [busy, setBusy] = useState(false);

  if (!faces || faces.length === 0) return null;

  const toggleFace = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCreatePerson = async (e) => {
    e.preventDefault();
    if (selectedIds.length === 0 || busy) return;
    setBusy(true);
    try {
      await onPromoteFaces({
        face_ids: selectedIds,
        name: newName.trim() || null,
        auto_match: autoMatch,
      });
      setSelectedIds([]);
      setNewName('');
    } finally {
      setBusy(false);
    }
  };

  const handleAssignExisting = async (pid) => {
    if (!pid || selectedIds.length === 0 || busy) return;
    setBusy(true);
    try {
      await onPromoteFaces({
        face_ids: selectedIds,
        target_person_id: Number(pid),
        auto_match: autoMatch,
      });
      setSelectedIds([]);
      setTargetPersonId('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-8 rounded-2xl border border-amber-300/70 dark:border-amber-900/60 bg-white dark:bg-zinc-900/80 p-5 shadow-sm">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-amber-500" />
            <span>Add Person from Unassigned Faces ({faces.length})</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            Select one or more face crops of someone you want to add, name them, and optionally auto-match all similar faces across your photos.
          </p>
        </div>

        <form onSubmit={handleCreatePerson} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Person name (optional)"
            className="px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 w-44"
          />

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={autoMatch}
              onChange={(e) => setAutoMatch(e.target.checked)}
              className="rounded border-slate-300 dark:border-zinc-600 text-blue-600"
            />
            <Sparkles className="w-3.5 h-3.5 text-blue-500" />
            <span>Auto-match recurring</span>
          </label>

          <button
            type="submit"
            disabled={selectedIds.length === 0 || busy}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium disabled:opacity-50 transition-colors"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>
              {busy ? 'Adding...' : `Create Person (${selectedIds.length})`}
            </span>
          </button>

          {people.length > 0 && (
            <select
              value={targetPersonId}
              disabled={selectedIds.length === 0 || busy}
              onChange={(e) => handleAssignExisting(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 disabled:opacity-50"
            >
              <option value="">Assign to existing...</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </form>
      </div>

      <div className="flex items-center gap-3 overflow-x-auto pb-2">
        {faces.map((face) => {
          const isSelected = selectedIds.includes(face.face_id);
          return (
            <button
              key={face.face_id}
              type="button"
              onClick={() => toggleFace(face.face_id)}
              className={`group relative shrink-0 w-24 rounded-xl overflow-hidden border text-left transition-all ${
                isSelected
                  ? 'border-blue-500 ring-2 ring-blue-500/40 scale-[1.03]'
                  : 'border-slate-200 dark:border-zinc-800 hover:border-blue-400'
              }`}
            >
              <img
                src={face.crop_url}
                alt={face.filename}
                className="w-24 h-24 object-cover"
                loading="lazy"
              />
              <div
                className={`absolute top-1.5 left-1.5 w-5 h-5 rounded-md border flex items-center justify-center transition-all ${
                  isSelected
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-black/45 border-white/60 text-transparent group-hover:opacity-100'
                }`}
              >
                <Check className="w-3 h-3" />
              </div>
              <div className="px-1.5 py-1 bg-zinc-950/75 text-[10px] text-zinc-200 truncate">
                {face.filename}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
