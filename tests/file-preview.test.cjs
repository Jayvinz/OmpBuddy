const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");
const fsCore = require("../out/debug/electron/workspace-fs-core.js");
const media = require("../out/debug/electron/workspace-media.js");

function loadFilePreview() {
  const source = fs.readFileSync(path.join(ROOT, "src/lib/filePreview.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    throw new Error(`unexpected require ${id}`);
  });
  return module.exports;
}

const { previewKindFor, workspacePathForOpen, formatBytes, matchEditorLineEndings } = loadFilePreview();

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `ompbuddy-${prefix}-`));
}

test("previewKindFor maps markdown/html only for text results", () => {
  const text = (content = "# hi") => ({
    kind: "text",
    content,
    language: "plaintext",
    size: content.length,
    encoding: "utf8",
    mtimeMs: 1,
  });
  assert.equal(previewKindFor("note.md", text()), "markdown");
  assert.equal(previewKindFor("docs\\README.MARKDOWN", text()), "markdown");
  assert.equal(previewKindFor("page.html", text("<p>x</p>")), "html");
  assert.equal(previewKindFor("page.HTM", text("<p>x</p>")), "html");
  assert.equal(previewKindFor("index.ts", text("const a = 1;")), "text");
  assert.equal(previewKindFor(".md", text()), "text");
  assert.equal(previewKindFor("note.md", { kind: "binary", size: 2, mtimeMs: 1 }), "binary");
  assert.equal(previewKindFor("note.md", { kind: "too-large", size: 9, limit: 2, mtimeMs: 1 }), "too-large");
  assert.equal(previewKindFor("pic.png", { kind: "image", dataUrl: "data:", mime: "image/png", size: 1, mtimeMs: 1 }), "image");
  assert.equal(previewKindFor("note.html", { kind: "too-large", size: 9, limit: 2, mtimeMs: 1 }), "too-large");
});

test("matchEditorLineEndings preserves CRLF and LF files", () => {
  assert.equal(matchEditorLineEndings("a\nb\n", "a\r\nb\r\n"), "a\r\nb\r\n");
  assert.equal(matchEditorLineEndings("a\r\nb\r\n", "a\r\nb\r\n"), "a\r\nb\r\n");
  assert.equal(matchEditorLineEndings("a\r\nb\r\n", "a\nb\n"), "a\nb\n");
  assert.equal(matchEditorLineEndings("a\nb\n", "a\nb\n"), "a\nb\n");
  assert.equal(matchEditorLineEndings("no-newline", "a\r\n"), "no-newline");
});

test("previewKindFor maps media results and falls back to media", () => {
  const mediaResult = (kind, mime) => ({ kind: "media", media: kind, mime, size: 10 });
  assert.equal(previewKindFor("a.mp3", mediaResult("audio", "audio/mpeg")), "audio");
  assert.equal(previewKindFor("a.mp4", mediaResult("video", "video/mp4")), "video");
  assert.equal(previewKindFor("a.pdf", mediaResult("pdf", "application/pdf")), "pdf");
  assert.equal(previewKindFor("a.mp3", mediaResult("something-else", "x/y")), "media");
  assert.equal(previewKindFor("a.mp3", null), "media");
  assert.equal(previewKindFor("a.mp3", undefined), "media");
  assert.equal(workspacePathForOpen("C:\\ws\\", "media/clip.mp4"), "C:\\ws/media/clip.mp4");
  assert.equal(workspacePathForOpen("/tmp/ws/", "a.wav"), "/tmp/ws/a.wav");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(2048), "2.0 KB");
});

