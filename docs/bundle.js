// src/hash/seed.ts
var FNV_OFFSET_BASIS = 2166136261;
var FNV_PRIME = 16777619;
var UINT32_RANGE = 4294967296;
var HASH_PART_SEPARATOR = 58;
var HASH_LABEL_CACHE_LIMIT = 4096;
function mixHashCharacter(hash, charCode) {
  hash ^= charCode;
  return Math.imul(hash, FNV_PRIME);
}
function mixHashNumber(hash, value) {
  let normalized = Number.isFinite(value) ? Math.trunc(value) : 0;
  hash = mixHashCharacter(hash, normalized & 255);
  normalized >>= 8;
  hash = mixHashCharacter(hash, normalized & 255);
  normalized >>= 8;
  hash = mixHashCharacter(hash, normalized & 255);
  normalized >>= 8;
  return mixHashCharacter(hash, normalized & 255);
}
function normalizeHash(hash) {
  return (hash >>> 0) / UINT32_RANGE;
}
var registeredHashLabels = /* @__PURE__ */ new Map();
function registerHashLabel(label) {
  const cached = registeredHashLabels.get(label);
  if (cached !== void 0) {
    return cached;
  }
  let hash = FNV_OFFSET_BASIS;
  for (let index = 0; index < label.length; index += 1) {
    hash = mixHashCharacter(hash, label.charCodeAt(index));
  }
  const normalizedHash = hash >>> 0;
  registeredHashLabels.set(label, normalizedHash);
  if (registeredHashLabels.size > HASH_LABEL_CACHE_LIMIT) {
    const oldest = registeredHashLabels.keys().next().value;
    if (oldest !== void 0) {
      registeredHashLabels.delete(oldest);
    }
  }
  return normalizedHash;
}
function appendHashSeedPart(seedHash, value) {
  return appendHashSeedNumber(seedHash, value);
}
function appendHashSeedNumber(seedHash, value) {
  return mixHashNumber(mixHashCharacter(seedHash >>> 0, HASH_PART_SEPARATOR), value);
}
function hash2DWithSeed(seedHash, x, y) {
  let hash = appendHashSeedNumber(seedHash, x);
  hash = appendHashSeedNumber(hash, y);
  return normalizeHash(hash);
}
var SEED_SPLIT_LABEL = registerHashLabel("midi-forge-seed-split");
function deriveSeed(seed) {
  if (typeof seed === "string") {
    const label = registerHashLabel(seed);
    return {
      a: label | 0,
      b: appendHashSeedPart(SEED_SPLIT_LABEL, label) | 0
    };
  }
  const intSeed = Math.trunc(seed) | 0;
  return {
    a: intSeed,
    b: appendHashSeedPart(SEED_SPLIT_LABEL, intSeed) | 0
  };
}

// src/music/scale.ts
function resolveRootMidiNote(rootHz) {
  return Math.round(69 + 12 * Math.log2(Math.max(rootHz, 1) / 440));
}
function createScaleMap(options) {
  const rootMidiNote = options.rootMidiNote ?? resolveRootMidiNote(options.rootHz ?? 0);
  return {
    rootMidiNote,
    modePitchOffsets: validateModePitchOffsets(options.scale)
  };
}
function validateModePitchOffsets(scale) {
  const normalized = scale.map(
    (scaleSemitone) => normalizePitchClass(scaleSemitone)
  );
  const unique = new Set(normalized);
  if (normalized.length === 7 && unique.size < 7) {
    throw new Error(
      `Seven-note modes must provide seven unique offsets: ${normalized.join(", ")}`
    );
  }
  if (unique.size !== normalized.length) {
    throw new Error(
      `Duplicate scale degrees are not allowed: ${normalized.join(", ")}`
    );
  }
  return normalized;
}
function getScaleDegreeSemitones(scale, degreeIndex) {
  if (scale.length === 0) {
    return 0;
  }
  const octave = Math.floor(degreeIndex / scale.length);
  const normalizedDegreeIndex = (degreeIndex % scale.length + scale.length) % scale.length;
  return (scale[normalizedDegreeIndex] ?? 0) + octave * 12;
}
function resolveScaleDegreeMidiNote(options) {
  return options.scaleMap.rootMidiNote + getScaleDegreeSemitones(options.scaleMap.modePitchOffsets, options.degreeIndex);
}
function normalizePitchClass(semitone) {
  return (Math.round(semitone) % 12 + 12) % 12;
}

// src/music/phrase-structure.ts
var PHRASE_MEASURE_COUNT = 8;
var CADENCE_WINDOW_STEPS = 4;
function resolvePhraseCadence(options) {
  const phraseStepCount = resolvePhraseStepCount(options.themeStepCount);
  const phraseStep = resolvePhraseStep(options);
  const questionEndStep = Math.max(0, Math.floor(phraseStepCount / 2) - 1);
  const questionStartStep = Math.max(
    0,
    questionEndStep - (CADENCE_WINDOW_STEPS - 1)
  );
  const answerEndStep = phraseStepCount - 1;
  const answerStartStep = Math.max(
    questionEndStep + 1,
    answerEndStep - (CADENCE_WINDOW_STEPS - 1)
  );
  if (phraseStep >= questionStartStep && phraseStep <= questionEndStep) {
    return "question";
  }
  if (phraseStep >= answerStartStep && phraseStep <= answerEndStep) {
    return "answer";
  }
  return "neutral";
}
function resolvePhraseStepCount(themeStepCount) {
  return Math.max(1, themeStepCount) * PHRASE_MEASURE_COUNT;
}
function resolvePhraseStep(options) {
  const phraseStepCount = resolvePhraseStepCount(options.themeStepCount);
  return (options.stepIndex % phraseStepCount + phraseStepCount) % phraseStepCount;
}

// src/music/chord-progression.ts
var PROGRESSION_SEED = registerHashLabel("midi-forge-progression");
var CHORD_PROGRESSION_PROFILES = [
  { id: "tonic-dominant-submediant-tonic", label: "1-5-6-1", degrees: [0, 4, 5, 0] },
  { id: "tonic-subdominant-dominant-tonic", label: "1-4-5-1", degrees: [0, 3, 4, 0] },
  { id: "tonic-submediant-dominant-tonic", label: "1-6-5-1", degrees: [0, 5, 4, 0] },
  { id: "tonic-dominant-subdominant-tonic", label: "1-5-4-1", degrees: [0, 4, 3, 0] }
];
function resolveChordProgressionProfile(options) {
  const profileIds = options.preferredProfileIds ?? CHORD_PROGRESSION_PROFILES.map((profile) => profile.id);
  const profileIndex = Math.floor(
    hash2DWithSeed(
      PROGRESSION_SEED,
      options.seed.a + options.genreId.length * 17,
      options.seed.b - options.genreId.length * 13
    ) * profileIds.length
  );
  const selectedProfileId = profileIds[profileIndex] ?? profileIds[0];
  return CHORD_PROGRESSION_PROFILES.find((profile) => profile.id === selectedProfileId) ?? CHORD_PROGRESSION_PROFILES[0];
}
function resolveChordProgression(options) {
  return resolveChordProgressionProfile(options).degrees;
}

