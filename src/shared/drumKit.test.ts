import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_BEAT_DOCUMENT } from './beatSchema';
import {
  computeCharacterGaitPose,
  extractGroundingSources,
  nextDrumStepVelocity,
  parseGroundedDrumResponse,
  selectCanonicalDrumLanes,
  stepPolarRingKinematics,
} from './drumKit';

test('selectCanonicalDrumLanes always returns the 4 ordered drum lanes without melodic singers', () => {
  const lanes = selectCanonicalDrumLanes(DEFAULT_BEAT_DOCUMENT.marchers);
  assert.equal(lanes.length, 4);
  assert.deepEqual(
    lanes.map((l) => l.role),
    ['kick', 'snare', 'hat', 'perc']
  );
  for (const lane of lanes) {
    assert.equal(lane.steps.length, 16);
  }
});

test('nextDrumStepVelocity toggles steps and cycles ghost/accent velocities cleanly', () => {
  assert.equal(nextDrumStepVelocity(0, 0, false), 0.96);
  assert.equal(nextDrumStepVelocity(0, 2, false), 0.8);
  assert.equal(nextDrumStepVelocity(0.8, 2, false), 0);
  // Ghost modifier cycles off -> ghost -> accent -> ghost
  assert.equal(nextDrumStepVelocity(0, 1, true), 0.36);
  assert.equal(nextDrumStepVelocity(0.36, 1, true), 0.98);
  assert.equal(nextDrumStepVelocity(0.98, 1, true), 0.36);
});

test('parseGroundedDrumResponse parses grounded JSON + extracts deduplicated web citations', () => {
  const rawResponse = `\`\`\`json
  {
    "title": "Amen Break",
    "bpm": 136,
    "scale": "E-dorian",
    "summary": "Classic 1969 syncopated 16th-note breakbeat from The Winstons with displaced snare hits.",
    "drums": {
      "kick": { "variant": "hearth-thump", "steps": [1,0,0.85,0, 0,0,0,0, 0,0,0.9,0.8, 0,0,0,0] },
      "snare": { "variant": "tape-crack", "steps": [0,0,0,0, 1,0,0,0.38, 0,0.38,0,0, 0,0,1,0] },
      "hat": { "variant": "open-shimmer", "steps": [0.8,0,0.8,0, 0.8,0,0.8,0, 0.8,0,0.8,0, 0.8,0,0.95,0] },
      "perc": { "variant": "chime-conga", "steps": [0,0,0,0, 0,0,0,0.4, 0,0,0,0, 0,0.45,0,0] }
    }
  }
  \`\`\``;

  const chunks = [
    { web: { uri: 'https://en.wikipedia.org/wiki/Amen_break', title: 'Amen break - Wikipedia' } },
    { web: { uri: 'https://en.wikipedia.org/wiki/Amen_break', title: 'Duplicate' } },
    { web: { uri: 'https://www.musicradar.com/tuition/drums/amen-break', title: 'MusicRadar' } },
  ];

  const parsed = parseGroundedDrumResponse(rawResponse, chunks, false);
  assert.equal(parsed.beat.title, 'Amen Break');
  assert.equal(parsed.beat.bpm, 136);
  assert.equal(parsed.beat.marchers.length, 7);
  assert.equal(parsed.sources.length, 2);
  assert.equal(parsed.sources[0].domain, 'en.wikipedia.org');
  assert.equal(parsed.sources[1].domain, 'musicradar.com');
});

test('extractGroundingSources filters invalid URLs and caps at 4 unique links', () => {
  const sources = extractGroundingSources([
    { web: { uri: 'javascript:alert(1)', title: 'Bad' } },
    { web: { uri: 'https://a.example.com/1', title: 'One' } },
    { web: { uri: 'https://b.example.com/2', title: 'Two' } },
    { web: { uri: 'https://c.example.com/3', title: 'Three' } },
    { web: { uri: 'https://d.example.com/4', title: 'Four' } },
    { web: { uri: 'https://e.example.com/5', title: 'Five' } },
  ]);
  assert.equal(sources.length, 4);
  assert.equal(sources[0].uri, 'https://a.example.com/1');
});

test('stepPolarRingKinematics keeps unstaged character outside campfire and aligned with motion', () => {
  // Character starts near hearthside spot (0, 2.45) while old orbitAngle was on opposite side (-Math.PI/2)
  let state = {
    x: 0,
    z: 2.45,
    yaw: 0,
    orbitAngle: -Math.PI / 2,
    orbitRadius: 7.5,
    orbitSpeed: 0.46,
    orbitDir: 1 as const,
  };

  for (let i = 0; i < 60; i++) {
    const next = stepPolarRingKinematics({
      ...state,
      bpm: 120,
      beatPulse: 0.2,
      dt: 1 / 60,
    });
    const distFromFire = Math.hypot(next.x, next.z);
    assert.ok(distFromFire >= 2.45, `Expected character to stay outside fire, got r=${distFromFire}`);
    state = { ...state, ...next };
  }
  assert.ok(Math.hypot(state.x, state.z) > 6.5);
});

test('computeCharacterGaitPose never sinks below ground and bounds arm swing safely', () => {
  for (const role of ['kick', 'snare', 'hat', 'perc', 'bass', 'melody', 'harmony']) {
    for (let step = 0; step < 32; step++) {
      const pose = computeCharacterGaitPose({
        qBeats: step * 0.125,
        phaseOffset: 0.37,
        jankLevel: 0.95,
        role,
        muted: false,
        beatPulse: 0.8,
        strikeImpulse: 1.0,
      });
      assert.ok(pose.bodyLiftY >= 0, `bodyLiftY was negative (${pose.bodyLiftY}) for ${role}`);
      assert.ok(Math.abs(pose.leftArmX) <= 1.4, `leftArmX exceeded safe bound for ${role}`);
      assert.ok(Math.abs(pose.rightArmX) <= 1.4, `rightArmX exceeded safe bound for ${role}`);
    }
  }
});
