"use strict";

/**
 * LakoTone EQ popup controller.
 *
 * This is a clean reconstruction of the original minified popup bundle.
 * It intentionally uses descriptive names and browser-native SVG instead of
 * the bundled Snap.svg dependency.
 */

const GRAPH_WIDTH = 520;
const GRAPH_HEIGHT = 230;
const GAIN_GRAPH_WIDTH = 58;
const GAIN_RAIL_X = 38;
const GRAPH_TOP_PADDING = 8;
const GRAPH_BOTTOM_PADDING = 27;
const GRAPH_PLOT_BOTTOM = GRAPH_HEIGHT - GRAPH_BOTTOM_PADDING;
const FREQUENCY_LABEL_Y = GRAPH_HEIGHT - 7;
const FILTER_HANDLE_RADIUS = 4;
const MIN_FILTER_GAIN_DB = -30;
const MAX_FILTER_GAIN_DB = 30;
const MIN_DISPLAY_GAIN_DB = -30;
const MAX_DISPLAY_GAIN_DB = 10;
const MAX_GRAPH_FREQUENCY = 22050;
const DEFAULT_FREQUENCIES = [
  20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240, 20480,
];
const DEFAULT_Q = 0.7071;
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const VISUALIZER_STORAGE_KEY = "SHOW_VISUALIZER";
const LAST_TAB_STORAGE_KEY = "last-tab";
const AUTO_START_STORAGE_KEY = "AUTO_START_AFTER_CONSENT";
const CAPTURE_CONSENT_STORAGE_KEY = "CAPTURE_CONSENT_VERSION";
const CAPTURE_CONSENT_VERSION = "1";
const SMART_TUNE_ENABLED_STORAGE_KEY = "EXPERIMENTAL_SMART_TUNE";

const COLORS = {
  background: "#0B0F14",
  grid: "#65758B",
  peak: "#5EEAD4",
  shelf: "#A78BFA",
  response: "#E2E8F0",
  spectrum: "#38BDF8",
};

const elements = {};
let sampleRate = 44100;
let filters = [];
let masterGain = 1;
let currentTabIsStreaming = false;
let spectrumElement = null;
let spectrumRequestPending = false;
let visualizerFrame = null;
let activeDrag = null;
let responseAudioContext = null;
let responseAudioContextSampleRate = 0;
let liveSmartTuneActive = false;

document.addEventListener("DOMContentLoaded", () => void initializePopup());
chrome.runtime.onMessage.addListener(handleRuntimeMessage);

async function initializePopup() {
  cacheElements();
  bindInterfaceEvents();
  updateVisualizerButton();
  restoreSmartTuneSettings();
  restoreSelectedSection();

  await sendMessage({ type: "onPopupOpen" });
  const status = await sendMessage({ type: "getFullRefresh" });
  await refreshMlTrainingStatus();

  updateConsentInterface();
  if (hasCaptureConsent() && autoStartIsEnabled() && !status?.streaming) {
    await startEqualizingCurrentTab();
  }
}

function cacheElements() {
  elements.equalizerSvg = document.getElementById("eqSvg");
  elements.gainSvg = document.getElementById("gainSvg");
  elements.currentTabButton = document.getElementById("eqTabButton");
  elements.activeTabs = document.getElementById("eqTabList");
  elements.presetName = document.getElementById("presetNameInput");
  elements.presetButtons = document.getElementById("userPresetSpan");
  elements.importFile = document.getElementById("importPresetsFile");
  elements.visualizerButton = document.getElementById("vizButton");
  elements.notification = document.getElementById("requiresProDiv");
  elements.autoStartCheckbox = document.getElementById("autoStartCheckbox");
  elements.autoStartSettingsCheckbox = document.getElementById("autoStartSettingsCheckbox");
  elements.captureDisclosure = document.querySelector(".capture-disclosure");
  elements.smartTuneEnabled = document.getElementById("smartTuneEnabled");
  elements.liveSmartTuneButton = document.getElementById("liveSmartTuneButton");
  elements.mlTrainingTab = document.getElementById("tab-5");
  elements.mlTrainingTabLabel = document.getElementById("mlTrainingTabLabel");
  elements.mlTrainingCount = document.getElementById("mlTrainingCount");
  elements.mlTrainingStatus = document.getElementById("mlTrainingStatus");
  elements.captureMlExampleButton = document.getElementById("captureMlExampleButton");
  elements.trainPersonalModelButton = document.getElementById("trainPersonalModelButton");
  elements.resetPersonalModelButton = document.getElementById("resetPersonalModelButton");
}