// src/music/chord-timeline.ts
var CHORD_TIMELINE_SPAN_STEPS = 4;
var STEPS_PER_MEASURE = CHORD_TIMELINE_SPAN_STEPS;
var chordTimelineCache = /* @__PURE__ */ new Map();
function resolveChordTimeline(options) {
  const normalizedThemeStepCount = Math.max(1, options.themeStepCount);
  const phraseStepCount = normalizedThemeStepCount * PHRASE_MEASURE_COUNT;
  const cacheKey = [
    options.genreId,
    normalizedThemeStepCount,
    options.seed.a,
    options.seed.b,
    options.preferredProfileIds?.join(",") ?? "*"
  ].join(":");
  const cached = chordTimelineCache.get(cacheKey);
  if (cached) {
    return cached;
  }
  const progression = resolveChordProgression({
    genreId: options.genreId,
    seed: options.seed,
    preferredProfileIds: options.preferredProfileIds
  });
  const timeline = [];
  for (let startStepIndex = 0; startStepIndex < phraseStepCount; startStepIndex += CHORD_TIMELINE_SPAN_STEPS) {
    const progressionIndex = Math.floor(startStepIndex / CHORD_TIMELINE_SPAN_STEPS) % progression.length;
    const endStepIndex = Math.min(
      phraseStepCount,
      startStepIndex + CHORD_TIMELINE_SPAN_STEPS
    );
    const degreeIndex = progression[progressionIndex] ?? progression[0] ?? 0;
    timeline.push({
      progressionIndex,
      degreeIndex: isDominantLikeAnswerSetupEntry({
        themeStepCount: normalizedThemeStepCount,
        startStepIndex,
        endStepIndex
      }) ? 4 : degreeIndex,
      startStepIndex,
      endStepIndex,
      startMeasure: Math.floor(startStepIndex / STEPS_PER_MEASURE) + 1,
      endMeasure: Math.ceil(endStepIndex / STEPS_PER_MEASURE) || 1
    });
  }
  chordTimelineCache.set(cacheKey, timeline);
  return timeline;
}
function isDominantLikeAnswerSetupEntry(options) {
  return resolvePhraseCadence({
    themeStepCount: options.themeStepCount,
    stepIndex: options.endStepIndex
  }) === "answer" && resolvePhraseCadence({
    themeStepCount: options.themeStepCount,
    stepIndex: options.startStepIndex
  }) !== "answer";
}

// src/music/rhythm-grid.ts
function resolveRhythmicGridStep(options) {
  const stepDurationMultiplier = options.theme.rhythmPattern[options.stepIndex % options.theme.rhythmPattern.length] ?? 1;
  return {
    stepDurationMultiplier,
    stepDurationMs: options.theme.noteDurationMs * stepDurationMultiplier / Math.max(0.01, options.tempoMultiplier)
  };
}

// src/music/harmonic-plan.ts
var harmonicPlanCache = /* @__PURE__ */ new Map();
function resolveHarmonicPlan(theme, seed) {
  const cacheKey = [
    theme.id,
    theme.stepPattern.length,
    seed.a,
    seed.b,
    theme.scale.join(",")
  ].join(":");
  const cached = harmonicPlanCache.get(cacheKey);
  if (cached) {
    return cached;
  }
  const timeline = resolveChordTimeline({
    genreId: theme.id,
    themeStepCount: theme.stepPattern.length,
    seed
  });
  const plan = timeline.map((entry) => createHarmonicPlanEntry(theme, entry));
  harmonicPlanCache.set(cacheKey, plan);
  return plan;
}
function resolveHarmonicPlanEntryAtStep(theme, stepIndex, seed) {
  const plan = resolveHarmonicPlan(theme, seed);
  const phraseStepCount = Math.max(1, theme.stepPattern.length) * PHRASE_MEASURE_COUNT;
  const normalizedStepIndex = (stepIndex % phraseStepCount + phraseStepCount) % phraseStepCount;
  return plan.find(
    (entry) => normalizedStepIndex >= entry.startStepIndex && normalizedStepIndex < entry.endStepIndex
  ) ?? plan[0] ?? {
    progressionIndex: 0,
    degreeIndex: 0,
    startStepIndex: 0,
    endStepIndex: 4,
    startMeasure: 1,
    endMeasure: 1,
    rootSemitones: 0,
    thirdSemitones: 4,
    fifthSemitones: 7,
    passingSemitones: 2
  };
}
function createHarmonicPlanEntry(theme, timelineEntry) {
  const degreeIndex = timelineEntry.degreeIndex;
  return {
    ...timelineEntry,
    rootSemitones: getScaleDegreeSemitones(theme.scale, degreeIndex),
    thirdSemitones: getScaleDegreeSemitones(theme.scale, degreeIndex + 2),
    fifthSemitones: getScaleDegreeSemitones(theme.scale, degreeIndex + 4),
    passingSemitones: getScaleDegreeSemitones(theme.scale, degreeIndex + 1)
  };
}

// src/music/percussion-voices.ts
var PERCUSSION_VOICE_PATTERNS = {
  kick: ["kick-36", "kick-35", "kick-36", "kick-41"],
  snare: ["snare-38", "snare-37", "snare-40", "snare-39"],
  cymbals: ["cymbals-49", "cymbals-51", "cymbals-46", "cymbals-42"],
  shaker: ["shaker-69", "shaker-54", "shaker-42", "shaker-70"],
  "hand-percussion": ["hand-percussion-60", "hand-percussion-61", "hand-percussion-54", "hand-percussion-69"]
};
var PERCUSSION_VOICES = {
  "kick-36": { id: "kick-36", family: "kick", midiNote: 36, name: "kick-center", pitchSemitoneOffset: 0, velocityMultiplier: 0.96, durationMultiplier: 1.02 },
  "kick-35": { id: "kick-35", family: "kick", midiNote: 35, name: "kick-deep", pitchSemitoneOffset: -3, velocityMultiplier: 0.9, durationMultiplier: 1.16 },
  "kick-41": { id: "kick-41", family: "kick", midiNote: 41, name: "floor-tom", pitchSemitoneOffset: 4, velocityMultiplier: 1.04, durationMultiplier: 0.94 },
  "snare-38": { id: "snare-38", family: "snare", midiNote: 38, name: "snare-main", pitchSemitoneOffset: 0, velocityMultiplier: 1, durationMultiplier: 1 },
  "snare-37": { id: "snare-37", family: "snare", midiNote: 37, name: "snare-rim", pitchSemitoneOffset: 3, velocityMultiplier: 0.92, durationMultiplier: 0.76 },
  "snare-40": { id: "snare-40", family: "snare", midiNote: 40, name: "snare-electric", pitchSemitoneOffset: -2, velocityMultiplier: 1.06, durationMultiplier: 1.24 },
  "snare-39": { id: "snare-39", family: "snare", midiNote: 39, name: "snare-clap", pitchSemitoneOffset: 5, velocityMultiplier: 1.1, durationMultiplier: 0.82 },
  "cymbals-49": { id: "cymbals-49", family: "cymbals", midiNote: 49, name: "crash", pitchSemitoneOffset: 7, velocityMultiplier: 1.08, durationMultiplier: 1.28 },
  "cymbals-51": { id: "cymbals-51", family: "cymbals", midiNote: 51, name: "ride", pitchSemitoneOffset: 9, velocityMultiplier: 1, durationMultiplier: 1.42 },
  "cymbals-46": { id: "cymbals-46", family: "cymbals", midiNote: 46, name: "open-hat", pitchSemitoneOffset: 4, velocityMultiplier: 0.96, durationMultiplier: 0.9 },
  "cymbals-42": { id: "cymbals-42", family: "cymbals", midiNote: 42, name: "closed-hat", pitchSemitoneOffset: 2, velocityMultiplier: 0.88, durationMultiplier: 0.64 },
  "shaker-69": { id: "shaker-69", family: "shaker", midiNote: 69, name: "cabasa", pitchSemitoneOffset: 2, velocityMultiplier: 0.9, durationMultiplier: 0.78 },
  "shaker-54": { id: "shaker-54", family: "shaker", midiNote: 54, name: "tambourine-jingle", pitchSemitoneOffset: 1, velocityMultiplier: 0.94, durationMultiplier: 0.92 },
  "shaker-42": { id: "shaker-42", family: "shaker", midiNote: 42, name: "hat-shake", pitchSemitoneOffset: 0, velocityMultiplier: 0.86, durationMultiplier: 0.66 },
  "shaker-70": { id: "shaker-70", family: "shaker", midiNote: 70, name: "maraca", pitchSemitoneOffset: 3, velocityMultiplier: 0.98, durationMultiplier: 0.6 },
  "hand-percussion-60": { id: "hand-percussion-60", family: "hand-percussion", midiNote: 60, name: "high-bongo", pitchSemitoneOffset: 5, velocityMultiplier: 0.96, durationMultiplier: 0.72 },
  "hand-percussion-61": { id: "hand-percussion-61", family: "hand-percussion", midiNote: 61, name: "low-bongo", pitchSemitoneOffset: 1, velocityMultiplier: 1.02, durationMultiplier: 1.24 },
  "hand-percussion-54": { id: "hand-percussion-54", family: "hand-percussion", midiNote: 54, name: "tambourine-hit", pitchSemitoneOffset: 3, velocityMultiplier: 0.9, durationMultiplier: 1.18 },
  "hand-percussion-69": { id: "hand-percussion-69", family: "hand-percussion", midiNote: 69, name: "cabasa-tap", pitchSemitoneOffset: 2, velocityMultiplier: 1.06, durationMultiplier: 0.7 }
};
function resolvePercussionVoice(options) {
  const pattern = PERCUSSION_VOICE_PATTERNS[options.family];
  const patternIndex = (options.noteIndex % pattern.length + pattern.length) % pattern.length;
  const voiceId = pattern[patternIndex] ?? pattern[0] ?? "kick-36";
  return PERCUSSION_VOICES[voiceId];
}

