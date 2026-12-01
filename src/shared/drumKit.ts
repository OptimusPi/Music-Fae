import {
  BeatDocument,
  BeatMarcherSpec,
  DEFAULT_BPM,
  DRUM_ROLES,
  DrumRole,
  INSTRUMENT_ROLE_LABELS,
  MAX_BPM,
  MIN_BPM,
  MusicalScaleId,
  SCALE_INTERVALS,
  SINGER_ROLES,
  getDefaultSeedForRole,
  getDefaultStepsForRole,
  getDefaultVariantForRole,
  isDrumRole,
  isSingerRole,
  isValidVariantForRole,
  normalizeSteps16,
} from './beatSchema';

export interface GroundingSourceLink {
  title: string;
  uri: string;
  domain: string;
}

export interface GroundedGrooveResult {
  beat: BeatDocument;
  summary: string;
  sources: GroundingSourceLink[];
}

export interface DrumLaneView {
  id: string;
  role: DrumRole;
  label: string;
  variant: string;
  muted: boolean;
  gain: number;
  steps: number[];
}

/**
 * Ensures any marcher list exposes an ordered, non-duplicated 4-lane drum kit
 * (`kick`, `snare`, `hat`, `perc`) for the all-in-one drum sequencer.
 */
export function selectCanonicalDrumLanes<
  T extends {
    id: string;
    role: string;
    label: string;
    variant: string;
    muted: boolean;
    gain: number;
    steps: number[];
  },
>(marchers: readonly T[]): DrumLaneView[] {
  return DRUM_ROLES.map((role) => {
    const found = marchers.find((m) => m.role === role);
    if (found) {
      return {
        id: found.id,
        role,
        label: INSTRUMENT_ROLE_LABELS[role],
        variant: isValidVariantForRole(role, found.variant)
          ? found.variant
          : getDefaultVariantForRole(role),
        muted: Boolean(found.muted),
        gain: found.gain,
        steps: normalizeSteps16(found.steps, getDefaultStepsForRole(role)),
      };
    }
    return {
      id: `marcher-${role}`,
      role,
      label: INSTRUMENT_ROLE_LABELS[role],
      variant: getDefaultVariantForRole(role),
      muted: false,
      gain: 0.85,
      steps: getDefaultStepsForRole(role),
    };
  });
}

/**
 * Computes next step velocity for drum pad interactions:
 * - Standard click toggles Off (0) <-> Accent/Normal (0.95 on downbeats, 0.8 on offbeats).
 * - Accent/Ghost modifier (Shift or context-click) cycles Normal/Accent -> Ghost (0.36) -> Accent (0.98).
 */
export function nextDrumStepVelocity(
  currentVel: number,
  stepIdx: number,
  ghostModifier = false
): number {
  const isOn = currentVel > 0.05;
  if (ghostModifier) {
    if (!isOn) return 0.36;
    return currentVel < 0.55 ? 0.98 : 0.36;
  }
  if (isOn) return 0;
  return stepIdx % 4 === 0 ? 0.96 : 0.8;
}

/**
 * Generates complementary harmonic backing notes & rhythmic pocket from a drum groove
 * so the 3 outer-ring singers lock onto the kick/snare groove without requiring manual piano-roll editing.
 */
