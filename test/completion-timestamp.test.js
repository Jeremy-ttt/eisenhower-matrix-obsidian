"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

/* Stub the Obsidian runtime module so main.js can be required in Node */
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "obsidian") {
    class Stub {}
    return {
      Plugin: Stub,
      ItemView: Stub,
      PluginSettingTab: Stub,
      Setting: Stub,
      Menu: Stub,
      Modal: Stub,
      Notice: Stub,
      MarkdownRenderer: {},
      Component: Stub,
      Keymap: {},
      Platform: { isMobile: false },
      normalizePath: (p) => p,
      setIcon: () => {},
    };
  }
  return origLoad.apply(this, arguments);
};

const EisenhowerMatrixPlugin = require("../main.js");
const {
  parseDoc,
  serializeDoc,
  docToData,
  skeletonMarkdown,
  ops,
  parseTaskLine,
  formatTaskLine,
  localDateTime,
  formatCompletionTimestamp,
  DEFAULT_SETTINGS,
} = EisenhowerMatrixPlugin.model;

const FIXED_NOW = new Date(2026, 11, 22, 22, 55, 0); // 2026-12-22 22:55 local time

test("DEFAULT_SETTINGS defaults completionTimestampFormat to datetime", () => {
  assert.equal(DEFAULT_SETTINGS.completionTimestampFormat, "datetime");
});

test("localDateTime and formatCompletionTimestamp format local time correctly", () => {
  const earlyMorning = new Date(2026, 0, 5, 7, 3, 0); // 2026-01-05 07:03 local
  assert.equal(localDateTime(earlyMorning), "2026-01-05 07:03");

  assert.equal(
    formatCompletionTimestamp({ completionTimestampFormat: "datetime" }, FIXED_NOW),
    "2026-12-22 22:55"
  );
  assert.equal(
    formatCompletionTimestamp({ completionTimestampFormat: "date" }, FIXED_NOW),
    "2026-12-22"
  );
  assert.equal(
    formatCompletionTimestamp({ completionTimestampFormat: "off" }, FIXED_NOW),
    null
  );
  assert.equal(formatCompletionTimestamp(undefined, FIXED_NOW), "2026-12-22 22:55");
});

test("parseTaskLine parses datetime and date-only completion timestamps", () => {
  assert.deepEqual(parseTaskLine("Ship release ✅ 2026-12-22 22:55"), {
    text: "Ship release",
    date: null,
    person: null,
    completedAt: "2026-12-22 22:55",
  });

  assert.deepEqual(parseTaskLine("Ship release ✅ 2026-12-22"), {
    text: "Ship release",
    date: null,
    person: null,
    completedAt: "2026-12-22",
  });
});

test("parseTaskLine handles ✅, 📅, and 👤 in any order", () => {
  const cases = [
    "Review PR 👤 Alice Smith 📅 2026-12-25 ✅ 2026-12-22 22:55",
    "Review PR ✅ 2026-12-22 22:55 👤 Alice Smith 📅 2026-12-25",
    "Review PR 📅 2026-12-25 ✅ 2026-12-22 22:55 👤 Alice Smith",
    "Review PR 👤 Alice Smith ✅ 2026-12-22 22:55 📅 2026-12-25",
    "Review PR 📅 2026-12-25 👤 Alice Smith ✅ 2026-12-22 22:55",
    "Review PR ✅ 2026-12-22 22:55 📅 2026-12-25 👤 Alice Smith",
  ];

  for (const raw of cases) {
    assert.deepEqual(parseTaskLine(raw), {
      text: "Review PR",
      date: "2026-12-25",
      person: "Alice Smith",
      completedAt: "2026-12-22 22:55",
    });
  }

  assert.deepEqual(parseTaskLine("Follow up 👤 Bob ✅ 2026-12-22"), {
    text: "Follow up",
    date: null,
    person: "Bob",
    completedAt: "2026-12-22",
  });
});

