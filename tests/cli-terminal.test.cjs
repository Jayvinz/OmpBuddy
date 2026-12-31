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


function loadTs(rel) {
  const full = path.join(__dirname, "..", rel);
  const source = fs.readFileSync(full, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  const req = (id) => {
    if (id === "./i18n" || id === "../lib/i18n") return loadI18nStub();
    if (!id.startsWith(".")) throw new Error(`${rel} should not require runtime modules`);
    const target = path.join(path.dirname(full), id.endsWith(".ts") ? id : `${id}.ts`);
    return loadTs(path.relative(path.join(__dirname, ".."), target));
  };
  new Function("exports", "module", "require", outputText)(module.exports, module, req);
  return module.exports;
}

const cliTerminal = loadTs("src/lib/cliTerminal.ts");
const terminalTheme = loadTs("src/lib/terminalTheme.ts");

function key(overrides) {
  return {
    key: "",
    code: "",
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    isComposing: false,
    keyCode: 0,
    ...overrides,
  };
}

test("resolveCliKeyAction maps copy, paste, select-all, search and zoom shortcuts", () => {
  const { resolveCliKeyAction } = cliTerminal;
  const selected = { hasSelection: true };
  const unselected = { hasSelection: false };

  assert.deepEqual(resolveCliKeyAction(key({ key: "c", code: "KeyC", ctrlKey: true }), selected), { type: "copy" });
  assert.deepEqual(resolveCliKeyAction(key({ key: "c", code: "KeyC", metaKey: true }), selected), { type: "copy" });
  assert.equal(resolveCliKeyAction(key({ key: "c", code: "KeyC", ctrlKey: true }), unselected), null);
  assert.deepEqual(
    resolveCliKeyAction(key({ key: "C", code: "KeyC", ctrlKey: true, shiftKey: true }), selected),
    { type: "copy" },
  );
  assert.equal(resolveCliKeyAction(key({ key: "C", code: "KeyC", ctrlKey: true, shiftKey: true }), unselected), null);

  for (const event of [
    key({ key: "v", code: "KeyV", ctrlKey: true }),
    key({ key: "V", code: "KeyV", ctrlKey: true, shiftKey: true }),
    key({ key: "Insert", code: "Insert", shiftKey: true }),
  ]) {
    assert.deepEqual(resolveCliKeyAction(event, unselected), { type: "paste" });
  }

  assert.deepEqual(
    resolveCliKeyAction(key({ key: "A", code: "KeyA", ctrlKey: true, shiftKey: true }), unselected),
    { type: "selectAll" },
  );
  assert.equal(resolveCliKeyAction(key({ key: "a", code: "KeyA", ctrlKey: true }), unselected), null);
  assert.deepEqual(resolveCliKeyAction(key({ key: "f", code: "KeyF", ctrlKey: true }), unselected), { type: "search" });
  assert.equal(
    resolveCliKeyAction(key({ key: "F", code: "KeyF", ctrlKey: true, shiftKey: true }), unselected),
    null,
  );

  assert.deepEqual(resolveCliKeyAction(key({ key: "=", code: "Equal", ctrlKey: true }), unselected), {
    type: "zoom",
    zoom: "in",
  });
  assert.deepEqual(resolveCliKeyAction(key({ key: "+", code: "Equal", ctrlKey: true, shiftKey: true }), unselected), {
    type: "zoom",
    zoom: "in",
  });
  assert.deepEqual(resolveCliKeyAction(key({ key: "-", code: "Minus", ctrlKey: true }), unselected), {
    type: "zoom",
    zoom: "out",
  });
  assert.deepEqual(resolveCliKeyAction(key({ key: "0", code: "Digit0", ctrlKey: true }), unselected), {
    type: "zoom",
    zoom: "reset",
  });
});

test("resolveCliKeyAction encodes modified enter and ctrl+backspace", () => {
  const { resolveCliKeyAction } = cliTerminal;
  const state = { hasSelection: false };
  assert.deepEqual(resolveCliKeyAction(key({ key: "Enter", code: "Enter", shiftKey: true }), state), {
    type: "send",
    data: "\x1b[13;2u",
  });
  assert.deepEqual(resolveCliKeyAction(key({ key: "Enter", code: "Enter", ctrlKey: true }), state), {
    type: "send",
    data: "\x1b[13;2u",
  });
  assert.equal(resolveCliKeyAction(key({ key: "Enter", code: "Enter", altKey: true }), state), null);
  assert.equal(resolveCliKeyAction(key({ key: "Enter", code: "Enter" }), state), null);
  assert.deepEqual(resolveCliKeyAction(key({ key: "Backspace", code: "Backspace", ctrlKey: true }), state), {
    type: "send",
    data: "\x17",
  });
  assert.deepEqual(resolveCliKeyAction(key({ key: "Backspace", code: "Backspace", metaKey: true }), state), {
    type: "send",
    data: "\x15",
  });
  assert.equal(resolveCliKeyAction(key({ key: "Backspace", code: "Backspace" }), state), null);
  assert.equal(resolveCliKeyAction(key({ key: "k", code: "KeyK", ctrlKey: true }), state), null);
});

test("resolveCliKeyAction passes through during IME composition and ignores action repeats", () => {
  const { resolveCliKeyAction } = cliTerminal;
  const state = { hasSelection: true };
  assert.equal(
    resolveCliKeyAction(key({ key: "Enter", code: "Enter", shiftKey: true, isComposing: true }), state),
    null,
  );
  assert.equal(
    resolveCliKeyAction(key({ key: "Enter", code: "Enter", shiftKey: true, keyCode: 229 }), state),
    null,
  );
  assert.deepEqual(
    resolveCliKeyAction(key({ key: "v", code: "KeyV", ctrlKey: true, repeat: true }), state),
    { type: "none" },
  );
  assert.deepEqual(
    resolveCliKeyAction(key({ key: "c", code: "KeyC", ctrlKey: true, repeat: true }), state),
    { type: "none" },
  );
  assert.deepEqual(
    resolveCliKeyAction(key({ key: "=", code: "Equal", ctrlKey: true, repeat: true }), state),
    { type: "zoom", zoom: "in" },
  );
  assert.deepEqual(
    resolveCliKeyAction(key({ key: "Backspace", code: "Backspace", ctrlKey: true, repeat: true }), state),
    { type: "send", data: "\x17" },
  );
});

test("isImeComposing detects isComposing flag and keyCode 229", () => {
  const { isImeComposing } = cliTerminal;
  assert.equal(isImeComposing({ isComposing: true }), true);
  assert.equal(isImeComposing({ keyCode: 229 }), true);
  assert.equal(isImeComposing({ isComposing: false, keyCode: 13 }), false);
  assert.equal(isImeComposing({}), false);
});

test("cssColorToOscRgb converts hex and rgb colors to 16-bit OSC channels", () => {
  const { cssColorToOscRgb } = cliTerminal;
  assert.equal(cssColorToOscRgb("#fff"), "rgb:ffff/ffff/ffff");
  assert.equal(cssColorToOscRgb("#ffffff"), "rgb:ffff/ffff/ffff");
  assert.equal(cssColorToOscRgb("#1e1e1e"), "rgb:1e1e/1e1e/1e1e");
  assert.equal(cssColorToOscRgb("rgb(255, 255, 255)"), "rgb:ffff/ffff/ffff");
  assert.equal(cssColorToOscRgb("rgba(0, 0, 0, 0.5)"), "rgb:0000/0000/0000");
  assert.equal(cssColorToOscRgb("rgb(100%, 0%, 50%)"), "rgb:ffff/0000/8080");
  assert.equal(cssColorToOscRgb("not-a-color"), null);
  assert.equal(cssColorToOscRgb(""), null);
});

test("parseOscColorQuerySlots recognizes single and paired color queries", () => {
  const { parseOscColorQuerySlots } = cliTerminal;
  assert.deepEqual(parseOscColorQuerySlots(10, "?"), [10]);
  assert.deepEqual(parseOscColorQuerySlots(11, "?"), [11]);
  assert.deepEqual(parseOscColorQuerySlots(12, "?"), [12]);
  assert.deepEqual(parseOscColorQuerySlots(10, "?;?"), [10, 11]);
  assert.deepEqual(parseOscColorQuerySlots(10, " ?;? "), [10, 11]);
  assert.equal(parseOscColorQuerySlots(11, "?;?"), null);
  assert.equal(parseOscColorQuerySlots(10, "#ffffff"), null);
  assert.equal(parseOscColorQuerySlots(12, "rgb:ffff/0000/0000"), null);
  assert.equal(parseOscColorQuerySlots(10, ""), null);
});

test("buildOscColorReplies replies with the current theme colors", () => {
  const { buildOscColorReplies } = cliTerminal;
  const light = { foreground: "#1f1f1f", background: "#ffffff", cursor: "#1f1f1f" };
  assert.deepEqual(buildOscColorReplies([10], light), ["\x1b]10;rgb:1f1f/1f1f/1f1f\x07"]);
  assert.deepEqual(buildOscColorReplies([11], light), ["\x1b]11;rgb:ffff/ffff/ffff\x07"]);
  assert.deepEqual(buildOscColorReplies([12], light), ["\x1b]12;rgb:1f1f/1f1f/1f1f\x07"]);
  assert.deepEqual(buildOscColorReplies([10, 11], light), [
    "\x1b]10;rgb:1f1f/1f1f/1f1f\x07",
    "\x1b]11;rgb:ffff/ffff/ffff\x07",
  ]);
  const dark = { foreground: "#e5e5e5", background: "#1e1e1e" };
  assert.deepEqual(buildOscColorReplies([10, 11], dark), [
    "\x1b]10;rgb:e5e5/e5e5/e5e5\x07",
    "\x1b]11;rgb:1e1e/1e1e/1e1e\x07",
  ]);
  assert.deepEqual(buildOscColorReplies([12], dark), ["\x1b]12;rgb:e5e5/e5e5/e5e5\x07"]);
  assert.deepEqual(buildOscColorReplies([10], {}), []);
});

test("mode 2031 reply and theme notification sequences", () => {
  const { mode2031Reply, mode2031SequenceFor, isDecrqm2031, isMode2031Param } = cliTerminal;
  assert.equal(mode2031Reply(true), "\x1b[?2031;1$y");
  assert.equal(mode2031Reply(false), "\x1b[?2031;2$y");
  assert.equal(mode2031SequenceFor(true), "\x1b[?997;1n");
  assert.equal(mode2031SequenceFor(false), "\x1b[?997;2n");
  assert.equal(isDecrqm2031([2031]), true);
  assert.equal(isDecrqm2031([2030]), false);
  assert.equal(isDecrqm2031([[2031]]), false);
  assert.equal(isMode2031Param([2031]), true);
  assert.equal(isMode2031Param([1004, 2031, 2004]), true);
  assert.equal(isMode2031Param([[2031, 1]]), true);
  assert.equal(isMode2031Param([2030]), false);
});

test("search helpers validate regex and format result status", () => {
  const { isValidRegex, formatSearchStatus } = cliTerminal;
  assert.equal(isValidRegex("foo.*bar"), true);
  assert.equal(isValidRegex("foo("), false);
  assert.equal(formatSearchStatus(-1, 0), "无结果");
  assert.equal(formatSearchStatus(0, 0), "无结果");
  assert.equal(formatSearchStatus(-1, 500), "500+");
  assert.equal(formatSearchStatus(0, 3), "1/3");
  assert.equal(formatSearchStatus(2, 3), "3/3");
});

test("chunkPasteText splits by UTF-8 bytes without breaking surrogate pairs", () => {
  const { chunkPasteText, utf8ByteLength } = cliTerminal;
  assert.equal(utf8ByteLength("abc"), 3);
  assert.equal(utf8ByteLength("中文"), 6);
  assert.equal(utf8ByteLength("😀"), 4);
  assert.deepEqual(chunkPasteText("", 16), []);
  assert.deepEqual(chunkPasteText("hello", 16), ["hello"]);
  assert.deepEqual(chunkPasteText("abcdef", 2), ["ab", "cd", "ef"]);
  assert.deepEqual(chunkPasteText("中文", 3), ["中", "文"]);
  const emoji = "😀😀😀";
  const chunks = chunkPasteText(emoji, 4);
  assert.deepEqual(chunks, ["😀", "😀", "😀"]);
  for (const chunk of chunks) assert.equal(utf8ByteLength(chunk) <= 4, true);
  const large = "a".repeat(40 * 1024);
  const largeChunks = chunkPasteText(large);
  assert.equal(largeChunks.length, 3);
  assert.equal(largeChunks.every((chunk) => utf8ByteLength(chunk) <= 16 * 1024), true);
  assert.equal(largeChunks.join(""), large);
});

test("pendingAfterSeq drops live chunks already covered by the replay buffer", () => {
  const { pendingAfterSeq } = cliTerminal;
  const items = [{ seq: 1, data: "a" }, { seq: 2, data: "b" }, { seq: 3, data: "c" }];
  assert.deepEqual(pendingAfterSeq(items, 0), items);
  assert.deepEqual(pendingAfterSeq(items, 2), [items[2]]);
  assert.deepEqual(pendingAfterSeq(items, 3), []);
  assert.deepEqual(pendingAfterSeq([], 5), []);
});

test("buildCliTerminalOptions matches the Orca baseline", () => {
  const { buildCliTerminalOptions, CLI_TERMINAL_FONT_SIZE, CLI_TERMINAL_SCROLLBACK } = cliTerminal;
  const theme = { background: "#ffffff", foreground: "#1f1f1f" };
  const options = buildCliTerminalOptions({ theme, fontFamily: "Consolas, monospace", minimumContrastRatio: 4.5 });
  assert.equal(options.allowProposedApi, true);
  assert.equal(options.logLevel, "error");
  assert.equal(options.cursorBlink, true);
  assert.equal(options.cursorStyle, "block");
  assert.equal(options.cursorInactiveStyle, "outline");
  assert.equal(options.fontSize, CLI_TERMINAL_FONT_SIZE);
  assert.equal(options.lineHeight, 1.25);
  assert.equal(options.fontFamily, "Consolas, monospace");
  assert.equal(options.fontWeight, 400);
  assert.equal(options.fontWeightBold, 700);
  assert.equal(options.scrollback, CLI_TERMINAL_SCROLLBACK);
  assert.equal(options.scrollSensitivity, 1.15);
  assert.equal(options.fastScrollSensitivity, 5);
  assert.equal(options.scrollOnUserInput, true);
  assert.equal(options.allowTransparency, false);
  assert.equal(options.minimumContrastRatio, 4.5);
  assert.equal(options.drawBoldTextInBrightColors, true);
  assert.equal(options.macOptionIsMeta, false);
  assert.equal(options.macOptionClickForcesSelection, true);
  assert.deepEqual(options.windowOptions, { getWinSizePixels: true, getCellSizePixels: true });
  assert.equal(options.convertEol, false);
  assert.equal(options.theme, theme);
});

test("isDarkBackground classifies by Rec.709 luminance", () => {
  const { isDarkBackground } = terminalTheme;
  assert.equal(isDarkBackground("#ffffff"), false);
  assert.equal(isDarkBackground("#000000"), true);
  assert.equal(isDarkBackground("#1f1f1f"), true);
  assert.equal(isDarkBackground("#1e1e1e"), true);
  assert.equal(isDarkBackground("rgb(30, 30, 30)"), true);
  assert.equal(isDarkBackground("rgb(255, 255, 255)"), false);
  assert.equal(isDarkBackground("#fff"), false);
  assert.equal(isDarkBackground("transparent"), false);
  assert.equal(isDarkBackground(""), false);
});

test("buildTerminalThemeFromVars uses light defaults, fallbacks and dark palette", () => {
  const { buildTerminalThemeFromVars } = terminalTheme;

  const empty = buildTerminalThemeFromVars(() => "");
  assert.equal(empty.isDark, false);
  assert.equal(empty.theme.background, "#ffffff");
  assert.equal(empty.theme.foreground, "#1f1f1f");
  assert.equal(empty.theme.cursor, "#1f1f1f");
  assert.equal(empty.theme.selectionBackground, "#c9f2ea");
  assert.equal(empty.theme.black, "#1f1f1f");
  assert.equal(empty.theme.red, "#b42c3f");
  assert.equal(empty.theme.extendedAnsi, undefined);

  const vars = (map) => (name) => map[name] ?? "";
  const light = buildTerminalThemeFromVars(
    vars({
      "--wb-terminal-bg": "#ffffff",
      "--wb-terminal-fg": "#1f1f1f",
      "--wb-terminal-selection": "#c9f2ea",
      "--wb-brand-soft-strong": "#c9f2ea",
    }),
  );
  assert.equal(light.isDark, false);
  assert.equal(light.theme.selectionBackground, "#c9f2ea");

  const dark = buildTerminalThemeFromVars(
    vars({
      "--wb-terminal-bg": "#1e1e1e",
      "--wb-terminal-fg": "#e5e5e5",
      "--wb-brand-soft-strong": "#c9f2ea",
    }),
  );
  assert.equal(dark.isDark, true);
  assert.equal(dark.theme.background, "#1e1e1e");
  assert.equal(dark.theme.foreground, "#e5e5e5");
  assert.equal(dark.theme.cursor, "#e5e5e5");
  assert.equal(dark.theme.selectionBackground, "#264f78");
  assert.equal(dark.theme.black, "#000000");
  assert.equal(dark.theme.red, "#cd3131");
  assert.equal(dark.theme.brightWhite, "#e5e5e5");
  assert.equal(dark.theme.extendedAnsi, undefined);

  const panelFallback = buildTerminalThemeFromVars(vars({ "--wb-panel-bg": "#101010" }));
  assert.equal(panelFallback.isDark, true);
  assert.equal(panelFallback.theme.background, "#101010");
  assert.equal(panelFallback.theme.foreground, "#e6e6e6");

  const bgFallback = buildTerminalThemeFromVars(vars({ "--wb-bg": "#202020" }));
  assert.equal(bgFallback.isDark, true);
  assert.equal(bgFallback.theme.background, "#202020");

  const invalid = buildTerminalThemeFromVars(vars({ "--wb-terminal-bg": "not-a-color" }));
  assert.equal(invalid.isDark, false);
  assert.equal(invalid.theme.background, "not-a-color");
});

test("terminalThemesEqual compares every theme field including extendedAnsi", () => {
  const { terminalThemesEqual } = terminalTheme;
  const base = { background: "#fff", foreground: "#111" };
  assert.equal(terminalThemesEqual(base, { background: "#fff", foreground: "#111" }), true);
  assert.equal(terminalThemesEqual(base, { background: "#000", foreground: "#111" }), false);
  assert.equal(terminalThemesEqual(base, { background: "#fff", foreground: "#111", cursor: "#111" }), false);
  assert.equal(terminalThemesEqual(null, base), false);
  assert.equal(
    terminalThemesEqual({ ...base, extendedAnsi: ["#111", "#222"] }, { ...base, extendedAnsi: ["#111", "#222"] }),
    true,
  );
  assert.equal(
    terminalThemesEqual({ ...base, extendedAnsi: ["#111", "#222"] }, { ...base, extendedAnsi: ["#111", "#333"] }),
    false,
  );
  assert.equal(terminalThemesEqual({ ...base, extendedAnsi: ["#111"] }, base), false);
});

test("minimumContrastRatioForTheme uses 4.5 for light and 3 for dark", () => {
  const { minimumContrastRatioForTheme } = terminalTheme;
  assert.equal(minimumContrastRatioForTheme(false), 4.5);
  assert.equal(minimumContrastRatioForTheme(true), 3);
});