export function buildAccompanimentForDrumGroove(
  kickSteps: number[],
  hatSteps: number[],
  scale: MusicalScaleId,
  muted = false
): BeatMarcherSpec[] {
  const spec = SCALE_INTERVALS[scale] ?? SCALE_INTERVALS['D-lydian'];
  const deg = spec.intervals;

  const bassSteps = new Array<number>(16).fill(0);
  const bassNotes = new Array<number | null>(16).fill(null);
  const rootBass = spec.rootMidi - 12;

  for (let i = 0; i < 16; i++) {
    if ((kickSteps[i] ?? 0) > 0.45) {
      bassSteps[i] = Number(Math.min(0.95, kickSteps[i] * 0.92).toFixed(2));
      const chordTone = i < 8 ? 0 : i < 12 ? deg[Math.min(3, deg.length - 1)] : deg[Math.min(4, deg.length - 1)];
      bassNotes[i] = rootBass + chordTone;
    }
  }
  if (!bassSteps.some((v) => v > 0)) {
    bassSteps[0] = 0.9;
    bassNotes[0] = rootBass;
    bassSteps[8] = 0.85;
    bassNotes[8] = rootBass + deg[Math.min(4, deg.length - 1)];
  }

  const melodySteps = new Array<number>(16).fill(0);
  const melodyNotes = new Array<number | null>(16).fill(null);
  const rootLead = spec.rootMidi + 12;
  const motifIndices = [0, 3, 6, 8, 11, 14];
  motifIndices.forEach((stepIdx, k) => {
    const hatEnergy = hatSteps[stepIdx] ?? 0.6;
    if (hatEnergy > 0.1 || stepIdx % 4 === 0) {
      melodySteps[stepIdx] = stepIdx % 8 === 0 ? 0.82 : 0.68;
      melodyNotes[stepIdx] = rootLead + deg[(k * 2) % deg.length];
    }
  });

  const harmonySteps = [0.8, 0, 0, 0, 0, 0, 0, 0, 0.78, 0, 0, 0, 0, 0, 0.65, 0];
  const harmonyNotes: Array<number | null> = new Array<number | null>(16).fill(null);
  harmonyNotes[0] = spec.rootMidi + deg[Math.min(2, deg.length - 1)];
  harmonyNotes[8] = spec.rootMidi + deg[Math.min(4, deg.length - 1)];
  harmonyNotes[14] = spec.rootMidi + deg[Math.min(1, deg.length - 1)];

  return SINGER_ROLES.map((role) => {
    if (role === 'bass') {
      return {
        id: 'marcher-bass',
        label: INSTRUMENT_ROLE_LABELS.bass,
        role: 'bass',
        variant: getDefaultVariantForRole('bass'),
        muted,
        gain: 0.84,
        steps: bassSteps,
        notes: bassNotes,
        seed: getDefaultSeedForRole('bass'),
      };
    }
    if (role === 'melody') {
      return {
        id: 'marcher-melody',
        label: INSTRUMENT_ROLE_LABELS.melody,
        role: 'melody',
        variant: getDefaultVariantForRole('melody'),
        muted,
        gain: 0.74,
        steps: melodySteps,
        notes: melodyNotes,
        seed: getDefaultSeedForRole('melody'),
      };
    }
    return {
      id: 'marcher-harmony',
      label: INSTRUMENT_ROLE_LABELS.harmony,
      role: 'harmony',
      variant: getDefaultVariantForRole('harmony'),
      muted,
      gain: 0.7,
      steps: harmonySteps,
      notes: harmonyNotes,
      seed: getDefaultSeedForRole('harmony'),
    };
  });
}

export function extractDomainLabel(uri: string, fallbackTitle?: string): string {
  try {
    const host = new URL(uri).hostname.replace(/^www\./, '');
    if (host && host !== 'vertexaisearch.cloud.google.com') {
      return host;
    }
  } catch {
    // ignore malformed URL
  }
  if (fallbackTitle && fallbackTitle.trim()) {
    return fallbackTitle.trim().slice(0, 28);
  }
  return 'source';
}

