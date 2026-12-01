import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Eraser,
  ExternalLink,
  Link2,
  Loader2,
  Minus,
  Plus,
  Search,
  Shuffle,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AudioSourceMode, soundEngine } from '../audio/soundEngine';
import { HudSnapshot } from '../scene/PlaygroundScene';
import {
  DrumRole,
  INSTRUMENT_ROLE_LABELS,
  InstrumentRole,
  MAX_BPM,
  MIN_BPM,
  ROLE_VARIANTS,
} from '../shared/beatSchema';
import { DrumLaneView, selectCanonicalDrumLanes } from '../shared/drumKit';
import {
  KolmogorovBrain,
  decodeKolmogorov,
  generateRandomKolmogorovBrain,
} from '../shared/protocol';
import { EncodedCartridge } from '../shared/urlCartridge';

interface ControlDockProps {
  hud: HudSnapshot;
  onSetBpm: (bpm: number) => void;
  onStageMarcher: (id: string | null) => void;
  onUpdateMarcherInstrument: (
    id: string,
    patch: Partial<{
      role: InstrumentRole;
      variant: string;
      steps: number[];
      notes: Array<number | null> | undefined;
      gain: number;
      muted: boolean;
    }>
  ) => void;
  onSetDrumStep: (
    id: string,
    stepIdx: number,
    forceVelocity?: number,
    ghostModifier?: boolean
  ) => void;
  onClearDrums: () => void;
  onToggleAccompaniment: () => void;
  onSearchGroove: (query: string) => Promise<void>;
  onDismissGrooveNotice: () => void;
  onUpdateBrain: (brain: KolmogorovBrain, replayBoot?: boolean) => void;
  onCreateShareUrl: () => Promise<EncodedCartridge | null>;
  onExportMidi: () => string;
}

const BEAT_GROUPS = [0, 1, 2, 3] as const;
const SUB_STEPS = [0, 1, 2, 3] as const;

const LANE_ACCENTS: Record<
  DrumRole,
  {
    led: string;
    fullCell: string;
    ghostBar: string;
  }
> = {
  kick: {
    led: 'bg-orange-400',
    fullCell: 'bg-orange-400 border-orange-300 text-slate-950',
    ghostBar: 'bg-orange-400/75',
  },
  snare: {
    led: 'bg-emerald-400',
    fullCell: 'bg-emerald-400 border-emerald-300 text-slate-950',
    ghostBar: 'bg-emerald-400/75',
  },
  hat: {
    led: 'bg-amber-300',
    fullCell: 'bg-amber-300 border-amber-200 text-slate-950',
    ghostBar: 'bg-amber-300/75',
  },
  perc: {
    led: 'bg-sky-400',
    fullCell: 'bg-sky-400 border-sky-300 text-slate-950',
    ghostBar: 'bg-sky-400/75',
  },
};

function getVariantLabel(role: DrumRole, variantId: string): string {
  const found = ROLE_VARIANTS[role].find((v) => v.id === variantId);
  return found ? found.label : ROLE_VARIANTS[role][0].label;
}

