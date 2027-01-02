const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { after } = require("node:test");
const ts = require("typescript");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");

function loadTs(rel, stubs = {}) {
  const source = fs.readFileSync(path.join(ROOT, rel), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (stubs[id]) return stubs[id];
    throw new Error(`${rel} should not require runtime module ${id}`);
  });
  return module.exports;
}

const dom = new JSDOM("<!doctype html><html><body></body></html>");
globalThis.DOMParser = dom.window.DOMParser;
after(() => {
  delete globalThis.DOMParser;
});

const sharedHtmlForm = require("../out/debug/electron/shared/html-form.js");
const { buildFormData, initialFormState, parseFormHtml, validateField, validateForm } = loadTs("src/lib/htmlForm.ts", {
  "../../electron/shared/html-form": sharedHtmlForm,
});

test("parses a radio question with options and submits the picked value", () => {
  const html = [
    "<form>",
    "  <fieldset>",
    "    <legend>Which <code>color</code> do you prefer?</legend>",
    '    <label><p><input type="radio" name="color" value="red"> Red</p></label>',
    '    <label><p><input type="radio" name="color" value="green" checked> Green</p></label>',
    '    <label><p><input type="radio" name="color" value="blue"> Blue</p></label>',
    "  </fieldset>",
    "</form>",
  ].join("\n");
  const form = parseFormHtml(html);
  assert.equal(form.sections.length, 1);
  assert.equal(form.sections[0].title, "Which color do you prefer?");
  assert.equal(form.fields.length, 1);
  const field = form.fields[0];
  assert.equal(field.kind, "choice");
  assert.equal(field.name, "color");
  assert.equal(field.multi, false);
  assert.deepEqual(
    field.options.map((option) => [option.value, option.label, option.checked]),
    [
      ["red", "Red", false],
      ["green", "Green", true],
      ["blue", "Blue", false],
    ],
  );
  assert.equal(field.other, true);

  const state = initialFormState(form);
  assert.deepEqual(buildFormData(form, state), { color: "green" });
  state.choices[field.index] = [2];
  assert.deepEqual(buildFormData(form, state), { color: "blue" });

  const two = parseFormHtml(
    '<form><fieldset><legend>Q1</legend><label><input type="radio" name="a" value="1" checked> One</label></fieldset>' +
      '<fieldset><legend>Q2</legend><label><input type="radio" name="b" value="2" checked> Two</label></fieldset></form>',
  );
  assert.deepEqual(two.sections.map((section) => section.title), ["Q1", "Q2"]);
  assert.deepEqual(buildFormData(two, initialFormState(two)), { a: "1", b: "2" });
});

test("parses checkbox groups with defaults and preserves array vs single checkbox values", () => {
  const html = [
    "<form><fieldset><legend>Auth</legend>",
    '<label><input type="checkbox" name="auth" value="password" checked> Password</label>',
    '<label><input type="checkbox" name="auth" value="oauth" checked> OAuth</label>',
    '<label><input type="checkbox" name="auth" value="magic"> Magic</label>',
    "</fieldset>",
    '<label><input type="checkbox" name="agree" value="yes"> Agree</label>',
    "</form>",
  ].join("");
  const form = parseFormHtml(html);
  const auth = form.fields.find((field) => field.name === "auth");
  const agree = form.fields.find((field) => field.name === "agree");
  const state = initialFormState(form);
  assert.deepEqual(buildFormData(form, state), { auth: ["password", "oauth"] });
  state.choices[auth.index] = [1, 2];
  state.choices[agree.index] = [0];
  assert.deepEqual(buildFormData(form, state), { auth: ["oauth", "magic"], agree: "yes" });
  state.choices[agree.index] = [];
  assert.deepEqual(buildFormData(form, state), { auth: ["oauth", "magic"] });
});

