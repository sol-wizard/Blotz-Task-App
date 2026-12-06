import assert from "node:assert/strict";
import { test } from "node:test";
import { insertTranscript } from "../src/feature/settings/util/append-transcript.ts";

test("在光标处插入，保留后文", () => {
  const result = insertTranscript("我喜欢应用", "这个", 500, { start: 3, end: 3 });

  assert.deepEqual(result, {
    text: "我喜欢这个应用",
    selection: { start: 5, end: 5 },
  });
});

test("empty text and untouched cursor insert at the end", () => {
  assert.deepEqual(insertTranscript("", "hello", 500), {
    text: "hello",
    selection: { start: 5, end: 5 },
  });
  assert.deepEqual(insertTranscript("hello", "world", 500), {
    text: "hello world",
    selection: { start: 11, end: 11 },
  });
});

test("explicit end position appends", () => {
  assert.equal(insertTranscript("你好", "世界", 500, { start: 2, end: 2 }).text, "你好世界");
});

test("English insertion adds spaces on both sides and repeated speech follows the cursor", () => {
  const first = insertTranscript("I like apps", "helpful", 500, { start: 7, end: 7 });
  assert.deepEqual(first, {
    text: "I like helpful apps",
    selection: { start: 15, end: 15 },
  });
  const second = insertTranscript(first.text, "mobile", 500, first.selection);
  assert.deepEqual(second, {
    text: "I like helpful mobile apps",
    selection: { start: 22, end: 22 },
  });
});

test("English selection replacement preserves surrounding text", () => {
  assert.equal(
    insertTranscript("I like this app", "your", 500, { start: 7, end: 11 }).text,
    "I like your app",
  );
});

test("existing spaces, newlines, punctuation and Chinese boundaries are preserved", () => {
  for (const [current, spoken, expected] of [
    ["hello ", " world ", "hello world"],
    ["hello\n", "world", "hello\nworld"],
    ["你好", "world", "你好world"],
    ["hello", "世界", "hello世界"],
    ["hello", ", world", "hello, world"],
    ["hello.", "world", "hello. world"],
  ]) {
    assert.equal(insertTranscript(current, spoken, 500).text, expected);
  }
  assert.equal(
    insertTranscript("你好世界", "美丽", 500, { start: 2, end: 2 }).text,
    "你好美丽世界",
  );
});

test("empty or whitespace-only speech never deletes a selection", () => {
  for (const spoken of ["", " \n "]) {
    assert.deepEqual(insertTranscript("hello", spoken, 500, { start: 1, end: 4 }), {
      text: "hello",
      selection: { start: 1, end: 4 },
    });
  }
});

test("replacing selected text with itself still collapses the cursor after it", () => {
  assert.deepEqual(insertTranscript("你好世界", "世界", 500, { start: 2, end: 4 }), {
    text: "你好世界",
    selection: { start: 4, end: 4 },
  });
});

test("500 cap shortens only speech and keeps the entire tail", () => {
  const current = "前".repeat(495) + "后文";
  const result = insertTranscript(current, "新的语音内容", 500, { start: 495, end: 495 });
  assert.equal(result.text, "前".repeat(495) + "新的语后文");
  assert.equal(result.text.length, 500);
  assert.deepEqual(result.selection, { start: 498, end: 498 });
});

test("space budget includes both English separators", () => {
  assert.deepEqual(insertTranscript("ab", "long", 5, { start: 1, end: 1 }), {
    text: "a l b",
    selection: { start: 4, end: 4 },
  });
  assert.equal(insertTranscript("ab", "long", 4, { start: 1, end: 1 }).text, "ab");
});

test("a full field stays unchanged unless selected text makes room", () => {
  const current = "中".repeat(500);
  assert.equal(insertTranscript(current, "更多", 500).text, current);
  const result = insertTranscript(current, "替换内容", 500, { start: 200, end: 202 });
  assert.equal(result.text, "中".repeat(200) + "替换" + "中".repeat(298));
  assert.equal(result.text.length, 500);
});

test("truncation does not split an emoji", () => {
  assert.equal(insertTranscript("中".repeat(499), "😀", 500).text, "中".repeat(499));
  assert.equal(insertTranscript("中".repeat(498), "😀再见", 500).text, "中".repeat(498) + "😀");
});

test("stale cursor positions are clamped to the current text", () => {
  assert.equal(insertTranscript("你好", "世界", 500, { start: 99, end: 99 }).text, "你好世界");
  assert.equal(insertTranscript("你好", "世界", 500, { start: -1, end: -1 }).text, "世界你好");
});

test("替换选中文字，保留前后文", () => {
  const result = insertTranscript("我喜欢应用", "很喜欢", 500, { start: 1, end: 3 });

  assert.deepEqual(result, {
    text: "我很喜欢应用",
    selection: { start: 4, end: 4 },
  });
});
