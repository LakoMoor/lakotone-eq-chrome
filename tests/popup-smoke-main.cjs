const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

app.whenReady().then(async () => {
  const productionMode = process.argv.includes("production");
  const artworkMode = process.argv.includes("artwork");
  const extensionDirectory = productionMode
    ? path.join(__dirname, "..", "dist", "chrome")
    : path.join(__dirname, "..", "src");
  const screenshotName = artworkMode
    ? "popup-artwork.png"
    : productionMode
      ? "popup-production-smoke.png"
      : "popup-smoke.png";
  const window = new BrowserWindow({
    width: 680,
    height: 620,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "popup-smoke-preload.cjs"),
      contextIsolation: false,
      sandbox: false,
    },
  });

  await window.loadFile(path.join(extensionDirectory, "popup.html"));
  await new Promise((resolve) => setTimeout(resolve, 1200));
  if (artworkMode) {
    const contentBounds = await window.webContents.executeJavaScript(`
      (() => {
        const body = document.body.getBoundingClientRect();
        return {
          x: 0,
          y: 0,
          width: Math.ceil(body.right),
          height: Math.ceil(body.bottom),
        };
      })();
    `);
    const image = await window.webContents.capturePage(contentBounds);
    fs.writeFileSync(path.join(__dirname, screenshotName), image.toPNG());
    app.quit();
    return;
  }
  const presetSaveWorks = await window.webContents.executeJavaScript(`
    document.getElementById("presetNameInput").value = "Smoke test";
    document.getElementById("savePresetButton").click();
    new Promise((resolve) => setTimeout(() => resolve({
      buttonExists: [...document.querySelectorAll("#userPresetSpan button")]
        .some((button) => button.textContent === "Smoke test"),
      successIsVisible: document.getElementById("requiresProDiv")
        .classList.contains("success"),
    }), 50));
  `);
  if (!presetSaveWorks.buttonExists || !presetSaveWorks.successIsVisible) {
    throw new Error("Preset save UI smoke test failed.");
  }
  await window.webContents.executeJavaScript(`
    (() => {
      const svg = document.getElementById("eqSvg");
      const handle = svg.querySelector("circle[data-filter-index='0']");
      const bounds = svg.getBoundingClientRect();
      handle.setPointerCapture = () => {};
      handle.dispatchEvent(new PointerEvent("pointerdown", {
        bubbles: true,
        pointerId: 1,
        clientX: handle.getBoundingClientRect().x,
        clientY: handle.getBoundingClientRect().y,
      }));
      window.dispatchEvent(new PointerEvent("pointermove", {
        bubbles: true,
        pointerId: 1,
        clientX: bounds.left,
        clientY: bounds.top,
      }));
      window.dispatchEvent(new PointerEvent("pointerup", {
        bubbles: true,
        pointerId: 1,
        clientX: bounds.left,
        clientY: bounds.top,
      }));
    })();
  `);
  await new Promise((resolve) => setTimeout(resolve, 50));
  const graphIsContained = await window.webContents.executeJavaScript(`
    (() => {
      const svg = document.getElementById("eqSvg");
      const width = svg.viewBox.baseVal.width;
      const height = svg.viewBox.baseVal.height;
      const inside = (box) => box.x >= 0 && box.y >= 0 &&
        box.x + box.width <= width && box.y + box.height <= height;
      const outsideLabels = [...svg.querySelectorAll("text")]
        .map((label) => ({ text: label.textContent, box: label.getBBox() }))
        .filter(({ box }) => !inside(box))
        .map(({ text, box }) => ({
          text,
          box: { x: box.x, y: box.y, width: box.width, height: box.height },
        }));
      const labelsInside = outsideLabels.length === 0;
      const handlesInside = [...svg.querySelectorAll("circle")]
        .every((handle) => inside(handle.getBBox()));
      const response = svg.querySelector("polyline");
      const responsePointsInside = [...response.points]
        .every((point) => point.y >= 0 && point.y <= height);
      const shelfHandle = svg.querySelector("circle[data-filter-index='0']");
      const shelfHandleAtLimit =
        shelfHandle.cy.baseVal.value <= 9 &&
        shelfHandle.cx.baseVal.value < 80;
      const shelfStartsAtHandleGain = Math.abs(
        response.points[0].y - shelfHandle.cy.baseVal.value,
      ) < 2;
      return {
        labelsInside,
        handlesInside,
        responsePointsInside,
        shelfHandleAtLimit,
        shelfStartsAtHandleGain,
        outsideLabels,
      };
    })();
  `);
  if (
    !graphIsContained.labelsInside ||
    !graphIsContained.handlesInside ||
    !graphIsContained.responsePointsInside ||
    !graphIsContained.shelfHandleAtLimit ||
    !graphIsContained.shelfStartsAtHandleGain
  ) {
    throw new Error(
      `Equalizer graph containment test failed: ${JSON.stringify(graphIsContained)}`,
    );
  }
  const image = await window.webContents.capturePage();
  fs.writeFileSync(path.join(__dirname, screenshotName), image.toPNG());
  app.quit();
}).catch((error) => {
  console.error(error);
  app.exit(1);
});