// src/music/percussion.ts
var PATTERN_SEED = registerHashLabel("midi-forge-percussion-pattern");
var GHOST_NOTE_SEED = registerHashLabel("midi-forge-percussion-ghost");
var VELOCITY_SEED = registerHashLabel("midi-forge-percussion-velocity");
var VOICE_VARIATION_SEED = registerHashLabel("midi-forge-percussion-voice-variation");
var MEASURE_CYCLE_LENGTH = 2;
function hit(grooveRole, semitones, offsetRatio, durationRatio, volumeMultiplier, overrides = {}) {
  return {
    grooveRole,
    semitones,
    offsetRatio,
    durationRatio,
    volumeMultiplier,
    ghost: overrides.ghost ?? false,
    cymbalSwell: overrides.cymbalSwell ?? false
  };
}
var SPARSE_PULSE_PATTERNS = [
  [hit("kick", -12, 0, 0.18, 0.84), hit("pulse", 0, 0.5, 0.14, 1)],
  [hit("kick", -12, 0, 0.16, 0.82), hit("texture", -3, 0.74, 0.16, 0.9)]
];
var MEDIUM_PULSE_PATTERNS = [
  [hit("kick", -12, 0, 0.2, 0.86), hit("texture", -2, 0.34, 0.16, 1), hit("pulse", 0, 0.68, 0.12, 1.1)],
  [hit("texture", -3, 0.22, 0.18, 0.92), hit("pulse", 0, 0.3, 0.12, 1.1), hit("accent", -1, 0.62, 0.16, 1)]
];
var BUSY_PULSE_PATTERNS = [
  [hit("kick", -12, 0, 0.16, 0.84), hit("pulse", 0, 0.18, 0.12, 1.1), hit("texture", -3, 0.42, 0.16, 0.9), hit("pulse", 0, 0.7, 0.12, 1.14)],
  [hit("kick", -12, 0, 0.18, 0.84), hit("accent", -1, 0.26, 0.14, 1), hit("pulse", 0, 0.5, 0.12, 1.12), hit("texture", -3, 0.74, 0.14, 0.9)]
];
var PULSE_PATTERNS_BY_DENSITY = {
  sparse: SPARSE_PULSE_PATTERNS,
  medium: MEDIUM_PULSE_PATTERNS,
  busy: BUSY_PULSE_PATTERNS
};
function fillPatternFor(density) {
  switch (density) {
    case "sparse":
      return [
        hit("kick", -12, 0, 0.2, 0.86),
        hit("pulse", 0, 0.5, 0.14, 1),
        hit("accent", 7, 0.84, 0.18, 1.04, {})
      ];
    case "busy":
      return [
        hit("kick", -12, 0, 0.24, 0.9),
        hit("texture", -3, 0.3, 0.16, 1.02),
        hit("accent", -1, 0.56, 0.16, 1.06),
        hit("pulse", 0, 0.76, 0.12, 1.16),
        hit("accent", 7, 0.88, 0.14, 1.08, {})
      ];
    case "medium":
    default:
      return [
        hit("kick", -12, 0, 0.22, 0.88),
        hit("pulse", 0, 0.22, 0.12, 1.14),
        hit("accent", -1, 0.5, 0.18, 1.08),
        hit("texture", -3, 0.76, 0.14, 1.02)
      ];
  }
}
function createPercussionNotes(options) {
  const basePattern = resolvePercussionPattern(options);
  const withGhost = addGhostHit(basePattern, options);
  const withSwell = addCymbalSwell(withGhost, options);
  const pattern = alignToChordChange(withSwell, options.chordChange === true);
  const notes = [];
  for (let index = 0; index < pattern.length; index += 1) {
    const hitEntry = pattern[index];
    const family = familyForGrooveRole(hitEntry);
    const voiceCycleOffset = resolveVoiceCycleOffset({
      family,
      grooveRole: hitEntry.grooveRole,
      stepIndex: options.stepIndex,
      phraseStep: options.phraseStep,
      seed: options.seed
    });
    const voice = resolvePercussionVoice({ family, noteIndex: index + voiceCycleOffset });
    const velocitySignal = hash2DWithSeed(
      VELOCITY_SEED,
      options.seed.a + options.stepIndex * 17 + index * 31,
      options.seed.b + options.phraseStep * 23
    );
    const [velocityMin, velocityMax] = velocityRangeForRole(hitEntry.grooveRole);
    const velocityJitter = velocityMin + (velocityMax - velocityMin) * velocitySignal;
    const fillBoost = options.cadence === "answer" ? fillBoostForRole(hitEntry.grooveRole) : 1;
    const rawVelocity = options.baseVolume * hitEntry.volumeMultiplier * voice.velocityMultiplier * velocityJitter * fillBoost;
    const velocity = Math.max(1, Math.min(127, Math.round(rawVelocity * 127)));
    notes.push({
      role: "percussion",
      instrumentId: `${options.baseInstrumentId}:perc-${voice.id}:${index}:groove-${hitEntry.grooveRole}${hitEntry.ghost ? ":ghost" : ""}${hitEntry.cymbalSwell ? ":swell" : ""}`,
      startMs: Math.round(options.startMs + options.stepDurationMs * hitEntry.offsetRatio),
      durationMs: Math.max(
        24,
        Math.round(options.stepDurationMs * hitEntry.durationRatio * voice.durationMultiplier)
      ),
      midiNote: voice.midiNote,
      velocity,
      grooveRole: hitEntry.grooveRole
    });
  }
  return notes;
}
function resolvePercussionPattern(options) {
  if (options.cadence === "answer") {
    return fillPatternFor(options.grooveDensity);
  }
  const pool = PULSE_PATTERNS_BY_DENSITY[options.grooveDensity];
  const measureIndex = Math.floor(options.stepIndex / 4) % MEASURE_CYCLE_LENGTH;
  const phraseVariation = Math.floor(Math.floor(options.phraseStep / 4) / 4) % 2;
  const baseIndex = Math.floor(
    hash2DWithSeed(PATTERN_SEED, options.seed.a + measureIndex * 13, options.seed.b - measureIndex * 5) * pool.length
  );
  return pool[(baseIndex + phraseVariation) % pool.length] ?? pool[0];
}
function addGhostHit(pattern, options) {
  if (options.cadence !== "neutral") return pattern;
  if (options.phraseStep % 8 !== 4) return pattern;
  const signal = hash2DWithSeed(
    GHOST_NOTE_SEED,
    options.seed.a + options.stepIndex * 19,
    options.seed.b + options.phraseStep * 29
  );
  if (signal < 0.5) return pattern;
  return [...pattern, hit("texture", -7, signal > 0.74 ? 0.88 : 0.12, 0.08, 1.2, { ghost: true })].sort(
    (left, right) => left.offsetRatio - right.offsetRatio
  );
}
function addCymbalSwell(pattern, options) {
  if (options.cadence !== "question" || options.phraseStep % 8 !== 4) return pattern;
  return [...pattern, hit("accent", 5, 0.88, 0.28, 0.92, { cymbalSwell: true })].sort(
    (left, right) => left.offsetRatio - right.offsetRatio
  );
}
function alignToChordChange(pattern, chordChange) {
  if (!chordChange) return pattern;
  const aligned = pattern.map((entry) => ({ ...entry }));
  const downbeatKickIndex = aligned.findIndex(
    (entry) => entry.grooveRole === "kick" && entry.offsetRatio <= 0.08
  );
  if (downbeatKickIndex >= 0) {
    aligned[downbeatKickIndex] = {
      ...aligned[downbeatKickIndex],
      volumeMultiplier: aligned[downbeatKickIndex].volumeMultiplier * 1.18
    };
    return aligned;
  }
  return [hit("kick", -12, 0, 0.18, 0.92), ...aligned];
}
function familyForGrooveRole(entry) {
  switch (entry.grooveRole) {
    case "kick":
      return "kick";
    case "pulse":
      return "shaker";
    case "texture":
      return "hand-percussion";
    case "accent":
      return entry.cymbalSwell || entry.offsetRatio >= 0.74 ? "cymbals" : "snare";
  }
}
function velocityRangeForRole(role) {
  switch (role) {
    case "kick":
      return [0.92, 1.1];
    case "accent":
      return [0.98, 1.16];
    case "pulse":
      return [0.72, 1.14];
    case "texture":
      return [0.64, 1.08];
  }
}
function fillBoostForRole(role) {
  switch (role) {
    case "kick":
      return 1.08;
    case "accent":
      return 1.2;
    case "pulse":
      return 1.14;
    case "texture":
      return 1.1;
  }
}
function resolveVoiceCycleOffset(options) {
  const cycleIndex = Math.floor(options.stepIndex / MEASURE_CYCLE_LENGTH);
  const signal = hash2DWithSeed(
    VOICE_VARIATION_SEED,
    options.seed.a + cycleIndex * 17 + options.family.length * 29 + options.grooveRole.length * 37,
    options.seed.b + options.phraseStep * 13
  );
  return cycleIndex + Math.floor(signal * 3);
}

