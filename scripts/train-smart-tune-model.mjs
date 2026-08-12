import fs from "node:fs/promises";
import path from "node:path";

// Deterministic procedural audio-mixture training set. Latent components
// approximate sub, kick/bass, low-mid instruments, voice and treble energy.
// They are converted into the exact normalized spectrum/dynamics features
// produced by the runtime analyser. Labels favour audible bass while reserving
// headroom for loud, peak-heavy and low-crest material.
let seed = 0x1a2b3c4d;
const random = () => {
  seed = (1664525 * seed + 1013904223) >>> 0;
  return seed / 0x100000000;
};
const clamp = (value, minimum, maximum) =>
  Math.min(maximum, Math.max(minimum, value));
const sigmoid = (value) => 1 / (1 + Math.exp(-value));

const inputSize = 8;
const hiddenSize = 12;
const outputSize = 4;
const sampleCount = 18000;
const trainingSampleCount = 16000;
const samples = Array.from({ length: sampleCount }, () => {
  const subComponent = random() ** 1.5;
  const kickBassComponent = random() ** 1.15;
  const instrumentComponent = random();
  const voiceComponent = random() ** 1.25;
  const trebleComponent = random() ** 1.15;
  const rawBands = [
    subComponent * 1.2 + kickBassComponent * 0.22,
    kickBassComponent * 1.25 + subComponent * 0.28 + instrumentComponent * 0.12,
    instrumentComponent * 1.1 + voiceComponent * 0.2 + kickBassComponent * 0.17,
    voiceComponent * 1.2 + instrumentComponent * 0.38,
    trebleComponent * 1.1 + voiceComponent * 0.12,
  ].map((value) => 20 * Math.log10(Math.max(value, 0.015)));
  const meanBand = rawBands.reduce((sum, value) => sum + value, 0) / rawBands.length;
  const bands = rawBands.map((value) => clamp((value - meanBand) / 18, -1, 1));
  const loudness = random();
  const transientDensity = random();
  const crest = clamp(0.12 + (1 - transientDensity) * 0.72 + random() * 0.16, 0, 1);
  const peak = clamp(loudness * 0.68 + transientDensity * 0.34 + random() * 0.12, 0, 1);
  const [sub, bass, lowMid, voice, treble] = bands;
  const lowBass = sub * 0.42 + bass * 0.58;
  const bassDeficit = clamp((lowMid - lowBass + 0.4) / 1.4, 0, 1);
  const bassAlreadyStrong = clamp((lowBass - lowMid + 0.2) / 1.25, 0, 1);
  const distortionRisk = clamp(peak * 0.55 + loudness * 0.35 + (1 - crest) * 0.28, 0, 1);
  // Score maps to 1.5..10 dB at runtime. Even balanced material receives a
  // clearly audible lift; bass-heavy material is restrained but not flattened.
  const boost = clamp(0.48 + bassDeficit * 0.52 - bassAlreadyStrong * 0.3 - distortionRisk * 0.12, 0.12, 1);
  const frequency = clamp(0.48 + (bass - sub) * 0.2 + bassDeficit * 0.08, 0, 1);
  const mudCut = clamp(0.18 + Math.max(0, lowMid - voice) * 0.48 + boost * 0.22, 0, 1);
  const headroom = clamp(0.18 + boost * 0.62 + distortionRisk * 0.55 + Math.max(0, treble) * 0.06, 0, 1);
  return { input: [...bands, crest, peak, loudness], target: [boost, frequency, mudCut, headroom] };
});

const makeMatrix = (rows, columns) =>
  Array.from({ length: rows }, () =>
    Array.from({ length: columns }, () => (random() * 2 - 1) * 0.22),
  );
let w1 = makeMatrix(hiddenSize, inputSize);
let b1 = Array(hiddenSize).fill(0);
let w2 = makeMatrix(outputSize, hiddenSize);
let b2 = Array(outputSize).fill(0);
const learningRate = 0.012;
const trainingSamples = samples.slice(0, trainingSampleCount);
const validationSamples = samples.slice(trainingSampleCount);

for (let epoch = 0; epoch < 110; epoch += 1) {
  for (const { input, target } of trainingSamples) {
    const hiddenRaw = w1.map((row, index) =>
      row.reduce((sum, weight, column) => sum + weight * input[column], b1[index]),
    );
    const hidden = hiddenRaw.map((value) => Math.tanh(value));
    const outputRaw = w2.map((row, index) =>
      row.reduce((sum, weight, column) => sum + weight * hidden[column], b2[index]),
    );
    const output = outputRaw.map(sigmoid);
    const outputDelta = output.map(
      (value, index) => (value - target[index]) * value * (1 - value),
    );
    const hiddenDelta = hidden.map((value, hiddenIndex) => {
      const propagated = outputDelta.reduce(
        (sum, delta, outputIndex) => sum + delta * w2[outputIndex][hiddenIndex],
        0,
      );
      return propagated * (1 - value * value);
    });
    for (let outputIndex = 0; outputIndex < outputSize; outputIndex += 1) {
      for (let hiddenIndex = 0; hiddenIndex < hiddenSize; hiddenIndex += 1) {
        w2[outputIndex][hiddenIndex] -= learningRate * outputDelta[outputIndex] * hidden[hiddenIndex];
      }
      b2[outputIndex] -= learningRate * outputDelta[outputIndex];
    }
    for (let hiddenIndex = 0; hiddenIndex < hiddenSize; hiddenIndex += 1) {
      for (let inputIndex = 0; inputIndex < inputSize; inputIndex += 1) {
        w1[hiddenIndex][inputIndex] -= learningRate * hiddenDelta[hiddenIndex] * input[inputIndex];
      }
      b1[hiddenIndex] -= learningRate * hiddenDelta[hiddenIndex];
    }
  }
}

const round = (value) => Number(value.toFixed(7));
const model = { w1: w1.map((row) => row.map(round)), b1: b1.map(round), w2: w2.map((row) => row.map(round)), b2: b2.map(round) };
let mse = 0;
for (const { input, target } of validationSamples) {
  const hidden = model.w1.map((row, index) => Math.tanh(row.reduce((sum, weight, column) => sum + weight * input[column], model.b1[index])));
  const output = model.w2.map((row, index) => sigmoid(row.reduce((sum, weight, column) => sum + weight * hidden[column], model.b2[index])));
  mse += output.reduce((sum, value, index) => sum + (value - target[index]) ** 2, 0) / outputSize;
}
mse /= validationSamples.length;
if (mse > 0.003) throw new Error(`Model validation MSE too high: ${mse}`);

const source = `"use strict";\nconst SMART_TUNE_ML_MODEL=${JSON.stringify(model)};\nfunction runSmartTuneMlModel(input){const m=SMART_TUNE_ML_MODEL;const h=m.w1.map((r,i)=>Math.tanh(r.reduce((s,w,j)=>s+w*input[j],m.b1[i])));return m.w2.map((r,i)=>1/(1+Math.exp(-r.reduce((s,w,j)=>s+w*h[j],m.b2[i]))));}\nglobalThis.SmartTuneMlModel={version:"procedural-mixtures-v2",trainingSamples:${trainingSampleCount},validationSamples:${validationSamples.length},validationMse:${round(mse)},run:runSmartTuneMlModel};\n`;
await fs.writeFile(path.resolve("src", "smart-tune-model.js"), source);
console.log(`Smart Tune model trained. validation_mse=${mse.toFixed(6)}`);