export function extractGroundingSources(
  rawChunks: ReadonlyArray<{ web?: { uri?: string; title?: string } }> | undefined
): GroundingSourceLink[] {
  if (!Array.isArray(rawChunks)) return [];
  const seen = new Set<string>();
  const out: GroundingSourceLink[] = [];
  for (const ch of rawChunks) {
    const uri = ch?.web?.uri?.trim();
    if (!uri || !/^https?:\/\//i.test(uri) || seen.has(uri)) continue;
    seen.add(uri);
    const title = ch?.web?.title?.trim() || extractDomainLabel(uri);
    out.push({
      title: title.slice(0, 48),
      uri,
      domain: extractDomainLabel(uri, title),
    });
    if (out.length >= 4) break;
  }
  return out;
}

function extractFirstJsonObject(text: string): Record<string, unknown> | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text.trim();
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) return null;
  try {
    const parsed = JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Parses and validates the JSON payload emitted by Gemini with Google Search Grounding
 * into a deterministic 4-drum + 3-accompaniment BeatDocument.
 */
export function parseGroundedDrumResponse(
  rawText: string,
  rawChunks?: ReadonlyArray<{ web?: { uri?: string; title?: string } }>,
  accompanimentMuted = false
): GroundedGrooveResult {
  const obj = extractFirstJsonObject(rawText);
  if (!obj) {
    throw new Error('Grounded model response did not contain a valid rhythm pattern JSON object.');
  }

  const rawTitle = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim().slice(0, 36) : 'Grounded Groove';
  const rawBpm = Number(obj.bpm ?? DEFAULT_BPM);
  const bpm = Math.round(Math.max(MIN_BPM, Math.min(MAX_BPM, Number.isFinite(rawBpm) ? rawBpm : DEFAULT_BPM)));

  const validScales: MusicalScaleId[] = ['D-lydian', 'A-minor', 'F-major', 'E-dorian', 'C-pentatonic'];
  const scale: MusicalScaleId = validScales.includes(obj.scale as MusicalScaleId)
    ? (obj.scale as MusicalScaleId)
    : 'E-dorian';

  const summary =
    typeof obj.summary === 'string' && obj.summary.trim()
      ? obj.summary.trim().slice(0, 220)
      : `${rawTitle} at ${bpm} BPM.`;

  const drumsObj = (obj.drums && typeof obj.drums === 'object' ? obj.drums : {}) as Record<string, unknown>;

  const drumMarchers: BeatMarcherSpec[] = DRUM_ROLES.map((role) => {
    const laneRaw = drumsObj[role];
    let stepsRaw: unknown = laneRaw;
    let variantRaw = '';
    let seedRaw = '';

    if (laneRaw && typeof laneRaw === 'object' && !Array.isArray(laneRaw)) {
      const rec = laneRaw as Record<string, unknown>;
      stepsRaw = rec.steps;
      variantRaw = typeof rec.variant === 'string' ? rec.variant : '';
      seedRaw = typeof rec.seed === 'string' ? rec.seed : '';
    }

    const variant = isValidVariantForRole(role, variantRaw)
      ? variantRaw
      : getDefaultVariantForRole(role);
    const steps = normalizeSteps16(stepsRaw, getDefaultStepsForRole(role));
    const seed = seedRaw.trim() ? seedRaw.trim().toLowerCase().slice(0, 48) : getDefaultSeedForRole(role);

    return {
      id: `marcher-${role}`,
      label: INSTRUMENT_ROLE_LABELS[role],
      role,
      variant,
      muted: false,
      gain: role === 'kick' ? 0.94 : role === 'hat' ? 0.68 : 0.82,
      steps,
      seed,
    };
  });

  // Ensure at least one drum step is active so a malformed all-zero array never produces silence
  const totalActive = drumMarchers.reduce(
    (acc, m) => acc + m.steps.filter((s) => s > 0.05).length,
    0
  );
  if (totalActive === 0) {
    throw new Error('Grounded drum transcription contained zero active hits.');
  }

  const kickSteps = drumMarchers.find((m) => m.role === 'kick')!.steps;
  const hatSteps = drumMarchers.find((m) => m.role === 'hat')!.steps;
  const singers = buildAccompanimentForDrumGroove(kickSteps, hatSteps, scale, accompanimentMuted);

  return {
    beat: {
      version: '1.0',
      title: rawTitle,
      bpm,
      scale,
      marchers: [...drumMarchers, ...singers],
    },
    summary,
    sources: extractGroundingSources(rawChunks),
  };
}

/**
 * Pure polar-coordinate ring movement step so characters orbit smoothly
 * without cutting across the central campfire or sliding sideways.
 */
export interface PolarStepInput {
  x: number;
  z: number;
  yaw: number;
  orbitAngle: number;
  orbitRadius: number;
  orbitSpeed: number;
  orbitDir: 1 | -1;
  bpm: number;
  beatPulse: number;
  dt: number;
}

export interface PolarStepOutput {
  x: number;
  z: number;
  yaw: number;
  orbitAngle: number;
}

export function stepPolarRingKinematics(input: PolarStepInput): PolarStepOutput {
  const {
    x,
    z,
    yaw,
    orbitRadius,
    orbitSpeed,
    orbitDir,
    bpm,
    beatPulse,
    dt,
  } = input;

  // Measure actual polar azimuth & radius so rejoining from Center Stage never cuts across (0,0)
  const currentRadius = Math.max(2.15, Math.hypot(x, z));
  const currentAzimuth = Math.hypot(x, z) > 0.05 ? Math.atan2(z, x) : input.orbitAngle;

  // Keep orbitAngle coherent with actual position if character was displaced (e.g. returning from stage)
  let angleDiff = input.orbitAngle - currentAzimuth;
  while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
  while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

  const baseAngle = Math.abs(angleDiff) > 0.45 ? currentAzimuth : input.orbitAngle;
  const bpmScale = bpm / 102;
  const dAngle = orbitSpeed * orbitDir * bpmScale * (1 + beatPulse * 0.14) * dt;
  const nextOrbitAngle = baseAngle + dAngle;

  const radiusBlend = 1 - Math.exp(-4.5 * dt);
  const nextRadius = currentRadius + (orbitRadius - currentRadius) * radiusBlend;

  const nextX = Math.cos(nextOrbitAngle) * nextRadius;
  const nextZ = Math.sin(nextOrbitAngle) * nextRadius;

  const dx = nextX - x;
  const dz = nextZ - z;
  const moveDist = Math.hypot(dx, dz);
  const desiredYaw =
    moveDist > 0.0005
      ? Math.atan2(dx, dz)
      : Math.atan2(-Math.sin(nextOrbitAngle) * orbitDir, Math.cos(nextOrbitAngle) * orbitDir);

  let yawDiff = desiredYaw - yaw;
  while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
  while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
  const nextYaw = yaw + yawDiff * (1 - Math.exp(-10 * dt));

  return {
    x: nextX,
    z: nextZ,
    yaw: nextYaw,
    orbitAngle: nextOrbitAngle,
  };
}

export interface WalkGaitPose {
  bodyLiftY: number;
  bodyPitch: number;
  bodyYaw: number;
  bodyRoll: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  leftLegX: number;
  rightLegX: number;
  leftArmX: number;
  rightArmX: number;
  armOutwardZ: number;
  wingFlapY: number;
}

/**
 * Grounded, non-clipping walk/fly gait evaluator:
 * - Boots never dip below y = 0 (`bodyLiftY >= 0`).
 * - Arm swing is bounded (`<= 0.82 rad`) so hands/arms never clip into the larger Clear Cube head.
 * - Singers gently hover-glide on crystal wings while drummers march with crisp ground contact.
 */
export function computeCharacterGaitPose(params: {
  qBeats: number;
  phaseOffset: number;
  jankLevel: number;
  role: string;
  muted: boolean;
  beatPulse: number;
  strikeImpulse: number;
}): WalkGaitPose {
  const { qBeats, phaseOffset, jankLevel, role, muted, beatPulse, strikeImpulse } = params;
  const halfPhase = qBeats * 2 + phaseOffset;
  const stepIndex = Math.floor(halfPhase);
  const isDownBeatStep = stepIndex % 2 === 0;
  const accent = (isDownBeatStep ? 1.0 : 0.72) * (muted ? 0.45 : 1.0);
  const jank = 0.78 + jankLevel * 0.34;

  const angle = halfPhase * Math.PI;
  const stride = Math.sin(angle);
  const arc = Math.abs(stride);
  const singer = isSingerRole(role as DrumRole);

  if (singer) {
    // Singers glide in a buoyant low-altitude crystal-wing flight above the outer ring
    const hoverBase = muted ? 0.06 : 0.28 + Math.sin(qBeats * Math.PI + phaseOffset) * 0.1;
    const bodyLiftY = Math.max(0, hoverBase + beatPulse * 0.06 + strikeImpulse * 0.16);
    const legTrail = 0.24 + Math.sin(angle * 0.5) * 0.16;
    return {
      bodyLiftY,
      bodyPitch: 0.12 + strikeImpulse * 0.08,
      bodyYaw: Math.sin(angle * 0.5) * 0.12,
      bodyRoll: Math.cos(angle * 0.5) * 0.08,
      headPitch: -0.06 - strikeImpulse * 0.1,
      headYaw: Math.cos(angle * 0.5) * 0.16,
      headRoll: Math.sin(angle * 0.5) * 0.08,
      leftLegX: legTrail,
      rightLegX: legTrail * 0.75,
      leftArmX: -0.18 - strikeImpulse * 0.35 + Math.sin(angle * 0.5) * 0.22,
      rightArmX: -0.18 - strikeImpulse * 0.35 - Math.sin(angle * 0.5) * 0.22,
      armOutwardZ: 0.36 + strikeImpulse * 0.28,
      wingFlapY: 0.34 + Math.sin(qBeats * Math.PI * 4 + phaseOffset) * 0.38 + strikeImpulse * 0.25,
    };
  }

  // Drummers march with grounded heel-to-toe clearance and crisp instrument-hit recoil
  const maxLegSwing = Math.min(0.72, 0.58 * accent * jank);
  const maxArmSwing = Math.min(0.78, 0.64 * accent * jank);
  // Geometric hip compensation ensures angled stance leg never pushes wedge boot below y = 0
  const geometricLift = (1 - Math.cos(Math.abs(stride) * maxLegSwing)) * 0.68;
  const hopLift = arc * (0.11 * accent + beatPulse * 0.05) + strikeImpulse * 0.14;

  return {
    bodyLiftY: Math.max(0, geometricLift + hopLift),
    bodyPitch: 0.06 + arc * 0.05 * accent + (role === 'kick' ? strikeImpulse * 0.14 : 0),
    bodyYaw: stride * 0.14 * accent,
    bodyRoll: Math.cos(angle) * 0.08 * accent,
    headPitch: (isDownBeatStep ? 0.08 : -0.03) * arc + strikeImpulse * 0.16,
    headYaw: -stride * 0.12 * accent,
    headRoll: stride * 0.07 * accent,
    leftLegX: -stride * maxLegSwing,
    rightLegX: stride * maxLegSwing,
    leftArmX: stride * maxArmSwing - (role === 'snare' || role === 'perc' ? strikeImpulse * 0.55 : 0),
    rightArmX: -stride * maxArmSwing - (role === 'snare' || role === 'perc' ? strikeImpulse * 0.55 : 0),
    armOutwardZ: 0.32 + strikeImpulse * 0.22,
    wingFlapY: 0.22 + arc * 0.24 * accent + strikeImpulse * 0.28,
  };
}

export function isAllSingersMuted(marchers: ReadonlyArray<{ role: string; muted: boolean }>): boolean {
  const singers = marchers.filter((m) => !isDrumRole(m.role as DrumRole));
  return singers.length > 0 && singers.every((s) => s.muted);
}