// src/music/general-midi.ts
var GENERAL_MIDI_FAMILIES = [
  {
    familyName: "Piano",
    instrumentNames: [
      "Acoustic Grand Piano",
      "Bright Acoustic Piano",
      "Electric Grand Piano",
      "Honky-tonk Piano",
      "Electric Piano 1",
      "Electric Piano 2",
      "Harpsichord",
      "Clavinet"
    ],
    patchFamilies: ["piano", "piano", "piano", "piano", "piano", "piano", "organ", "piano"]
  },
  {
    familyName: "Chromatic Percussion",
    instrumentNames: [
      "Celesta",
      "Glockenspiel",
      "Music Box",
      "Vibraphone",
      "Marimba",
      "Xylophone",
      "Tubular Bells",
      "Dulcimer"
    ],
    patchFamilies: ["piano", "piano", "synth-pad", "piano", "piano", "piano", "synth-pad", "guitar"]
  },
  {
    familyName: "Organ",
    instrumentNames: [
      "Drawbar Organ",
      "Percussive Organ",
      "Rock Organ",
      "Church Organ",
      "Reed Organ",
      "Accordion",
      "Harmonica",
      "Tango Accordion"
    ],
    patchFamilies: ["organ", "organ", "organ", "organ", "organ", "organ", "flute", "organ"]
  },
  {
    familyName: "Guitar",
    instrumentNames: [
      "Acoustic Guitar (nylon)",
      "Acoustic Guitar (steel)",
      "Electric Guitar (jazz)",
      "Electric Guitar (clean)",
      "Electric Guitar (muted)",
      "Overdriven Guitar",
      "Distortion Guitar",
      "Guitar Harmonics"
    ],
    patchFamilies: ["guitar", "guitar", "lead-guitar", "lead-guitar", "lead-guitar", "lead-guitar", "lead-guitar", "lead-guitar"]
  },
  {
    familyName: "Bass",
    instrumentNames: [
      "Acoustic Bass",
      "Electric Bass (finger)",
      "Electric Bass (pick)",
      "Fretless Bass",
      "Slap Bass 1",
      "Slap Bass 2",
      "Synth Bass 1",
      "Synth Bass 2"
    ],
    patchFamilies: ["upright-bass", "bass-guitar", "bass-guitar", "upright-bass", "bass-guitar", "bass-guitar", "bass-synth", "bass-synth"]
  },
  {
    familyName: "Strings",
    instrumentNames: [
      "Violin",
      "Viola",
      "Cello",
      "Contrabass",
      "Tremolo Strings",
      "Pizzicato Strings",
      "Orchestral Harp",
      "Timpani"
    ],
    patchFamilies: ["violin", "violin", "strings", "upright-bass", "strings", "strings", "piano", "kick"]
  },
  {
    familyName: "Ensemble",
    instrumentNames: [
      "String Ensemble 1",
      "String Ensemble 2",
      "SynthStrings 1",
      "SynthStrings 2",
      "Choir Aahs",
      "Voice Oohs",
      "Synth Voice",
      "Orchestra Hit"
    ],
    patchFamilies: ["strings", "strings", "synth-pad", "synth-pad", "vocals", "vocals", "vocals", "trumpet"]
  },
  {
    familyName: "Brass",
    instrumentNames: [
      "Trumpet",
      "Trombone",
      "Tuba",
      "Muted Trumpet",
      "French Horn",
      "Brass Section",
      "SynthBrass 1",
      "SynthBrass 2"
    ],
    patchFamilies: ["trumpet", "trumpet", "tuba", "trumpet", "trumpet", "trumpet", "synth-lead", "synth-lead"]
  },
  {
    familyName: "Reed",
    instrumentNames: [
      "Soprano Sax",
      "Alto Sax",
      "Tenor Sax",
      "Baritone Sax",
      "Oboe",
      "English Horn",
      "Bassoon",
      "Clarinet"
    ],
    patchFamilies: ["trumpet", "trumpet", "trumpet", "tuba", "flute", "flute", "tuba", "flute"]
  },
  {
    familyName: "Pipe",
    instrumentNames: [
      "Piccolo",
      "Flute",
      "Recorder",
      "Pan Flute",
      "Blown Bottle",
      "Shakuhachi",
      "Whistle",
      "Ocarina"
    ],
    patchFamilies: ["flute", "flute", "flute", "flute", "flute", "flute", "flute", "flute"]
  },
  {
    familyName: "Synth Lead",
    instrumentNames: [
      "Lead 1 (square)",
      "Lead 2 (sawtooth)",
      "Lead 3 (calliope)",
      "Lead 4 (chiff)",
      "Lead 5 (charang)",
      "Lead 6 (voice)",
      "Lead 7 (fifths)",
      "Lead 8 (bass + lead)"
    ],
    patchFamilies: ["synth-lead", "synth-lead", "synth-lead", "synth-lead", "lead-guitar", "vocals", "synth-lead", "bass-synth"]
  },
  {
    familyName: "Synth Pad",
    instrumentNames: [
      "Pad 1 (new age)",
      "Pad 2 (warm)",
      "Pad 3 (polysynth)",
      "Pad 4 (choir)",
      "Pad 5 (bowed)",
      "Pad 6 (metallic)",
      "Pad 7 (halo)",
      "Pad 8 (sweep)"
    ],
    patchFamilies: ["synth-pad", "synth-pad", "synth-pad", "vocals", "strings", "synth-pad", "synth-pad", "synth-pad"]
  },
  {
    familyName: "Synth Effects",
    instrumentNames: [
      "FX 1 (rain)",
      "FX 2 (soundtrack)",
      "FX 3 (crystal)",
      "FX 4 (atmosphere)",
      "FX 5 (brightness)",
      "FX 6 (goblins)",
      "FX 7 (echoes)",
      "FX 8 (sci-fi)"
    ],
    patchFamilies: ["synth-pad", "synth-pad", "synth-lead", "synth-pad", "synth-lead", "synth-lead", "synth-pad", "synth-lead"]
  },
  {
    familyName: "Ethnic",
    instrumentNames: ["Sitar", "Banjo", "Shamisen", "Koto", "Kalimba", "Bag pipe", "Fiddle", "Shanai"],
    patchFamilies: ["lead-guitar", "guitar", "guitar", "guitar", "piano", "flute", "violin", "trumpet"]
  },
  {
    familyName: "Percussive",
    instrumentNames: [
      "Tinkle Bell",
      "Agogo",
      "Steel Drums",
      "Woodblock",
      "Taiko Drum",
      "Melodic Tom",
      "Synth Drum",
      "Reverse Cymbal"
    ],
    patchFamilies: ["cymbals", "hand-percussion", "hand-percussion", "hand-percussion", "kick", "snare", "kick", "cymbals"]
  },
  {
    familyName: "Sound Effects",
    instrumentNames: [
      "Guitar Fret Noise",
      "Breath Noise",
      "Seashore",
      "Bird Tweet",
      "Telephone Ring",
      "Helicopter",
      "Applause",
      "Gunshot"
    ],
    patchFamilies: ["guitar", "flute", "synth-pad", "flute", "synth-lead", "synth-lead", "cymbals", "kick"]
  }
];
var GENERAL_MIDI_PROGRAMS = GENERAL_MIDI_FAMILIES.flatMap(
  (family, familyIndex) => family.instrumentNames.map((instrumentName, instrumentIndex) => ({
    programNumber: familyIndex * 8 + instrumentIndex,
    instrumentName,
    familyName: family.familyName,
    patchFamily: family.patchFamilies[instrumentIndex] ?? "piano"
  }))
);
var GENERAL_MIDI_PROGRAMS_BY_NUMBER = new Map(
  GENERAL_MIDI_PROGRAMS.map((program) => [program.programNumber, program])
);
var GENERAL_MIDI_ROLE_METADATA = {
  lead: { programNumber: 80, instrumentName: "Lead 1 (square)", familyName: "Synth Lead", patchFamily: "synth-lead" },
  harmony: { programNumber: 48, instrumentName: "String Ensemble 1", familyName: "Ensemble", patchFamily: "strings" },
  bass: { programNumber: 33, instrumentName: "Electric Bass (finger)", familyName: "Bass", patchFamily: "bass-guitar" },
  percussion: { programNumber: null, instrumentName: "Standard Drum Kit", familyName: "Percussion Kit", patchFamily: null }
};
function resolveGeneralMidiMetadataForRole(role) {
  return GENERAL_MIDI_ROLE_METADATA[role];
}

