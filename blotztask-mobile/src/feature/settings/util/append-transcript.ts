export type TextSelection = {
  start: number;
  end: number;
};

export type InsertTranscriptResult = {
  text: string;
  selection: TextSelection;
};

const CJK = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;

function separatorBetween(left: string, right: string): string {
  const last = Array.from(left).at(-1) ?? "";
  const first = Array.from(right)[0] ?? "";
  if (!last || !first || /\s/.test(last) || /\s/.test(first)) return "";
  if (CJK.test(last) || CJK.test(first)) return "";
  if (/[([{]/.test(last) || /[.,!?;:)\]}]/.test(first)) return "";
  return " ";
}

export function insertTranscript(
  current: string,
  transcript: string,
  maxLength: number,
  selection?: TextSelection,
): InsertTranscriptResult {
  const clamp = (position: number) => Math.max(0, Math.min(current.length, position));
  const start = clamp(selection?.start ?? current.length);
  const end = Math.max(start, clamp(selection?.end ?? start));
  const unchanged = { text: current, selection: { start, end } };
  const before = current.slice(0, start);
  const after = current.slice(end);
  const available = Math.max(0, maxLength - before.length - after.length);
  let spoken = transcript.trim().slice(0, available).trimEnd();

  // TextInput counts UTF-16 units; do not leave half an emoji at the cap.
  if (/[\uD800-\uDBFF]$/.test(spoken)) spoken = spoken.slice(0, -1).trimEnd();

  while (spoken) {
    const leading = separatorBetween(before, spoken);
    const trailing = separatorBetween(spoken, after);
    if (leading.length + spoken.length + trailing.length <= available) {
      const cursor = before.length + leading.length + spoken.length + trailing.length;
      return {
        text: before + leading + spoken + trailing + after,
        selection: { start: cursor, end: cursor },
      };
    }
    // Usually at most two characters are removed to make room for separators.
    spoken = Array.from(spoken).slice(0, -1).join("").trimEnd();
  }

  // Empty speech or no room must not erase a selected part of the user's text.
  return unchanged;
}
