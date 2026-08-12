const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const chromePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const variants = [
  ["equalizer", "tab-1", "screenshot-speaker-reference-1280x800.png"],
  ["training", "tab-5", "screenshot-ml-training-1280x800.png"],
  ["privacy", "tab-4", "screenshot-private-processing-1280x800.png"],
];

(async () => {
  const browser = await chromium.launch({
    executablePath: chromePath,
    headless: true,
    args: ["--allow-file-access-from-files"],
  });
  for (const [mode, selectedTab, filename] of variants) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    await context.addInitScript(({ selectedTab }) => {
      localStorage.setItem("EXPERIMENTAL_SMART_TUNE", "true");
      localStorage.setItem("last-tab", selectedTab);
      localStorage.setItem("CAPTURE_CONSENT_VERSION", "1");
      const listeners = [];
      const speakerFrequencies = [9.59869,35.28,55.58723,78.72801,466.98447,818.13873,1571.26831,2753.30103,4860.04688,10240,20000];
      const speakerGains = [20.36794,16.49697,13.10988,2.22278,-8.42238,-8.42238,-8.18044,-4.30948,-0.92238,0,0];
      const workspace = {
        eqFilters: speakerFrequencies.map((frequency, index) => ({
          frequency, gain: speakerGains[index], q: 0.7071,
          type: index === 0 ? "lowshelf" : index === 10 ? "highshelf" : "peaking",
        })),
        gain: Math.pow(10, -10 / 20),
        streams: [{ id: 1, title: "Now playing · Speaker calibration", favIconUrl: "" }],
      };
      const dispatch = (message) => listeners.forEach((listener) => listener(message, {}, () => {}));
      globalThis.chrome = { runtime: {
        onMessage: { addListener: (listener) => listeners.push(listener) },
        sendMessage: async (message) => {
          if (message.type === "getFullRefresh") {
            setTimeout(() => {
              dispatch({ type: "sendWorkspaceStatus", ...workspace });
              dispatch({ type: "sendSampleRate", Fs: 48000 });
              dispatch({ type: "sendCurrentTabStatus", streaming: true });
              dispatch({ type: "sendPresets", presets: { Speakers: {} } });
              dispatch({ type: "sendLiveSmartTuneStatus", active: selectedTab === "tab-1" });
            }, 20);
            return { streaming: true };
          }
          if (message.type === "getMlTrainingStatus") return { exampleCount: 8, trained: true, trainedAt: Date.now() };
          if (message.type === "getFFT") return { type: "fft", fft: Array.from({ length: 512 }, (_, i) => -92 + 46 * Math.exp(-Math.pow((i - 42) / 19, 2)) - i * .025) };
          return {};
        },
      }};
    }, { selectedTab });
    const page = await context.newPage();
    const url = `${pathToFileURL(path.join(root, "scripts", "store-gallery.html")).href}?mode=${mode}`;
    await page.goto(url, { waitUntil: "load" });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(root, "store-assets", filename) });
    await context.close();
  }
  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
