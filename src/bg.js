const OFFSCREEN_URL = "offscreen.html";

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

async function startCurrentTabCapture() {
  const tab = await getActiveTab();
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

  const streamId = await chrome.tabCapture.getMediaStreamId({
    targetTabId: tab.id,
  });
  return sendToOffscreen({ type: "startCapture", streamId, tab });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.target === "offscreen" || message.target === "popup")
    return;

  const operation =
    message.type === "eqTab" && message.on
      ? startCurrentTabCapture()
      : sendToOffscreen(message);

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