// src/music/modes.ts
var MODE_MIXOLYDIAN = [0, 2, 4, 5, 7, 9, 10];
var MODE_NATURAL_MINOR = [0, 2, 3, 5, 7, 8, 10];
var MODE_SUSPENDED_PENTATONIC = [0, 2, 5, 7, 9];
var MODE_MAJOR_PENTATONIC = [0, 2, 4, 7, 9];
var MODE_JAGGED_MINOR = [0, 2, 3, 6, 7, 8, 10];
var MODE_HOLLOW_MINOR = [0, 1, 3, 5, 7, 8, 10];
var MODE_FORMAL_MAJOR = [0, 2, 4, 5, 7, 9, 11];
var MODES = {
  mixolydian: MODE_MIXOLYDIAN,
  "natural-minor": MODE_NATURAL_MINOR,
  "suspended-pentatonic": MODE_SUSPENDED_PENTATONIC,
  "major-pentatonic": MODE_MAJOR_PENTATONIC,
  "jagged-minor": MODE_JAGGED_MINOR,
  "hollow-minor": MODE_HOLLOW_MINOR,
  "formal-major": MODE_FORMAL_MAJOR
};

// src/genres.ts
var GENRE_PRESETS = {
  "80s": {
    id: "80s",
    label: "80s",
    stationFit: 'Airwaves "80s hits" station',
    modeId: "mixolydian",
    rootHz: 220,
    // A3
    tempoBpm: 126,
    stepPattern: [0, 2, 4, 2, 5, 4, 2, 0],
    rhythmPattern: [1, 1, 0.75, 1.25, 1, 0.75, 1, 1],
    grooveDensity: "busy",
    minDurationMs: 15e4,
    maxDurationMs: 21e4,
    programOverrides: { lead: 81, harmony: 50, bass: 38 }
    // synth lead 2, synth strings 2, synth bass 1
  },
  "lounge-jazz": {
    id: "lounge-jazz",
    label: "Lounge Jazz",
    stationFit: 'Airwaves "hold / lounge jazz" station',
    modeId: "formal-major",
    rootHz: 207.65,
    // G#3
    tempoBpm: 92,
    stepPattern: [0, 4, 2, 5, 4, 2, 1, 0],
    rhythmPattern: [1.25, 0.75, 1, 1.5, 0.75, 1, 1.25, 0.75],
    grooveDensity: "sparse",
    minDurationMs: 15e4,
    maxDurationMs: 24e4,
    programOverrides: { lead: 66, harmony: 0, bass: 32 }
    // tenor sax, acoustic grand, acoustic bass
  },
  aerobics: {
    id: "aerobics",
    label: "Aerobics",
    stationFit: 'Airwaves "aerobics / workout" station',
    modeId: "major-pentatonic",
    rootHz: 261.63,
    // C4
    tempoBpm: 138,
    stepPattern: [0, 2, 4, 5, 4, 2, 4, 5],
    rhythmPattern: [1, 0.5, 1, 0.5, 1, 0.5, 1, 0.5],
    grooveDensity: "busy",
    minDurationMs: 12e4,
    maxDurationMs: 18e4,
    programOverrides: { lead: 80, harmony: 50, bass: 38 }
    // synth lead 1, synth strings 2, synth bass 1
  }
};
function resolveGenrePreset(genre) {
  const preset = GENRE_PRESETS[genre];
  if (!preset) {
    throw new Error(
      `Unknown genre "${genre}". Known genres: ${Object.keys(GENRE_PRESETS).join(", ")}`
    );
  }
  return preset;
}
function modeScaleFor(genre) {
  return MODES[genre.modeId];
}

// src/music/motif.ts
var LEAD_MOTIF_SEED = registerHashLabel("midi-forge-lead-motif");
var LEAD_MOTIF_PATTERNS = [
  [0, 2, 1, 3],
  [0, 1, 3, 2],
  [0, 2, 4, 2],
  [0, 1, 2, 0],
  [0, 3, 2, 1]
];
function resolveLeadMotif(options) {
  const genreOffset = options.genreId.length * 29;
  const patternIndex = Math.floor(
    hash2DWithSeed(LEAD_MOTIF_SEED, options.seed.a + genreOffset, options.seed.b - genreOffset) * LEAD_MOTIF_PATTERNS.length
  );
  return LEAD_MOTIF_PATTERNS[patternIndex] ?? LEAD_MOTIF_PATTERNS[0];
}

// src/music/motif-application.ts
function resolveMotifRoleForSection(sectionId) {
  switch (sectionId) {
    case "a":
      return "full";
    case "a-prime":
      return "variation";
    case "b":
      return "fragment-early";
    case "variation":
      return "fragment-late";
    case "return":
    case "outro":
      return "full";
    default:
      return "none";
  }
}
function resolveMotifDegreesForSection(options) {
  if (options.leadMotif.length === 0) {
    return [];
  }
  const shift = mod(options.variationTranspositionDegree, options.scaleLength);
  const transpose = (degree) => degree + (shift > options.scaleLength / 2 ? shift - options.scaleLength : shift);
  const role = resolveMotifRoleForSection(options.sectionId);
  switch (role) {
    case "full":
      return options.leadMotif;
    case "variation":
      return options.leadMotif.map(transpose);
    case "fragment-early":
      return options.leadMotif.slice(0, Math.min(3, options.leadMotif.length));
    case "fragment-late":
      return options.leadMotif.slice(Math.max(0, options.leadMotif.length - 3)).map(transpose);
    default:
      return [];
  }
}
function resolveMotifTranspositionDegree(harmonicPlan, scaleLength) {
  if (harmonicPlan.length === 0 || scaleLength <= 1) {
    return 1;
  }
  const counts = /* @__PURE__ */ new Map();
  for (const entry of harmonicPlan) {
    const degree = mod(entry.degreeIndex, scaleLength);
    if (degree === 0) continue;
    counts.set(degree, (counts.get(degree) ?? 0) + 1);
  }
  if (counts.size === 0) {
    return 1;
  }
  let bestDegree = 1;
  let bestCount = -1;
  for (const [degree, count] of counts) {
    if (count > bestCount || count === bestCount && degree < bestDegree) {
      bestDegree = degree;
      bestCount = count;
    }
  }
  return bestDegree;
}
function resolveSectionIdAtMs(sections, ms) {
  for (const section of sections) {
    if (ms >= section.startMs && ms < section.startMs + section.durationMs) {
      return section.id;
    }
  }
  return sections[sections.length - 1]?.id ?? "outro";
}
function mod(value, divisor) {
  if (divisor <= 0) {
    return value;
  }
  return (value % divisor + divisor) % divisor;
}

