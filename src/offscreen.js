const FILTER_FREQUENCIES = [
  20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240, 20480,
];
const FILTER_QS = Array(FILTER_FREQUENCIES.length).fill(0.7071);
// Speaker reference supplied as the preferred audible result. Live Tune keeps
// this voicing stable and lets ML make only small content-aware corrections.
const SPEAKER_REFERENCE_PROFILE = {
  frequencies: [
    9.59869, 35.28, 55.58723, 78.72801, 466.98447, 818.13873,
    1571.26831, 2753.30103, 4860.04688, 10240, 20000,
  ],
  gains: [
    20.36794, 16.49697, 13.10988, 2.22278, -8.42238, -8.42238,
    -8.18044, -4.30948, -0.92238, 0, 0,
  ],
};
const SMART_TUNE_ANALYSIS_MS = 600;
const SMART_TUNE_SAMPLE_INTERVAL_MS = 100;
const ML_TRAINING_EXAMPLES_KEY = "ML_TRAINING_EXAMPLES_V1";
const PERSONAL_ML_MODEL_KEY = "PERSONAL_ML_MODEL_V1";
let audioContext = null;
let preGain = null;
let subsonicFilter = null;
let outputGain = null;
let safetyClipper = null;
let analyser = null;
let filters = [];
const captures = new Map();
let lastActiveTabId = null;
let smartTuneExperimentEnabled =
  localStorage.getItem("EXPERIMENTAL_SMART_TUNE") === "true";
let liveSmartTuneSession = null;
let personalMlModel = readJson(PERSONAL_ML_MODEL_KEY, null);

