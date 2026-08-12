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
assert.match(popupHtml, /Nothing is recorded or sent to the developer/);
assert.match(popupHtml, /Before audio capture/);
assert.match(popupHtml, /Automatically equalize the active tab/);
assert.match(popupJs, /CAPTURE_CONSENT_STORAGE_KEY/);
assert.match(
  popupJs,
  /captureDisclosure\.classList\.toggle\([\s\S]{0,100}"consent-complete"[\s\S]{0,100}hasCaptureConsent\(\)/,
  "The disclosure may be hidden only after stored affirmative consent.",
);
assert.match(
  popupJs,
  /hasCaptureConsent\(\) && autoStartIsEnabled\(\) && !status\?\.streaming/,
  "Automatic capture must require previously stored consent.",
);
assert.match(privacyHtml, /<h1>Privacy Policy<\/h1>/);
assert.match(privacyHtml, /Data the extension handles/);
assert.match(privacyHtml, /Sharing and transmission/);
assert.match(privacyHtml, /User choice/);

console.log("Chrome Web Store privacy compliance tests passed.");
