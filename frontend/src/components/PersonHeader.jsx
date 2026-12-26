import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckSquare,
  GitMerge,
  Pencil,
  Scissors,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';

export default function PersonHeader({
  person,
  faceCrops,
  allPeople,
  onBack,
  onUpdateName,
  onSetProfilePic,
  onMergeWith,
  onBulkFaceAction,
}) {
  const [nameInput, setNameInput] = useState(person?.name || '');
  const [savingName, setSavingName] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [merging, setMerging] = useState(false);
  const [showCrops, setShowCrops] = useState(true);
  const [selectedFaceIds, setSelectedFaceIds] = useState([]);
  const [moveTargetId, setMoveTargetId] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  useEffect(() => {
    setNameInput(person?.name || '');
    setMergeTargetId('');
    setSelectedFaceIds([]);
    setMoveTargetId('');
  }, [person?.id, person?.name]);

  if (!person) return null;

  const otherPeople = allPeople.filter((p) => p.id !== person.id);

  const commitName = async () => {
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setNameInput(person.name);
      return;
    }
    if (trimmed === person.name) return;

    setSavingName(true);
    try {
      await onUpdateName(person.id, trimmed);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 1800);
    } finally {
      setSavingName(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      setNameInput(person.name);
      e.currentTarget.blur();
    }
  };

  const handleMergeChange = async (e) => {
    const targetId = e.target.value;
    if (!targetId) return;
    setMergeTargetId(targetId);
    setMerging(true);
    try {
      await onMergeWith(person.id, Number(targetId));
    } finally {
      setMerging(false);
      setMergeTargetId('');
    }
  };

  const toggleSelectFace = (faceId) => {
    setSelectedFaceIds((prev) =>
      prev.includes(faceId) ? prev.filter((id) => id !== faceId) : [...prev, faceId]
    );
  };

  const runBulk = async (action, targetPersonId = null) => {
    if (selectedFaceIds.length === 0 || busyAction) return;
    setBusyAction(true);
    try {
      await onBulkFaceAction(person.id, {
        face_ids: selectedFaceIds,
        action,
        target_person_id: targetPersonId,
      });
      setSelectedFaceIds([]);
      setMoveTargetId('');
    } finally {
      setBusyAction(false);
    }
  };

  const removeSingleFace = async (faceId) => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      await onBulkFaceAction(person.id, {
        face_ids: [faceId],
        action: 'delete',
      });
      setSelectedFaceIds((prev) => prev.filter((id) => id !== faceId));
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="mb-8 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/80 p-5 sm:p-6 shadow-sm">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={onBack}
            title="Back to All Photos"
            className="p-2 rounded-xl border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <img
            src={person.avatar_url}
            alt={person.name}
            className="w-24 h-24 sm:w-28 sm:h-28 rounded-full object-cover ring-2 ring-blue-500/40 bg-slate-200 dark:bg-zinc-800 shrink-0"
          />

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="relative flex items-center">
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  onBlur={commitName}
                  onKeyDown={handleKeyDown}
                  disabled={savingName}
                  aria-label="Person name"
                  className="text-xl sm:text-2xl font-bold tracking-tight bg-transparent border-b-2 border-transparent hover:border-slate-300 dark:hover:border-zinc-700 focus:border-blue-500 focus:outline-none text-slate-900 dark:text-zinc-100 pr-7 py-0.5 transition-colors max-w-[240px] sm:max-w-[320px]"
                />
                <Pencil className="w-4 h-4 text-slate-400 dark:text-zinc-500 absolute right-1 pointer-events-none" />
              </div>

              {savedNotice && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  <Check className="w-3.5 h-3.5" />
                  Saved
                </span>
              )}
            </div>

            <p className="mt-1 text-sm text-slate-500 dark:text-zinc-400">
              {person.photo_count} {person.photo_count === 1 ? 'photo' : 'photos'} ·{' '}
              {faceCrops.length} detected {faceCrops.length === 1 ? 'face' : 'faces'} · Click name to edit
            </p>
          </div>
        </div>

        {/* Merge With... dropdown & crops toggle */}
        <div className="flex flex-wrap items-center gap-2.5">
          {otherPeople.length > 0 && (
            <div className="relative inline-flex items-center">
              <GitMerge className="w-4 h-4 text-slate-500 dark:text-zinc-400 absolute left-3 pointer-events-none" />
              <select
                value={mergeTargetId}
                onChange={handleMergeChange}
                disabled={merging}
                aria-label="Merge with another person"
                className="pl-9 pr-8 py-2 text-sm font-medium rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-blue-500/50 disabled:opacity-60 cursor-pointer"
              >
                <option value="">
                  {merging ? 'Merging...' : 'Merge With...'}
                </option>
                {otherPeople.map((other) => (
                  <option key={other.id} value={other.id}>
                    {other.name} ({other.photo_count} photos)
                  </option>
                ))}
              </select>
            </div>
          )}

          {faceCrops.length > 0 && (
            <button
              type="button"
              onClick={() => setShowCrops((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-700 transition-colors"
            >
              <Sparkles className="w-4 h-4 text-blue-500" />
              <span>{showCrops ? 'Hide Face Crops' : 'Manage Face Crops'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Detected face crops: Set Profile Pic + Select & Delete / Split wrong people */}
      {showCrops && faceCrops.length > 0 && (
        <div className="mt-5 pt-4 border-t border-slate-200/80 dark:border-zinc-800">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400">
              Detected Face Crops — Set Profile Pic or Remove Wrong People
            </p>

            {selectedFaceIds.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-blue-600 dark:text-blue-400">
                  {selectedFaceIds.length} selected
                </span>

                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => runBulk('delete')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-medium transition-colors disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Selected</span>
                </button>

                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => runBulk('split')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors disabled:opacity-50"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  <span>Split into New Person</span>
                </button>

                {otherPeople.length > 0 && (
                  <select
                    value={moveTargetId}
                    disabled={busyAction}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val) runBulk('move', Number(val));
                    }}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs text-slate-700 dark:text-zinc-200"
                  >
                    <option value="">Move to...</option>
                    {otherPeople.map((other) => (
                      <option key={other.id} value={other.id}>
                        {other.name}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => setSelectedFaceIds([])}
                  className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800"
                  title="Clear selection"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setSelectedFaceIds(faceCrops.map((c) => c.face_id))}
                className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-zinc-400 hover:text-blue-500 transition-colors"
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>Select all</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 overflow-x-auto pb-1 no-scrollbar">
            {faceCrops.map((crop) => {
              const isSelected = selectedFaceIds.includes(crop.face_id);
              return (
                <div
                  key={crop.face_id}
                  className={`group relative shrink-0 w-24 rounded-xl overflow-hidden border transition-all ${
                    isSelected
                      ? 'border-red-500 ring-2 ring-red-500/40'
                      : crop.is_current_avatar
                        ? 'border-blue-500 ring-2 ring-blue-500/30'
                        : 'border-slate-200 dark:border-zinc-800'
                  }`}
                >
                  <img
                    src={crop.crop_url}
                    alt="Detected face crop"
                    onClick={() => toggleSelectFace(crop.face_id)}
                    className="w-24 h-24 object-cover cursor-pointer"
                    loading="lazy"
                  />

                  {/* Selection checkbox */}
                  <button
                    type="button"
                    onClick={() => toggleSelectFace(crop.face_id)}
                    aria-label="Select face crop"
                    className={`absolute top-1.5 left-1.5 w-5 h-5 rounded-md border flex items-center justify-center transition-all ${
                      isSelected
                        ? 'bg-red-600 border-red-600 text-white'
                        : 'bg-black/45 border-white/60 text-transparent opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <Check className="w-3 h-3" />
                  </button>

                  {/* Single-click delete wrong face from profile */}
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => removeSingleFace(crop.face_id)}
                    title="Remove wrong face from this profile"
                    aria-label="Remove face from profile"
                    className="absolute top-1.5 right-1.5 p-1 rounded-md bg-black/60 hover:bg-red-600 text-white opacity-0 group-hover:opacity-100 transition-all"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>

                  {crop.is_current_avatar ? (
                    <div className="absolute inset-x-0 bottom-0 bg-blue-600/90 text-white text-[10px] font-semibold py-1 px-1.5 flex items-center justify-center gap-1">
                      <UserCheck className="w-3 h-3" />
                      <span>Profile Pic</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSetProfilePic(person.id, crop.avatar_path)}
                      className="absolute inset-x-0 bottom-0 bg-zinc-950/80 hover:bg-blue-600 text-white text-[10px] font-medium py-1.5 px-1 transition-colors opacity-95 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100"
                    >
                      Set as Profile Pic
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