function notifyPopup(message) {
  chrome.runtime.sendMessage({ ...message, target: "popup" }).catch(() => {});
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function readJson(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value == null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
}

function createAudioEngine() {
  if (audioContext && audioContext.state !== "closed") return;

  audioContext = new AudioContext({ latencyHint: "playback" });
  preGain = audioContext.createGain();
  subsonicFilter = audioContext.createBiquadFilter();
  subsonicFilter.type = "highpass";
  subsonicFilter.frequency.value = 28;
  subsonicFilter.Q.value = 0.7071;
  outputGain = audioContext.createGain();
  outputGain.gain.value = clamp(readJson("GAIN", 1), 0.00316, 10);
  safetyClipper = audioContext.createWaveShaper();
  const clipCurve = new Float32Array(4096);
  const clipThreshold = 0.86;
  const clipRange = 1 - clipThreshold;
  for (let index = 0; index < clipCurve.length; index += 1) {
    const input = (index / (clipCurve.length - 1)) * 2 - 1;
    const magnitude = Math.abs(input);
    clipCurve[index] = magnitude <= clipThreshold
      ? input
      : Math.sign(input) * (
          clipThreshold +
          clipRange * Math.tanh(((magnitude - clipThreshold) / clipRange) * 2) / Math.tanh(2)
        );
  }
  safetyClipper.curve = clipCurve;
  safetyClipper.oversample = "4x";
  filters = FILTER_FREQUENCIES.map((frequency, index) => {
    const filter = audioContext.createBiquadFilter();
    filter.type =
      index === 0
        ? "lowshelf"
        : index === FILTER_FREQUENCIES.length - 1
          ? "highshelf"
          : "peaking";
    const saved = readJson(`filter${index}`, null);
    filter.frequency.value = clamp(saved?.f ?? frequency, 5, 20000);
    filter.gain.value = clamp(saved?.g ?? 0, -30, 30);
    filter.Q.value = clamp(saved?.q ?? FILTER_QS[index], 0.2, 11);
    saveFilter(index, filter);
    return filter;
  });

  reconnectFilters();
}

function reconnectFilters() {
  preGain.disconnect();
  subsonicFilter.disconnect();
  for (const filter of filters) filter.disconnect();

  preGain.connect(subsonicFilter);
  let previous = subsonicFilter;
  for (const filter of filters) {
    if (filter.gain.value !== 0) {
      previous.connect(filter);
      previous = filter;
    }
  }
  previous.connect(outputGain);
  outputGain.disconnect();
  safetyClipper.disconnect();
  outputGain.connect(safetyClipper);
  safetyClipper.connect(audioContext.destination);
  if (analyser) safetyClipper.connect(analyser);
}

function saveFilter(index, filter) {
  localStorage.setItem(
    `filter${index}`,
    JSON.stringify({
      f: filter.frequency.value,
      g: filter.gain.value,
      q: filter.Q.value,
    }),
  );
}

function modifyFilter(message) {
  createAudioEngine();
  const filter = filters[message.index];
  if (!filter) return;
  filter.frequency.value = clamp(Number(message.frequency), 5, 20000);
  filter.gain.value = clamp(Number(message.gain), -30, 30);
  filter.Q.value = clamp(Number(message.q), 0.2, 11);
  saveFilter(message.index, filter);
  reconnectFilters();
}

function softmax(logits) {
  const maximum = Math.max(...logits);
  const exponentials = logits.map((value) => Math.exp(value - maximum));
  const total = exponentials.reduce((sum, value) => sum + value, 0);
  return exponentials.map((value) => value / total);
}

function classifySpectrumProfile(bandDb) {
  const [subBass, bass, lowMid, voice, treble] = bandDb;
  const lowEnergy = (subBass + bass) / 2;
  const bassContrast = (lowEnergy - lowMid) / 12;
  const voiceContrast = (voice - (lowEnergy + treble) / 2) / 12;
  const trebleContrast = (treble - lowMid) / 12;
  const mean = bandDb.reduce((sum, value) => sum + value, 0) / bandDb.length;
  const spread = Math.sqrt(
    bandDb.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
      bandDb.length,
  );
  const flatness = 1 - clamp(spread / 18, 0, 1);

  const names = ["bassHeavy", "balanced", "thin", "voice"];
  const probabilities = softmax([
    2.3 * bassContrast - 0.35 * voiceContrast - 0.2,
    2.1 * flatness - Math.abs(bassContrast) * 0.7 - 0.45,
    -2 * bassContrast + 0.65 * trebleContrast - 0.5,
    2.1 * voiceContrast - 0.25 * bassContrast - 0.35,
  ]);
  const bestIndex = probabilities.indexOf(Math.max(...probabilities));
  return {
    name: names[bestIndex],
    confidence: probabilities[bestIndex],
    probabilities: Object.fromEntries(
      names.map((name, index) => [name, probabilities[index]]),
    ),
  };
}

function createSmartTuneRecommendation({ goal, strength, profile, bandDb, bassPeakHz }) {
  const amount = clamp(Number(strength) / 100, 0.25, 1);
  const gains = FILTER_FREQUENCIES.map(() => 0);
  const frequencies = [...FILTER_FREQUENCIES];
  const qs = [...FILTER_QS];
  let summary;

  if (goal === "voice") {
    gains[3] = -1.2 * amount;
    gains[6] = 2.2 * amount;
    gains[7] = 3.2 * amount;
    gains[8] = 1.1 * amount;
    qs[7] = 0.9;
    summary = "Voice presence and intelligibility lifted";
  } else if (goal === "balanced") {
    const target = bandDb.slice(1, 4).reduce((sum, value) => sum + value, 0) / 3;
    const corrections = bandDb.map((value) => clamp((target - value) * 0.35 * amount, -4, 4));
    gains[0] = corrections[0];
    gains[2] = corrections[1];
    gains[5] = corrections[2];
    gains[7] = corrections[3];
    gains[10] = corrections[4];
    summary = "Broad spectral imbalances reduced";
  } else {
    const profileBoost = profile.name === "bassHeavy" ? 2.2 : profile.name === "thin" ? 6 : 4.5;
    const boost = profileBoost * amount;
    frequencies[0] = clamp(bassPeakHz * 1.65, 90, 240);
    gains[0] = boost;
    gains[3] = -0.7 * amount;
    gains[4] = -1.1 * amount;
    summary = `${Math.round(frequencies[0])} Hz adaptive bass shelf, +${boost.toFixed(1)} dB`;
  }

  const maximumBoost = Math.max(0, ...gains);
  return {
    frequencies,
    gains,
    qs,
    masterGainDb: -Math.max(0, maximumBoost - 1),
    summary,
  };
}

function createMlBassRecommendation(features, profile) {
  if (!globalThis.SmartTuneMlModel?.run) {
    throw new Error("The local Smart Tune ML model is unavailable.");
  }
  const [boostScore, frequencyScore, mudScore, headroomScore] =
    globalThis.SmartTuneMlModel.run(features);
  const frequencies = [...SPEAKER_REFERENCE_PROFILE.frequencies];
  const gains = [...SPEAKER_REFERENCE_PROFILE.gains];
  const qs = [...FILTER_QS];
  const bassNeed = (boostScore - 0.5) * 4;
  const overloadTrim = headroomScore * 1.25;
  const bassCorrection = clamp(bassNeed - overloadTrim, -2.25, 2.25);
  const centerShift = 0.92 + frequencyScore * 0.16;
  const mudCorrection = clamp((mudScore - 0.5) * 1.5, -0.75, 0.75);

  // Preserve the reference's recognizable curve. The network may move the
  // three bass anchors by only ±8% and their gains by at most ±2.25 dB.
  for (const index of [1, 2, 3]) {
    frequencies[index] *= centerShift;
  }
  gains[0] += bassCorrection * 0.45;
  gains[1] += bassCorrection * 0.7;
  gains[2] += bassCorrection;
  gains[3] += bassCorrection * 0.35;
  gains[4] -= mudCorrection;
  gains[5] -= mudCorrection * 0.8;
  if (personalMlModel?.weights?.length === gains.length) {
    const input = [...features, 1];
    personalMlModel.weights.forEach((weights, index) => {
      const personalCorrection = weights.reduce(
        (sum, weight, inputIndex) => sum + weight * input[inputIndex],
        0,
      );
      gains[index] += clamp(personalCorrection, -6, 6);
    });
  }
  qs[2] = 0.76;
  qs[3] = 0.8;
  return {
    frequencies,
    gains,
    qs,
    // Live Tune never changes the user's master level. Peak protection is
    // handled independently by a zero-release soft clipper.
    masterGainDb: null,
    summary: `Speaker reference with ${bassCorrection >= 0 ? "+" : ""}${bassCorrection.toFixed(1)} dB ML bass correction`,
    modelVersion: globalThis.SmartTuneMlModel.version,
    profile: profile.name,
  };
}

async function runSmartTune(message) {
  createAudioEngine();
  const capture = captures.get(message.activeTabId);
  if (!capture) throw new Error("Start equalizing the active tab before analysis.");

  const analysisNode = audioContext.createAnalyser();
  analysisNode.fftSize = 4096;
  analysisNode.smoothingTimeConstant = 0.15;
  capture.source.connect(analysisNode);

  const binCount = analysisNode.frequencyBinCount;
  const accumulatedPower = new Float64Array(binCount);
  const snapshot = new Float32Array(binCount);
  const waveform = new Float32Array(analysisNode.fftSize);
  let waveformSquareSum = 0;
  let waveformSampleCount = 0;
  let waveformPeak = 0;
  const sampleCount = Math.ceil(
    SMART_TUNE_ANALYSIS_MS / SMART_TUNE_SAMPLE_INTERVAL_MS,
  );

  try {
    for (let sample = 0; sample < sampleCount; sample += 1) {
      await new Promise((resolve) => setTimeout(resolve, SMART_TUNE_SAMPLE_INTERVAL_MS));
      analysisNode.getFloatFrequencyData(snapshot);
      analysisNode.getFloatTimeDomainData(waveform);
      for (let index = 0; index < binCount; index += 1) {
        accumulatedPower[index] += 10 ** (snapshot[index] / 10);
      }
      for (const value of waveform) {
        waveformSquareSum += value * value;
        waveformPeak = Math.max(waveformPeak, Math.abs(value));
        waveformSampleCount += 1;
      }
    }
  } finally {
    capture.source.disconnect(analysisNode);
    analysisNode.disconnect();
  }

  const bands = [[20, 80], [80, 250], [250, 2000], [2000, 6000], [6000, 16000]];
  const bandDb = bands.map(([minimum, maximum]) => {
    let total = 0;
    let count = 0;
    for (let index = 1; index < binCount; index += 1) {
      const frequency = (index * audioContext.sampleRate) / analysisNode.fftSize;
      if (frequency >= minimum && frequency < maximum) {
        total += accumulatedPower[index] / sampleCount;
        count += 1;
      }
    }
    return 10 * Math.log10(Math.max(total / Math.max(count, 1), 1e-10));
  });

  if (Math.max(...bandDb) < -85) {
    throw new Error("The tab is too quiet. Play audio and try again.");
  }
  if (message.session && !message.session.active) {
    return { cancelled: true };
  }

  let bassPeakIndex = 1;
  const maximumBassIndex = Math.min(
    binCount - 1,
    Math.floor((250 * analysisNode.fftSize) / audioContext.sampleRate),
  );
  for (let index = 2; index <= maximumBassIndex; index += 1) {
    if (accumulatedPower[index] > accumulatedPower[bassPeakIndex]) bassPeakIndex = index;
  }
  const bassPeakHz = (bassPeakIndex * audioContext.sampleRate) / analysisNode.fftSize;
  const profile = classifySpectrumProfile(bandDb);
  const rms = Math.sqrt(waveformSquareSum / Math.max(1, waveformSampleCount));
  const rmsDb = 20 * Math.log10(Math.max(rms, 1e-6));
  const peakDb = 20 * Math.log10(Math.max(waveformPeak, 1e-6));
  const crestFactor = waveformPeak / Math.max(rms, 1e-6);
  const meanBandDb = bandDb.reduce((sum, value) => sum + value, 0) / bandDb.length;
  const features = [
    ...bandDb.map((value) => clamp((value - meanBandDb) / 18, -1, 1)),
    clamp((crestFactor - 1) / 10, 0, 1),
    clamp((peakDb + 30) / 30, 0, 1),
    clamp((rmsDb + 50) / 50, 0, 1),
  ];
  if (message.goal === "training") {
    return { features, profile, bandDb, bassPeakHz };
  }
  const recommendation = message.goal === "auto"
    ? createMlBassRecommendation(features, profile)
    : createSmartTuneRecommendation({
        goal: ["bass", "balanced", "voice"].includes(message.goal) ? message.goal : "bass",
        strength: message.strength,
        profile,
        bandDb,
        bassPeakHz,
      });

  const blend = clamp(Number(message.blend) || 1, 0.1, 1);
  recommendation.frequencies.forEach((frequency, index) =>
    modifyFilter({
      index,
      frequency: filters[index].frequency.value * (1 - blend) + frequency * blend,
      gain: filters[index].gain.value * (1 - blend) + recommendation.gains[index] * blend,
      q: filters[index].Q.value * (1 - blend) + recommendation.qs[index] * blend,
    }),
  );
  if (message.goal !== "auto" && Number.isFinite(recommendation.masterGainDb)) {
    const currentMasterDb = 20 * Math.log10(Math.max(outputGain.gain.value, 1e-6));
    const blendedMasterDb = currentMasterDb * (1 - blend) + recommendation.masterGainDb * blend;
    outputGain.gain.value = 10 ** (blendedMasterDb / 20);
    localStorage.setItem("GAIN", JSON.stringify(outputGain.gain.value));
  }
  await sendFullRefresh(message.activeTabId);
  return { profile, recommendation, bandDb, bassPeakHz };
}

function getMlTrainingExamples() {
  const examples = readJson(ML_TRAINING_EXAMPLES_KEY, []);
  return Array.isArray(examples) ? examples : [];
}

function getMlTrainingStatus() {
  return {
    exampleCount: getMlTrainingExamples().length,
    trained: Boolean(personalMlModel?.weights),
    trainedAt: personalMlModel?.trainedAt || null,
  };
}

async function captureMlTrainingExample(activeTabId) {
  if (liveSmartTuneSession?.active) {
    throw new Error("Stop Live Tune before recording a training example.");
  }
  const analysis = await runSmartTune({ activeTabId, goal: "training" });
  const examples = getMlTrainingExamples();
  examples.push({
    features: analysis.features,
    targetGains: filters.map((filter, index) =>
      clamp(filter.gain.value - SPEAKER_REFERENCE_PROFILE.gains[index], -12, 12),
    ),
    masterGain: outputGain.gain.value,
    capturedAt: Date.now(),
  });
  localStorage.setItem(ML_TRAINING_EXAMPLES_KEY, JSON.stringify(examples.slice(-24)));
  return getMlTrainingStatus();
}

function trainPersonalMlModel() {
  const examples = getMlTrainingExamples();
  if (examples.length < 6) {
    throw new Error(`Record ${6 - examples.length} more training example(s).`);
  }
  const inputSize = 9;
  const weights = Array.from({ length: FILTER_FREQUENCIES.length }, () =>
    Array(inputSize).fill(0),
  );
  const learningRate = 0.025;
  const regularization = 0.012;
  for (let epoch = 0; epoch < 1400; epoch += 1) {
    for (const example of examples) {
      const input = [...example.features, 1];
      weights.forEach((row, filterIndex) => {
        const prediction = row.reduce(
          (sum, weight, inputIndex) => sum + weight * input[inputIndex],
          0,
        );
        const error = prediction - example.targetGains[filterIndex];
        row.forEach((weight, inputIndex) => {
          row[inputIndex] -=
            (learningRate / examples.length) *
            (error * input[inputIndex] + regularization * weight);
        });
      });
    }
  }
  const sortedMasterGains = examples
    .map((example) => example.masterGain)
    .sort((left, right) => left - right);
  personalMlModel = {
    version: 1,
    trainedAt: Date.now(),
    exampleCount: examples.length,
    weights,
    preferredMasterGain:
      sortedMasterGains[Math.floor(sortedMasterGains.length / 2)],
  };
  localStorage.setItem(PERSONAL_ML_MODEL_KEY, JSON.stringify(personalMlModel));
  return getMlTrainingStatus();
}

function resetPersonalMlModel() {
  personalMlModel = null;
  localStorage.removeItem(ML_TRAINING_EXAMPLES_KEY);
  localStorage.removeItem(PERSONAL_ML_MODEL_KEY);
  return getMlTrainingStatus();
}

function notifyLiveSmartTuneStatus(error = "") {
  notifyPopup({
    type: "sendLiveSmartTuneStatus",
    active: Boolean(liveSmartTuneSession?.active),
    tabId: liveSmartTuneSession?.tabId ?? null,
    error,
  });
}

function stopLiveSmartTune(tabId = null) {
  if (!liveSmartTuneSession) return;
  if (tabId != null && liveSmartTuneSession.tabId !== tabId) return;
  liveSmartTuneSession.active = false;
  liveSmartTuneSession = null;
  notifyLiveSmartTuneStatus();
}

function startLiveSmartTune(tabId) {
  if (!smartTuneExperimentEnabled) {
    throw new Error("Enable experimental Smart Tune in Settings first.");
  }
  if (!captures.has(tabId)) {
    throw new Error("Start equalizing the active tab before Live Tune.");
  }
  stopLiveSmartTune();
  if (Number.isFinite(personalMlModel?.preferredMasterGain)) {
    outputGain.gain.value = clamp(personalMlModel.preferredMasterGain, 0.00316, 10);
    localStorage.setItem("GAIN", JSON.stringify(outputGain.gain.value));
  }
  const session = { active: true, tabId, iterations: 0 };
  liveSmartTuneSession = session;
  notifyLiveSmartTuneStatus();

  void (async () => {
    try {
      while (
        session.active &&
        liveSmartTuneSession === session &&
        captures.has(tabId)
      ) {
        await runSmartTune({
          activeTabId: tabId,
          goal: "auto",
          strength: 70,
          blend: session.iterations === 0 ? 0.85 : 0.52,
          session,
        });
        session.iterations += 1;
      }
    } catch (error) {
      if (liveSmartTuneSession === session) {
        liveSmartTuneSession = null;
        session.active = false;
        notifyLiveSmartTuneStatus(error.message || String(error));
      }
      return;
    }
    if (liveSmartTuneSession === session) {
      liveSmartTuneSession = null;
      notifyLiveSmartTuneStatus();
    }
  })();
  return { active: true };
}

async function sendStorageMessage(message) {
  const response = await chrome.runtime.sendMessage({
    ...message,
    target: "serviceWorker",
  });
  if (response?.error) throw new Error(response.error);
  return response;
}

async function getPresets() {
  return (await sendStorageMessage({ type: "storageGetPresets" })) || {};
}

async function savePreset(name, preset) {
  return sendStorageMessage({
    type: "storageSavePreset",
    name,
    preset,
  });
}

async function startCapture(message) {
  createAudioEngine();
  const tabId = message.tab.id;

  if (captures.has(tabId)) {
    return { streaming: true, alreadyCapturing: true };
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: message.streamId,
      },
    },
    video: false,
  });

  const source = audioContext.createMediaStreamSource(stream);
  source.connect(preGain);
  captures.set(tabId, { stream, source, tab: message.tab });
  stream.getAudioTracks()[0]?.addEventListener("ended", () => {
    if (captures.get(tabId)?.stream === stream) {
      captures.delete(tabId);
      sendFullRefresh();
    }
  });
  await audioContext.resume();
  await sendFullRefresh(tabId);
  return { streaming: true };
}