function bindInterfaceEvents() {
  document
    .getElementById("resetFiltersButton")
    .addEventListener("click", () => {
      elements.presetName.value = "";
      sendMessage({ type: "resetFilters" });
    });

  document.getElementById("bassBoostButton").addEventListener("click", () => {
    elements.presetName.value = "";
    sendMessage({ type: "preset", preset: "bassBoost" });
  });

  document
    .getElementById("savePresetButton")
    .addEventListener("click", saveCurrentPreset);
  document
    .getElementById("deletePresetButton")
    .addEventListener("click", deleteSelectedPreset);
  document
    .getElementById("exportPresetsButton")
    .addEventListener("click", () => sendMessage({ type: "exportPresets" }));
  document
    .getElementById("importPresetsButton")
    .addEventListener("click", () => elements.importFile.click());
  elements.importFile.addEventListener("change", importPresetFiles);
  elements.presetName.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void saveCurrentPreset();
    }
  });

  elements.visualizerButton.addEventListener("click", toggleVisualizer);
  elements.currentTabButton.addEventListener("click", () => {
    if (currentTabIsStreaming) {
      sendMessage({ type: "eqTab", on: false });
    } else {
      localStorage.setItem(CAPTURE_CONSENT_STORAGE_KEY, CAPTURE_CONSENT_VERSION);
      localStorage.setItem(
        AUTO_START_STORAGE_KEY,
        String(elements.autoStartCheckbox.checked),
      );
      updateConsentInterface();
      startEqualizingCurrentTab();
    }
  });
  elements.autoStartCheckbox.addEventListener("change", () => {
    setAutoStartPreference(elements.autoStartCheckbox.checked);
  });
  elements.autoStartSettingsCheckbox.addEventListener("change", () => {
    setAutoStartPreference(elements.autoStartSettingsCheckbox.checked);
  });
  elements.smartTuneEnabled.addEventListener("change", () => {
    const enabled = elements.smartTuneEnabled.checked;
    localStorage.setItem(
      SMART_TUNE_ENABLED_STORAGE_KEY,
      String(enabled),
    );
    sendMessage({ type: "setSmartTuneEnabled", enabled });
    updateSmartTuneAvailability();
  });
  elements.liveSmartTuneButton.addEventListener("click", toggleLiveSmartTune);
  elements.captureMlExampleButton.addEventListener("click", captureMlTrainingExample);
  elements.trainPersonalModelButton.addEventListener("click", trainPersonalModel);
  elements.resetPersonalModelButton.addEventListener("click", resetPersonalModel);

  for (const radio of document.querySelectorAll('input[name="tab-group"]')) {
    radio.addEventListener("change", () => {
      if (radio.checked) localStorage.setItem(LAST_TAB_STORAGE_KEY, radio.id);
      updateSmartTuneAvailability();
    });
  }

  window.addEventListener("pointermove", handlePointerMove);
  window.addEventListener("pointerup", finishPointerDrag);

  if (window.innerWidth > 1000) {
    document.getElementById("fullscreen-link").style.display = "none";
  }
}

function restoreSelectedSection() {
  const savedTabId = localStorage.getItem(LAST_TAB_STORAGE_KEY);
  document.getElementById(savedTabId)?.click();
}