test("formatTaskLine includes ✅ only when completedAt is present", () => {
  assert.equal(
    formatTaskLine({
      text: "Review PR",
      done: true,
      person: "Alice",
      date: "2026-12-25",
      completedAt: "2026-12-22 22:55",
    }),
    "- [x] Review PR 👤 Alice 📅 2026-12-25 ✅ 2026-12-22 22:55"
  );

  assert.equal(
    formatTaskLine({
      text: "Review PR",
      done: true,
      person: null,
      date: null,
      completedAt: "2026-12-22",
    }),
    "- [x] Review PR ✅ 2026-12-22"
  );

  assert.equal(
    formatTaskLine({
      text: "Review PR",
      done: false,
      person: null,
      date: null,
      completedAt: null,
    }),
    "- [ ] Review PR"
  );
});

test("ops.toggle records and clears completion timestamp for datetime, date, and off", () => {
  // datetime (default)
  const doc1 = parseDoc(skeletonMarkdown());
  ops.add(doc1, "do", { text: "Write tests", done: false }, { completionTimestampFormat: "datetime" }, FIXED_NOW);
  ops.toggle(doc1, "do", 0, "Write tests", { completionTimestampFormat: "datetime" }, FIXED_NOW);
  assert.match(serializeDoc(doc1), /- \[x\] Write tests ✅ 2026-12-22 22:55/);
  assert.equal(docToData(doc1).do[0].completedAt, "2026-12-22 22:55");

  // toggle back to undone removes ✅
  ops.toggle(doc1, "do", 0, "Write tests", { completionTimestampFormat: "datetime" }, FIXED_NOW);
  const undoneMd = serializeDoc(doc1);
  assert.match(undoneMd, /- \[ \] Write tests$/m);
  assert.doesNotMatch(undoneMd, /✅/);
  assert.equal(docToData(doc1).do[0].completedAt, null);

  // date-only format
  ops.toggle(doc1, "do", 0, "Write tests", { completionTimestampFormat: "date" }, FIXED_NOW);
  assert.match(serializeDoc(doc1), /- \[x\] Write tests ✅ 2026-12-22$/m);
  assert.equal(docToData(doc1).do[0].completedAt, "2026-12-22");

  // toggling undone even when setting is now "off" still clears existing ✅
  ops.toggle(doc1, "do", 0, "Write tests", { completionTimestampFormat: "off" }, FIXED_NOW);
  assert.match(serializeDoc(doc1), /- \[ \] Write tests$/m);
  assert.doesNotMatch(serializeDoc(doc1), /✅/);

  // toggling done when setting is "off" does not record ✅
  ops.toggle(doc1, "do", 0, "Write tests", { completionTimestampFormat: "off" }, FIXED_NOW);
  assert.match(serializeDoc(doc1), /- \[x\] Write tests$/m);
  assert.doesNotMatch(serializeDoc(doc1), /✅/);
  assert.equal(docToData(doc1).do[0].completedAt, null);
});

test("ops.add in Eliminate with auto-complete records timestamp respecting setting", () => {
  const doc = parseDoc(skeletonMarkdown());
  ops.add(doc, "eliminate", { text: "Noise A", done: true }, { completionTimestampFormat: "datetime" }, FIXED_NOW);
  ops.add(doc, "eliminate", { text: "Noise B", done: true }, { completionTimestampFormat: "date" }, FIXED_NOW);
  ops.add(doc, "eliminate", { text: "Noise C", done: true }, { completionTimestampFormat: "off" }, FIXED_NOW);

  const md = serializeDoc(doc);
  assert.match(md, /- \[x\] Noise A ✅ 2026-12-22 22:55/);
  assert.match(md, /- \[x\] Noise B ✅ 2026-12-22$/m);
  assert.match(md, /- \[x\] Noise C$/m);

  const items = docToData(doc).eliminate;
  assert.equal(items[0].completedAt, "2026-12-22 22:55");
  assert.equal(items[1].completedAt, "2026-12-22");
  assert.equal(items[2].completedAt, null);
});

