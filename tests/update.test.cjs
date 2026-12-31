const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const {
  checkForUpdates,
  downloadReleaseFile,
  isNewerVersion,
  parseReleaseDownload,
  pickReleaseAsset,
  LATEST_RELEASE_URL,
} = require("../out/debug/electron/update.js");

const RELEASE_URL = "https://github.com/Jayvinz/OmpBuddy/releases/download/v0.2.0/OmpBuddy-Windows-X64.tar.gz";

function fakeResponse(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  };
}

test("isNewerVersion compares release tags", () => {
  assert.equal(isNewerVersion("0.2.0", "0.1.0"), true);
  assert.equal(isNewerVersion("v1.10.0", "1.9.9"), true);
  assert.equal(isNewerVersion("0.1.0", "0.1.0"), false);
  assert.equal(isNewerVersion("0.0.9", "0.1.0"), false);
  assert.equal(isNewerVersion("1.0.0", "1.0.0-beta.1"), true);
  assert.equal(isNewerVersion("1.0.0-beta.1", "1.0.0"), false);
  assert.equal(isNewerVersion("not-a-version", "0.1.0"), false);
});

test("parseReleaseDownload accepts only this repo's release downloads with safe names", () => {
  const valid = parseReleaseDownload(RELEASE_URL, "OmpBuddy-Windows-X64.tar.gz");
  assert.deepEqual(valid, { url: RELEASE_URL, name: "OmpBuddy-Windows-X64.tar.gz" });

  for (const url of [
    "https://evil.com/Jayvinz/OmpBuddy/releases/download/v0.2.0/x.tar.gz",
    "http://github.com/Jayvinz/OmpBuddy/releases/download/v0.2.0/x.tar.gz",
    "https://github.com/other/repo/releases/download/v0.2.0/x.tar.gz",
    "https://github.com/Jayvinz/OmpBuddy/releases/tag/v0.2.0",
    "not a url",
  ]) {
    assert.throws(() => parseReleaseDownload(url, "x.tar.gz"), /invalid download url/, url);
  }

  for (const name of ["", ".hidden", "../x", "a/b", "a\\b", ".."]) {
    assert.throws(() => parseReleaseDownload(RELEASE_URL, name), /invalid file name/, name);
  }
});

test("pickReleaseAsset matches platform and arch assets", () => {
  const assets = [
    { name: "OmpBuddy-Linux-X64.tar.gz", url: "linux" },
    { name: "OmpBuddy-Windows-X64.tar.gz", url: "win-archive" },
    { name: "OmpBuddy-Windows-X64.exe", url: "win-exe" },
    { name: "OmpBuddy-Darwin-ARM64.tar.gz", url: "mac-arm" },
  ];
  assert.equal(pickReleaseAsset(assets, "win32", "x64")?.url, "win-exe");
  assert.equal(pickReleaseAsset(assets, "darwin", "arm64")?.url, "mac-arm");
  assert.equal(pickReleaseAsset(assets, "linux", "x64")?.url, "linux");
  assert.equal(pickReleaseAsset(assets, "darwin", "x64"), null);
});

test("checkForUpdates reads the latest GitHub release and picks the platform asset", async () => {
  let requested = null;
  const result = await checkForUpdates("0.1.0", {
    platform: "win32",
    arch: "x64",
    fetchImpl: async (url, init) => {
      requested = { url, init };
      return fakeResponse(200, {
        tag_name: "v0.2.0",
        html_url: "https://github.com/Jayvinz/OmpBuddy/releases/tag/v0.2.0",
        assets: [
          {
            name: "OmpBuddy-Linux-X64.tar.gz",
            browser_download_url: "https://github.com/Jayvinz/OmpBuddy/releases/download/v0.2.0/OmpBuddy-Linux-X64.tar.gz",
          },
          {
            name: "OmpBuddy-Windows-X64.tar.gz",
            browser_download_url: "https://github.com/Jayvinz/OmpBuddy/releases/download/v0.2.0/OmpBuddy-Windows-X64.tar.gz",
          },
        ],
      });
    },
  });
  assert.equal(requested.url, LATEST_RELEASE_URL);
  assert.equal(requested.init.headers["User-Agent"], "OmpBuddy");
  assert.deepEqual(result, {
    currentVersion: "0.1.0",
    latestVersion: "0.2.0",
    hasUpdate: true,
    releaseUrl: "https://github.com/Jayvinz/OmpBuddy/releases/tag/v0.2.0",
    downloadUrl: "https://github.com/Jayvinz/OmpBuddy/releases/download/v0.2.0/OmpBuddy-Windows-X64.tar.gz",
    assetName: "OmpBuddy-Windows-X64.tar.gz",
  });
});

