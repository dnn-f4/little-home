import { useEffect, useRef, useState } from 'react';
import { X, Trash2 } from 'lucide-react';
import { COOK_STEPS, getCookInstruction, startCookingMinigame } from '../game/cookingMinigame';
import type { HudSnapshot } from '../game/types';

interface ModalPanelsProps {
  panel: NonNullable<HudSnapshot['panel']>;
  onClose: () => void;
  onSearchYt: (q: string) => Promise<{ error?: string; items?: Array<{ id: string; t: string }> }>;
  onPlayYtId: (id: string) => void;
  onToggleYtPause: () => void;
  onUnoPlay: (idx: number, color: string) => void;
  onUnoDraw: () => void;
  onUnoNew: () => void;
  onCookKeepAlive: () => void;
  onCookComplete: (stars: number) => void;
  onSaveNote: (text: string) => void;
  onDeleteMem: (id: number) => void;
  onSaveSpot: (kind: 'tv' | 'pintu', tvWidth: number) => void;
  onResetSpots: () => void;
}

const COLOR_LABEL: Record<string, string> = { R: 'Merah', G: 'Hijau', B: 'Biru', Y: 'Kuning' };
const CARD_BG: Record<string, string> = {
  R: '#d9485f',
  G: '#3f9d6a',
  B: '#3d76c9',
  Y: '#d99a12',
  W: '#17181c',
};

function CookCanvas({
  step,
  onTickAlive,
  onComplete,
}: {
  step: number;
  onTickAlive: () => void;
  onComplete: (stars: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const aliveRef = useRef(onTickAlive);
  const doneRef = useRef(onComplete);
  aliveRef.current = onTickAlive;
  doneRef.current = onComplete;

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    return startCookingMinigame(
      el,
      step,
      () => aliveRef.current(),
      (stars) => doneRef.current(stars),
    );
  }, [step]);

  return (
    <canvas
      ref={canvasRef}
      width={320}
      height={170}
      className="w-full max-w-[420px] block mx-auto rounded-2xl bg-[#2a2b30] cursor-pointer touch-none border-2 border-zinc-300"
    />
  );
}

