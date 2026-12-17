import { describe, expect, test } from "vitest";

import { createDialogOwnership } from "./historyDialogOwnership";

describe("createDialogOwnership", () => {
  test("最初に取得したインスタンスだけが所有者になる", () => {
    const ownership = createDialogOwnership();
    const outer = {};
    const inner = {};

    expect(ownership.claim("editChannelList:abc", outer)).toBe(true);
    // ダイアログ内にマウントされた同一 ID のインスタンスは取得できない
    expect(ownership.claim("editChannelList:abc", inner)).toBe(false);
    expect(ownership.ownerOf("editChannelList:abc")).toBe(outer);
    // 所有者自身の再取得は成功する
    expect(ownership.claim("editChannelList:abc", outer)).toBe(true);
  });

  test("ID が違えばそれぞれ所有できる", () => {
    const ownership = createDialogOwnership();
    const a = {};
    const b = {};

    expect(ownership.claim("editChannelList:abc", a)).toBe(true);
    expect(ownership.claim("editChannelList:xyz", b)).toBe(true);
  });

  test("所有者でないインスタンスは解放できない", () => {
    const ownership = createDialogOwnership();
    const outer = {};
    const inner = {};

    ownership.claim("editChannelList:abc", outer);
    ownership.release("editChannelList:abc", inner);

    expect(ownership.ownerOf("editChannelList:abc")).toBe(outer);
  });

  test("所有者が解放したら次のインスタンスが取得できる", () => {
    const ownership = createDialogOwnership();
    const outer = {};
    const inner = {};

    ownership.claim("editChannelList:abc", outer);
    ownership.release("editChannelList:abc", outer);

    expect(ownership.ownerOf("editChannelList:abc")).toBeUndefined();
    expect(ownership.claim("editChannelList:abc", inner)).toBe(true);
    expect(ownership.ownerOf("editChannelList:abc")).toBe(inner);
  });
});
