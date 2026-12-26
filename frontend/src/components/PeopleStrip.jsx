import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Heart,
  HelpCircle,
  Images,
  Users,
} from 'lucide-react';

export default function PeopleStrip({
  people,
  selectedPersonId,
  viewMode,
  totalPhotos,
  favoritesCount,
  unassignedCount,
  onSelectAll,
  onSelectFavorites,
  onSelectUnassigned,
  onSelectPerson,
}) {
  const scrollRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollButtons = () => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    updateScrollButtons();
    window.addEventListener('resize', updateScrollButtons);
    return () => window.removeEventListener('resize', updateScrollButtons);
  }, [people]);

  const slideBy = (delta) => {
    scrollRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const handleWheel = (e) => {
    const el = scrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    }
  };

  return (
    <section className="mb-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-slate-500 dark:text-zinc-400" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
            People {people.length > 0 ? `(${people.length})` : ''}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onSelectAll}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
              viewMode === 'all'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-slate-200/70 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-slate-300/70 dark:hover:bg-zinc-700'
            }`}
          >
            <Images className="w-3.5 h-3.5" />
            <span>All Photos ({totalPhotos})</span>
          </button>

          <button
            type="button"
            onClick={onSelectFavorites}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
              viewMode === 'favorites'
                ? 'bg-rose-600 text-white shadow-sm'
                : 'bg-slate-200/70 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-slate-300/70 dark:hover:bg-zinc-700'
            }`}
          >
            <Heart
              className={`w-3.5 h-3.5 ${
                viewMode === 'favorites' ? 'fill-current' : 'text-rose-500'
              }`}
            />
            <span>Favourites ({favoritesCount})</span>
          </button>

          {unassignedCount > 0 && (
            <button
              type="button"
              onClick={onSelectUnassigned}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                viewMode === 'unassigned'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'bg-slate-200/70 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-slate-300/70 dark:hover:bg-zinc-700'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Unassigned ({unassignedCount})</span>
            </button>
          )}
        </div>
      </div>

      {people.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-zinc-800 bg-white/50 dark:bg-zinc-900/40 px-6 py-5 text-sm text-slate-500 dark:text-zinc-400">
          No recurring people clustered yet. Scan photos, or open <strong>Unassigned</strong> or any photo in the Lightbox to manually add a person.
        </div>
      ) : (
        <div className="relative group/strip">
          {canScrollLeft && (
            <button
              type="button"
              onClick={() => slideBy(-360)}
              aria-label="Slide people left"
              className="absolute left-0 top-[44px] z-10 w-9 h-9 rounded-full bg-white/95 dark:bg-zinc-900/95 border border-slate-200 dark:border-zinc-700 shadow-lg flex items-center justify-center text-slate-700 dark:text-zinc-200 hover:bg-blue-600 hover:text-white hover:border-blue-600 transition-colors"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}

          <div
            ref={scrollRef}
            onScroll={updateScrollButtons}
            onWheel={handleWheel}
            className="flex items-start gap-5 overflow-x-auto pb-2 px-1 scroll-smooth"
          >
            {people.map((person) => {
              const isSelected =
                viewMode === 'person' && selectedPersonId === person.id;
              return (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => onSelectPerson(person.id)}
                  className="group flex flex-col items-center shrink-0 w-[116px] focus:outline-none"
                >
                  <div
                    className={`relative w-[110px] h-[110px] rounded-full p-1 transition-all duration-200 ${
                      isSelected
                        ? 'ring-3 ring-blue-500 bg-blue-500/20 scale-[1.03]'
                        : 'ring-1 ring-slate-200 dark:ring-zinc-800 group-hover:ring-2 group-hover:ring-blue-400/70'
                    }`}
                  >
                    {person.avatar_url ? (
                      <img
                        src={person.avatar_url}
                        alt={person.name}
                        className="w-full h-full rounded-full object-cover bg-slate-200 dark:bg-zinc-800"
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-full h-full rounded-full bg-slate-200 dark:bg-zinc-800 flex items-center justify-center text-slate-400">
                        <Users className="w-8 h-8" />
                      </div>
                    )}
                  </div>

                  <span
                    className={`mt-2 text-sm font-medium truncate max-w-full transition-colors ${
                      isSelected
                        ? 'text-blue-600 dark:text-blue-400'
                        : 'text-slate-800 dark:text-zinc-200 group-hover:text-blue-600 dark:group-hover:text-blue-400'
                    }`}
                  >
                    {person.name}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-zinc-400">
                    {person.photo_count} {person.photo_count === 1 ? 'photo' : 'photos'}
                  </span>
                </button>
              );
            })}
          </div>

          {canScrollRight && (
            <button
              type="button"
              onClick={() => slideBy(360)}
              aria-label="Slide people right"
              className="absolute right-0 top-[44px] z-10 w-9 h-9 rounded-full bg-white/95 dark:bg-zinc-900/95 border border-slate-200 dark:border-zinc-700 shadow-lg flex items-center justify-center text-slate-700 dark:text-zinc-200 hover:bg-blue-600 hover:text-white hover:border-blue-600 transition-colors"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          )}
        </div>
      )}
    </section>
  );
}