test("checkForUpdates leaves downloadUrl null when no asset matches", async () => {
  const result = await checkForUpdates("0.1.0", {
    platform: "darwin",
    arch: "arm64",
    fetchImpl: async () =>
      fakeResponse(200, {
        tag_name: "v0.2.0",
        html_url: "https://github.com/Jayvinz/OmpBuddy/releases/tag/v0.2.0",
        assets: [
          {
            name: "OmpBuddy-Windows-X64.tar.gz",
            browser_download_url: "https://github.com/Jayvinz/OmpBuddy/releases/download/v0.2.0/OmpBuddy-Windows-X64.tar.gz",
          },
        ],
      }),
  });
  assert.equal(result.hasUpdate, true);
  assert.equal(result.downloadUrl, null);
  assert.equal(result.assetName, null);
});

test("checkForUpdates treats a missing release as up to date", async () => {
  const result = await checkForUpdates("0.1.0", { fetchImpl: async () => fakeResponse(404, {}) });
  assert.equal(result.hasUpdate, false);
  assert.equal(result.latestVersion, null);
  assert.equal(result.downloadUrl, null);
});

test("checkForUpdates surfaces GitHub API errors", async () => {
  await assert.rejects(
    () => checkForUpdates("0.1.0", { fetchImpl: async () => fakeResponse(403, {}) }),
    /HTTP 403/,
  );
});

test("downloadReleaseFile streams to disk and reports progress", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-update-"));
  const target = path.join(dir, "OmpBuddy-Windows-X64.tar.gz");
  const payload = Buffer.from("installer-bytes");
  const progress = [];
  const response = new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(payload.subarray(0, 8));
        controller.enqueue(payload.subarray(8));
        controller.close();
      },
    }),
    { status: 200, headers: { "content-length": String(payload.length) } },
  );
  try {
    await downloadReleaseFile(RELEASE_URL, target, {
      fetchImpl: async () => response,
      onProgress: (received, total) => progress.push({ received, total }),
    });
    assert.equal(fs.readFileSync(target, "utf8"), "installer-bytes");
    assert.equal(fs.existsSync(`${target}.part`), false);
    assert.ok(progress.length > 0);
    assert.ok(progress.at(-1).received > 0);
    assert.equal(progress.at(-1).total, payload.length);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("downloadReleaseFile passes the abort signal and stops on abort", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-update-"));
  const target = path.join(dir, "OmpBuddy-Windows-X64.tar.gz");
  const controller = new AbortController();
  let seenSignal = null;
  try {
    const promise = downloadReleaseFile(RELEASE_URL, target, {
      signal: controller.signal,
      fetchImpl: (_url, init) => {
        seenSignal = init.signal;
        return new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () => reject(new Error("aborted")));
        });
      },
    });
    controller.abort();
    await assert.rejects(() => promise, /aborted/);
    assert.equal(seenSignal, controller.signal);
    assert.equal(fs.existsSync(target), false);
    assert.equal(fs.existsSync(`${target}.part`), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("downloadReleaseFile removes the .part file when the stream fails", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-update-"));
  const target = path.join(dir, "OmpBuddy-Windows-X64.tar.gz");
  let step = 0;
  const response = new Response(
    new ReadableStream({
      pull(controller) {
        if (step === 0) {
          step = 1;
          controller.enqueue(Buffer.from("partial"));
          return;
        }
        controller.error(new Error("network dropped"));
      },
    }),
    { status: 200, headers: { "content-length": "100" } },
  );
  try {
    await assert.rejects(
      () => downloadReleaseFile(RELEASE_URL, target, { fetchImpl: async () => response }),
      /network dropped/,
    );
    assert.equal(fs.existsSync(target), false);
    assert.equal(fs.existsSync(`${target}.part`), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