// src/generator.ts
var RHYTHM_SEED = registerHashLabel("midi-forge-lead-rhythm");
var EMBELLISH_SEED = registerHashLabel("midi-forge-melody-embellish");
var DURATION_SEED = registerHashLabel("midi-forge-song-duration");
var MOOD_TEMPO_MULTIPLIER = {
  bright: 1.04,
  mellow: 0.88,
  tense: 1.12
};
var MOOD_VOLUME_MULTIPLIER = {
  bright: 1,
  mellow: 0.82,
  tense: 1.06
};
function roundToNearestThousand(value) {
  return Math.max(1e3, Math.round(value / 1e3) * 1e3);
}
function resolveSongDurationMs(preset, seed, override) {
  if (override !== void 0) {
    if (!Number.isFinite(override)) throw new RangeError("lengthMs must be finite");
    return roundToNearestThousand(override);
  }
  const signal = hash2DWithSeed(
    DURATION_SEED,
    seed.a + preset.id.length * 17,
    seed.b - preset.id.length * 13
  );
  const value = preset.minDurationMs + (preset.maxDurationMs - preset.minDurationMs) * signal;
  return roundToNearestThousand(value);
}
function buildSections(durationMs, statementMs) {
  const layout = [
    ["intro", "Intro", 0.08],
    ["a", "A", 0.275],
    ["a-prime", "A'", 0.47],
    ["b", "B", 0.665],
    ["variation", "Variation", 0.86],
    ["return", "Return", 0.93],
    ["outro", "Outro", 1]
  ];
  const cycles = Math.floor(durationMs / statementMs);
  let cursor = 0;
  let cycle = 0;
  return layout.map(([id, label, endFraction], index) => {
    const startMs = cursor;
    const remaining = layout.length - index - 1;
    const target = durationMs * endFraction;
    if (cycles >= layout.length && remaining > 0) {
      cycle = Math.min(cycles - remaining, Math.max(cycle + 1, Math.round(target / statementMs)));
      cursor = Math.round(cycle * statementMs);
    } else {
      cursor = Math.round(target);
    }
    return { id, label, startMs, durationMs: cursor - startMs };
  });
}
function answerDegree(target, previous, root, scaleLength, downbeat) {
  const nearby = previous + Math.max(-2, Math.min(2, target - previous));
  if (!downbeat) return nearby;
  const tones = [root, root + 2, root + 4].map(
    (degree) => degree + Math.round((nearby - degree) / scaleLength) * scaleLength
  );
  return tones.reduce(
    (best, tone) => Math.abs(tone - nearby) < Math.abs(best - nearby) ? tone : best
  );
}
function generateSong(options) {
  const seed = deriveSeed(options.seed);
  const preset = resolveGenrePreset(options.genre);
  const mood = options.mood ?? "bright";
  const scale = modeScaleFor(preset);
  const rootMidiNote = resolveRootMidiNote(preset.rootHz);
  const scaleMap = createScaleMap({ rootMidiNote, scale });
  const durationMs = resolveSongDurationMs(preset, seed, options.lengthMs);
  const tempoMultiplier = MOOD_TEMPO_MULTIPLIER[mood];
  const volumeMultiplier = MOOD_VOLUME_MULTIPLIER[mood];
  const tempoBpm = Math.round(preset.tempoBpm * tempoMultiplier);
  const harmonicTheme = {
    id: preset.id,
    scale,
    stepPattern: preset.stepPattern
  };
  const rhythmTheme = { noteDurationMs: 6e4 / tempoBpm, rhythmPattern: preset.rhythmPattern };
  const chordSteps = CHORD_TIMELINE_SPAN_STEPS;
  const cycleSteps = 2 * chordSteps;
  const grid = [0];
  for (let stepIndex = 0; stepIndex < cycleSteps || grid[stepIndex] < durationMs; stepIndex++) {
    const step = resolveRhythmicGridStep({ theme: rhythmTheme, stepIndex, tempoMultiplier: 1 });
    grid.push(grid[stepIndex] + step.stepDurationMs);
  }
  const sections = buildSections(durationMs, grid[cycleSteps]);
  const leadMotif = resolveLeadMotif({ genreId: preset.id, seed });
  const harmonicPlan = resolveHarmonicPlan(harmonicTheme, seed);
  const variationTranspositionDegree = resolveMotifTranspositionDegree(harmonicPlan, scale.length);
  const leadNotesPerHalfPhrase = resolvePhraseStepCount(preset.stepPattern.length) / chordSteps;
  const treatments = new Map(sections.map(({ id }) => [id, {
    role: resolveMotifRoleForSection(id),
    degrees: resolveMotifDegreesForSection({
      sectionId: id,
      leadMotif,
      variationTranspositionDegree,
      scaleLength: scale.length
    })
  }]));
  const notes = [];
  let previousDegree = 0;
  let sectionLeadIndex = 0;
  let lastSectionId;
  let phraseCount = 0;
  const rhythm = [0, 1, 2, 3].map(
    (index) => 1 + Math.floor(hash2DWithSeed(RHYTHM_SEED, seed.a + index, seed.b) * (chordSteps - 1))
  );
  const pitch = (degreeIndex) => resolveScaleDegreeMidiNote({ scaleMap, degreeIndex });
  const timeAt = (step) => Math.min(durationMs, Math.round(grid[step] ?? durationMs));
  for (let stepIndex = 0; timeAt(stepIndex) < durationMs; stepIndex += chordSteps) {
    const startMs = timeAt(stepIndex);
    const boundary = timeAt(stepIndex + chordSteps);
    const endMs = durationMs - boundary < rhythmTheme.noteDurationMs ? durationMs : boundary;
    const chordMs = endMs - startMs;
    const position = { themeStepCount: preset.stepPattern.length, stepIndex };
    const phraseStep = resolvePhraseStep(position);
    if (phraseStep === 0) phraseCount++;
    const cadence = resolvePhraseCadence(position);
    const entry = resolveHarmonicPlanEntryAtStep(harmonicTheme, stepIndex, seed);
    const finalChord = endMs === durationMs;
    const root = finalChord ? 0 : entry.degreeIndex;
    for (const role of ["bass", "harmony"]) {
      const onset = role === "bass" ? startMs : timeAt(stepIndex + 1);
      if (endMs - onset < 60) continue;
      notes.push({
        role,
        midiNote: clampMidiNote(role === "bass" ? pitch(root) - 24 : pitch(root + 2) - 12),
        velocity: resolveVelocity({ role, cadence, volumeMultiplier }),
        startMs: onset,
        durationMs: Math.max(1, Math.round((endMs - onset) * (finalChord ? 1 : 0.8))),
        programNumber: resolveProgramNumber(preset, role)
      });
    }
    if (!finalChord) {
      const hits = createPercussionNotes({
        grooveDensity: preset.grooveDensity,
        stepIndex,
        phraseStep,
        cadence,
        chordChange: phraseStep === 0 || harmonicPlan[phraseStep / chordSteps - 1]?.degreeIndex !== root,
        startMs,
        stepDurationMs: chordMs,
        rootMidiNote,
        baseInstrumentId: `${preset.id}:percussion`,
        baseVolume: 0.55 * volumeMultiplier,
        seed
      });
      for (const hit2 of hits) {
        notes.push({
          role: "percussion",
          midiNote: hit2.midiNote,
          velocity: hit2.velocity,
          startMs: hit2.startMs,
          durationMs: Math.min(hit2.durationMs, endMs - hit2.startMs),
          programNumber: null
        });
      }
    }
    const cycleEnd = grid[stepIndex - stepIndex % cycleSteps + cycleSteps];
    const completeCycle = cycleEnd !== void 0 && Math.round(cycleEnd) <= durationMs;
    const section = resolveSectionIdAtMs(sections, startMs);
    const rhythmIndex = section !== lastSectionId ? 0 : Math.floor(sectionLeadIndex / 2) % rhythm.length;
    const second = stepIndex + rhythm[rhythmIndex];
    for (const step of [stepIndex, second]) {
      const onset = timeAt(step);
      if (onset >= endMs) continue;
      const sectionId = resolveSectionIdAtMs(sections, onset);
      if (sectionId !== lastSectionId) {
        lastSectionId = sectionId;
        sectionLeadIndex = 0;
      }
      const { role, degrees } = treatments.get(sectionId);
      const index = sectionLeadIndex % leadNotesPerHalfPhrase;
      const motifDegree = completeCycle ? degrees[index] : void 0;
      const downbeat = step === stepIndex;
      const contour = preset.stepPattern[sectionLeadIndex % preset.stepPattern.length];
      const signal = hash2DWithSeed(EMBELLISH_SEED, seed.a + step * 11, seed.b - step * 7);
      const target = contour + (signal > 0.82 ? 1 : signal < 0.12 ? -1 : 0);
      const degree = motifDegree ?? (finalChord ? 0 : answerDegree(target, previousDegree, root, scale.length, downbeat));
      previousDegree = degree;
      sectionLeadIndex++;
      const resolveEnding = finalChord && motifDegree === void 0;
      const next = downbeat && !resolveEnding ? timeAt(second) : endMs;
      notes.push({
        role: "lead",
        midiNote: clampMidiNote(pitch(degree) + 12),
        velocity: resolveVelocity({
          role: "lead",
          cadence,
          volumeMultiplier,
          isMotifNote: motifDegree !== void 0,
          isMotifSectionFiller: role !== "none" && motifDegree === void 0
        }),
        startMs: onset,
        durationMs: Math.max(1, Math.round((next - onset) * 0.85)),
        programNumber: resolveProgramNumber(preset, "lead"),
        ...motifDegree !== void 0 && role !== "none" ? { motifRole: role } : {}
      });
      if (resolveEnding) break;
    }
    if (finalChord) break;
  }
  notes.sort((a, b) => a.startMs - b.startMs);
  return {
    seed,
    seedInput: options.seed,
    genre: options.genre,
    mood,
    tempoBpm,
    durationMs,
    rootMidiNote,
    phraseCount,
    sections,
    notes
  };
}
function resolveVelocity(options) {
  const base = options.role === "lead" ? 100 : options.role === "bass" ? 92 : 78;
  const cadenceBoost = options.cadence === "answer" ? 1.08 : options.cadence === "question" ? 1.02 : 1;
  const motifBonus = options.isMotifNote ? 8 : options.isMotifSectionFiller ? -4 : 0;
  return Math.max(
    1,
    Math.min(127, Math.round(base * cadenceBoost * options.volumeMultiplier) + motifBonus)
  );
}
function resolveProgramNumber(preset, role) {
  const override = preset.programOverrides[role];
  if (override !== void 0) return override;
  return resolveGeneralMidiMetadataForRole(role).programNumber;
}
function clampMidiNote(midiNote) {
  return Math.max(0, Math.min(127, Math.round(midiNote)));
}