function handleRuntimeMessage(message) {
  switch (message.type) {
    case "sendCurrentTabStatus":
      updateCurrentTabButton(Boolean(message.streaming));
      break;
    case "sendWorkspaceStatus":
      updateWorkspace(message);
      break;
    case "sendSampleRate":
      sampleRate = Number(message.Fs) || sampleRate;
      renderEqualizer();
      break;
    case "sendPresets":
      renderPresetButtons(message.presets || {});
      break;
    case "sendLiveSmartTuneStatus":
      updateLiveSmartTuneStatus(Boolean(message.active));
      if (message.error) showNotification(message.error);
      break;
    case "captureError":
      showNotification(message.message || "This tab cannot be captured.");
      updateCurrentTabButton(false);
      break;
  }
}

function updateWorkspace(workspace) {
  filters = (workspace.eqFilters || []).map((filter) => ({
    frequency: Number(filter.frequency),
    gain: Number(filter.gain),
    q: Number(filter.q),
    type: filter.type,
  }));
  masterGain = Number(workspace.gain) || 1;
  renderEqualizer();
  renderActiveTabs(workspace.streams || []);
}

function updateCurrentTabButton(isStreaming) {
  currentTabIsStreaming = isStreaming;
  elements.currentTabButton.textContent = isStreaming
    ? "Stop equalizing this tab"
    : hasCaptureConsent()
      ? "Equalize current tab"
      : "Allow & equalize current tab";
  updateSmartTuneAvailability();
}

function restoreSmartTuneSettings() {
  elements.smartTuneEnabled.checked =
    localStorage.getItem(SMART_TUNE_ENABLED_STORAGE_KEY) === "true";
  updateSmartTuneAvailability();
}

function updateSmartTuneAvailability() {
  if (!elements.liveSmartTuneButton) return;
  const enabled = elements.smartTuneEnabled.checked;
  const equalizerPageIsOpen = document.getElementById("tab-1").checked;
  elements.mlTrainingTab.disabled = !enabled;
  elements.mlTrainingTabLabel.hidden = !enabled;
  if (!enabled && elements.mlTrainingTab.checked) document.getElementById("tab-1").click();
  elements.liveSmartTuneButton.hidden = !enabled || !equalizerPageIsOpen;
  elements.liveSmartTuneButton.disabled = !currentTabIsStreaming;
  elements.captureMlExampleButton.disabled = !enabled || !currentTabIsStreaming || liveSmartTuneActive;
}

async function toggleLiveSmartTune() {
  if (elements.liveSmartTuneButton.disabled) return;
  elements.liveSmartTuneButton.disabled = true;
  const response = await sendMessage({
    type: "toggleLiveSmartTune",
    on: !liveSmartTuneActive,
  });
  if (response?.error) {
    showNotification(response.error);
    updateSmartTuneAvailability();
  } else {
    updateLiveSmartTuneStatus(Boolean(response?.active));
  }
}

function updateLiveSmartTuneStatus(active) {
  liveSmartTuneActive = active;
  elements.liveSmartTuneButton.textContent = active
    ? "Stop Live Tune"
    : "Start Live Tune";
  elements.liveSmartTuneButton.classList.toggle("running", active);
  elements.liveSmartTuneButton.disabled = !currentTabIsStreaming;
  updateSmartTuneAvailability();
}

async function refreshMlTrainingStatus(status = null) {
  status ||= await sendMessage({ type: "getMlTrainingStatus" });
  if (!status || status.error) return;
  const count = Number(status.exampleCount) || 0;
  elements.mlTrainingCount.textContent = `${count} / 6 examples`;
  elements.trainPersonalModelButton.disabled = count < 6;
  elements.mlTrainingStatus.classList.toggle("ready", Boolean(status.trained));
  elements.mlTrainingStatus.textContent = status.trained
    ? `Personal model ready · trained from ${count} local examples. Master is learned as one stable preference.`
    : count >= 6
      ? "Enough examples collected. Train the personal model now."
      : "Audio is never stored. Play music and collect examples from different songs and volume levels.";
}

async function captureMlTrainingExample() {
  elements.captureMlExampleButton.disabled = true;
  elements.mlTrainingStatus.textContent = "Listening for 0.6 seconds… keep the music playing.";
  const response = await sendMessage({ type: "captureMlTrainingExample" });
  if (response?.error) showNotification(response.error);
  else await refreshMlTrainingStatus(response);
  updateSmartTuneAvailability();
}