test("parses hidden inputs, label-for text fields, textareas, selects and Other answers", () => {
  const html = [
    "<form>",
    '<input type="hidden" name="token" value="abc">',
    "<p>Tell us more</p>",
    '<label for="name">Your name</label><input id="name" name="name" type="text" value="Ada">',
    '<label>Notes <textarea name="notes" rows="4">hello</textarea></label>',
    '<select name="size"><option value="s">Small</option><option value="m" selected>Medium</option></select>',
    '<fieldset><legend>Pick one</legend>',
    '<label><input type="radio" name="choice" value="a"> A</label>',
    '<label><input type="radio" name="choice" value="b" checked> B</label>',
    "</fieldset>",
    "</form>",
  ].join("");
  const form = parseFormHtml(html);
  const name = form.fields.find((field) => field.name === "name");
  const notes = form.fields.find((field) => field.name === "notes");
  const size = form.fields.find((field) => field.name === "size");
  const choice = form.fields.find((field) => field.name === "choice");
  assert.equal(name.label, "Your name");
  assert.equal(name.type, "text");
  assert.equal(notes.multiline, true);
  assert.equal(notes.rows, 4);
  assert.equal(notes.label, "Notes");
  assert.equal(size.kind, "choice");
  assert.equal(size.select, true);
  assert.equal(size.other, false);
  assert.equal(choice.other, true);

  const state = initialFormState(form);
  assert.deepEqual(buildFormData(form, state), {
    token: "abc",
    name: "Ada",
    notes: "hello",
    size: "m",
    choice: "b",
  });

  state.other[choice.index] = "  custom  ";
  assert.deepEqual(buildFormData(form, state), {
    token: "abc",
    name: "Ada",
    notes: "hello",
    size: "m",
    choice: "custom",
  });
  const checks = parseFormHtml(
    '<form><fieldset><legend>Pick</legend><label><input type="checkbox" name="pick" value="a" checked> A</label><label><input type="checkbox" name="pick" value="b"> B</label></fieldset></form>',
  );
  const checksField = checks.fields[0];
  const checksState = initialFormState(checks);
  checksState.other[checksField.index] = "extra";
  assert.deepEqual(buildFormData(checks, checksState), { pick: ["a", "extra"] });
  checksState.other[checksField.index] = "a";
  assert.deepEqual(buildFormData(checks, checksState), { pick: ["a"] });
});

test("parses booldeck cards and submits yes/no verdicts or omits skipped cards", () => {
  const html =
    '<form><p>Pick a card</p><booldeck yes="Keep" no="Drop">' +
    '<card name="one"><p>First thing</p></card>' +
    '<card name="two"><p>Second thing</p></card>' +
    "</booldeck></form>";
  const form = parseFormHtml(html);
  assert.equal(form.cards.length, 2);
  assert.equal(form.cards[0].yes, "Keep");
  assert.equal(form.cards[0].no, "Drop");
  assert.equal(form.cards[0].text, "First thing");
  const state = initialFormState(form);
  assert.deepEqual(buildFormData(form, state), {});
  state.cards.one = true;
  state.cards.two = false;
  assert.deepEqual(buildFormData(form, state), { one: true, two: false });
  const withUnnamed = { ...form, cards: [{ name: "", text: "skip", yes: "Y", no: "N" }, ...form.cards] };
  assert.deepEqual(buildFormData(withUnnamed, state), { one: true, two: false });
});

test("returns no fields for a form without named controls", () => {
  const form = parseFormHtml("<form><p>Just text</p></form>");
  assert.equal(form.fields.length, 0);
  assert.equal(form.cards.length, 0);
  assert.equal(form.sections[0].blocks[0].text, "Just text");
});

