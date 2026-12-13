import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { createQuietLevelTracker, TOO_QUIET_HOLD_MS } from "./quietLevelTracker.ts";

describe("createQuietLevelTracker", () => {
  afterEach(() => {
    mock.timers.reset();
  });

  it("sets isTooQuiet after staying below threshold for 1.5s using fake timers", () => {
    mock.timers.enable({ apis: ["setInterval", "Date"], now: 10_000 });

    const tracker = createQuietLevelTracker(-45);
    let currentLevel = -52;
    let isTooQuiet = false;

    const id = setInterval(() => {
      isTooQuiet = tracker.sample(currentLevel, Date.now());
    }, 100);

    const advanceBy = (ms) => {
      for (let elapsed = 0; elapsed < ms; elapsed += 100) {
        mock.timers.tick(100);
      }
    };

    // At 1500ms (quietSince=10100, elapsed=1400ms < 1500ms) -> still false
    advanceBy(1500);
    assert.equal(isTooQuiet, false);

    // At 1600ms (elapsed=1500ms >= 1500ms) -> becomes true
    advanceBy(100);
    assert.equal(isTooQuiet, true);

    // Normal speech immediately clears the hint
    currentLevel = -30;
    advanceBy(100);
    assert.equal(isTooQuiet, false);

    // Dropping quiet again requires a fresh 1.5s window
    currentLevel = -50;
    advanceBy(1500);
    assert.equal(isTooQuiet, false);

    advanceBy(100);
    assert.equal(isTooQuiet, true);

    clearInterval(id);
  });

  it("resets quiet state immediately on reset()", () => {
    const tracker = createQuietLevelTracker(-32, TOO_QUIET_HOLD_MS);
    assert.equal(tracker.sample(-40, 1000), false);
    assert.equal(tracker.sample(-40, 2500), true);

    tracker.reset();
    assert.equal(tracker.sample(-40, 2600), false);
  });
});