async function trainPersonalModel() {
  elements.trainPersonalModelButton.disabled = true;
  elements.mlTrainingStatus.textContent = "Training locally…";
  const response = await sendMessage({ type: "trainPersonalMlModel" });
  if (response?.error) showNotification(response.error);
  else await refreshMlTrainingStatus(response);
}

async function resetPersonalModel() {
  const response = await sendMessage({ type: "resetPersonalMlModel" });
  if (response?.error) showNotification(response.error);
  else await refreshMlTrainingStatus(response);
}

function hasCaptureConsent() {
  return localStorage.getItem(CAPTURE_CONSENT_STORAGE_KEY) === CAPTURE_CONSENT_VERSION;
}

function autoStartIsEnabled() {
  return localStorage.getItem(AUTO_START_STORAGE_KEY) !== "false";
}

function updateConsentInterface() {
  const autoStartEnabled = autoStartIsEnabled();
  elements.autoStartCheckbox.checked = autoStartEnabled;
  elements.autoStartSettingsCheckbox.checked = autoStartEnabled;
  elements.captureDisclosure.classList.toggle(
    "consent-complete",
    hasCaptureConsent(),
  );
  updateCurrentTabButton(currentTabIsStreaming);
}

function setAutoStartPreference(enabled) {
  localStorage.setItem(AUTO_START_STORAGE_KEY, String(enabled));
  elements.autoStartCheckbox.checked = enabled;
  elements.autoStartSettingsCheckbox.checked = enabled;
}

function startEqualizingCurrentTab() {
  return sendMessage({ type: "eqTab", on: true });
}

function renderEqualizer() {
  if (!elements.equalizerSvg || !elements.gainSvg) return;
  clearSvg(elements.equalizerSvg);
  clearSvg(elements.gainSvg);

  configureSvg(elements.equalizerSvg, GRAPH_WIDTH, GRAPH_HEIGHT);
  configureSvg(elements.gainSvg, GAIN_GRAPH_WIDTH, GRAPH_HEIGHT);
  drawFrequencyGrid();
  drawMasterGainControl();

  filters.forEach((filter, index) => {
    drawFilterResponse(filter);
    drawFilterHandle(filter, index);
  });

  if (visualizerIsEnabled()) requestSpectrumFrame();
}

function configureSvg(svg, width, height) {
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("width", width);
  svg.setAttribute("height", height);
  svg.style.background = COLORS.background;
}

function clearSvg(svg) {
  svg.replaceChildren();
  spectrumElement = null;
}

function createSvgElement(tagName, attributes = {}) {
  const element = document.createElementNS(SVG_NAMESPACE, tagName);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, String(value));
  }
  return element;
}

function drawFrequencyGrid() {
  elements.equalizerSvg.append(
    createSvgElement("rect", {
      x: 0,
      y: 0,
      width: GRAPH_WIDTH,
      height: GRAPH_HEIGHT,
      fill: COLORS.background,
    }),
  );

  for (let frequency = 5; frequency < MAX_GRAPH_FREQUENCY; frequency *= 2) {
    const x = frequencyToGraphX(frequency);
    appendLine(elements.equalizerSvg, x, 0, x, 11, 1);
    appendLine(elements.equalizerSvg, x, GRAPH_PLOT_BOTTOM, x, GRAPH_PLOT_BOTTOM + 6, 0.7);
    appendLine(elements.equalizerSvg, x, GRAPH_HEIGHT / 2 - 10, x, GRAPH_HEIGHT / 2 + 10, 0.25);
    if (frequency >= 20) {
      const textAnchor = x > GRAPH_WIDTH - 35 ? "end" : "middle";
      appendText(
        elements.equalizerSvg,
        x,
        FREQUENCY_LABEL_Y,
        String(Math.round(frequency)),
        { "text-anchor": textAnchor, "dominant-baseline": "auto" },
      );
    }
  }

  for (let gain = MIN_FILTER_GAIN_DB; gain <= MAX_FILTER_GAIN_DB; gain += 5) {
    const y = gainDbToGraphY(gain);
    appendLine(elements.equalizerSvg, 0, y, 5, y, gain === 0 ? 0.8 : 0.35);
    if (gain === MIN_FILTER_GAIN_DB || gain === 0 || gain === MAX_FILTER_GAIN_DB) {
      const labelY = clamp(y, GRAPH_TOP_PADDING, GRAPH_PLOT_BOTTOM);
      appendText(elements.equalizerSvg, 7, labelY, gain > 0 ? `+${gain}` : `${gain}`, {
        "dominant-baseline": "middle",
        "font-size": 8,
      });
    }
  }
}

