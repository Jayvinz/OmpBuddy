const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

function loadI18nStub() {
  return {
    t: (key, params) => {
      if (!params) return key;
      return key.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (match, name) =>
        params[name] === undefined ? match : String(params[name]),
      );
    },
    getLanguage: () => "zh-CN",
    setLanguage: () => {},
  };
}


const {
  computePixelSize,
  containsRect,
  coverageRatio,
  deriveWindowRegions,
  displayTopologySignature,
  intersectRects,
  normalizeDragRegion,
  pickHit,
  sameRect,
} = require("../out/debug/electron/screenshot/geometry.js");
const { screenshotFailureMessage } = require("../out/debug/electron/screenshot/types.js");
const {
  hasPngSignature,
  parseCandidateId,
  pngBufferFromPayload,
} = require("../out/debug/electron/screenshot/protocol.js");

function loadRendererModule(rel) {
  const source = fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "./i18n" || id === "../lib/i18n") return loadI18nStub();
    throw new Error(`${rel} should not require runtime module ${id}`);
  });
  return module.exports;
}

const display = { x: 0, y: 0, width: 1920, height: 1080 };

test("normalizeDragRegion clamps, supports reverse drags, and enforces minimum size", () => {
  assert.deepEqual(normalizeDragRegion(display, { x: 100, y: 100 }, { x: 300, y: 250 }), {
    x: 100,
    y: 100,
    width: 200,
    height: 150,
  });
  assert.deepEqual(normalizeDragRegion(display, { x: 500, y: 400 }, { x: 200, y: 150 }), {
    x: 200,
    y: 150,
    width: 300,
    height: 250,
  });
  const tiny = normalizeDragRegion(display, { x: 500, y: 400 }, { x: 501, y: 401 });
  assert.equal(tiny.width, 4);
  assert.equal(tiny.height, 4);
  const clamped = normalizeDragRegion(display, { x: 1918, y: 1078 }, { x: 2500, y: 2000 });
  assert.equal(clamped.x, 1916);
  assert.equal(clamped.y, 1076);
});

test("rect helpers handle intersection, containment, and coverage", () => {
  assert.deepEqual(intersectRects({ x: 0, y: 0, width: 100, height: 100 }, { x: 50, y: 60, width: 100, height: 100 }), {
    x: 50,
    y: 60,
    width: 50,
    height: 40,
  });
  assert.equal(intersectRects({ x: 0, y: 0, width: 10, height: 10 }, { x: 20, y: 20, width: 5, height: 5 }), undefined);
  assert.equal(containsRect({ x: 0, y: 0, width: 100, height: 100 }, { x: 10, y: 10, width: 50, height: 50 }), true);
  assert.equal(containsRect({ x: 0, y: 0, width: 100, height: 100 }, { x: 10, y: 10, width: 95, height: 50 }), false);
  assert.equal(coverageRatio({ x: 0, y: 0, width: 50, height: 50 }, { x: 0, y: 0, width: 100, height: 100 }), 0.25);
  assert.equal(sameRect({ x: 0, y: 0, width: 10, height: 10 }, { x: 1, y: 1, width: 10, height: 10 }, 1), true);
});

test("deriveWindowRegions exposes titlebar, window, and content regions", () => {
  const frame = { x: 100, y: 100, width: 800, height: 600 };
  const client = { x: 108, y: 132, width: 784, height: 560 };
  const regions = deriveWindowRegions(frame, client);
  assert.deepEqual(
    regions.map((region) => region.kind),
    ["titlebar", "window", "content"],
  );
  assert.deepEqual(regions[0].bounds, { x: 100, y: 100, width: 800, height: 32 });
  assert.deepEqual(regions[2].bounds, client);
  assert.equal(deriveWindowRegions(frame, { x: 100, y: 100, width: 800, height: 600 }).length, 1);
});

test("pickHit prefers the front-most window and its smallest containing region", () => {
  const frameA = { x: 100, y: 100, width: 800, height: 600 };
  const frameB = { x: 200, y: 200, width: 500, height: 400 };
  const windows = [
    {
      windowId: 1,
      pid: 1,
      appName: "A",
      title: "A",
      bounds: frameA,
      regions: deriveWindowRegions(frameA, { x: 108, y: 132, width: 784, height: 560 }),
      z: 10,
    },
    {
      windowId: 2,
      pid: 2,
      appName: "B",
      title: "B",
      bounds: frameB,
      regions: deriveWindowRegions(frameB, { x: 208, y: 232, width: 484, height: 360 }),
      z: 20,
    },
  ];
  const titlebarHit = pickHit(windows, { x: 220, y: 210 });
  assert.equal(titlebarHit.window.windowId, 2);
  assert.equal(titlebarHit.region, "titlebar");
  const contentHit = pickHit(windows, { x: 300, y: 300 });
  assert.equal(contentHit.window.windowId, 2);
  assert.equal(contentHit.region, "content");
  const outerHit = pickHit(windows, { x: 104, y: 500 });
  assert.equal(outerHit.window.windowId, 1);
  assert.equal(outerHit.region, "window");
  assert.equal(pickHit(windows, { x: 5, y: 5 }), undefined);
});

