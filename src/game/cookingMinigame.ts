// 5 interactive co-op cooking minigames (mouse & touch) driving live 3D avatar hand IK
export const COOK_CONTROL = {
  iris: 0,
  sudut: null as number | null,
  api: null as number | null,
  sampai: 0,
};

export const COOK_STEPS = ['Potong bahan', 'Tumis bumbu', 'Masak', 'Bumbui', 'Sajikan'] as const;

const INFO = [
  'Geser pisau dari atas ke bawah tepat di garis putus-putus.',
  'Putar-putar di wajan supaya bumbu tidak gosong.',
  'Tahan untuk membesarkan api, lepas untuk mengecilkan. Jaga di zona hijau.',
  'Hafalkan urutan bumbu, lalu ketuk sesuai urutan.',
  'Seret tiap lauk ke tempatnya di piring.',
];

const SPICES: [string, string][] = [
  ['Garam', '#ececec'],
  ['Lada', '#555555'],
  ['Kecap', '#4a2a12'],
  ['Cabai', '#d8352a'],
];

export function getCookInstruction(step: number): string {
  return INFO[step] || INFO[0];
}

export function startCookingMinigame(
  canvas: HTMLCanvasElement,
  step: number,
  onTickAlive: () => void,
  onComplete: (stars: number) => void,
): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const W = 320;
  const H = 170;
  let down = false;
  let px = 0;
  let py = 0;
  let startY = 999;
  let timeLeft = [10, 10, 12, 14, 15][step] ?? 10;
  let stars: number | null = null;
  let delay = 1.1;

  const lines = [70, 105, 140, 175, 210, 245];
  const cuts: number[] = [];
  let spin = 0;
  let burn = 0;
  let heat = 0.2;
  let cooked = 0;
  let pickIdx = 0;
  let wrong = 0;
  const sequence = Array.from({ length: 4 }, () => Math.floor(Math.random() * 4));
  const foods = [
    { c: '#fff6dc', x: 60, y: 140, tx: 135, ty: 80 },
    { c: '#a8561f', x: 160, y: 145, tx: 190, ty: 70 },
    { c: '#4f9d3a', x: 260, y: 140, tx: 170, ty: 108 },
  ];
  let dragged: (typeof foods)[number] | null = null;

  COOK_CONTROL.iris = 0;
  COOK_CONTROL.sudut = null;
  COOK_CONTROL.api = null;

  const circle = (x: number, y: number, r: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };

  const label = (text: string, x: number, y: number, size = 14, color = '#fff') => {
    ctx.fillStyle = color;
    ctx.font = `800 ${size}px Nunito, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(text, x, y);
  };

  const toCanvas = (e: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) * W) / Math.max(1, r.width), ((e.clientY - r.top) * H) / Math.max(1, r.height)];
  };

  const onDown = (e: PointerEvent) => {
    canvas.setPointerCapture?.(e.pointerId);
    down = true;
    [px, py] = toCanvas(e);
    startY = py;
    if (step === 3 && timeLeft < 11 && stars === null) {
      const idx = Math.floor(px / 80);
      if (idx === sequence[pickIdx]) pickIdx += 1;
      else wrong += 1;
    }
    if (step === 4) {
      dragged = foods.find((f) => Math.hypot(f.x - px, f.y - py) < 28) || null;
    }
  };

  const onMove = (e: PointerEvent) => {
    const [a, b] = toCanvas(e);
    if (down && stars === null) {
      if (step === 0 && startY < 65 && b > 115) {
        const match = lines.find((lx) => Math.abs(lx - a) < 12 && !cuts.includes(lx));
        cuts.push(match ?? a);
        startY = 999;
        COOK_CONTROL.iris = 1;
      }
      if (step === 0 && b < 65) startY = b;
      if (step === 1) {
        let d = Math.atan2(b - 85, a - 160) - Math.atan2(py - 85, px - 160);
        d = Math.atan2(Math.sin(d), Math.cos(d));
        if (Math.hypot(a - 160, b - 85) > 20) {
          spin += Math.abs(d);
          COOK_CONTROL.sudut = (COOK_CONTROL.sudut ?? 0) + d;
          burn = Math.max(0, burn - Math.abs(d) * 0.06);
        }
      }
      if (dragged) {
        dragged.x = Math.max(20, Math.min(W - 20, a));
        dragged.y = Math.max(20, Math.min(H - 20, b));
      }
    }
    px = a;
    py = b;
  };

  const onUp = () => {
    down = false;
    dragged = null;
  };

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);

  let stopped = false;
  const intervalId = window.setInterval(() => {
    if (stopped || !canvas.isConnected) {
      window.clearInterval(intervalId);
      return;
    }
    onTickAlive();
    const dt = 0.04;

    if (stars !== null) {
      delay -= dt;
      if (delay <= 0) {
        stopped = true;
        window.clearInterval(intervalId);
        onComplete(stars);
      }
      return;
    }

    timeLeft -= dt;
    ctx.clearRect(0, 0, W, H);
    let done = false;
    let score = 0;

    if (step === 0) {
      COOK_CONTROL.iris = Math.max(0, COOK_CONTROL.iris - dt * 5);
      ctx.fillStyle = '#e8742c';
      ctx.fillRect(45, 70, 230, 40);
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      for (const lx of lines) {
        ctx.beginPath();
        ctx.moveTo(lx, 62);
        ctx.lineTo(lx, 118);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.fillStyle = '#2b2c30';
      for (const cx of cuts) ctx.fillRect(cx - 3, 68, 6, 44);
      const hits = cuts.filter((cx) => lines.includes(cx)).length;
      score = (hits - Math.max(0, cuts.length - 6)) >> 1;
      done = cuts.length >= 6;
    } else if (step === 1) {
      burn = Math.min(1, burn + dt * 0.2);
      circle(160, 85, 72, '#141518');
      circle(160, 85, 62, '#55585c');
      for (let i = 0; i < 12; i++) {
        const s = (COOK_CONTROL.sudut ?? 0) + i * 0.52;
        const r = 18 + (i % 3) * 14;
        circle(160 + Math.cos(s) * r, 85 + Math.sin(s) * r, 7, `hsl(${35 - burn * 25}, 75%, ${58 - burn * 42}%)`);
      }
      const prog = Math.min(1, spin / 48);
      ctx.fillStyle = '#4f9d3a';
      ctx.fillRect(10, 160, 300 * prog, 6);
      label(burn > 0.6 ? 'Awas gosong!' : 'Aduk memutar!', 68, 24);
      done = prog >= 1;
      score = Math.round(prog * 3 - (burn > 0.6 ? 1 : 0));
    } else if (step === 2) {
      heat = Math.max(0, Math.min(1, heat + (down ? 0.55 : -0.4) * dt));
      COOK_CONTROL.api = heat;
      const zone = 0.55 + Math.sin(timeLeft * 1.1) * 0.22;
      const ok = Math.abs(heat - zone) < 0.14;
      if (ok) cooked += dt / 6.5;
      ctx.fillStyle = '#555';
      ctx.fillRect(40, 20, 34, 130);
      ctx.fillStyle = '#4f9d3a';
      ctx.fillRect(40, 150 - (zone + 0.14) * 130, 34, 36);
      ctx.fillStyle = '#fff';
      ctx.fillRect(32, 148 - heat * 130, 50, 5);
      circle(200, 95, 20 + heat * 30, '#ff8a2a');
      circle(200, 105, 12 + heat * 16, '#ffd34d');
      label(`Matang ${Math.min(100, Math.floor(cooked * 100))}%`, 200, 30, 18, ok ? '#8fe08f' : '#fff');
      done = cooked >= 1;
      score = Math.min(3, Math.floor(cooked * 4));
    } else if (step === 3) {
      const reveal = timeLeft >= 11;
      SPICES.forEach(([name, col], i) => {
        circle(40 + i * 80, 120, 28, col);
        label(name, 40 + i * 80, 164, 12);
      });
      sequence.forEach((sIdx, i) => {
        const show = reveal || i < pickIdx;
        circle(70 + i * 60, 45, 20, show ? SPICES[sIdx][1] : '#777');
        if (!show) label('?', 70 + i * 60, 51, 18);
      });
      done = pickIdx >= 4;
      score = done ? Math.max(0, 3 - wrong) : 0;
    } else {
      circle(160, 85, 75, '#f4f1ea');
      for (const f of foods) {
        ctx.strokeStyle = f.c === '#fff6dc' ? '#bbb' : f.c;
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(f.tx, f.ty, 22, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      for (const f of foods) circle(f.x, f.y, 20, f.c);
      const dists = foods.map((f) => Math.hypot(f.x - f.tx, f.y - f.ty));
      done = !down && dists.every((d) => d < 32);
      const avg = dists.reduce((a, b) => a + b, 0) / 3;
      score = avg < 9 ? 3 : avg < 18 ? 2 : avg < 32 ? 1 : 0;
    }

    label(`${Math.max(0, Math.ceil(timeLeft))}s`, 292, 22);

    if (done || timeLeft <= 0) {
      stars = Math.max(0, Math.min(3, score));
      ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
      ctx.fillRect(0, 0, W, H);
      label('★'.repeat(stars) + '☆'.repeat(3 - stars), 160, 96, 38, '#ffd34d');
    }
  }, 40);

  return () => {
    stopped = true;
    window.clearInterval(intervalId);
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
  };
}