function stopCapture(tabId) {
  const capture = captures.get(tabId);
  if (!capture) return;
  stopLiveSmartTune(tabId);
  capture.source.disconnect();
  for (const track of capture.stream.getTracks()) track.stop();
  captures.delete(tabId);
  if (captures.size === 0) audioContext?.suspend();
}

function currentTabStatus(activeTabId = lastActiveTabId) {
  lastActiveTabId = activeTabId;
  const streaming = activeTabId != null && captures.has(activeTabId);
  notifyPopup({
    type: "sendCurrentTabStatus",
    streaming,
  });
  return { streaming };
}

async function sendFullRefresh(activeTabId = lastActiveTabId) {
  createAudioEngine();
  notifyPopup({
    type: "sendWorkspaceStatus",
    eqFilters: filters.map((filter) => ({
      frequency: filter.frequency.value,
      gain: filter.gain.value,
      type: filter.type,
      q: filter.Q.value,
    })),
    streams: [...captures.values()].map((capture) => capture.tab),
    gain: outputGain.gain.value,
  });
  notifyPopup({ type: "sendSampleRate", Fs: audioContext.sampleRate });
  notifyPopup({ type: "sendPresets", presets: await getPresets() });
  notifyPopup({
    type: "sendLiveSmartTuneStatus",
    active: Boolean(
      liveSmartTuneSession?.active &&
      liveSmartTuneSession.tabId === activeTabId
    ),
    tabId: liveSmartTuneSession?.tabId ?? null,
  });
  return currentTabStatus(activeTabId);
}