test("computePixelSize scales region by image pixel density", () => {
  const imageBounds = { x: 0, y: 0, width: 3440, height: 1440 };
  const imagePixelSize = { width: 3440, height: 1440 };
  assert.deepEqual(computePixelSize({ x: 100, y: 200, width: 300, height: 150 }, imageBounds, imagePixelSize), {
    width: 300,
    height: 150,
  });
  const retina = computePixelSize(
    { x: 100, y: 200, width: 300, height: 150 },
    { x: 0, y: 0, width: 1920, height: 1080 },
    { width: 3840, height: 2160 },
  );
  assert.deepEqual(retina, { width: 600, height: 300 });
});

test("displayTopologySignature changes when display topology or scale changes", () => {
  const displays = [
    { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
    { id: 2, bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
  ];
  assert.equal(displayTopologySignature(displays), displayTopologySignature([...displays].reverse()));
  assert.notEqual(
    displayTopologySignature(displays),
    displayTopologySignature([{ ...displays[0], scaleFactor: 1.25 }, displays[1]]),
  );
  assert.match(screenshotFailureMessage("DISPLAY_CHANGED"), /显示器配置/);
});

test("renderer selection helpers pick windows and resize regions within bounds", () => {
  const { pickSelectHit, resizeRegion, normalizeDragRect, maskPath } = loadRendererModule(
    "src/screenshot-editor/geometry.ts",
  );
  const window = {
    windowId: 42,
    pid: 7,
    appName: "App",
    title: "App",
    bounds: { x: 100, y: 100, width: 400, height: 300 },
    regions: [{ kind: "window", bounds: { x: 100, y: 100, width: 400, height: 300 } }],
    z: 5,
  };
  const hit = pickSelectHit([window], { x: 150, y: 150 }, 9, display);
  assert.equal(hit.kind, "window");
  assert.equal(hit.candidateId, "window:42");
  const displayHit = pickSelectHit([window], { x: 10, y: 10 }, 9, display);
  assert.equal(displayHit.kind, "display");
  assert.equal(displayHit.candidateId, "display:9");
  const resized = resizeRegion(
    { x: 100, y: 100, width: 200, height: 100 },
    "se",
    50,
    30,
    { x: 0, y: 0, width: 500, height: 400 },
  );
  assert.deepEqual(resized, { x: 100, y: 100, width: 250, height: 130 });
  const clamped = resizeRegion(
    { x: 100, y: 100, width: 200, height: 100 },
    "nw",
    -500,
    -500,
    { x: 0, y: 0, width: 500, height: 400 },
  );
  assert.deepEqual(clamped, { x: 0, y: 0, width: 300, height: 200 });
  const drag = normalizeDragRect({ x: 0, y: 0, width: 100, height: 100 }, { x: 10, y: 10 }, { x: 20, y: 20 });
  assert.deepEqual(drag, { x: 10, y: 10, width: 10, height: 10 });
  assert.match(maskPath(100, 100, { x: 10, y: 10, width: 20, height: 20 }), /M10 10/);
});

test("parseCandidateId accepts only canonical window and display ids", () => {
  assert.deepEqual(parseCandidateId("window:12345"), { kind: "window", windowId: 12345 });
  assert.deepEqual(parseCandidateId("window:-7"), { kind: "window", windowId: -7 });
  assert.deepEqual(parseCandidateId("display:42"), { kind: "display", displayId: 42 });
  assert.deepEqual(parseCandidateId("display"), { kind: "display" });
  assert.equal(parseCandidateId("window:"), undefined);
  assert.equal(parseCandidateId("display:"), undefined);
  assert.equal(parseCandidateId("window:abc"), undefined);
  assert.equal(parseCandidateId("window: 5"), undefined);
  assert.equal(parseCandidateId("window:0x10"), undefined);
  assert.equal(parseCandidateId("window:99999999999999999999"), undefined);
  assert.equal(parseCandidateId("other:1"), undefined);
});

test("png helpers accept only real PNG buffers from overlay payloads", () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  assert.equal(hasPngSignature(png), true);
  assert.equal(hasPngSignature(png.subarray(0, 7)), false);
  assert.equal(hasPngSignature(Buffer.from("not a png at all")), false);
  assert.deepEqual(pngBufferFromPayload(new Uint8Array([1, 2, 3])), Buffer.from([1, 2, 3]));
  assert.deepEqual(pngBufferFromPayload([1, 2, 3]), Buffer.from([1, 2, 3]));
  assert.deepEqual(pngBufferFromPayload(Buffer.from([9])), Buffer.from([9]));
  assert.equal(pngBufferFromPayload("string"), undefined);
  assert.equal(pngBufferFromPayload([1, "x"]), undefined);
  assert.equal(pngBufferFromPayload(null), undefined);
});

test("mosaicBounds aligns to the block grid and clamps to the canvas", () => {
  const { mosaicBounds } = loadRendererModule("src/screenshot-editor/annotations.ts");
  assert.deepEqual(mosaicBounds(300, 200, [{ x: 100, y: 60, radius: 12 }], 10), {
    x: 80,
    y: 40,
    width: 40,
    height: 40,
  });
  assert.deepEqual(mosaicBounds(300, 200, [{ x: 2, y: 3, radius: 10 }], 10), {
    x: 0,
    y: 0,
    width: 20,
    height: 20,
  });
  assert.deepEqual(
    mosaicBounds(300, 200, [{ x: 100, y: 60, radius: 12 }, { x: 250, y: 150, radius: 12 }], 10),
    { x: 80, y: 40, width: 190, height: 130 },
  );
  assert.equal(mosaicBounds(100, 100, [{ x: -50, y: -50, radius: 10 }], 10), undefined);
  assert.equal(mosaicBounds(100, 100, [], 10), undefined);
});