test("ops.move to/from Eliminate with autoCompleteEliminate records and clears completedAt", () => {
  const settings = { autoCompleteEliminate: true, completionTimestampFormat: "datetime" };
  const doc = parseDoc(skeletonMarkdown());
  ops.add(doc, "do", { text: "Old task", done: false }, settings, FIXED_NOW);

  // Move to Eliminate -> done + completedAt
  ops.move(doc, "do", 0, "eliminate", "Old task", null, settings, FIXED_NOW);
  assert.match(serializeDoc(doc), /- \[x\] Old task ✅ 2026-12-22 22:55/);
  assert.equal(docToData(doc).eliminate[0].done, true);
  assert.equal(docToData(doc).eliminate[0].completedAt, "2026-12-22 22:55");

  // Move from Eliminate back to Do Now -> undone + cleared completedAt
  ops.move(doc, "eliminate", 0, "do", "Old task", null, settings, FIXED_NOW);
  assert.match(serializeDoc(doc), /- \[ \] Old task$/m);
  assert.doesNotMatch(serializeDoc(doc), /✅/);
  assert.equal(docToData(doc).do[0].done, false);
  assert.equal(docToData(doc).do[0].completedAt, null);

  // Move to Eliminate with format "off" -> done, no completedAt
  const offSettings = { autoCompleteEliminate: true, completionTimestampFormat: "off" };
  ops.move(doc, "do", 0, "eliminate", "Old task", null, offSettings, FIXED_NOW);
  assert.match(serializeDoc(doc), /- \[x\] Old task$/m);
  assert.doesNotMatch(serializeDoc(doc), /✅/);
});

test("ops.move preserves existing completedAt and never duplicates ✅", () => {
  const settings = { autoCompleteEliminate: true, completionTimestampFormat: "datetime" };
  const initial = skeletonMarkdown().replace(
    "## 🔴 Do Now\n*Urgent + Important*\n\n*No tasks*",
    "## 🔴 Do Now\n*Urgent + Important*\n\n- [x] Done earlier ✅ 2026-12-20 09:15"
  );
  const doc = parseDoc(initial);

  // Move done task to Schedule (adds date, preserves completedAt)
  ops.move(doc, "do", 0, "schedule", "Done earlier", { date: "2026-12-30" }, settings, FIXED_NOW);
  const afterSchedule = serializeDoc(doc);
  assert.match(afterSchedule, /- \[x\] Done earlier 📅 2026-12-30 ✅ 2026-12-20 09:15/);
  assert.equal((afterSchedule.match(/✅/g) || []).length, 1);

  // Move already-done task to Eliminate -> keeps original completedAt
  ops.move(doc, "schedule", 0, "eliminate", "Done earlier", null, settings, FIXED_NOW);
  const afterElim = serializeDoc(doc);
  assert.match(afterElim, /- \[x\] Done earlier ✅ 2026-12-20 09:15/);
  assert.equal((afterElim.match(/✅/g) || []).length, 1);
});

test("ops.updateText preserves completedAt without duplicating ✅", () => {
  const initial = skeletonMarkdown().replace(
    "## 🔴 Do Now\n*Urgent + Important*\n\n*No tasks*",
    "## 🔴 Do Now\n*Urgent + Important*\n\n- [x] Original title ✅ 2026-12-22 22:55"
  );
  const doc = parseDoc(initial);

  ops.updateText(doc, "do", 0, "Original title", "Updated title");
  const md = serializeDoc(doc);
  assert.match(md, /- \[x\] Updated title ✅ 2026-12-22 22:55/);
  assert.equal((md.match(/✅/g) || []).length, 1);
  assert.equal(docToData(doc).do[0].completedAt, "2026-12-22 22:55");
});