function appendLine(svg, x1, y1, x2, y2, opacity) {
  svg.append(
    createSvgElement("line", {
      x1,
      y1,
      x2,
      y2,
      stroke: COLORS.grid,
      "stroke-opacity": opacity,
    }),
  );
}

function appendText(svg, x, y, value, extraAttributes = {}) {
  const text = createSvgElement("text", {
    x,
    y,
    fill: COLORS.grid,
    "font-size": 10,
    ...extraAttributes,
  });
  text.textContent = value;
  svg.append(text);
  return text;
}

function drawMasterGainControl() {
  appendLine(
    elements.gainSvg,
    GAIN_RAIL_X,
    displayGainDbToY(MIN_DISPLAY_GAIN_DB),
    GAIN_RAIL_X,
    displayGainDbToY(MAX_DISPLAY_GAIN_DB),
    0.5,
  );

  for (let gain = MIN_DISPLAY_GAIN_DB; gain <= MAX_DISPLAY_GAIN_DB; gain += 10) {
    const y = displayGainDbToY(gain);
    appendLine(elements.gainSvg, GAIN_RAIL_X - 4, y, GAIN_RAIL_X + 4, y, gain === 0 ? 1 : 0.65);
    appendText(elements.gainSvg, GAIN_RAIL_X - 9, y, gain > 0 ? `+${gain}` : String(gain), {
      "dominant-baseline": "middle",
      "text-anchor": "end",
      "font-size": 8,
    });
  }

  const line = createSvgElement("line", {
    x1: GAIN_RAIL_X - 9,
    x2: GAIN_RAIL_X + 9,
    y1: displayGainDbToY(linearGainToDisplayDb(masterGain)),
    y2: displayGainDbToY(linearGainToDisplayDb(masterGain)),
    stroke: COLORS.grid,
    class: "gainLine",
  });
  line.addEventListener("pointerdown", (event) => {
    activeDrag = { kind: "gain" };
    line.setPointerCapture?.(event.pointerId);
  });
  elements.gainSvg.append(line);

  appendText(
    elements.gainSvg,
    GAIN_RAIL_X,
    FREQUENCY_LABEL_Y,
    "MASTER",
    {
      "text-anchor": "middle",
      "font-size": 8,
      "font-weight": 700,
      "letter-spacing": 0.7,
    },
  );
}

function drawFilterHandle(filter, index) {
  const circle = createSvgElement("circle", {
    cx: clamp(
      frequencyToGraphX(filter.frequency),
      FILTER_HANDLE_RADIUS,
      GRAPH_WIDTH - FILTER_HANDLE_RADIUS,
    ),
    cy: gainDbToGraphY(filter.gain),
    r: FILTER_HANDLE_RADIUS,
    fill: filter.type === "peaking" ? COLORS.peak : COLORS.shelf,
    stroke: filter.type === "peaking" ? COLORS.peak : COLORS.shelf,
    class: "filterDot",
    "data-filter-index": index,
  });

  circle.addEventListener("pointerdown", (event) => {
    activeDrag = {
      kind: "filter",
      index,
      startY: event.clientY,
      startQ: filters[index].q,
    };
    circle.setPointerCapture?.(event.pointerId);
  });
  circle.addEventListener("dblclick", () => {
    resetOneFilter(index);
  });
  elements.equalizerSvg.append(circle);
}

