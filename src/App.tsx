import { useEffect, useRef, useState } from 'react';
import { createGameEngine, type GameEngine } from './game/engine';
import { generateRoomCode, normalizeRoomCode } from './game/logic';
import type { HudSnapshot } from './game/types';
import { EntryMenu } from './components/EntryMenu';
import { GameHud } from './components/GameHud';
import { ModalPanels } from './components/ModalPanels';

const INITIAL_SNAP: HudSnapshot = {
  screen: 'title',
  loadText: 'Menyiapkan rumah…',
  roomCode: '',
  myId: 0,
  partnerConnected: false,
  partnerName: 'Pasanganmu',
  rttMs: null,
  connected: false,
  reconnecting: false,
  timePreset: 'auto',
  activeTimeName: 'siang',
  qualityPreset: 'auto',
  activeQualityTier: 0,
  isSoftwareGl: false,
  workSeconds: null,
  state: 'walk',
  hint: null,
  inBedWithPartner: false,
  toast: null,
  pie: null,
  panel: null,
  fps: 60,
  memGeos: 0,
  memTex: 0,
  drawCalls: 0,
};

export default function App() {
  const glMountRef = useRef<HTMLDivElement | null>(null);
  const cssMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const [snap, setSnap] = useState<HudSnapshot>(INITIAL_SNAP);

  const initialNick = useRef(
    (() => {
      try {
        return localStorage.getItem('rumahkita-nama') || '';
      } catch {
        return '';
      }
    })(),
  ).current;

  const initialRoom = useRef(
    (() => {
      const fromUrl = normalizeRoomCode(new URLSearchParams(window.location.search).get('room') || '');
      if (fromUrl) return fromUrl;
      try {
        return normalizeRoomCode(localStorage.getItem('rumahkita-kode') || '') || generateRoomCode();
      } catch {
        return generateRoomCode();
      }
    })(),
  ).current;

  useEffect(() => {
    const glEl = glMountRef.current;
    const cssEl = cssMountRef.current;
    if (!glEl || !cssEl) return;

    const engine = createGameEngine({
      glMount: glEl,
      cssMount: cssEl,
      onSnapshot: (next) => setSnap(next),
    });
    engineRef.current = engine;

    // Support ?autostart=1 for instant entry into the house
    if (new URLSearchParams(window.location.search).get('autostart') === '1') {
      engine.joinRoom({
        nick: initialNick || 'Player',
        gender: 'female',
        roomCode: initialRoom,
      });
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [initialNick, initialRoom]);

  const eng = engineRef.current;

  return (
    <div className="relative w-full h-full overflow-hidden">
      {/* Dedicated WebGL & CSS3D containers isolated from React HUD reconciliation */}
      <div ref={cssMountRef} className="fixed inset-0 z-0" />
      <div ref={glMountRef} className="fixed inset-0 z-0 pointer-events-none" />

      {/* Cinema letterbox bars */}
      <div className="cine-bar top-0" />
      <div className="cine-bar bottom-0" />

      {/* Entry Menu / Live Preview */}
      {snap.screen !== 'playing' && (
        <EntryMenu
          loading={snap.screen === 'loading'}
          loadText={snap.loadText}
          initialNick={initialNick}
          initialRoom={initialRoom}
          qualityPreset={snap.qualityPreset}
          onQualityChange={(q) => eng?.setQualityPreset(q)}
          onEnter={(params) => eng?.joinRoom(params)}
        />
      )}

      {/* Active Playing HUD */}
      {snap.screen === 'playing' && (
        <GameHud
          snap={snap}
          onTimePreset={(p) => eng?.setTimePreset(p)}
          onQualityPreset={(p) => eng?.setQualityPreset(p)}
          onShot={() => eng?.openShot()}
          onAlbum={() => eng?.openAlbum()}
          onSetup={() => eng?.openSetup()}
          onLeave={() => eng?.leaveRoom()}
          onPickPie={(idx) => eng?.pickPie(idx)}
          onClosePie={() => eng?.closePie()}
          onAnswerAsk={(ok) => eng?.answerAsk(ok)}
        />
      )}

      {/* Modal Panels */}
      {snap.screen === 'playing' && snap.panel && (
        <ModalPanels
          panel={snap.panel}
          onClose={() => eng?.closePanel()}
          onSearchYt={(q) => (eng ? eng.searchOrPlayYouTube(q) : Promise.resolve({}))}
          onPlayYtId={(id) => eng?.playYouTubeId(id)}
          onToggleYtPause={() => eng?.toggleYouTubePause()}
          onUnoPlay={(idx, color) => eng?.unoPlay(idx, color)}
          onUnoDraw={() => eng?.unoDraw()}
          onUnoNew={() => eng?.unoNew()}
          onCookKeepAlive={() => eng?.cookKeepAlive()}
          onCookComplete={(stars) => eng?.cookComplete(stars)}
          onSaveNote={(txt) => eng?.saveNote(txt)}
          onDeleteMem={(id) => eng?.deleteMemory(id)}
          onSaveSpot={(k, w) => eng?.saveSpot(k, w)}
          onResetSpots={() => eng?.resetSpots()}
        />
      )}
    </div>
  );
}
