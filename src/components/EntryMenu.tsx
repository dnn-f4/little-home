import { useState } from 'react';
import { Copy, Check, RefreshCw, Home } from 'lucide-react';
import { generateRoomCode, normalizeRoomCode } from '../game/logic';
import type { Gender, QualityPreset } from '../game/types';

interface EntryMenuProps {
  loading: boolean;
  loadText: string;
  initialNick: string;
  initialRoom: string;
  qualityPreset: QualityPreset;
  onQualityChange: (q: QualityPreset) => void;
  onEnter: (params: { nick: string; gender: Gender; roomCode: string }) => void;
}

export function EntryMenu({
  loading,
  loadText,
  initialNick,
  initialRoom,
  qualityPreset,
  onQualityChange,
  onEnter,
}: EntryMenuProps) {
  const [nick, setNick] = useState(initialNick);
  const [gender, setGender] = useState<Gender>('female');
  const [roomCode, setRoomCode] = useState(initialRoom);
  const [copied, setCopied] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = normalizeRoomCode(roomCode) || generateRoomCode();
    setRoomCode(code);
    onEnter({ nick, gender, roomCode: code });
  };

  const copyInviteLink = async () => {
    const code = normalizeRoomCode(roomCode);
    if (!code) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard denial
    }
  };

  return (
    <div
      className="fixed inset-0 z-20 flex items-center justify-end p-5 md:pr-14 overflow-y-auto"
      style={{
        background:
          'radial-gradient(115% 100% at 32% 50%, rgba(0,0,0,0.04) 48%, rgba(12,13,16,0.72) 100%)',
      }}
    >
      <form onSubmit={handleSubmit} className="rk-card w-full max-w-[390px] overflow-hidden">
        <div
          className="px-6 py-4 text-center text-white border-b-2 border-white"
          style={{ background: 'linear-gradient(180deg, #43454a 0%, #1d1e22 100%)' }}
        >
          <div className="flex items-center justify-center gap-2.5">
            <Home className="w-6 h-6 text-white/90" aria-hidden="true" />
            <h1 className="rk-title-font text-3xl font-extrabold tracking-tight m-0 leading-none">
              Rumah Kita
            </h1>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label htmlFor="rk-nick" className="block text-xs font-extrabold uppercase tracking-wider text-zinc-600 mb-1.5">
              Nama panggilanmu
            </label>
            <input
              id="rk-nick"
              type="text"
              maxLength={16}
              value={nick}
              onChange={(e) => setNick(e.target.value)}
              placeholder="Misalnya: Sayang"
              className="w-full px-4 py-2.5 rounded-xl border-2 border-zinc-300 bg-white text-zinc-900 font-bold text-center text-sm focus:border-zinc-900 focus:outline-none"
            />
          </div>

          <fieldset>
            <legend className="block text-xs font-extrabold uppercase tracking-wider text-zinc-600 mb-2 text-center w-full">
              Pilih karakter
            </legend>
            <div className="flex justify-center gap-5">
              {(
                [
                  { id: 'female', label: 'Cewek', icon: '👩' },
                  { id: 'male', label: 'Cowok', icon: '👨' },
                ] as const
              ).map((item) => {
                const active = gender === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setGender(item.id)}
                    className={`flex flex-col items-center gap-1.5 px-4 py-2 rounded-2xl border-2 transition cursor-pointer ${
                      active
                        ? 'border-zinc-900 bg-white shadow-md scale-[1.03]'
                        : 'border-transparent bg-zinc-200/70 opacity-75 hover:opacity-100'
                    }`}
                  >
                    <span className="text-3xl leading-none" aria-hidden="true">
                      {item.icon}
                    </span>
                    <span className="text-xs font-extrabold text-zinc-900">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div>
            <label htmlFor="rk-room" className="block text-xs font-extrabold uppercase tracking-wider text-zinc-600 mb-1.5">
              Kode kamar
            </label>
            <div className="flex items-center gap-2">
              <input
                id="rk-room"
                type="text"
                maxLength={20}
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value)}
                placeholder="rumah-ab12"
                className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border-2 border-zinc-300 bg-white text-zinc-900 font-extrabold text-center text-sm tracking-wide uppercase focus:border-zinc-900 focus:outline-none"
              />
              <button
                type="button"
                aria-label="Buat kode kamar baru"
                title="Buat kode baru"
                onClick={() => setRoomCode(generateRoomCode())}
                className="rk-btn px-3 py-2.5 text-xs"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Salin tautan undangan"
                title="Salin link undangan"
                onClick={copyInviteLink}
                className="rk-btn px-3 py-2.5 text-xs"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-700" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <fieldset>
            <legend className="block text-xs font-extrabold uppercase tracking-wider text-zinc-600 mb-1.5 text-center w-full">
              Kualitas grafis
            </legend>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'auto', label: 'Otomatis' },
                  { id: 'high', label: 'Tinggi' },
                  { id: 'eco', label: 'Ringan' },
                ] as const
              ).map((q) => (
                <button
                  key={q.id}
                  type="button"
                  aria-pressed={qualityPreset === q.id}
                  onClick={() => onQualityChange(q.id)}
                  className={`py-1.5 rounded-xl text-xs font-extrabold border-2 cursor-pointer transition ${
                    qualityPreset === q.id
                      ? 'bg-zinc-900 text-white border-zinc-900'
                      : 'bg-white text-zinc-700 border-zinc-300 hover:border-zinc-500'
                  }`}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </fieldset>

          <button
            type="submit"
            data-start="true"
            disabled={loading}
            className="rk-btn rk-btn-primary w-full py-3.5 text-lg rounded-2xl disabled:opacity-60 disabled:cursor-wait"
          >
            {loading ? 'Menghubungkan…' : 'Masuk rumah'}
          </button>

          {loadText ? (
            <p role="status" className="text-center text-xs font-bold text-zinc-600 m-0">
              {loadText}
            </p>
          ) : null}

          <p className="text-center text-[11px] font-bold text-zinc-500 m-0 pt-0.5">
            WASD Jalan · Shift Lari · E Interaksi · Spasi Berdiri
          </p>
        </div>
      </form>
    </div>
  );
}
