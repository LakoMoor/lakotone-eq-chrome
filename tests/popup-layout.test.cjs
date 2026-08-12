const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const popupHtml = fs.readFileSync(path.join(root, "src", "popup.html"), "utf8");
const popupCss = fs.readFileSync(path.join(root, "src", "popup.css"), "utf8");
const popupJs = fs.readFileSync(path.join(root, "src", "popup.js"), "utf8");

assert.match(popupCss, /body\s*{[\s\S]*?overflow:\s*hidden;/);
assert.match(popupCss, /#mainDiv\s*{[\s\S]*?height:\s*274px;/);
assert.match(popupCss, /#mainDiv\s*>\s*div\s*{[\s\S]*?height:\s*230px;/);
assert.match(popupCss, /grid-template-columns:\s*34px 58px 520px;/);
assert.match(popupCss, /grid-template-rows:\s*230px;/);
assert.match(popupHtml, /id="eqSvg" width="520" height="230"/);
assert.match(popupHtml, /id="gainSvg" width="58" height="230"/);
assert.match(popupJs, /const GRAPH_WIDTH = 520;/);
assert.match(popupJs, /const GRAPH_HEIGHT = 230;/);
assert.match(popupHtml, /id="settingsDiv"/);
assert.match(popupHtml, /Enable experimental Smart Tune/);
assert.match(popupHtml, /No audio is recorded, uploaded, or retained/);
assert.match(popupHtml, /id="liveSmartTuneButton"/);
assert.doesNotMatch(popupHtml, /id="smartTuneGoal"/);
assert.doesNotMatch(popupHtml, /id="smartTuneStrength"/);
assert.match(popupJs, /toggleLiveSmartTune/);
assert.match(popupHtml, /id="autoStartSettingsCheckbox"/);
assert.match(popupCss, /\.capture-disclosure\.consent-complete\s*{[\s\S]*?display:\s*none;/);

console.log("Popup compact layout tests passed.");