test("mediaKindForExt and mediaMimeForExt cover audio, video and pdf only", () => {
  const cases = {
    ".mp3": ["audio", "audio/mpeg"],
    ".wav": ["audio", "audio/wav"],
    ".ogg": ["audio", "audio/ogg"],
    ".m4a": ["audio", "audio/mp4"],
    ".flac": ["audio", "audio/flac"],
    ".aac": ["audio", "audio/aac"],
    ".opus": ["audio", "audio/opus"],
    ".mp4": ["video", "video/mp4"],
    ".webm": ["video", "video/webm"],
    ".mov": ["video", "video/quicktime"],
    ".m4v": ["video", "video/mp4"],
    ".pdf": ["pdf", "application/pdf"],
  };
  for (const [ext, [kind, mime]] of Object.entries(cases)) {
    assert.equal(fsCore.mediaKindForExt(ext), kind, ext);
    assert.equal(fsCore.mediaMimeForExt(ext), mime, ext);
  }
  assert.equal(fsCore.mediaKindForExt(".MP3"), "audio");
  assert.equal(fsCore.mediaKindForExt(".txt"), undefined);
  assert.equal(fsCore.mediaMimeForExt(".html"), undefined);
});

test("readWorkspaceFile returns media without reading bytes or applying text limits", () => {
  const dir = tempDir("media-read-");
  try {
    fs.writeFileSync(path.join(dir, "song.mp3"), Buffer.from([0xff, 0xfb, 0x90, 0x00]));
    fs.writeFileSync(path.join(dir, "clip.mp4"), Buffer.alloc(fsCore.MAX_TEXT_BYTES + 16));
    fs.writeFileSync(path.join(dir, "doc.pdf"), "%PDF-1.4");
    fs.writeFileSync(path.join(dir, "TONE.WAV"), "RIFF");
    fs.writeFileSync(path.join(dir, "page.html"), "<p>hi</p>");
    assert.deepEqual(fsCore.readWorkspaceFile(dir, "song.mp3"), {
      kind: "media",
      media: "audio",
      mime: "audio/mpeg",
      size: 4,
    });
    const bigVideo = fsCore.readWorkspaceFile(dir, "clip.mp4");
    assert.equal(bigVideo.kind, "media");
    assert.equal(bigVideo.media, "video");
    assert.equal(bigVideo.mime, "video/mp4");
    assert.equal(bigVideo.size, fsCore.MAX_TEXT_BYTES + 16);
    const pdf = fsCore.readWorkspaceFile(dir, "doc.pdf");
    assert.deepEqual(pdf, { kind: "media", media: "pdf", mime: "application/pdf", size: 8 });
    assert.equal(fsCore.readWorkspaceFile(dir, "TONE.WAV").media, "audio");
    assert.equal(fsCore.readWorkspaceFile(dir, "page.html").kind, "text");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("parseRangeHeader handles single ranges, clamping and invalid headers", () => {
  assert.deepEqual(media.parseRangeHeader("bytes=0-99", 1000), { start: 0, end: 99 });
  assert.deepEqual(media.parseRangeHeader("bytes=100-", 1000), { start: 100, end: 999 });
  assert.deepEqual(media.parseRangeHeader("bytes=-50", 1000), { start: 950, end: 999 });
  assert.deepEqual(media.parseRangeHeader("bytes=0-5000", 1000), { start: 0, end: 999 });
  assert.deepEqual(media.parseRangeHeader("bytes=-5000", 1000), { start: 0, end: 999 });
  assert.deepEqual(media.parseRangeHeader("Bytes=5-5", 10), { start: 5, end: 5 });
  assert.equal(media.parseRangeHeader("bytes=1000-", 1000), null);
  assert.equal(media.parseRangeHeader("bytes=200-100", 1000), null);
  assert.equal(media.parseRangeHeader("bytes=-0", 1000), null);
  assert.equal(media.parseRangeHeader("bytes=-", 1000), null);
  assert.equal(media.parseRangeHeader("bytes=abc-def", 1000), null);
  assert.equal(media.parseRangeHeader("bytes=0-1,2-3", 1000), null);
  assert.equal(media.parseRangeHeader("items=0-1", 1000), null);
  assert.equal(media.parseRangeHeader("bytes=0-1", 0), null);
  assert.equal(media.parseRangeHeader(null, 1000), null);
});

test("media token registry validates paths, renews on access and expires", () => {
  const dir = tempDir("media-token-");
  const outside = tempDir("media-outside-");
  const realNow = Date.now;
  try {
    fs.writeFileSync(path.join(dir, "tone.wav"), "RIFFdata");
    fs.writeFileSync(path.join(dir, "notes.txt"), "hi");
    fs.writeFileSync(path.join(outside, "evil.mp3"), "bad");
    const registered = media.registerMediaToken(dir, "tone.wav");
    assert.match(registered.token, /^[0-9a-f]{32}$/);
    assert.equal(registered.media, "audio");
    assert.equal(registered.mime, "audio/wav");

    assert.throws(() => media.registerMediaToken(dir, "../evil.mp3"));
    assert.throws(() => media.registerMediaToken(dir, path.join(outside, "evil.mp3")));
    assert.throws(() => media.registerMediaToken(dir, "notes.txt"));
    assert.throws(() => media.registerMediaToken(dir, "missing.mp3"));
    assert.equal(media.lookupMediaToken("not-a-token"), null);

    const start = 1_800_000_000_000;
    let now = start;
    Date.now = () => now;
    const token = media.registerMediaToken(dir, "tone.wav").token;
    now = start + 29 * 60 * 1000;
    const renewed = media.lookupMediaToken(token);
    assert.ok(renewed);
    assert.equal(renewed.expiresAt, now + media.MEDIA_TOKEN_TTL_MS);
    now = start + 58 * 60 * 1000;
    assert.ok(media.lookupMediaToken(token));
    now = start + 89 * 60 * 1000;
    assert.equal(media.lookupMediaToken(token), null);
  } finally {
    Date.now = realNow;
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test("handleMediaRequest streams full and range responses with revalidation", async () => {
  const dir = tempDir("media-request-");
  try {
    const payload = Buffer.from(Array.from({ length: 256 }, (_, index) => index));
    fs.writeFileSync(path.join(dir, "clip.mp4"), payload);
    const { token } = media.registerMediaToken(dir, "clip.mp4");
    const url = `ompbuddy-file://media/${token}`;

    const full = await media.handleMediaRequest(new Request(url));
    assert.equal(full.status, 200);
    assert.equal(full.headers.get("content-type"), "video/mp4");
    assert.equal(full.headers.get("content-length"), "256");
    assert.equal(full.headers.get("accept-ranges"), "bytes");
    assert.ok(Buffer.from(await full.arrayBuffer()).equals(payload));

    const partial = await media.handleMediaRequest(new Request(url, { headers: { Range: "bytes=0-9" } }));
    assert.equal(partial.status, 206);
    assert.equal(partial.headers.get("content-range"), "bytes 0-9/256");
    assert.equal(partial.headers.get("content-length"), "10");
    assert.equal(partial.headers.get("accept-ranges"), "bytes");
    assert.ok(Buffer.from(await partial.arrayBuffer()).equals(payload.subarray(0, 10)));

    const suffix = await media.handleMediaRequest(new Request(url, { headers: { Range: "bytes=-5" } }));
    assert.equal(suffix.status, 206);
    assert.equal(suffix.headers.get("content-range"), "bytes 251-255/256");
    assert.ok(Buffer.from(await suffix.arrayBuffer()).equals(payload.subarray(251)));

    const tail = await media.handleMediaRequest(new Request(url, { headers: { Range: "bytes=250-" } }));
    assert.equal(tail.status, 206);
    assert.equal(tail.headers.get("content-range"), "bytes 250-255/256");
    assert.equal(tail.headers.get("content-length"), "6");

    const invalid = await media.handleMediaRequest(new Request(url, { headers: { Range: "bytes=200-100" } }));
    assert.equal(invalid.status, 416);
    assert.equal(invalid.headers.get("content-range"), "bytes */256");

    const multi = await media.handleMediaRequest(new Request(url, { headers: { Range: "bytes=0-1,4-5" } }));
    assert.equal(multi.status, 416);

    assert.equal((await media.handleMediaRequest(new Request("ompbuddy-file://media/deadbeef"))).status, 404);
    assert.equal((await media.handleMediaRequest(new Request(`ompbuddy-file://other/${token}`))).status, 404);
    assert.equal((await media.handleMediaRequest(new Request("https://example.com/media/x"))).status, 404);

    fs.rmSync(path.join(dir, "clip.mp4"));
    assert.equal((await media.handleMediaRequest(new Request(url))).status, 404);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
