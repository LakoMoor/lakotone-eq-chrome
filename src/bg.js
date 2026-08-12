const OFFSCREEN_URL = "offscreen.html";
const PRESET_PREFIX = "PRESETS.";

let creatingOffscreenDocument = null;

async function hasOffscreenDocument() {
  if (chrome.runtime.getContexts) {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
      documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)],
    });
    return contexts.length > 0;
  }

  const clients = await self.clients.matchAll();
  return clients.some(
    (client) => client.url === chrome.runtime.getURL(OFFSCREEN_URL),
  );
}

async function ensureOffscreenDocument() {
  if (await hasOffscreenDocument()) return;

  if (!creatingOffscreenDocument) {
    creatingOffscreenDocument = chrome.offscreen.createDocument({
      url: OFFSCREEN_URL,
      reasons: ["USER_MEDIA"],
      justification:
        "Capture tab audio and apply the user-selected equalizer settings.",
    });
  }

  try {
    await creatingOffscreenDocument;
  } finally {
    creatingOffscreenDocument = null;
  }
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0] || null;
}

async function sendToOffscreen(message) {
  await ensureOffscreenDocument();
  return chrome.runtime.sendMessage({ ...message, target: "offscreen" });
}

async function getStoredPresets() {
  const storedValues = await chrome.storage.sync.get(null);
  return Object.fromEntries(
    Object.entries(storedValues)
      .filter(([key]) => key.startsWith(PRESET_PREFIX))
      .map(([key, value]) => [key.slice(PRESET_PREFIX.length), value]),
  );
}

async function handlePresetStorageMessage(message) {
  switch (message.type) {
    case "storageGetPresets":
      return getStoredPresets();
    case "storageSavePreset":
      await chrome.storage.sync.set({
        [`${PRESET_PREFIX}${message.name}`]: message.preset,
      });
      return { saved: true };
    case "storageDeletePreset":
      await chrome.storage.sync.remove(`${PRESET_PREFIX}${message.name}`);
      return { deleted: true };
    default:
      return null;
  }
}

function assertTabCanBeCaptured(tab) {
  if (
    !tab ||
    tab.id == null ||
    !tab.url ||
    tab.url.startsWith("chrome://") ||
    tab.url.startsWith("edge://") ||
    tab.url.startsWith("chrome-extension://")
  ) {
    throw new Error(
      "This page cannot be captured. Open a normal web page and try again.",
    );
  }
}

async function engineIsCapturingTab(tabId) {
  const status = await sendToOffscreen({ type: "getCaptureStatus", tabId });
  return Boolean(status?.streaming);
}

async function startCurrentTabCapture(tab = null) {
  tab ||= await getActiveTab();
  assertTabCanBeCaptured(tab);

  if (await engineIsCapturingTab(tab.id)) {
    return { streaming: true, alreadyCapturing: true };
  }

  const capturedTabs = await chrome.tabCapture.getCapturedTabs();
  const existingCapture = capturedTabs.find(
    (capture) =>
      capture.tabId === tab.id &&
      (capture.status === "pending" || capture.status === "active"),
  );
  if (existingCapture) {
    throw new Error(
      "This tab is already being captured by another extension or sharing session.",
    );
  }

  const streamId = await chrome.tabCapture.getMediaStreamId({
    targetTabId: tab.id,
  });
  return sendToOffscreen({ type: "startCapture", streamId, tab });
}

async function toggleCurrentTabCapture(on) {
  const tab = await getActiveTab();
  if (on) return startCurrentTabCapture(tab);
  if (!tab?.id) return { streaming: false };
  return sendToOffscreen({ type: "stopCapture", tabId: tab.id });
}

async function routeMessage(message) {
  if (message.target === "serviceWorker") {
    return handlePresetStorageMessage(message);
  }

  if (message.type === "eqTab") {
    return toggleCurrentTabCapture(Boolean(message.on));
  }

  if (
    message.type === "getCurrentTabStatus" ||
    message.type === "getWorkspaceStatus" ||
    message.type === "getFullRefresh" ||
    message.type === "smartTune" ||
    message.type === "toggleLiveSmartTune" ||
    message.type === "getLiveSmartTuneStatus" ||
    message.type === "captureMlTrainingExample"
  ) {
    const activeTab = await getActiveTab();
    return sendToOffscreen({ ...message, activeTabId: activeTab?.id ?? null });
  }

  return sendToOffscreen(message);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.target === "offscreen" || message.target === "popup")
    return;

  const operation = routeMessage(message);

  operation
    .then((response) => sendResponse(response))
    .catch((error) => {
      console.error(error);
      chrome.runtime.sendMessage({
        target: "popup",
        type: "captureError",
        message: error.message || String(error),
      });
      sendResponse({ error: error.message || String(error) });
    });

  return true;
});