function drawFilterResponse(filter) {
  const responseContext = getResponseAudioContext();
  const node = responseContext.createBiquadFilter();
  node.type = filter.type;
  node.frequency.value = Math.min(filter.frequency, sampleRate / 2);
  node.gain.value = filter.gain;
  node.Q.value = filter.q;

  const pointCount = 300;
  const frequencies = new Float32Array(pointCount);
  const magnitudes = new Float32Array(pointCount);
  const phases = new Float32Array(pointCount);
  for (let index = 0; index < pointCount; index += 1) {
    const x = (index / (pointCount - 1)) * GRAPH_WIDTH;
    // Sampling below the minimum draggable frequency is intentional. It lets
    // shelf filters reach their full plateau when their handle is at 5 Hz.
    frequencies[index] = Math.min(
      sampleRate / 2,
      Math.max(0.01, graphXToFrequency(x)),
    );
  }
  node.getFrequencyResponse(frequencies, magnitudes, phases);

  const points = [];
  for (let index = 0; index < pointCount; index += 1) {
    const gainDb = 20 * Math.log10(Math.max(magnitudes[index], 1e-6));
    points.push(
      `${(index / (pointCount - 1)) * GRAPH_WIDTH},${gainDbToGraphY(gainDb)}`,
    );
  }

  elements.equalizerSvg.append(
    createSvgElement("polyline", {
      points: points.join(" "),
      fill: "none",
      stroke: filter.type === "peaking" ? COLORS.peak : COLORS.shelf,
      "stroke-opacity": 0.6,
      "pointer-events": "none",
    }),
  );
}

function getResponseAudioContext() {
  if (
    !responseAudioContext ||
    responseAudioContextSampleRate !== sampleRate
  ) {
    responseAudioContext = new OfflineAudioContext(1, 1, sampleRate);
    responseAudioContextSampleRate = sampleRate;
  }
  return responseAudioContext;
}

function handlePointerMove(event) {
  if (!activeDrag) return;

  if (activeDrag.kind === "gain") {
    const point = pointerPositionInSvg(event, elements.gainSvg);
    const displayDb = clamp(yToDisplayGainDb(point.y), MIN_DISPLAY_GAIN_DB, MAX_DISPLAY_GAIN_DB);
    masterGain = displayDbToLinearGain(displayDb);
    sendMessage({ type: "modifyGain", gain: masterGain });
    renderEqualizer();
    return;
  }

  const filter = filters[activeDrag.index];
  if (!filter) return;

  if (event.shiftKey) {
    filter.q = clamp(
      activeDrag.startQ + (activeDrag.startY - event.clientY) / 10,
      0.2,
      11,
    );
  } else {
    const point = pointerPositionInSvg(event, elements.equalizerSvg);
    filter.frequency = clamp(graphXToFrequency(point.x), 5, 20000);
    filter.gain = clamp(
      graphYToGainDb(point.y),
      MIN_FILTER_GAIN_DB,
      MAX_FILTER_GAIN_DB,
    );
  }

  sendFilterUpdate(activeDrag.index);
  renderEqualizer();
}

function finishPointerDrag() {
  if (!activeDrag) return;
  if (activeDrag.kind === "filter") {
    const filter = filters[activeDrag.index];
    sendMessage({
      type: "filterUpdated",
      filterType: filter.type,
      frequency: filter.frequency,
      gain: filter.gain,
      q: filter.q,
    });
  } else {
    sendMessage({ type: "gainUpdated", gain: masterGain });
  }
  activeDrag = null;
}

function pointerPositionInSvg(event, svg) {
  const rectangle = svg.getBoundingClientRect();
  const viewBox = svg.viewBox.baseVal;
  return {
    x: ((event.clientX - rectangle.left) / rectangle.width) * viewBox.width,
    y: ((event.clientY - rectangle.top) / rectangle.height) * viewBox.height,
  };
}

function sendFilterUpdate(index) {
  const filter = filters[index];
  sendMessage({
    type: "modifyFilter",
    index,
    frequency: filter.frequency,
    gain: filter.gain,
    q: filter.q,
  });
}

function resetOneFilter(index) {
  const filter = filters[index];
  if (!filter) return;
  filter.frequency = DEFAULT_FREQUENCIES[index];
  filter.gain = 0;
  filter.q = DEFAULT_Q;
  sendMessage({ type: "resetFilter", index });
  renderEqualizer();
}

