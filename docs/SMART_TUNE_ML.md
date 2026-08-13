# How Smart Tune ML works

LakoTone EQ contains two small, independent machine-learning components:

1. a shipped spectral model that makes conservative, content-aware corrections around the **Speakers** reference curve; and
2. an optional personal model trained from the user's own listening choices.

Both models run entirely inside the extension. They do not call a server, upload audio, or require an account.

## Runtime signal flow

```text
active tab audio
      |
      +--> 600 ms local analysis window
      |       |
      |       +--> five spectral bands
      |       +--> crest factor
      |       +--> peak level
      |       +--> RMS level
      |                |
      |                v
      |        shipped 8 -> 12 -> 4 neural network
      |                |
      |                v
      |        bounded correction around Speakers
      |                |
      +--> 28 Hz high-pass -> 11 EQ filters -> Master -> soft clipper -> tab output
```

Analysis is performed by the offscreen Web Audio graph. A 4096-point analyser collects frequency and time-domain samples every 100 ms for approximately 600 ms. The extension averages those samples before inference.

## Model inputs

The model receives eight normalized numerical features:

| Input | Range represented |
| --- | --- |
| Sub-bass | 20–80 Hz |
| Bass | 80–250 Hz |
| Low mids | 250 Hz–2 kHz |
| Presence | 2–6 kHz |
| Treble | 6–16 kHz |
| Crest factor | Peak-to-RMS relationship |
| Peak level | Short-term digital peak |
| RMS level | Short-term average level |

The five spectral values are normalized relative to their mean. This helps the model react to the balance of the current material instead of treating a simple volume change as a different tonal profile.

The spectrum used for inference is temporary. It is not retained after the analysis iteration.

## Shipped spectral model

The bundled model is a compact fully connected neural network:

```text
8 inputs -> 12 tanh hidden units -> 4 sigmoid outputs
```

Its four outputs estimate:

- how much additional bass is appropriate;
- a small shift of the bass center frequency;
- whether the low-mid region should be reduced; and
- how strongly peak density should restrain the extra bass.

The network does **not** directly generate eleven arbitrary filters. Its output is passed through explicit safety bounds and applied around the fixed Speakers reference:

- bass correction is limited to ±2.25 dB;
- three bass anchors may move by no more than ±8%;
- low-mid correction is limited to ±0.75 dB;
- the live model does not continuously lower or raise Master;
- personal per-filter corrections are limited to ±6 dB.

Starting every iteration from the same reference prevents cumulative drift.

## Offline training and reproducibility

The shipped network is trained by [`scripts/train-smart-tune-model.mjs`](../scripts/train-smart-tune-model.mjs). The script uses a deterministic seed to create 18,000 procedural mixtures representing varying amounts of sub-bass, kick/bass, instruments, voice, treble, loudness, and transient density.

- 16,000 mixtures are used for training;
- 2,000 separate mixtures are held out for validation;
- the current generated model reports validation MSE `0.0001282`;
- training uses 110 epochs and a learning rate of `0.012`;
- the generated weights are written to [`src/smart-tune-model.js`](../src/smart-tune-model.js).

The targets are deterministic engineering preferences: audible bass is encouraged, while already bass-heavy, loud, peak-heavy, or low-crest material receives less additional boost. They are not subjective ratings collected from listeners and are not presented as universal ground truth.

To reproduce the shipped model:

```bash
npm run train:model
npm test
```

## Personal ML Training

Personal training is separate from the shipped neural network. The user first pauses Live Tune, plays familiar music, adjusts the EQ and Master deliberately, and saves an example.

Each example contains only:

- the same eight numerical analysis features;
- eleven chosen gain corrections relative to the Speakers reference; and
- the chosen Master value.

No waveform or recorded audio is stored. The extension keeps at most 24 examples in extension-local storage.

After at least six examples, the extension trains one regularized linear predictor for each of the eleven filters. Each predictor has nine inputs: eight analysis features plus a bias term. Training runs locally for 1,400 epochs with learning rate `0.025` and regularization `0.012`.

The preferred Master is the median of the saved examples. It is applied as one stable preference when Live Tune starts, rather than being changed on every analysis window. **Reset training** deletes the examples and the personal model.

## Peak protection

Peak protection is deliberately separate from ML. The audio graph includes:

- a 28 Hz high-pass filter to remove subsonic energy; and
- a zero-release soft waveshaper with 4× oversampling to round peaks above its threshold.

This is not an automatic compressor and it does not implement volume pumping. Smart Tune may restrain additional bass when its digital-level features indicate reduced headroom, but it leaves the user's Master setting unchanged during continuous adaptation.

## Privacy and lifecycle

- Smart Tune is disabled by default.
- Analysis begins only after the user enables the experiment, starts tab equalization, and presses **Start Live Tune**.
- Processing stays in the browser's local Web Audio graph.
- No audio, prompt, feature vector, or model is transmitted to LakoMoor or a third party.
- Temporary Live Tune measurements are not stored.
- Personal examples and weights remain in extension-local storage until reset or extension data is cleared.

See the [privacy policy](privacy-policy.html) for the user-facing disclosure.

## Limitations

Smart Tune analyses the tab's digital signal. It does not listen through a microphone, identify a headphone or speaker model, measure a room, or detect physical driver distortion. It cannot guarantee that a particular speaker will not rattle or clip acoustically.

The model is intentionally small and conservative. It is a content-aware EQ assistant, not a generative audio model, mastering system, room-correction system, or replacement for deliberate listening and manual adjustment.

## Relevant source files

- [`src/offscreen.js`](../src/offscreen.js) — analysis, bounded recommendations, personal training, and the audio graph;
- [`src/smart-tune-model.js`](../src/smart-tune-model.js) — generated shipped weights and inference;
- [`scripts/train-smart-tune-model.mjs`](../scripts/train-smart-tune-model.mjs) — deterministic offline training;
- [`tests/smart-tune.test.cjs`](../tests/smart-tune.test.cjs) — model and runtime behavior tests.
