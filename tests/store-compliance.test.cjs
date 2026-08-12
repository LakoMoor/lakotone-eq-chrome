const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const popupHtml = fs.readFileSync(path.join(root, "src", "popup.html"), "utf8");
const popupJs = fs.readFileSync(path.join(root, "src", "popup.js"), "utf8");
const privacyHtml = fs.readFileSync(
  path.join(root, "docs", "privacy-policy.html"),
  "utf8",
);

const privacyUrl =
  "https://lakomoor.github.io/lakotone-eq-chrome/privacy-policy.html";

assert.match(popupHtml, /class="capture-disclosure"/);
assert.ok(popupHtml.includes(privacyUrl));
assert.ok(popupHtml.includes("https://github.com/LakoMoor/lakotone-eq-chrome"));
assert.match(popupHtml, /Audio stays on your device/);
assert.doesNotMatch(
  popupJs,
  /if\s*\(!status\?\.streaming[\s\S]{0,200}startEqualizingCurrentTab\(\)/,
  "Opening the popup must not start capture before an affirmative user action.",
);
assert.match(privacyHtml, /<h1>Privacy Policy<\/h1>/);
assert.match(privacyHtml, /Data the extension handles/);
assert.match(privacyHtml, /Sharing and transmission/);
assert.match(privacyHtml, /User choice/);

console.log("Chrome Web Store privacy compliance tests passed.");