function renderActiveTabs(tabs) {
  elements.activeTabs.replaceChildren();
  if (tabs.length === 0) {
    elements.activeTabs.textContent =
      "No tabs active. Click 'EQ This Tab' below to activate this tab.";
    return;
  }

  const table = document.createElement("table");
  for (const tab of tabs) {
    const row = document.createElement("tr");
    const actionCell = document.createElement("td");
    const titleCell = document.createElement("td");
    const stopButton = document.createElement("button");
    stopButton.textContent = "Stop EQing";
    stopButton.addEventListener("click", () =>
      sendMessage({ type: "disconnectTab", tab }),
    );

    if (tab.favIconUrl) {
      const icon = document.createElement("img");
      icon.className = "tabFavIcon";
      icon.src = tab.favIconUrl;
      icon.alt = "";
      stopButton.append(icon);
    }

    titleCell.textContent = String(tab.title || "Untitled tab").slice(0, 45);
    actionCell.append(stopButton);
    row.append(actionCell, titleCell);
    table.append(row);
  }
  elements.activeTabs.append(table);
}

function renderPresetButtons(presets) {
  elements.presetButtons.replaceChildren();
  for (const presetName of Object.keys(presets).sort()) {
    const button = document.createElement("button");
    button.textContent = presetName;
    button.addEventListener("click", () => {
      elements.presetName.value = presetName;
      sendMessage({ type: "preset", preset: presetName });
    });
    elements.presetButtons.append(button);
  }
}

async function saveCurrentPreset() {
  const presetName = elements.presetName.value.trim();
  if (!presetName) {
    showNotification("Type a name in the Preset Name box, then click Save Preset.");
    elements.presetName.focus();
    return;
  }
  const response = await sendMessage({ type: "savePreset", preset: presetName });
  if (response?.error) {
    showNotification(`Could not save preset: ${response.error}`);
    return;
  }
  showNotification(`Preset “${presetName}” saved.`, "success");
}

async function deleteSelectedPreset() {
  const presetName = elements.presetName.value.trim();
  if (!presetName) return;
  const response = await sendMessage({
    type: "deletePreset",
    preset: presetName,
  });
  if (response?.error) {
    showNotification(`Could not delete preset: ${response.error}`);
    return;
  }
  elements.presetName.value = "";
  showNotification(`Preset “${presetName}” deleted.`, "success");
}

async function importPresetFiles() {
  for (const file of elements.importFile.files) {
    try {
      const presets = JSON.parse(await file.text());
      if (!presets || typeof presets !== "object" || Array.isArray(presets)) {
        throw new Error("The file does not contain a preset object.");
      }
      await sendMessage({ type: "importPresets", presets });
    } catch (error) {
      showNotification(`Could not import presets: ${error.message}`);
    }
  }
  elements.importFile.value = "";
}

function toggleVisualizer() {
  localStorage.setItem(
    VISUALIZER_STORAGE_KEY,
    String(!visualizerIsEnabled()),
  );
  updateVisualizerButton();
  if (visualizerIsEnabled()) {
    requestSpectrumFrame();
  } else {
    cancelAnimationFrame(visualizerFrame);
    spectrumElement?.remove();
    spectrumElement = null;
  }
}

function visualizerIsEnabled() {
  return localStorage.getItem(VISUALIZER_STORAGE_KEY) !== "false";
}

function updateVisualizerButton() {
  elements.visualizerButton?.classList.toggle("on", visualizerIsEnabled());
}

async function requestSpectrumFrame() {
  if (!visualizerIsEnabled() || spectrumRequestPending) return;
  spectrumRequestPending = true;
  try {
    const response = await sendMessage({ type: "getFFT" });
    drawSpectrum(response?.fft || []);
  } finally {
    spectrumRequestPending = false;
    visualizerFrame = requestAnimationFrame(requestSpectrumFrame);
  }
}