export function ModalPanels(props: ModalPanelsProps) {
  const { panel, onClose } = props;
  const [ytQuery, setYtQuery] = useState('');
  const [ytError, setYtError] = useState('');
  const [ytItems, setYtItems] = useState<Array<{ id: string; t: string }>>([]);
  const [unoColor, setUnoColor] = useState('R');
  const [note, setNote] = useState('');
  const [tvWidth, setTvWidth] = useState(panel.type === 'setup' ? panel.tvWidth : 1.14);

  const isCookPanel = panel.type === 'cook';
  const title =
    panel.type === 'yt'
      ? 'Nonton bareng'
      : panel.type === 'uno'
        ? 'UNO'
        : panel.type === 'album'
          ? 'Kenangan kita'
          : panel.type === 'setup'
            ? 'Atur TV & pintu'
            : panel.data.i >= 5
              ? panel.data.score >= 13
                ? 'Sempurna!'
                : panel.data.score >= 8
                  ? 'Matang!'
                  : 'Agak gosong…'
              : `${panel.data.i + 1}/5 · ${COOK_STEPS[panel.data.i]}`;

  return (
    <div
      className={`fixed z-30 left-1/2 -translate-x-1/2 rk-card overflow-hidden ${
        isCookPanel ? 'bottom-4 w-[min(490px,94vw)] max-h-[60vh]' : 'top-1/2 -translate-y-1/2 w-[min(520px,94vw)] max-h-[86vh]'
      }`}
    >
      <div
        className="flex items-center justify-between px-5 py-3 text-white border-b-2 border-white"
        style={{ background: 'linear-gradient(180deg, #43454a 0%, #1d1e22 100%)' }}
      >
        <h2 className="rk-title-font text-xl font-extrabold m-0">{title}</h2>
        <button
          type="button"
          aria-label="Tutup panel"
          onClick={onClose}
          className="w-8 h-8 rounded-lg grid place-items-center bg-white/15 hover:bg-white/25 text-white cursor-pointer border-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-4 overflow-y-auto max-h-[calc(86vh-60px)] space-y-3 text-sm font-bold text-zinc-800">
        {panel.type === 'yt' && (
          <>
            <form
              className="flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                setYtError('');
                const res = await props.onSearchYt(ytQuery);
                if (res.error) setYtError(res.error);
                if (res.items) setYtItems(res.items);
              }}
            >
              <input
                type="text"
                value={ytQuery}
                onChange={(e) => setYtQuery(e.target.value)}
                placeholder="Tempel link YouTube (youtu.be / watch / shorts)"
                className="flex-1 min-w-0 px-3.5 py-2 rounded-xl border-2 border-zinc-300 bg-white text-zinc-900 font-bold"
              />
              <button type="submit" className="rk-btn rk-btn-primary px-4 py-2 text-xs">
                Putar
              </button>
            </form>
            <p className="text-zinc-500 text-xs m-0">
              Tanpa API key: cukup salin dan tempel link video YouTube untuk nonton bareng.
            </p>
            {ytError && <p className="text-rose-700 text-xs m-0">{ytError}</p>}
            {ytItems.length > 0 && (
              <div className="grid gap-1.5">
                {ytItems.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => props.onPlayYtId(it.id)}
                    className="rk-btn justify-start px-3 py-2 text-xs text-left"
                  >
                    {it.t}
                  </button>
                ))}
              </div>
            )}
            <div className="flex gap-2 pt-1">
              <button type="button" onClick={props.onToggleYtPause} className="rk-btn px-4 py-2 text-xs">
                Jeda / Lanjut
              </button>
              <button type="button" onClick={onClose} className="rk-btn px-4 py-2 text-xs">
                Tutup
              </button>
            </div>
          </>
        )}

        {panel.type === 'uno' && (
          <>
            <p className="m-0 text-center">
              {panel.data.win === null
                ? panel.data.mine
                  ? 'Giliranmu'
                  : 'Giliran pasangan'
                : panel.data.win
                  ? 'Kamu menang!'
                  : 'Pasanganmu menang.'}{' '}
              · Kartu pasangan: {panel.data.other} · Warna: {COLOR_LABEL[panel.data.color] || panel.data.color}
            </p>
            <div className="flex justify-center">
              <div
                className="w-14 h-20 rounded-xl border-[3px] border-white shadow-md grid place-items-center text-white font-extrabold text-sm"
                style={{ backgroundColor: CARD_BG[panel.data.top[0]] || '#222' }}
              >
                {panel.data.top[1]}
              </div>
            </div>
            <div className="flex flex-wrap justify-center gap-1.5 pt-2 border-t border-zinc-300">
              {panel.data.hand.map((c, idx) => (
                <button
                  key={`${idx}-${c[0]}-${c[1]}`}
                  type="button"
                  onClick={() => props.onUnoPlay(idx, unoColor)}
                  className="w-14 h-20 rounded-xl border-[3px] border-white shadow-sm text-white font-extrabold text-sm cursor-pointer transition-transform hover:-translate-y-1"
                  style={{ backgroundColor: CARD_BG[c[0]] || '#222' }}
                >
                  {c[1]}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <label className="text-xs flex items-center gap-1.5">
                Warna Wild:
                <select
                  value={unoColor}
                  onChange={(e) => setUnoColor(e.target.value)}
                  className="px-2.5 py-1 rounded-lg border-2 border-zinc-300 bg-white font-extrabold text-xs"
                >
                  {Object.entries(COLOR_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" onClick={props.onUnoDraw} className="rk-btn px-3 py-1.5 text-xs">
                Ambil kartu
              </button>
              <button type="button" onClick={props.onUnoNew} className="rk-btn px-3 py-1.5 text-xs">
                Main lagi
              </button>
            </div>
          </>
        )}

        {panel.type === 'cook' && (
          <>
            {panel.data.i >= 5 ? (
              <p className="text-center m-0">
                Nilai masakan kalian: <b>{panel.data.score}/15 bintang</b>. Duduk di meja makan, tekan E, lalu pilih Makan bareng!
              </p>
            ) : panel.isMine ? (
              <>
                <p className="text-center text-xs m-0">{getCookInstruction(panel.data.i)}</p>
                <CookCanvas
                  step={panel.data.i}
                  onTickAlive={props.onCookKeepAlive}
                  onComplete={props.onCookComplete}
                />
              </>
            ) : (
              <p className="text-center m-0">Giliran pasanganmu memasak. Semangati dia!</p>
            )}
          </>
        )}

        {panel.type === 'album' && (
          <>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!note.trim()) return;
                props.onSaveNote(note);
                setNote('');
              }}
            >
              <input
                type="text"
                maxLength={200}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Tulis pesan untuk pasanganmu…"
                className="flex-1 min-w-0 px-3.5 py-2 rounded-xl border-2 border-zinc-300 bg-white text-zinc-900 font-bold"
              />
              <button type="submit" className="rk-btn rk-btn-primary px-4 py-2 text-xs">
                Simpan
              </button>
            </form>
            {panel.list.length === 0 ? (
              <p className="text-center text-xs text-zinc-500 py-4 m-0">
                Belum ada kenangan. Tekan F untuk foto berdua atau tulis pesan di atas!
              </p>
            ) : (
              <div className="space-y-3">
                {panel.list.map((item) => (
                  <div key={item.id} className="p-2.5 rounded-xl bg-white border border-zinc-200 space-y-2">
                    {item.img && (
                      <img src={item.img} alt="Foto kenangan" className="w-full rounded-lg block" />
                    )}
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span>
                        {item.text ? `💌 ${item.text} · ` : ''}
                        <span className="text-zinc-500">{item.at}</span>
                      </span>
                      <button
                        type="button"
                        aria-label="Hapus kenangan"
                        onClick={() => props.onDeleteMem(item.id)}
                        className="rk-btn p-1.5 rounded-lg text-rose-700"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {panel.type === 'setup' && (
          <>
            <p className="text-xs m-0 leading-relaxed">
              Untuk memindah TV, arahkan titik tengah ke dinding. Untuk memasang pintu, berdiri tepat di ambangnya.
            </p>
            <label className="flex items-center gap-2 text-xs">
              Lebar TV (meter):
              <input
                type="number"
                step="0.1"
                min="0.6"
                max="4"
                value={tvWidth}
                onChange={(e) => setTvWidth(Number(e.target.value) || 1.14)}
                className="w-24 px-2.5 py-1.5 rounded-lg border-2 border-zinc-300 bg-white font-extrabold"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => props.onSaveSpot('tv', tvWidth)}
                className="rk-btn rk-btn-primary px-4 py-2 text-xs"
              >
                Pindah layar TV
              </button>
              <button
                type="button"
                onClick={() => props.onSaveSpot('pintu', tvWidth)}
                className="rk-btn px-4 py-2 text-xs"
              >
                Pasang pintu
              </button>
              <button type="button" onClick={props.onResetSpots} className="rk-btn px-4 py-2 text-xs">
                Kembalikan bawaan
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