export const ControlDock: React.FC<ControlDockProps> = ({
  hud,
  onSetBpm,
  onStageMarcher,
  onUpdateMarcherInstrument,
  onSetDrumStep,
  onClearDrums,
  onToggleAccompaniment,
  onSearchGroove,
  onDismissGrooveNotice,
  onUpdateBrain,
  onCreateShareUrl,
  onExportMidi,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [audioMode, setAudioMode] = useState<AudioSourceMode>(() => soundEngine.getMode());
  const [searchQuery, setSearchQuery] = useState('');
  const [seedInput, setSeedInput] = useState(hud.stagedBrain.seed);
  const [copiedShare, setCopiedShare] = useState(false);

  const paintRef = useRef<{
    active: boolean;
    velocity: number;
  }>({
    active: false,
    velocity: 0.85,
  });

  useEffect(() => {
    const stopPaint = () => {
      paintRef.current.active = false;
    };
    window.addEventListener('pointerup', stopPaint);
    window.addEventListener('pointercancel', stopPaint);
    return () => {
      window.removeEventListener('pointerup', stopPaint);
      window.removeEventListener('pointercancel', stopPaint);
    };
  }, []);

  useEffect(() => {
    setSeedInput(hud.stagedBrain.seed);
  }, [hud.stagedBrain.seed, hud.stagedId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Escape' && hud.stagedId) {
        onStageMarcher(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hud.stagedId, onStageMarcher]);

  const drumLanes: DrumLaneView[] = selectCanonicalDrumLanes(hud.marchers);
  const currentStep = hud.musicalClock.step16;
  const bpm = Math.round(hud.musicalClock.bpm);
  const isAudioMuted = audioMode === 'muted';

  const handleToggleMasterAudio = async () => {
    const next: AudioSourceMode = isAudioMuted ? 'synth' : 'muted';
    await soundEngine.setMode(next);
    setAudioMode(soundEngine.getMode());
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (!trimmed || hud.grooveSearch.isSearching) return;
    void onSearchGroove(trimmed);
  };

  const handleCycleVariant = (lane: DrumLaneView) => {
    const options = ROLE_VARIANTS[lane.role];
    const idx = options.findIndex((o) => o.id === lane.variant);
    const next = options[(idx + 1) % options.length];
    onUpdateMarcherInstrument(lane.id, { variant: next.id });
  };

  const handleCopyShare = async () => {
    const res = await onCreateShareUrl();
    if (!res) return;
    try {
      await navigator.clipboard.writeText(res.url);
    } catch {
      // Clipboard may be restricted in some embedded contexts; URL hash is still updated
    }
    setCopiedShare(true);
    window.setTimeout(() => setCopiedShare(false), 1800);
  };

  const handleSeedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = seedInput.trim();
    if (!trimmed) return;
    onUpdateBrain(decodeKolmogorov(trimmed), true);
  };

  const handleRandomBrain = () => {
    const next = generateRandomKolmogorovBrain();
    setSeedInput(next.seed);
    onUpdateBrain(next, true);
  };

  if (collapsed) {
    return (
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-label="Show drum sequencer"
          className="flex items-center gap-2 rounded-lg bg-[#10141d] border border-white/15 px-3.5 py-2 text-xs font-medium text-slate-200 shadow-xl hover:border-white/30 hover:text-white transition-colors cursor-pointer"
        >
          <span className="font-semibold text-white">{hud.beatTitle}</span>
          <span className="text-slate-500">·</span>
          <span className="font-mono tabular-nums text-slate-300">{bpm} BPM</span>
          <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
        </button>
      </div>
    );
  }

  const showGrooveStrip =
    hud.grooveSearch.isSearching ||
    Boolean(hud.grooveSearch.error) ||
    Boolean(hud.grooveSearch.summary);

  return (
    <section
      aria-label="Drum sequencer and groove controls"
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed bottom-3 left-1/2 -translate-x-1/2 z-30 w-[calc(100vw-1.25rem)] max-w-[780px] rounded-xl bg-[#10141d]/96 border border-white/12 shadow-2xl text-slate-100"
    >
      {/* Top Bar: Grounded Groove Search + Tempo + Studio Controls */}
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-white/8">
        <form onSubmit={handleSearchSubmit} className="flex-1 min-w-[210px] flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search real-world drum groove"
              placeholder="Search drum groove (e.g. Amen break, Bossa nova)..."
              disabled={hud.grooveSearch.isSearching}
              className="w-full h-8 rounded-md bg-white/[0.05] border border-white/10 pl-8 pr-2.5 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-orange-400/70 disabled:opacity-60"
            />
          </div>
          <button
            type="submit"
            disabled={hud.grooveSearch.isSearching || !searchQuery.trim()}
            className="h-8 px-2.5 rounded-md bg-orange-500 hover:bg-orange-400 disabled:bg-white/8 disabled:text-slate-500 text-slate-950 font-semibold text-xs transition-colors flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed shrink-0"
          >
            {hud.grooveSearch.isSearching ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Searching</span>
              </>
            ) : (
              <span>Load Groove</span>
            )}
          </button>
        </form>

        {/* Tempo Stepper */}
        <div
          onWheel={(e) => {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 2 : -2;
            onSetBpm(Math.max(MIN_BPM, Math.min(MAX_BPM, bpm + delta)));
          }}
          className="flex items-center h-8 rounded-md bg-white/[0.04] border border-white/10 px-1 shrink-0"
        >
          <button
            type="button"
            aria-label="Decrease tempo"
            onClick={() => onSetBpm(Math.max(MIN_BPM, bpm - 2))}
            className="w-6 h-6 flex items-center justify-center rounded text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <Minus className="w-3 h-3" />
          </button>
          <span className="px-2 font-mono text-xs font-medium tabular-nums text-slate-100 select-none">
            {bpm} BPM
          </span>
          <button
            type="button"
            aria-label="Increase tempo"
            onClick={() => onSetBpm(Math.min(MAX_BPM, bpm + 2))}
            className="w-6 h-6 flex items-center justify-center rounded text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>

        {/* Harmonic Accompaniment Toggle */}
        <button
          type="button"
          aria-pressed={!hud.accompanimentMuted}
          onClick={onToggleAccompaniment}
          title="Toggle outer-ring Bass, Lead, and Pad harmonic accompaniment"
          className={`h-8 px-2.5 rounded-md border text-xs font-medium transition-colors cursor-pointer shrink-0 ${
            !hud.accompanimentMuted
              ? 'bg-white/10 border-white/20 text-white'
              : 'bg-transparent border-white/10 text-slate-400 hover:text-slate-200'
          }`}
        >
          Backing {!hud.accompanimentMuted ? 'On' : 'Off'}
        </button>

        {/* Compact Studio Utilities */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            aria-label="Clear drums"
            title="Clear all drum steps"
            onClick={onClearDrums}
            className="w-8 h-8 flex items-center justify-center rounded-md border border-white/10 text-slate-300 hover:text-white hover:bg-white/8 cursor-pointer"
          >
            <Eraser className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Export MIDI"
            title="Export MIDI file"
            onClick={() => onExportMidi()}
            className="w-8 h-8 flex items-center justify-center rounded-md border border-white/10 text-slate-300 hover:text-white hover:bg-white/8 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Copy share link"
            title="Copy shareable beat URL"
            onClick={() => void handleCopyShare()}
            className="w-8 h-8 flex items-center justify-center rounded-md border border-white/10 text-slate-300 hover:text-white hover:bg-white/8 cursor-pointer"
          >
            {copiedShare ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Link2 className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            aria-label={isAudioMuted ? 'Unmute audio' : 'Mute audio'}
            title={isAudioMuted ? 'Unmute audio' : 'Mute audio'}
            onClick={() => void handleToggleMasterAudio()}
            className={`w-8 h-8 flex items-center justify-center rounded-md border cursor-pointer ${
              isAudioMuted
                ? 'border-rose-400/40 bg-rose-500/15 text-rose-300'
                : 'border-white/10 text-slate-300 hover:text-white hover:bg-white/8'
            }`}
          >
            {isAudioMuted ? (
              <VolumeX className="w-3.5 h-3.5" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            aria-label="Hide drum sequencer"
            title="Collapse sequencer"
            onClick={() => setCollapsed(true)}
            className="w-8 h-8 flex items-center justify-center rounded-md border border-white/10 text-slate-400 hover:text-white hover:bg-white/8 cursor-pointer"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Conditional Google Search Grounding Strip */}
      {showGrooveStrip && (
        <div className="flex items-start justify-between gap-3 px-3 py-2 border-b border-white/8 bg-white/[0.02] text-xs">
          {hud.grooveSearch.isSearching ? (
            <div className="flex items-center gap-2 text-slate-300">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-400 shrink-0" />
              <span>Searching Google for rhythm transcription and tempo...</span>
            </div>
          ) : hud.grooveSearch.error ? (
            <p className="text-rose-300 leading-snug">{hud.grooveSearch.error}</p>
          ) : (
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 leading-snug text-slate-300">
              <span className="font-semibold text-white">{hud.beatTitle}</span>
              <span className="text-slate-500">·</span>
              <span>{hud.grooveSearch.summary}</span>
              {hud.grooveSearch.sources.length > 0 && (
                <span className="inline-flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-400">
                  <span className="text-slate-500">Sources:</span>
                  {hud.grooveSearch.sources.map((src, idx) => (
                    <React.Fragment key={src.uri}>
                      {idx > 0 && <span className="text-slate-600">·</span>}
                      <a
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={src.title}
                        className="inline-flex items-center gap-0.5 text-orange-300 hover:text-orange-200 underline underline-offset-2"
                      >
                        <span>{src.domain}</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    </React.Fragment>
                  ))}
                </span>
              )}
            </div>
          )}
          {!hud.grooveSearch.isSearching && (
            <button
              type="button"
              aria-label="Dismiss groove notice"
              onClick={onDismissGrooveNotice}
              className="p-0.5 text-slate-400 hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* All-in-One 4-Lane 16-Step Drum Grid */}
      <div className="px-3 py-2.5 space-y-1.5">
        {/* Beat Ruler Header */}
        <div className="flex items-center gap-2 text-[11px] text-slate-400 select-none">
          <div className="w-[164px] sm:w-[180px] shrink-0 flex items-center justify-between pr-1">
            <span className="font-medium text-slate-300 truncate" title={hud.beatTitle}>
              {hud.beatTitle}
            </span>
            <span className="hidden sm:inline text-[10px] text-slate-500">Shift: ghost</span>
          </div>
          <div className="flex-1 grid grid-cols-4 gap-1.5">
            {BEAT_GROUPS.map((beatIdx) => (
              <div key={beatIdx} className="grid grid-cols-4 gap-1">
                {SUB_STEPS.map((subIdx) => {
                  const stepIdx = beatIdx * 4 + subIdx;
                  const isPlayhead = currentStep === stepIdx;
                  const isDownbeat = subIdx === 0;
                  return (
                    <div
                      key={stepIdx}
                      className={`text-center font-mono text-[10px] leading-none ${
                        isPlayhead
                          ? 'text-orange-300 font-bold'
                          : isDownbeat
                            ? 'text-slate-300 font-semibold'
                            : 'text-slate-600'
                      }`}
                    >
                      {isDownbeat ? beatIdx + 1 : '·'}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        {/* 4 Canonical Drum Lanes */}
        {drumLanes.map((lane) => {
          const accent = LANE_ACCENTS[lane.role];
          const isStaged = hud.stagedId === lane.id;
          const variantLabel = getVariantLabel(lane.role, lane.variant);

          return (
            <div key={lane.role} className="flex items-center gap-2">
              {/* Lane Controls: Mute + Drummer Focus + Voice Cycle */}
              <div className="w-[164px] sm:w-[180px] shrink-0 flex items-center gap-1">
                <button
                  type="button"
                  aria-label={lane.muted ? `Unmute ${lane.label}` : `Mute ${lane.label}`}
                  onClick={() => onUpdateMarcherInstrument(lane.id, { muted: !lane.muted })}
                  title={lane.muted ? `Unmute ${lane.label}` : `Mute ${lane.label}`}
                  className="w-6 h-7 flex items-center justify-center rounded hover:bg-white/8 cursor-pointer shrink-0"
                >
                  <span
                    className={`w-2.5 h-2.5 rounded-[2px] transition-opacity ${
                      lane.muted ? 'bg-slate-600 opacity-40' : accent.led
                    }`}
                  />
                </button>

                <button
                  type="button"
                  aria-label={
                    isStaged ? `Return ${lane.label} to ring` : `Inspect ${lane.label} cube head`
                  }
                  onClick={() => onStageMarcher(isStaged ? null : lane.id)}
                  title="Click to bring drummer to Center Stage"
                  className={`flex-1 h-7 px-1.5 rounded text-left text-xs font-semibold truncate transition-colors cursor-pointer ${
                    isStaged
                      ? 'bg-white/14 text-white ring-1 ring-white/30'
                      : lane.muted
                        ? 'text-slate-500 hover:text-slate-300 hover:bg-white/6'
                        : 'text-slate-200 hover:text-white hover:bg-white/6'
                  }`}
                >
                  {lane.label}
                </button>

                <button
                  type="button"
                  aria-label={`${lane.label} drum voice: ${variantLabel}`}
                  onClick={() => handleCycleVariant(lane)}
                  title="Cycle drum synthesis voice"
                  className="w-[66px] sm:w-[70px] h-7 px-1.5 rounded bg-white/[0.04] hover:bg-white/[0.09] border border-white/8 text-[11px] font-mono text-slate-300 hover:text-white cursor-pointer shrink-0 text-center"
                >
                  {variantLabel}
                </button>
              </div>

              {/* 16 Step Pads (4x4 Beat Groups) */}
              <div className="flex-1 grid grid-cols-4 gap-1.5">
                {BEAT_GROUPS.map((beatIdx) => (
                  <div key={beatIdx} className="grid grid-cols-4 gap-1">
                    {SUB_STEPS.map((subIdx) => {
                      const stepIdx = beatIdx * 4 + subIdx;
                      const vel = lane.steps[stepIdx] ?? 0;
                      const isOn = vel > 0.05;
                      const isGhost = isOn && vel < 0.55;
                      const isPlayhead = currentStep === stepIdx;

                      return (
                        <button
                          key={stepIdx}
                          type="button"
                          aria-label={`${lane.label} step ${stepIdx + 1}${
                            isGhost ? ' (ghost)' : isOn ? ' (on)' : ''
                          }`}
                          aria-pressed={isOn}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            onSetDrumStep(lane.id, stepIdx, undefined, true);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onSetDrumStep(lane.id, stepIdx, undefined, e.shiftKey);
                            }
                          }}
                          onPointerDown={(e) => {
                            if (e.button === 2) return;
                            e.preventDefault();
                            if (e.shiftKey) {
                              onSetDrumStep(lane.id, stepIdx, undefined, true);
                              return;
                            }
                            const nextVel = isOn ? 0 : stepIdx % 4 === 0 ? 0.96 : 0.8;
                            paintRef.current = { active: true, velocity: nextVel };
                            onSetDrumStep(lane.id, stepIdx, nextVel, false);
                          }}
                          onPointerEnter={() => {
                            if (!paintRef.current.active) return;
                            onSetDrumStep(lane.id, stepIdx, paintRef.current.velocity, false);
                          }}
                          className={`relative h-7 rounded-[4px] border transition-transform cursor-pointer select-none ${
                            isOn && !isGhost
                              ? accent.fullCell
                              : isGhost
                                ? 'bg-white/[0.06] border-white/25'
                                : subIdx === 0
                                  ? 'bg-white/[0.055] border-white/10 hover:bg-white/[0.11]'
                                  : 'bg-white/[0.025] border-white/6 hover:bg-white/[0.09]'
                          } ${
                            isPlayhead ? 'ring-1 ring-white/85 scale-[1.03] z-10' : ''
                          } ${lane.muted ? 'opacity-45' : ''}`}
                        >
                          {isGhost && (
                            <span
                              className={`block mx-auto w-2/3 h-1.5 rounded-[2px] ${accent.ghostBar}`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Contextual Staged Clear Cube Brain Bar (Visible only when a 3D character is staged) */}
      {hud.stagedId && hud.stagedCharacter && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-t border-white/8 bg-white/[0.025] text-xs">
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="font-semibold text-white">
              {hud.stagedCharacter.label.toLowerCase() ===
              INSTRUMENT_ROLE_LABELS[hud.stagedCharacter.role].toLowerCase()
                ? `${INSTRUMENT_ROLE_LABELS[hud.stagedCharacter.role]} Cube`
                : `${hud.stagedCharacter.label} · ${INSTRUMENT_ROLE_LABELS[hud.stagedCharacter.role]}`}
            </span>
          </div>

          <form onSubmit={handleSeedSubmit} className="flex-1 min-w-[180px] flex items-center gap-1.5">
            <input
              type="text"
              value={seedInput}
              onChange={(e) => setSeedInput(e.target.value)}
              aria-label="Kolmogorov cube seed"
              placeholder="amber.tetra-cobalt.torus-quartz.octa"
              className="flex-1 h-7 rounded bg-white/[0.05] border border-white/10 px-2 font-mono text-[11px] text-slate-100 focus:outline-none focus:border-orange-400/70"
            />
            <button
              type="submit"
              className="h-7 px-2.5 rounded bg-white/10 hover:bg-white/16 text-xs font-medium text-white cursor-pointer shrink-0"
            >
              Apply
            </button>
            <button
              type="button"
              aria-label="Randomize cube brain"
              title="Randomize 3-shape Kolmogorov cube brain"
              onClick={handleRandomBrain}
              className="w-7 h-7 flex items-center justify-center rounded bg-white/8 hover:bg-white/15 text-slate-200 cursor-pointer shrink-0"
            >
              <Shuffle className="w-3.5 h-3.5" />
            </button>
          </form>

          <button
            type="button"
            onClick={() => onStageMarcher(null)}
            className="h-7 px-2.5 rounded border border-white/14 hover:bg-white/10 text-xs text-slate-200 hover:text-white cursor-pointer shrink-0"
          >
            Back to Ring
          </button>
        </div>
      )}
    </section>
  );
};
