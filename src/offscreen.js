const FILTER_FREQUENCIES = [
  20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240, 20480,
];
const FILTER_QS = Array(FILTER_FREQUENCIES.length).fill(0.7071);
let audioContext = null;
let preGain = null;
let outputGain = null;
let analyser = null;
let filters = [];
const captures = new Map();
let lastActiveTabId = null;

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
  outputGain = audioContext.createGain();
  outputGain.gain.value = clamp(readJson("GAIN", 1), 0.00316, 10);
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
  for (const filter of filters) filter.disconnect();

  let previous = preGain;
  for (const filter of filters) {
    if (filter.gain.value !== 0) {
      previous.connect(filter);
      previous = filter;
    }
  }
  previous.connect(outputGain);
  outputGain.disconnect();
  outputGain.connect(audioContext.destination);
  if (analyser) outputGain.connect(analyser);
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
        outputGain.connect(analyser);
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
