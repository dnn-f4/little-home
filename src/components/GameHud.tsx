import { useState } from 'react';
import {
  Menu,
  X,
  Camera,
  BookHeart,
  Tv,
  Sun,
  Gauge,
  Copy,
  Check,
  LogOut,
  Users,
  Wifi,
} from 'lucide-react';
import type { HudSnapshot, QualityPreset, TimePreset } from '../game/types';

interface GameHudProps {
  snap: HudSnapshot;
  onTimePreset: (p: TimePreset) => void;
  onQualityPreset: (p: QualityPreset) => void;
  onShot: () => void;
  onAlbum: () => void;
  onSetup: () => void;
  onLeave: () => void;
  onPickPie: (idx: number) => void;
  onClosePie: () => void;
  onAnswerAsk: (ok: boolean) => void;
}

const TIME_OPTIONS: { id: TimePreset; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'pagi', label: 'Pagi' },
  { id: 'siang', label: 'Siang' },
  { id: 'sore', label: 'Sore' },
  { id: 'malam', label: 'Malam' },
];

const QUALITY_OPTIONS: { id: QualityPreset; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'high', label: 'Tinggi' },
  { id: 'eco', label: 'Ringan' },
];

export function GameHud({
  snap,
  onTimePreset,
  onQualityPreset,
  onShot,
  onAlbum,
  onSetup,
  onLeave,
  onPickPie,
  onClosePie,
  onAnswerAsk,
}: GameHudProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const copyRoom = async () => {
    const link = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(snap.roomCode)}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // fallback copy text only
      navigator.clipboard?.writeText(snap.roomCode).catch(() => {});
    }
  };

  const workLabel =
    snap.workSeconds !== null
      ? `Sedang kerja ${String(Math.floor(snap.workSeconds / 60)).padStart(2, '0')}:${String(
          snap.workSeconds % 60,
        ).padStart(2, '0')}`
      : null;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none">
      {/* Center Crosshair Dot */}
      <div
        className={`rk-cine-hide fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-all duration-150 ${
          snap.hint
            ? 'w-6 h-6 border-[3px] border-white bg-white/25 shadow-[0_0_0_2px_#1c1c1e]'
            : 'w-[7px] h-[7px] bg-white shadow-[0_0_0_1.5px_rgba(0,0,0,0.6)]'
        }`}
      />

      {/* Contextual [E] Interaction Hint */}
      {snap.hint && !snap.pie && !snap.panel && (
        <div
          className="rk-cine-hide fixed left-1/2 -translate-x-1/2 flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white text-zinc-900 border-2 border-zinc-900 shadow-lg text-sm font-extrabold"
          style={{ top: 'calc(50% + 26px)' }}
        >
          <span className="inline-grid place-items-center w-6 h-6 rounded-md bg-zinc-900 text-white text-xs">
            E
          </span>
          <span aria-hidden="true">{snap.hint.icon}</span>
          <span>{snap.hint.label}</span>
        </div>
      )}

      {/* Work Status Pill */}
      {workLabel && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 px-5 py-1.5 rounded-full bg-zinc-900 text-white border-2 border-white text-sm font-extrabold tabular-nums shadow-lg">
          {workLabel}
        </div>
      )}

      {/* Top-Left Collapsible Menu Dock */}
      <div className="rk-cine-hide fixed top-4 left-4 pointer-events-auto flex flex-col items-start gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={open ? 'Tutup menu' : 'Buka menu'}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="rk-btn w-11 h-11 rounded-xl p-0"
          >
            {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={copyRoom}
            title="Klik untuk menyalin link kamar"
            className="rk-btn px-3 py-2 rounded-xl text-xs gap-2"
          >
            <span className="uppercase tracking-wide">{snap.roomCode}</span>
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5 text-zinc-500" />}
          </button>
        </div>

        {open && (
          <div className="rk-card w-[256px] p-3.5 space-y-3 text-xs">
            {/* Partner & Latency Summary */}
            <div className="flex items-center justify-between px-2.5 py-2 rounded-xl bg-zinc-200/75 font-extrabold text-zinc-800">
              <span className="flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" />
                {snap.partnerConnected ? snap.partnerName : 'Menunggu pasangan'}
              </span>
              <span className="flex items-center gap-1 tabular-nums text-zinc-600">
                <Wifi className="w-3.5 h-3.5" />
                {snap.reconnecting ? 'Reconnecting' : snap.rttMs !== null ? `${snap.rttMs}ms` : '—'}
              </span>
            </div>

            {/* Quick Actions */}
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onShot();
                }}
                className="rk-btn w-full justify-start px-3 py-2 text-xs rounded-xl"
              >
                <Camera className="w-4 h-4" />
                Foto berdua (F)
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onAlbum();
                }}
                className="rk-btn w-full justify-start px-3 py-2 text-xs rounded-xl"
              >
                <BookHeart className="w-4 h-4" />
                Kenangan (K)
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onSetup();
                }}
                className="rk-btn w-full justify-start px-3 py-2 text-xs rounded-xl"
              >
                <Tv className="w-4 h-4" />
                Atur TV & pintu (T)
              </button>
            </div>

            {/* Time of Day */}
            <div>
              <div className="flex items-center gap-1.5 font-extrabold text-zinc-600 mb-1.5">
                <Sun className="w-3.5 h-3.5" />
                <span>Waktu ({snap.activeTimeName})</span>
              </div>
              <div className="grid grid-cols-5 gap-1">
                {TIME_OPTIONS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={snap.timePreset === t.id}
                    onClick={() => onTimePreset(t.id)}
                    className={`py-1 rounded-lg text-[10px] font-extrabold border cursor-pointer ${
                      snap.timePreset === t.id
                        ? 'bg-zinc-900 text-white border-zinc-900'
                        : 'bg-white text-zinc-700 border-zinc-300'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Graphics Quality */}
            <div>
              <div className="flex items-center justify-between font-extrabold text-zinc-600 mb-1.5">
                <span className="flex items-center gap-1.5">
                  <Gauge className="w-3.5 h-3.5" />
                  Grafis
                </span>
                <span className="tabular-nums text-[10px] text-zinc-500">
                  {snap.fps} FPS · {snap.memGeos}G/{snap.memTex}T
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {QUALITY_OPTIONS.map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    aria-pressed={snap.qualityPreset === q.id}
                    onClick={() => onQualityPreset(q.id)}
                    className={`py-1 rounded-lg text-[10px] font-extrabold border cursor-pointer ${
                      snap.qualityPreset === q.id
                        ? 'bg-zinc-900 text-white border-zinc-900'
                        : 'bg-white text-zinc-700 border-zinc-300'
                    }`}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onLeave();
              }}
              className="rk-btn w-full justify-start px-3 py-2 text-xs rounded-xl text-rose-700 border-rose-200"
            >
              <LogOut className="w-4 h-4" />
              Keluar kamar
            </button>
          </div>
        )}
      </div>

      {/* Top-Right Toast Notifications */}
      {snap.toast && (
        <div
          role="status"
          className="fixed top-4 right-4 max-w-[360px] pointer-events-auto rk-card px-4 py-3 text-sm font-bold text-zinc-900 space-y-2"
        >
          <p className="m-0 leading-snug">{snap.toast.text.replace(/<\/?b>/g, '')}</p>
          {snap.toast.askKind && (
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onAnswerAsk(true)}
                className="rk-btn rk-btn-primary px-4 py-1.5 text-xs"
              >
                Mau (Y)
              </button>
              <button
                type="button"
                onClick={() => onAnswerAsk(false)}
                className="rk-btn px-4 py-1.5 text-xs"
              >
                Nanti (N)
              </button>
            </div>
          )}
        </div>
      )}

      {/* Radial Interaction Pie Menu */}
      {snap.pie && (
        <div
          className="fixed inset-0 z-30 pointer-events-auto flex items-center justify-center"
          style={{ background: 'rgba(18, 18, 22, 0.55)' }}
          onClick={onClosePie}
        >
          <div className="relative flex flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={onClosePie}
              className="px-6 py-2.5 rounded-full bg-zinc-900 text-white border-2 border-white font-extrabold text-base shadow-xl cursor-pointer"
            >
              {snap.pie.title}
            </button>
            <div className="flex flex-wrap justify-center gap-2.5 max-w-[420px]">
              {snap.pie.items.map((item, idx) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => onPickPie(idx)}
                  className="rk-btn px-5 py-3 rounded-full text-sm shadow-xl"
                >
                  <span aria-hidden="true" className="text-lg">
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                  <span className="text-[10px] font-extrabold text-zinc-500 ml-1">[{idx + 1}]</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
