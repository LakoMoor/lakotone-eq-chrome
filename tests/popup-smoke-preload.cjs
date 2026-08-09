const listeners = [];
const presets = { "Voice clarity": {} };

const workspace = {
  type: "sendWorkspaceStatus",
  eqFilters: [20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240, 20480].map(
    (frequency, index) => ({
      frequency,
      gain: index === 0 ? 5 : index === 5 ? -3 : 0,
      q: 0.7071,
      type: index === 0 ? "lowshelf" : index === 10 ? "highshelf" : "peaking",
    }),
  ),
  gain: 1,
  streams: [{ id: 1, title: "Audio tab", favIconUrl: "" }],
};

function dispatch(message) {
  for (const listener of listeners) listener(message, {}, () => {});
}

globalThis.chrome = {
  runtime: {
    onMessage: { addListener: (listener) => listeners.push(listener) },
    getManifest: () => ({ version: "1.0.1" }),
    sendMessage: async (message) => {
      if (message.type === "getFullRefresh") {
        setTimeout(() => {
          dispatch(workspace);
          dispatch({ type: "sendSampleRate", Fs: 48000 });
          dispatch({ type: "sendCurrentTabStatus", streaming: true });
          dispatch({ type: "sendPresets", presets });
        }, 20);
        return { streaming: true };
      }
      if (message.type === "savePreset") {
        presets[message.preset] = {};
        dispatch({ type: "sendPresets", presets });
        return undefined;
      }
      if (message.type === "getFFT") {
        return {
          type: "fft",
          fft: Array.from({ length: 512 }, (_, index) =>
            -90 + 45 * Math.exp(-Math.pow((index - 60) / 24, 2)),
          ),
        };
      }
      return undefined;
    },
  },
};