async function handleMessage(message) {
  switch (message.type) {
    case "startCapture":
      return startCapture(message);
    case "stopCapture":
      stopCapture(message.tabId);
      await sendFullRefresh(message.tabId);
      return { streaming: false };
    case "getCaptureStatus":
      return { streaming: captures.has(message.tabId) };
    case "disconnectTab":
      stopCapture(message.tab.id);
      await sendFullRefresh();
      break;
    case "getCurrentTabStatus":
      return currentTabStatus(message.activeTabId);
    case "getWorkspaceStatus":
    case "getFullRefresh":
      return sendFullRefresh(message.activeTabId);
    case "smartTune":
      return runSmartTune(message);
    case "setSmartTuneEnabled":
      smartTuneExperimentEnabled = Boolean(message.enabled);
      localStorage.setItem("EXPERIMENTAL_SMART_TUNE", String(smartTuneExperimentEnabled));
      if (!smartTuneExperimentEnabled) stopLiveSmartTune();
      return { enabled: smartTuneExperimentEnabled };
    case "toggleLiveSmartTune":
      if (message.on) return startLiveSmartTune(message.activeTabId);
      stopLiveSmartTune(message.activeTabId);
      return { active: false };
    case "getLiveSmartTuneStatus":
      return {
        active: Boolean(
          liveSmartTuneSession?.active &&
          liveSmartTuneSession.tabId === message.activeTabId
        ),
      };
    case "getMlTrainingStatus":
      return getMlTrainingStatus();
    case "captureMlTrainingExample":
      return captureMlTrainingExample(message.activeTabId);
    case "trainPersonalMlModel":
      return trainPersonalMlModel();
    case "resetPersonalMlModel":
      return resetPersonalMlModel();
    case "modifyFilter":
      modifyFilter(message);
      break;
    case "modifyGain":
      createAudioEngine();
      outputGain.gain.value = clamp(Number(message.gain), 0.00316, 10);
      localStorage.setItem("GAIN", JSON.stringify(outputGain.gain.value));
      break;
    case "resetFilter":
      modifyFilter({
        index: message.index,
        frequency: FILTER_FREQUENCIES[message.index],
        gain: 0,
        q: FILTER_QS[message.index],
      });
      break;
    case "resetFilters":
      FILTER_FREQUENCIES.forEach((frequency, index) =>
        modifyFilter({ index, frequency, gain: 0, q: FILTER_QS[index] }),
      );
      createAudioEngine();
      outputGain.gain.value = 1;
      localStorage.setItem("GAIN", "1");
      await sendFullRefresh();
      break;
    case "preset": {
      createAudioEngine();
      let preset;
      if (message.preset === "bassBoost") {
        preset = {
          frequencies: [...FILTER_FREQUENCIES],
          gains: FILTER_FREQUENCIES.map(() => 0),
          qs: [...FILTER_QS],
        };
        preset.frequencies[0] = 340;
        preset.gains[0] = 5;
      } else {
        preset = (await getPresets())[message.preset];
      }
      if (preset) {
        preset.frequencies.forEach((frequency, index) =>
          modifyFilter({
            index,
            frequency,
            gain: preset.gains[index],
            q: preset.qs[index],
          }),
        );
        await sendFullRefresh();
      }
      break;
    }
    case "savePreset":
      createAudioEngine();
      await savePreset(message.preset, {
        frequencies: filters.map((filter) => filter.frequency.value),
        gains: filters.map((filter) => filter.gain.value),
        qs: filters.map((filter) => filter.Q.value),
      });
      await sendFullRefresh();
      break;
    case "deletePreset":
      await sendStorageMessage({
        type: "storageDeletePreset",
        name: message.preset,
      });
      await sendFullRefresh();
      break;
    case "importPresets":
      await Promise.all(
        Object.entries(message.presets || {}).map(([name, preset]) =>
          savePreset(name, preset),
        ),
      );
      await sendFullRefresh();
      break;
    case "exportPresets": {
      const presets = await getPresets();
      const blob = new Blob([JSON.stringify(presets, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "LakoToneEQ-Presets.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      break;
    }
    case "getFFT":
      createAudioEngine();
      if (!analyser) {
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 8192;
        analyser.smoothingTimeConstant = 0.5;
        safetyClipper.connect(analyser);
        return { type: "fft", fft: [] };
      }
      const values = new Float32Array(analyser.frequencyBinCount);
      analyser.getFloatFrequencyData(values);
      return { type: "fft", fft: Array.from(values) };
  }
  return undefined;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.target !== "offscreen") return;
  handleMessage(message)
    .then(sendResponse)
    .catch((error) => {
      console.error(error);
      sendResponse({ error: error.message || String(error) });
    });
  return true;
});