// src/midi-export.ts
var TICKS_PER_QUARTER_NOTE = 480;
var PERCUSSION_CHANNEL = 9;
function writeVariableLengthQuantity(value) {
  let buffer = value & 127;
  const bytes = [];
  let remaining = value >> 7;
  while (remaining > 0) {
    buffer <<= 8;
    buffer |= remaining & 127 | 128;
    remaining >>= 7;
  }
  while (true) {
    bytes.push(buffer & 255);
    if (buffer & 128) {
      buffer >>= 8;
    } else {
      break;
    }
  }
  return bytes;
}
function uint32Bytes(value) {
  return [value >>> 24 & 255, value >>> 16 & 255, value >>> 8 & 255, value & 255];
}
function uint16Bytes(value) {
  return [value >>> 8 & 255, value & 255];
}
function msToTicks(ms, tempoBpm) {
  const quarterNoteMs = 6e4 / tempoBpm;
  return Math.round(ms / quarterNoteMs * TICKS_PER_QUARTER_NOTE);
}
function buildTrackChunk(events, trackName) {
  const sorted = [...events].sort(
    (left, right) => left.tick !== right.tick ? left.tick - right.tick : left.order - right.order
  );
  const body = [];
  const nameBytes = Array.from(trackName).map((char) => char.charCodeAt(0));
  body.push(...writeVariableLengthQuantity(0), 255, 3, ...writeVariableLengthQuantity(nameBytes.length), ...nameBytes);
  let previousTick = 0;
  for (const event of sorted) {
    const delta = Math.max(0, event.tick - previousTick);
    body.push(...writeVariableLengthQuantity(delta), ...event.bytes);
    previousTick = event.tick;
  }
  body.push(0, 255, 47, 0);
  return [
    77,
    84,
    114,
    107,
    // "MTrk"
    ...uint32Bytes(body.length),
    ...body
  ];
}
var ROLE_CHANNEL = {
  lead: 0,
  harmony: 1,
  bass: 2,
  percussion: PERCUSSION_CHANNEL
};
function songToMidiBytes(song) {
  const roles = ["lead", "harmony", "bass", "percussion"];
  const tracksByRole = new Map(
    roles.map((role) => [role, []])
  );
  const programsSetByRole = /* @__PURE__ */ new Set();
  for (const note of song.notes) {
    const events = tracksByRole.get(note.role);
    const channel = ROLE_CHANNEL[note.role];
    const startTick = msToTicks(note.startMs, song.tempoBpm);
    const endTick = msToTicks(note.startMs + note.durationMs, song.tempoBpm);
    if (note.programNumber !== null && !programsSetByRole.has(note.role)) {
      events.push({ tick: 0, order: -1, bytes: [192 | channel, note.programNumber] });
      programsSetByRole.add(note.role);
    }
    events.push({ tick: startTick, order: 1, bytes: [144 | channel, note.midiNote, note.velocity] });
    events.push({ tick: Math.max(startTick + 1, endTick), order: 0, bytes: [128 | channel, note.midiNote, 0] });
  }
  const tempoMicrosPerQuarter = Math.round(6e7 / song.tempoBpm);
  const tempoTrack = buildTrackChunk(
    [
      {
        tick: 0,
        order: -2,
        bytes: [
          255,
          81,
          3,
          tempoMicrosPerQuarter >>> 16 & 255,
          tempoMicrosPerQuarter >>> 8 & 255,
          tempoMicrosPerQuarter & 255
        ]
      }
    ],
    `${song.genre} (${song.mood}) - tempo`
  );
  const roleTracks = roles.map(
    (role) => buildTrackChunk(tracksByRole.get(role) ?? [], `${song.genre}:${role}`)
  );
  const headerChunk = [
    77,
    84,
    104,
    100,
    // "MThd"
    ...uint32Bytes(6),
    ...uint16Bytes(1),
    // format 1
    ...uint16Bytes(1 + roleTracks.length),
    ...uint16Bytes(TICKS_PER_QUARTER_NOTE)
  ];
  return new Uint8Array([...headerChunk, ...tempoTrack, ...roleTracks.flat()]);
}