test("parses form constraints and validates fields with localized-ready error codes", () => {
  const html = [
    "<form>",
    '<fieldset><legend>Color</legend><label><input type="radio" name="color" value="red" required> Red</label><label><input type="radio" name="color" value="blue"> Blue</label></fieldset>',
    '<label>Email <input type="email" name="email" required></label>',
    '<label>Age <input type="number" name="age" min="18" max="99"></label>',
    '<label>Code <input type="text" name="code" pattern="[A-Z]{2}[0-9]+" minlength="3" maxlength="5"></label>',
    '<label>Site <input type="url" name="site"></label>',
    '<label>Bio <textarea name="bio" maxlength="4"></textarea></label>',
    '<label>Bad pattern <input type="text" name="bad" pattern="["></label>',
    '<input name="sentry_dsn">',
    "</form>",
  ].join("");
  const form = parseFormHtml(html);
  const byName = (name) => form.fields.find((field) => field.name === name);
  const color = byName("color");
  const email = byName("email");
  const age = byName("age");
  const code = byName("code");
  const site = byName("site");
  const bio = byName("bio");
  const bad = byName("bad");
  const dsn = byName("sentry_dsn");
  assert.equal(color.required, true);
  assert.equal(email.required, true);
  assert.equal(age.min, 18);
  assert.equal(age.max, 99);
  assert.equal(age.required, false);
  assert.equal(code.minLength, 3);
  assert.equal(code.maxLength, 5);
  assert.equal(code.pattern, "[A-Z]{2}[0-9]+");
  assert.equal(bio.maxLength, 4);
  assert.equal(dsn.label, "sentry dsn");
  assert.equal(bad.pattern, "[");

  const state = initialFormState(form);
  assert.deepEqual(validateField(form, state, color.index), { code: "required" });
  assert.deepEqual(validateField(form, state, email.index), { code: "required" });
  assert.equal(validateField(form, state, age.index), undefined);

  state.choices[color.index] = [0];
  state.texts[email.index] = "not-an-email";
  state.texts[age.index] = "abc";
  state.texts[code.index] = "A";
  state.texts[site.index] = "not a url";
  state.texts[bio.index] = "12345";
  state.texts[bad.index] = "anything";
  assert.equal(validateField(form, state, color.index), undefined);
  assert.deepEqual(validateField(form, state, email.index), { code: "email" });
  assert.deepEqual(validateField(form, state, age.index), { code: "notANumber" });
  assert.deepEqual(validateField(form, state, code.index), { code: "minLength", value: 3 });
  assert.deepEqual(validateField(form, state, site.index), { code: "url" });
  assert.deepEqual(validateField(form, state, bio.index), { code: "maxLength", value: 4 });
  assert.equal(validateField(form, state, bad.index), undefined);

  state.texts[email.index] = "a@b.co";
  state.texts[age.index] = "17";
  state.texts[code.index] = "A123456";
  state.texts[site.index] = "https://example.com/path";
  state.texts[bio.index] = "ok";
  assert.equal(validateField(form, state, email.index), undefined);
  assert.deepEqual(validateField(form, state, age.index), { code: "min", value: 18 });
  assert.deepEqual(validateField(form, state, code.index), { code: "maxLength", value: 5 });
  assert.equal(validateField(form, state, site.index), undefined);
  assert.equal(validateField(form, state, bio.index), undefined);

  state.texts[age.index] = "100";
  state.texts[code.index] = "ABCDE";
  assert.deepEqual(validateField(form, state, age.index), { code: "max", value: 99 });
  assert.deepEqual(validateField(form, state, code.index), { code: "pattern", value: "[A-Z]{2}[0-9]+" });
  state.texts[age.index] = "42";
  state.texts[code.index] = "AB12";
  assert.equal(validateField(form, state, age.index), undefined);
  assert.equal(validateField(form, state, code.index), undefined);

  state.texts[email.index] = "  ";
  assert.deepEqual(validateField(form, state, email.index), { code: "required" });
  state.choices[color.index] = [];
  const errors = validateForm(form, state);
  assert.equal(errors[color.index]?.code, "required");
  assert.equal(errors[email.index]?.code, "required");

  const checks = parseFormHtml(
    '<form><input type="checkbox" name="tags" value="a" required><input type="checkbox" name="tags" value="b"></form>',
  );
  const checkField = checks.fields[0];
  const checkState = initialFormState(checks);
  assert.deepEqual(validateField(checks, checkState, checkField.index), { code: "chooseAtLeastOne" });
  checkState.choices[checkField.index] = [1];
  assert.equal(validateField(checks, checkState, checkField.index), undefined);
});
