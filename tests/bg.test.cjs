const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const backgroundCode = fs.readFileSync(
  path.join(__dirname, "..", "src", "bg.js"),
  "utf8",
);
const offscreenCode = fs.readFileSync(
  path.join(__dirname, "..", "src", "offscreen.js"),
  "utf8",
);

async function runCaptureRequest({ engineStreaming, browserCapture }) {
  let listener;
  let mediaStreamIdRequests = 0;
  let capturedTabRequests = 0;
  const activeTab = { id: 42, url: "https://example.com", title: "Example" };

  const chrome = {
    offscreen: { createDocument: async () => {} },
    runtime: {
      getContexts: async () => [{ contextType: "OFFSCREEN_DOCUMENT" }],
      getURL: (file) => `chrome-extension://test/${file}`,
      onMessage: { addListener: (callback) => (listener = callback) },
      sendMessage: async (message) => {
        if (message.target === "offscreen" && message.type === "getCaptureStatus") {
          return { streaming: engineStreaming };
        }
        if (message.target === "offscreen" && message.type === "startCapture") {
          return { streaming: true };
        }
        return undefined;
      },
    },
    tabs: { query: async () => [activeTab] },
    tabCapture: {
      getCapturedTabs: async () => {
        capturedTabRequests += 1;
        return browserCapture ? [{ tabId: 42, status: "active" }] : [];
      },
      getMediaStreamId: async () => {
        mediaStreamIdRequests += 1;
        return "stream-id";
      },
    },
  };

  vm.runInNewContext(backgroundCode, {
    chrome,
    console: { error() {}, log() {} },
    self: {},
  });
  const response = await new Promise((resolve) => {
    assert.equal(listener({ type: "eqTab", on: true }, {}, resolve), true);
  });

  return { response, mediaStreamIdRequests, capturedTabRequests };
}

async function runPresetStorageRequests() {
  let listener;
  const storedValues = { unrelated: "keep" };
  const chrome = {
    runtime: {
      onMessage: { addListener: (callback) => (listener = callback) },
    },
    storage: {
      sync: {
        get: async () => ({ ...storedValues }),
        set: async (values) => Object.assign(storedValues, values),
        remove: async (key) => delete storedValues[key],
      },
    },
  };

  vm.runInNewContext(backgroundCode, {
    chrome,
    console: { error() {}, log() {} },
    self: {},
  });

  const send = (message) =>
    new Promise((resolve) => {
      assert.equal(listener(message, {}, resolve), true);
    });

  const preset = { frequencies: [80], gains: [4], qs: [0.8] };
  await send({
    type: "storageSavePreset",
    target: "serviceWorker",
    name: "Headphones",
    preset,
  });
  assert.deepEqual(storedValues["PRESETS.Headphones"], preset);

  const presets = await send({
    type: "storageGetPresets",
    target: "serviceWorker",
  });
  assert.deepEqual(JSON.parse(JSON.stringify(presets)), { Headphones: preset });

  await send({
    type: "storageDeletePreset",
    target: "serviceWorker",
    name: "Headphones",
  });
  assert.equal(storedValues["PRESETS.Headphones"], undefined);
  assert.equal(storedValues.unrelated, "keep");
}

(async () => {
  const existingOwnedCapture = await runCaptureRequest({
    engineStreaming: true,
    browserCapture: true,
  });
  assert.equal(existingOwnedCapture.response.streaming, true);
  assert.equal(existingOwnedCapture.response.alreadyCapturing, true);
  assert.equal(existingOwnedCapture.mediaStreamIdRequests, 0);
  assert.equal(existingOwnedCapture.capturedTabRequests, 0);

  const externalCapture = await runCaptureRequest({
    engineStreaming: false,
    browserCapture: true,
  });
  assert.match(externalCapture.response.error, /already being captured/i);
  assert.equal(externalCapture.mediaStreamIdRequests, 0);
  assert.equal(externalCapture.capturedTabRequests, 1);

  const newCapture = await runCaptureRequest({
    engineStreaming: false,
    browserCapture: false,
  });
  assert.equal(newCapture.response.streaming, true);
  assert.equal(newCapture.mediaStreamIdRequests, 1);
  assert.equal(newCapture.capturedTabRequests, 1);

  await runPresetStorageRequests();

  assert.equal(
    /chrome\.(tabs|storage)\./.test(offscreenCode),
    false,
    "Offscreen documents may only use the runtime extension API directly.",
  );

  console.log("Background capture and preset storage tests passed.");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
