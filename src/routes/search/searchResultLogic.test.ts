import { describe, expect, test } from "vitest";
import type { EventPacket } from "rx-nostr";

import {
  getNextViewIndex,
  getOldestCreatedAt,
  isEndOfOlderEvents,
  isLoadMoreEnabled,
  mergeEventPackets,
  resolveLoadMoreUntil,
  shouldFetchOlder,
  sliceVisibleEvents,
  toFilteredEvents,
} from "./searchResultLogic";

function packet(id: string, createdAt: number): EventPacket {
  const event = {
    id,
    pubkey: "pubkey",
    created_at: createdAt,
    kind: 1,
    tags: [],
    content: "",
    sig: "",
  };

  return {
    type: "EVENT",
    message: ["EVENT", "sub", event],
    event,
    from: "wss://relay.example",
    subId: "sub",
  } as EventPacket;
}

describe("mergeEventPackets", () => {
  test("idで重複排除し、新しい順に並べる", () => {
    const merged = mergeEventPackets(
      [packet("a", 100), packet("b", 200)],
      [packet("a", 100), packet("c", 50)],
    );

    expect(merged.map((p) => p.event.id)).toEqual(["b", "a", "c"]);
  });

  test("undefinedやnullを渡しても落ちない", () => {
    expect(mergeEventPackets(undefined, null, [packet("a", 1)])).toHaveLength(1);
  });
});

describe("toFilteredEvents", () => {
  test("eventFilterに合うイベントだけを返す", () => {
    const events = toFilteredEvents(
      [packet("a", 100), packet("b", 200)],
      (event) => event.id === "b",
    );

    expect(events.map((event) => event.id)).toEqual(["b"]);
  });
});

describe("getOldestCreatedAt / resolveLoadMoreUntil", () => {
  test("空データではundefinedを返す（now()で代用しない）", () => {
    expect(getOldestCreatedAt([])).toBeUndefined();
    expect(resolveLoadMoreUntil([], 1000)).toBeUndefined();
    expect(resolveLoadMoreUntil(undefined, 1000)).toBeUndefined();
  });

  test("並び順に関係なく最古のcreated_atを返す", () => {
    const olderData = [packet("a", 100), packet("b", 300), packet("c", 50)];
    expect(getOldestCreatedAt(olderData)).toBe(50);
  });

  test("検索条件のuntilより新しい方向へは進めない", () => {
    const olderData = [packet("a", 900), packet("b", 800)];

    expect(resolveLoadMoreUntil(olderData, 500)).toBe(500);
    expect(resolveLoadMoreUntil(olderData, 1000)).toBe(800);
    expect(resolveLoadMoreUntil(olderData, undefined)).toBe(800);
  });
});

describe("shouldFetchOlder", () => {
  test("表示範囲と先読み分に足りなければ取得する", () => {
    expect(shouldFetchOlder(50, 0, 50, 40)).toBe(true);
    expect(shouldFetchOlder(90, 0, 50, 40)).toBe(false);
    expect(shouldFetchOlder(100, 40, 50, 40)).toBe(true);
    expect(shouldFetchOlder(130, 40, 50, 40)).toBe(false);
  });
});

describe("isEndOfOlderEvents", () => {
  test("正常完了で要求数未満なら終端と判断する", () => {
    expect(isEndOfOlderEvents("complete", 0, 50)).toBe(true);
    expect(isEndOfOlderEvents("complete", 49, 50)).toBe(true);
  });

  test("正常完了でも要求数以上なら終端にしない", () => {
    expect(isEndOfOlderEvents("complete", 50, 50)).toBe(false);
    expect(isEndOfOlderEvents("complete", 54, 50)).toBe(false);
  });

  test("時間切れ・通信エラーでは終端にしない（再試行できる）", () => {
    expect(isEndOfOlderEvents("timeout", 0, 50)).toBe(false);
    expect(isEndOfOlderEvents("timeout", 10, 50)).toBe(false);
    expect(isEndOfOlderEvents("error", 0, 50)).toBe(false);
    expect(isEndOfOlderEvents(undefined, 0, 50)).toBe(false);
  });
});

