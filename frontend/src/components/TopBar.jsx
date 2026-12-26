import { useRef, useState } from 'react';
import {
  Camera,
  FolderSearch,
  Loader2,
  Moon,
  RefreshCw,
  ScanFace,
  SlidersHorizontal,
  Square,
  Sun,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';

export default function TopBar({
  folderPath,
  onFolderPathChange,
  onScanFolder,
  onStopScan,
  onUploadFiles,
  detectorMode,
  onDetectorModeChange,
  minSamples,
  onMinSamplesChange,
  pruneRare,
  onPruneRareChange,
  onRecluster,
  onPruneRareNow,
  isScanning,
  scanStatus,
  activeCollection,
  darkMode,
  onToggleDarkMode,
  onResetView,
}) {
  const fileInputRef = useRef(null);
  const [showSettings, setShowSettings] = useState(false);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!isScanning) {
      onScanFolder();
    }
  };

  const handleFileChange = (e) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      onUploadFiles(files);
    }
    e.target.value = '';
  };

  const isStopping = scanStatus?.stage === 'stopping' || scanStatus?.cancel_requested;
  const total = scanStatus?.total || 0;
  const processed = scanStatus?.processed || 0;
  const pct = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;

  let progressText = 'Starting scan...';
  if (isStopping) {
    progressText = `Stopping after current photo (${processed}/${total})...`;
  } else if (scanStatus?.stage === 'clustering') {
    progressText = `Clustering ${scanStatus.new_faces || 0} detected faces into people albums...`;
  } else if (total > 0) {
    const fileLabel = scanStatus?.current_file ? ` · ${scanStatus.current_file}` : '';
    const faceLabel = ` · ${scanStatus?.new_faces || 0} faces`;
    const skipLabel = scanStatus?.skipped ? ` · ${scanStatus.skipped} skipped` : '';
    progressText = `Scanning ${processed}/${total}${fileLabel}${faceLabel}${skipLabel}`;
  } else if (isScanning) {
    progressText = 'Collecting photos & warming local AI models...';
  }

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 dark:border-zinc-800/80 bg-white/85 dark:bg-zinc-950/85 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-col lg:flex-row lg:items-center gap-3">
        {/* Brand */}
        <div className="flex items-center justify-between lg:justify-start gap-3 shrink-0">
          <button
            type="button"
            onClick={onResetView}
            className="flex items-center gap-2.5 text-left group focus:outline-none"
          >
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white shadow-sm group-hover:scale-105 transition-transform">
              <ScanFace className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-slate-900 dark:text-zinc-100 leading-tight">
                FaceLens
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 leading-tight">
                100% Local AI Gallery
              </p>
            </div>
          </button>

          <div className="flex items-center gap-2 lg:hidden">
            <button
              type="button"
              onClick={() => setShowSettings((prev) => !prev)}
              aria-label="Toggle scan settings"
              className={`p-2 rounded-lg border transition-colors ${
                showSettings
                  ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400'
                  : 'border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label="Toggle color theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Folder input + Scan / Stop / Upload / Settings */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
        >
          <div className="relative flex-1">
            <FolderSearch className="w-4 h-4 text-slate-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={folderPath}
              onChange={(e) => onFolderPathChange(e.target.value)}
              placeholder="Local folder path (e.g. C:\Users\Name\Pictures)"
              disabled={isScanning}
              className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-100/70 dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-all disabled:opacity-60"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {isScanning ? (
              <button
                type="button"
                onClick={onStopScan}
                disabled={isStopping}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium rounded-xl bg-red-600 hover:bg-red-500 active:bg-red-700 text-white shadow-sm transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>{isStopping ? 'Stopping...' : 'Stop Scan'}</span>
              </button>
            ) : (
              <button
                type="submit"
                className={`inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium rounded-xl text-white shadow-sm transition-colors ${
                  activeCollection
                    ? 'bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700'
                    : 'bg-blue-600 hover:bg-blue-500 active:bg-blue-700'
                }`}
              >
                <Camera className="w-4 h-4" />
                <span>
                  {activeCollection
                    ? `Scan into "${activeCollection.name}"`
                    : 'Scan Folder'}
                </span>
              </button>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept=".jpg,.jpeg,.png,.webp"
              multiple
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isScanning}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-sm font-medium rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <Upload className="w-4 h-4" />
              <span>Upload Photos</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSettings((prev) => !prev)}
              aria-label="Scan rules and speed settings"
              title="Scan speed & classification threshold"
              className={`hidden lg:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border transition-colors ${
                showSettings
                  ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400'
                  : 'border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Min {minSamples}</span>
            </button>

            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label="Toggle color theme"
              title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className="hidden lg:inline-flex p-2.5 rounded-xl border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </form>
      </div>

      {/* Scan Speed & Family Threshold Settings Drawer */}
      {showSettings && (
        <div className="border-t border-slate-200/70 dark:border-zinc-800/70 bg-slate-50/90 dark:bg-zinc-900/90">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-slate-700 dark:text-zinc-300">
                <Zap className="w-3.5 h-3.5 text-amber-500" />
                <span className="font-medium">Detector:</span>
                <select
                  value={detectorMode}
                  onChange={(e) => onDetectorModeChange(e.target.value)}
                  disabled={isScanning}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100"
                >
                  <option value="fast">Fast (YuNet ONNX — ~14x faster)</option>
                  <option value="accurate">High Recall (RetinaFace ONNX)</option>
                </select>
              </label>

              <label className="flex items-center gap-2 text-slate-700 dark:text-zinc-300">
                <span className="font-medium">Min photos per person:</span>
                <select
                  value={[2, 3, 5, 10, 20, 30, 40, 50].includes(minSamples) ? minSamples : 'custom'}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (!Number.isNaN(val)) onMinSamplesChange(val);
                  }}
                  disabled={isScanning}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100"
                >
                  <option value={30}>30+ photos (Recommended family)</option>
                  <option value={40}>40+ photos</option>
                  <option value={50}>50+ photos</option>
                  <option value={10}>10+ photos</option>
                  <option value={5}>5+ photos (Small batch)</option>
                  <option value={2}>2+ photos (Quick test)</option>
                </select>
              </label>

              <label className="inline-flex items-center gap-2 text-slate-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pruneRare}
                  onChange={(e) => onPruneRareChange(e.target.checked)}
                  disabled={isScanning}
                  className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                />
                <span>Auto-ignore rare strangers (≤ 10 photos)</span>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onRecluster}
                disabled={isScanning}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 font-medium transition-colors disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Re-cluster Unassigned</span>
              </button>
              <button
                type="button"
                onClick={onPruneRareNow}
                disabled={isScanning}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-800 dark:text-amber-300 font-medium transition-colors disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Prune Rare (≤ 10)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live scan progress bar */}
      {isScanning && (
        <div className="border-t border-slate-200/70 dark:border-zinc-800/70 bg-blue-50/70 dark:bg-blue-950/30">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-3 text-xs text-blue-700 dark:text-blue-300">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span className="truncate font-medium">{progressText}</span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {scanStatus?.source && (
                <span className="hidden md:inline text-[11px] opacity-75 truncate max-w-[240px]">
                  {scanStatus.source}
                </span>
              )}
              {total > 0 && (
                <span className="tabular-nums font-semibold">{pct}%</span>
              )}
            </div>
          </div>
          {total > 0 && (
            <div className="h-0.5 w-full bg-blue-200/50 dark:bg-blue-950">
              <div
                className="h-full bg-blue-500 transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          )}
        </div>
      )}
    </header>
  );
}
