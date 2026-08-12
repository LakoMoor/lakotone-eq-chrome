const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const code = fs.readFileSync(path.join(__dirname, "..", "src", "offscreen.js"), "utf8");
const modelCode = fs.readFileSync(path.join(__dirname, "..", "src", "smart-tune-model.js"), "utf8");
const backgroundCode = fs.readFileSync(path.join(__dirname, "..", "src", "bg.js"), "utf8");
const storage = new Map();
const context = {
  chrome: { runtime: { onMessage: { addListener() {} } } },
  console,
  localStorage: {
    getItem(key) { return storage.has(key) ? storage.get(key) : null; },
    setItem(key, value) { storage.set(key, String(value)); },
    removeItem(key) { storage.delete(key); },
  },
  setTimeout,
  URL,
  Blob,
};

vm.runInNewContext(
  `${modelCode}\n${code}\n;globalThis.__smartTuneTest = { classifySpectrumProfile, createSmartTuneRecommendation, createMlBassRecommendation, getMlTrainingStatus, trainPersonalMlModel, resetPersonalMlModel };`,
  context,
);

const model = context.__smartTuneTest;
assert.equal(model.classifySpectrumProfile([-30, -32, -48, -51, -58]).name, "bassHeavy");
assert.equal(model.classifySpectrumProfile([-62, -55, -42, -39, -37]).name, "thin");
assert.equal(model.classifySpectrumProfile([-58, -54, -47, -33, -51]).name, "voice");

const bass = model.createSmartTuneRecommendation({
  goal: "bass",
  strength: 65,
  profile: { name: "thin" },
  bandDb: [-60, -55, -42, -40, -38],
  bassPeakHz: 72,
});
assert.ok(bass.gains[0] > 0 && bass.gains[0] <= 6);
assert.ok(bass.frequencies[0] >= 90 && bass.frequencies[0] <= 240);
assert.ok(bass.masterGainDb < 0);

const voice = model.createSmartTuneRecommendation({
  goal: "voice",
  strength: 80,
  profile: { name: "balanced" },
  bandDb: [-45, -44, -43, -42, -45],
  bassPeakHz: 90,
});
assert.ok(voice.gains[7] > voice.gains[6]);
assert.ok(voice.gains[7] > 0);

const mlBass = model.createMlBassRecommendation(
  [-0.7, -0.45, 0.25, 0.3, 0.15, 0.35, 0.55, 0.5],
  { name: "thin" },
);
assert.equal(mlBass.modelVersion, "procedural-mixtures-v2");
assert.ok(mlBass.gains[0] >= 19.3 && mlBass.gains[0] <= 21.4);
assert.ok(mlBass.gains[2] >= 10.85 && mlBass.gains[2] <= 15.36);
assert.ok(mlBass.frequencies[2] >= 51.1 && mlBass.frequencies[2] <= 60.1);
assert.ok(mlBass.gains[4] < -7.6);
assert.equal(mlBass.masterGainDb, null);
assert.equal(mlBass.frequencies[0], 9.59869);

const alreadyBassHeavy = model.createMlBassRecommendation(
  [0.7, 0.65, -0.2, -0.35, -0.4, 0.4, 0.7, 0.65],
  { name: "bassHeavy" },
);
assert.ok(alreadyBassHeavy.gains[0] >= 19.3);
assert.deepEqual(
  Array.from(alreadyBassHeavy.gains.slice(8)),
  [-0.92238, 0, 0],
);

storage.set("ML_TRAINING_EXAMPLES_V1", JSON.stringify(
  Array.from({ length: 6 }, (_, sampleIndex) => ({
    features: Array.from({ length: 8 }, (_, featureIndex) =>
      ((sampleIndex + featureIndex) % 5) / 4,
    ),
    targetGains: Array.from({ length: 11 }, (_, filterIndex) =>
      filterIndex < 4 ? sampleIndex * 0.1 : 0,
    ),
    masterGain: 10 ** (-10 / 20),
  })),
));
const trainedStatus = model.trainPersonalMlModel();
assert.equal(trainedStatus.exampleCount, 6);
assert.equal(trainedStatus.trained, true);
assert.ok(storage.has("PERSONAL_ML_MODEL_V1"));
assert.equal(model.resetPersonalMlModel().exampleCount, 0);
assert.equal(storage.has("PERSONAL_ML_MODEL_V1"), false);

assert.match(
  backgroundCode,
  /message\.type === "toggleLiveSmartTune"[\s\S]{0,300}activeTabId: activeTab\?\.id/,
  "Live Tune requests must be scoped to the active tab.",
);
assert.match(code, /while \([\s\S]{0,200}liveSmartTuneSession === session/);
assert.match(code, /goal: "auto"/);
assert.match(code, /SMART_TUNE_ANALYSIS_MS = 600/);
assert.match(code, /blend: session\.iterations === 0 \? 0\.85 : 0\.52/);
assert.match(code, /if \(message\.goal !== "auto" && Number\.isFinite\(recommendation\.masterGainDb\)\)/);
assert.match(code, /subsonicFilter\.frequency\.value = 28/);
assert.doesNotMatch(code, /createDynamicsCompressor/);
assert.doesNotMatch(code, /safetyLimiter/);
assert.match(code, /safetyClipper = audioContext\.createWaveShaper\(\)/);
assert.match(code, /const clipThreshold = 0\.86/);
assert.match(code, /safetyClipper\.oversample = "4x"/);
assert.match(code, /getFloatTimeDomainData\(waveform\)/);
assert.match(code, /if \(message\.goal === "training"\)/);
assert.match(code, /examples\.length < 6/);
assert.match(code, /for \(let epoch = 0; epoch < 1400; epoch \+= 1\)/);
assert.match(code, /preferredMasterGain/);
assert.match(code, /localStorage\.removeItem\(ML_TRAINING_EXAMPLES_KEY\)/);

console.log("Smart Tune model tests passed.");