// docs-src/main.ts
var audioContext = null;
var activeNodes = [];
var master = null;
var generation = 0;
var noise = null;
var playbackStartedAt = 0;
var playbackDurationMs = 0;
var playheadRaf = 0;
var currentSong = null;
function log(message) {
  const pane = document.getElementById("log");
  pane.textContent += message + "\n";
  pane.scrollTop = pane.scrollHeight;
  console.log("[midi-forge demo]", message);
}
function getAudioContext() {
  if (!audioContext) {
    audioContext = new AudioContext();
  }
  return audioContext;
}
function midiNoteToFrequencyHz(midiNote) {
  return 440 * Math.pow(2, (midiNote - 69) / 12);
}
function drumSource(ctx, note, start) {
  if ([35, 36, 41].includes(note.midiNote)) {
    const kick = ctx.createOscillator();
    kick.frequency.setValueAtTime(145, start);
    kick.frequency.exponentialRampToValueAtTime(48, start + 0.09);
    return kick;
  }
  if (!noise) {
    noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.15), ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const source = ctx.createBufferSource();
  source.buffer = noise;
  return source;
}
function scheduleNote(ctx, output, note, baseTime) {
  const start = baseTime + note.startMs / 1e3;
  const drum = note.role === "percussion";
  const duration = Math.min(note.durationMs / 1e3, drum ? 0.15 : Infinity);
  let source;
  if (drum) {
    source = drumSource(ctx, note, start);
  } else {
    const osc = ctx.createOscillator();
    osc.type = note.role === "bass" ? "sine" : note.role === "harmony" ? "triangle" : note.programNumber === 81 ? "sawtooth" : note.programNumber === 80 ? "square" : "triangle";
    osc.frequency.value = midiNoteToFrequencyHz(note.midiNote);
    source = osc;
  }
  const gain = ctx.createGain();
  const peak = note.velocity / 127 * (drum ? 0.24 : 0.22);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(peak, start + Math.min(drum ? 3e-3 : 0.015, duration / 4));
  gain.gain.linearRampToValueAtTime(0, start + duration);
  source.connect(gain);
  gain.connect(output);
  source.start(start);
  source.stop(start + duration);
  return source;
}
function releaseAudio() {
  for (const node of activeNodes) node.stop();
  activeNodes = [];
  master?.disconnect();
  master = null;
}
function stopPlayback(logStop = true) {
  generation++;
  releaseAudio();
  document.getElementById("now-playing").textContent = "";
  if (playheadRaf) {
    cancelAnimationFrame(playheadRaf);
    playheadRaf = 0;
  }
  setPlayheadFraction(0);
  if (logStop) log("Playback stopped.");
}
function setPlayheadFraction(fraction) {
  const fill = document.getElementById("playhead-fill");
  fill.style.width = `${Math.max(0, Math.min(1, fraction)) * 100}%`;
}
function tickPlayhead() {
  if (!audioContext || playbackDurationMs <= 0) return;
  const elapsedMs = (audioContext.currentTime - playbackStartedAt) * 1e3;
  setPlayheadFraction(elapsedMs / playbackDurationMs);
  const status = document.getElementById("now-playing");
  if (elapsedMs < playbackDurationMs) {
    const section = currentSong?.sections.find((s) => elapsedMs >= s.startMs && elapsedMs < s.startMs + s.durationMs);
    const note = currentSong?.notes.find((n) => n.motifRole && elapsedMs >= n.startMs && elapsedMs < n.startMs + n.durationMs);
    const label = section ? section.label + (note?.motifRole ? " \xB7 " + SECTION_ROLE_LABEL[note.motifRole] : "") : "";
    if (label !== status.textContent) status.textContent = label;
    playheadRaf = requestAnimationFrame(tickPlayhead);
  } else {
    setPlayheadFraction(1);
    playheadRaf = 0;
    releaseAudio();
    status.textContent = "Playback finished.";
  }
}
var SECTION_ROLE_CLASS = {
  full: "role-full",
  variation: "role-variation",
  "fragment-early": "role-fragment-early",
  "fragment-late": "role-fragment-late",
  none: "role-none"
};
var SECTION_ROLE_LABEL = {
  full: "full motif",
  variation: "transposed",
  "fragment-early": "first 3",
  "fragment-late": "last 3 of A'",
  none: "contour"
};
function renderTimeline(song) {
  const timeline = document.getElementById("timeline");
  timeline.replaceChildren();
  const markers = document.getElementById("motif-notes");
  markers.replaceChildren();
  for (const note of song.notes) {
    if (!note.motifRole) continue;
    const marker = document.createElement("span");
    marker.className = SECTION_ROLE_CLASS[note.motifRole];
    marker.style.left = 100 * note.startMs / song.durationMs + "%";
    marker.style.width = 100 * note.durationMs / song.durationMs + "%";
    markers.appendChild(marker);
  }
  for (const section of song.sections) {
    const role = resolveMotifRoleForSection(section.id);
    const widthPercent = section.durationMs / song.durationMs * 100;
    const div = document.createElement("div");
    div.className = `tl-section ${SECTION_ROLE_CLASS[role]}`;
    div.style.width = `${widthPercent}%`;
    div.title = `${section.label}: ${SECTION_ROLE_LABEL[role]} (${Math.round(section.durationMs / 1e3)}s)`;
    div.setAttribute("aria-label", div.title);
    const short = section.id === "a-prime" ? "A'" : section.label[0];
    div.innerHTML = `<div class="long">${section.label}</div><div class="short">${short}</div><div class="role">${SECTION_ROLE_LABEL[role]}</div>`;
    timeline.appendChild(div);
  }
  const summary = document.getElementById("song-summary");
  const seconds = Math.round(song.durationMs / 1e3);
  summary.textContent = `seed="${song.seedInput}" genre="${song.genre}" \u2014 ${song.notes.length} notes, ${song.phraseCount} phrase(s), ${seconds}s @ ${song.tempoBpm} BPM.`;
}
function randomSeed() {
  return `demo-${Math.floor(Math.random() * 1e9).toString(36)}`;
}
async function generateAndPlay() {
  const seedInput = document.getElementById("seed-input");
  const genreSelect = document.getElementById("genre-select");
  const downloadButton = document.getElementById("btn-download");
  const seed = seedInput.value.trim() || "midi-forge-demo";
  const genre = genreSelect.value;
  stopPlayback(false);
  const request = generation;
  try {
    log(`Generating: seed="${seed}" genre="${genre}" ...`);
    const song = generateSong({ seed, genre });
    currentSong = song;
    log(`  generateSong() produced ${song.notes.length} notes across ${song.sections.length} sections, ${Math.round(song.durationMs / 1e3)}s @ ${song.tempoBpm} BPM.`);
    renderTimeline(song);
    downloadButton.disabled = false;
    const ctx = getAudioContext();
    await ctx.resume();
    if (request !== generation) return;
    master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);
    const baseTime = ctx.currentTime + 0.05;
    for (const note of song.notes) {
      activeNodes.push(scheduleNote(ctx, master, note, baseTime));
    }
    playbackStartedAt = baseTime;
    playbackDurationMs = song.durationMs;
    log(`  scheduled ${song.notes.length} voice(s) for playback.`);
    playheadRaf = requestAnimationFrame(tickPlayhead);
    window.__midiForgeDemoLastSong = song;
  } catch (error) {
    if (request !== generation) return;
    releaseAudio();
    log(`ERROR generating/playing song: ${error.message}`);
    console.error(error);
  }
}
function downloadMidi() {
  if (!currentSong) return;
  const bytes = songToMidiBytes(currentSong);
  const blob = new Blob([new Uint8Array(bytes)], { type: "audio/midi" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `midi-forge-${currentSong.seedInput}-${currentSong.genre}.mid`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  log(`Downloaded ${bytes.length} byte .mid file via songToMidiBytes().`);
}
function wireButton(id, handler) {
  const button = document.getElementById(id);
  button.addEventListener("click", () => {
    void handler();
  });
}
function init() {
  log('Demo page loaded. Pick a seed + genre, then click "Generate & play".');
  wireButton("btn-generate", generateAndPlay);
  wireButton("btn-stop", stopPlayback);
  wireButton("btn-download", downloadMidi);
  wireButton("btn-random-seed", () => {
    document.getElementById("seed-input").value = randomSeed();
  });
  window.__midiForgeDemoReady = true;
  log("All buttons wired.");
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
//# sourceMappingURL=bundle.js.map
