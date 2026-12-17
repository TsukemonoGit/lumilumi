import { describe, expect, test } from "vitest";

import {
  clampViewIndexToAvailable,
  getInitialNotificationLimit,
} from "./notificationListLogic";

describe("getInitialNotificationLimit", () => {
  test("表示位置が初回取得件数の範囲内なら limit を変えない", () => {
    expect(getInitialNotificationLimit(100, 0, 50)).toBe(100);
    expect(getInitialNotificationLimit(100, 40, 50)).toBe(100);
  });

  test("復元した表示位置まで届く件数に引き上げる", () => {
    expect(getInitialNotificationLimit(100, 100, 50)).toBe(150);
    expect(getInitialNotificationLimit(100, 240, 50)).toBe(290);
  });

  test("limit 未設定（キャッシュ経路）はそのままにする", () => {
    expect(getInitialNotificationLimit(undefined, 240, 50)).toBeUndefined();
  });
});

describe("clampViewIndexToAvailable", () => {
  test("表示位置が件数の範囲内なら変えない", () => {
    expect(clampViewIndexToAvailable(0, 100, 50)).toBe(0);
    expect(clampViewIndexToAvailable(80, 100, 50)).toBe(80);
  });

  test("表示位置が件数以上なら最後の表示範囲へ寄せる", () => {
    expect(clampViewIndexToAvailable(100, 100, 50)).toBe(50);
    expect(clampViewIndexToAvailable(240, 100, 50)).toBe(50);
    expect(clampViewIndexToAvailable(240, 30, 50)).toBe(0);
  });

  test("件数が 0 のときは表示位置を保つ", () => {
    expect(clampViewIndexToAvailable(240, 0, 50)).toBe(240);
  });
});
