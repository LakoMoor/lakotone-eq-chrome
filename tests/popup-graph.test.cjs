const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const popupCode = fs.readFileSync(
  path.join(__dirname, "..", "src", "popup.js"),
  "utf8",
);

const context = {
  chrome: {
    runtime: {
      onMessage: { addListener() {} },
    },
  },
  document: { addEventListener() {} },
};

vm.runInNewContext(
  `${popupCode}\n;globalThis.__graphTest = {
    GRAPH_WIDTH,
    GRAPH_HEIGHT,
    GRAPH_TOP_PADDING,
    GRAPH_PLOT_BOTTOM,
    frequencyToGraphX,
    graphXToFrequency,
    gainDbToGraphY,
    graphYToGainDb,
    displayGainDbToY,
    yToDisplayGainDb,
    displayDbToLinearGain,
    linearGainToDisplayDb,
  };`,
  context,
);

const graph = context.__graphTest;
const nearlyEqual = (actual, expected, epsilon = 1e-8) =>
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `Expected ${actual} to be within ${epsilon} of ${expected}`,
  );

assert.equal(graph.gainDbToGraphY(30), graph.GRAPH_TOP_PADDING);
assert.equal(
  graph.gainDbToGraphY(-30),
  graph.GRAPH_PLOT_BOTTOM,
);
assert.equal(graph.gainDbToGraphY(999), graph.GRAPH_TOP_PADDING);
assert.equal(
  graph.gainDbToGraphY(-999),
  graph.GRAPH_PLOT_BOTTOM,
);

for (const gain of [-30, -10, 0, 10, 30]) {
  nearlyEqual(graph.graphYToGainDb(graph.gainDbToGraphY(gain)), gain);
}

for (const gain of [-30, -10, 0, 10]) {
  nearlyEqual(graph.yToDisplayGainDb(graph.displayGainDbToY(gain)), gain);
  nearlyEqual(graph.linearGainToDisplayDb(graph.displayDbToLinearGain(gain)), gain);
}

for (const frequency of [5, 20, 80, 640, 20480, 22050]) {
  nearlyEqual(
    graph.graphXToFrequency(graph.frequencyToGraphX(frequency)),
    frequency,
    1e-6,
  );
}

assert.match(
  popupCode,
  /Math\.max\(0\.01, graphXToFrequency\(x\)\)/,
  "Shelf responses must be sampled below the minimum draggable frequency.",
);

console.log("Popup graph boundary tests passed.");