function drawSpectrum(values) {
  spectrumElement?.remove();
  spectrumElement = null;
  if (!elements.equalizerSvg || values.length === 0) return;

  const points = [];
  for (let index = 0; index < values.length; index += 1) {
    const frequency = (index * sampleRate) / (values.length * 2);
    if (frequency < 10) continue;
    if (frequency > MAX_GRAPH_FREQUENCY) break;
    const normalizedLevel = clamp((values[index] + 100) / 100, 0, 1);
    points.push(
      `${frequencyToGraphX(frequency)},${clamp(
        GRAPH_HEIGHT * (1 - normalizedLevel),
        GRAPH_TOP_PADDING,
        GRAPH_PLOT_BOTTOM,
      )}`,
    );
  }

  spectrumElement = createSvgElement("polyline", {
    points: points.join(" "),
    fill: "none",
    stroke: COLORS.spectrum,
    "stroke-opacity": 0.75,
    "pointer-events": "none",
  });
  elements.equalizerSvg.append(spectrumElement);
}

function showNotification(message, kind = "error") {
  elements.notification.textContent = message;
  elements.notification.classList.toggle("success", kind === "success");
  elements.notification.classList.add("show");
  window.setTimeout(
    () => elements.notification.classList.remove("show"),
    5000,
  );
}

async function sendMessage(message) {
  try {
    return await chrome.runtime.sendMessage(message);
  } catch (error) {
    if (!String(error.message).includes("receiving end does not exist")) {
      console.error(error);
    }
    return undefined;
  }
}

function frequencyToGraphX(frequency) {
  return Math.pow(frequency / MAX_GRAPH_FREQUENCY, 1 / 4) * GRAPH_WIDTH;
}

function graphXToFrequency(x) {
  return Math.pow(clamp(x / GRAPH_WIDTH, 0, 1), 4) * MAX_GRAPH_FREQUENCY;
}

function gainDbToGraphY(gainDb) {
  const range = MAX_FILTER_GAIN_DB - MIN_FILTER_GAIN_DB;
  const drawableHeight = GRAPH_PLOT_BOTTOM - GRAPH_TOP_PADDING;
  const normalizedGain =
    (clamp(gainDb, MIN_FILTER_GAIN_DB, MAX_FILTER_GAIN_DB) -
      MIN_FILTER_GAIN_DB) /
    range;
  return GRAPH_TOP_PADDING + drawableHeight * (1 - normalizedGain);
}

function graphYToGainDb(y) {
  const range = MAX_FILTER_GAIN_DB - MIN_FILTER_GAIN_DB;
  const drawableHeight = GRAPH_PLOT_BOTTOM - GRAPH_TOP_PADDING;
  const normalizedY = clamp(
    (y - GRAPH_TOP_PADDING) / drawableHeight,
    0,
    1,
  );
  return (1 - normalizedY) * range + MIN_FILTER_GAIN_DB;
}

function displayGainDbToY(gainDb) {
  const range = MAX_DISPLAY_GAIN_DB - MIN_DISPLAY_GAIN_DB;
  const drawableHeight = GRAPH_PLOT_BOTTOM - GRAPH_TOP_PADDING;
  const normalizedGain =
    (clamp(gainDb, MIN_DISPLAY_GAIN_DB, MAX_DISPLAY_GAIN_DB) -
      MIN_DISPLAY_GAIN_DB) /
    range;
  return GRAPH_TOP_PADDING + drawableHeight * (1 - normalizedGain);
}

function yToDisplayGainDb(y) {
  const range = MAX_DISPLAY_GAIN_DB - MIN_DISPLAY_GAIN_DB;
  const drawableHeight = GRAPH_PLOT_BOTTOM - GRAPH_TOP_PADDING;
  const normalizedY = clamp(
    (y - GRAPH_TOP_PADDING) / drawableHeight,
    0,
    1,
  );
  return (1 - normalizedY) * range + MIN_DISPLAY_GAIN_DB;
}

function displayDbToLinearGain(gainDb) {
  return Math.pow(10, gainDb / 20);
}

function linearGainToDisplayDb(gain) {
  return 20 * Math.log10(Math.max(gain, 1e-6));
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}