describe("isLoadMoreEnabled", () => {
  test("終端に達していなければ押せる", () => {
    expect(isLoadMoreEnabled(false, 50, 0, 50)).toBe(true);
    expect(isLoadMoreEnabled(false, 0, 0, 50)).toBe(true);
  });

  test("終端でも読み込み済みの後半が残っていれば押せる", () => {
    // 100件読み込み済みで先頭50件を表示中
    expect(isLoadMoreEnabled(true, 100, 0, 50)).toBe(true);
    // 一度末尾まで進んだ後、Prevで戻った状態
    expect(isLoadMoreEnabled(true, 100, 40, 50)).toBe(true);
  });

  test("終端かつ後半がなければ押せない", () => {
    expect(isLoadMoreEnabled(true, 50, 0, 50)).toBe(false);
    expect(isLoadMoreEnabled(true, 100, 80, 50)).toBe(false);
    expect(isLoadMoreEnabled(true, 100, 50, 50)).toBe(false);
  });
});

describe("Load more の一連の流れ", () => {
  test("追加取得が0件でも表示中の50件を維持する", () => {
    const amount = 50;
    const sift = 40;
    const loaded = Array.from({ length: 50 }, (_, i) => `e${i}`);

    // 追加取得なし
    const viewIndex = getNextViewIndex(loaded.length, 0, amount, sift);

    expect(viewIndex).toBe(0);
    expect(sliceVisibleEvents(loaded, viewIndex, amount)).toHaveLength(50);
  });

  test("境界イベントが重複しても新規分だけ進む", () => {
    const amount = 50;
    const sift = 40;
    const firstPage = Array.from({ length: 50 }, (_, i) => `e${i}`);
    const secondPage = ["e49", ...Array.from({ length: 10 }, (_, i) => `n${i}`)];

    const merged = mergeEventPackets(
      firstPage.map((id, i) => packet(id, 1000 - i)),
      secondPage.map((id, i) => packet(id, 951 - i)),
    );
    const viewIndex = getNextViewIndex(merged.length, 0, amount, sift);

    expect(merged).toHaveLength(60);
    expect(new Set(merged.map((p) => p.event.id)).size).toBe(60);
    expect(viewIndex).toBe(10);
    expect(sliceVisibleEvents(merged, viewIndex, amount)).toHaveLength(50);
  });

  test("終端では viewIndex がそれ以上進まない", () => {
    const amount = 50;
    const sift = 40;
    const loaded = Array.from({ length: 80 }, (_, i) => `e${i}`);
    const viewIndex = getNextViewIndex(loaded.length, 0, amount, sift);

    // 80件中、表示範囲の後ろには30件しかないので30だけ進む
    expect(viewIndex).toBe(30);
    expect(sliceVisibleEvents(loaded, viewIndex, amount)).toHaveLength(50);

    // さらにLoad moreしても後ろにイベントがないので進まない
    expect(getNextViewIndex(loaded.length, viewIndex, amount, sift)).toBe(
      viewIndex,
    );
  });
});

describe("getNextViewIndex", () => {
  test("後ろにイベントがなければviewIndexを進めない", () => {
    expect(getNextViewIndex(50, 0, 50, 40)).toBe(0);
    expect(getNextViewIndex(30, 0, 50, 40)).toBe(0);
  });

  test("十分なイベントがあればsift分だけ進める", () => {
    expect(getNextViewIndex(100, 0, 50, 40)).toBe(40);
    expect(getNextViewIndex(130, 40, 50, 40)).toBe(80);
  });

  test("sift未満しか後ろになければ、ある分だけ進める", () => {
    expect(getNextViewIndex(60, 0, 50, 40)).toBe(10);
    expect(getNextViewIndex(55, 0, 50, 40)).toBe(5);
    expect(getNextViewIndex(120, 40, 50, 40)).toBe(70);
  });

  test("追加取得0件で一覧が縮んだり空になったりしない", () => {
    const total = 50;
    const amount = 50;
    const sift = 40;

    const next = getNextViewIndex(total, 0, amount, sift);
    expect(next).toBe(0);
    expect(
      sliceVisibleEvents(Array.from({ length: total }), next, amount),
    ).toHaveLength(50);

    // 以前は viewIndex=40 になり、表示が10件に減っていた
    expect(
      sliceVisibleEvents(Array.from({ length: total }), 40, amount),
    ).toHaveLength(10);
  });
});
