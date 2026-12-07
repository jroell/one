import { describe, expect, it } from "vite-plus/test";
import { type CollisionDetection } from "@dnd-kit/core";
import type { SortingStrategy } from "@dnd-kit/sortable";
import {
  createSidebarCollisionDetection,
  createSidebarSortingStrategy,
  restrictBelowSidebarLabel,
  sidebarDragFloor,
} from "./Sidebar.drag";
import {
  isOptimisticDropReleased,
  planSidebarThreadDrop,
  resolveSidebarDropTarget,
  sidebarListItemId,
  sidebarMarkerId,
  type SidebarListItem,
  type SidebarListMarker,
  type SidebarSection,
} from "./Sidebar.logic";

const thread = (key: string, section: SidebarSection): SidebarListItem => ({
  kind: "thread",
  key,
  section,
});
const marker = (marker: SidebarListMarker): SidebarListItem => ({ kind: "marker", marker });
const pinnedHeader = marker("pinned-header");
const divider = marker("pinned-divider");
const settledHeader = marker("settled-header");
const stationary = { x: 0, y: 0, scaleX: 1, scaleY: 1 };

function layout(
  items: readonly SidebarListItem[],
  active: string,
  over: string,
  scale = 1,
  cardHeight = 82,
) {
  let top = 100;
  const rects = items.map((item) => {
    const boundary =
      item.kind === "marker" &&
      (item.marker === "pinned-header" || item.marker === "pinned-divider");
    const height =
      item.kind === "thread"
        ? (item.section === "pinned" || item.section === "active" ? cardHeight : 36) * scale
        : boundary
          ? 24 * scale
          : (item.marker.endsWith("placeholder") ? 0 : 32) * scale;
    const rect = { top, height, bottom: top + height, left: 0, right: 260, width: 260 };
    top += height + (boundary || height === 0 ? 0 : 1);
    return rect;
  });
  const activeIndex = items.findIndex((item) => sidebarListItemId(item) === active);
  return {
    activeIndex,
    overIndex: items.findIndex((item) => sidebarListItemId(item) === over),
    activeNodeRect: rects[activeIndex]!,
    rects,
    index: 0,
  } satisfies Parameters<SortingStrategy>[0];
}

function preview(
  input: Parameters<typeof createSidebarSortingStrategy>[0],
  active: string,
  over: string,
  scale = 1,
) {
  const strategy = createSidebarSortingStrategy(input);
  const args = layout(input.items, active, over, scale);
  return new Map(
    input.items.map((item, index) => [sidebarListItemId(item), strategy({ ...args, index })]),
  );
}

describe("sidebar collision detection", () => {
  function collisionArgs(blockedAboveSource = false) {
    const rows = [thread("source", "active"), thread("blocked", "active")];
    const items = [
      pinnedHeader,
      divider,
      ...(blockedAboveSource ? rows.toReversed() : rows),
      settledHeader,
      marker("settled-placeholder"),
    ];
    const { rects, activeIndex, overIndex } = layout(items, "source", "blocked");
    const collisionRect = rects[overIndex]!;
    return {
      active: {
        id: "source",
        data: { current: {} },
        rect: { current: { initial: rects[activeIndex]!, translated: collisionRect } },
      },
      collisionRect,
      droppableRects: new Map(items.map((item, index) => [sidebarListItemId(item), rects[index]!])),
      droppableContainers: items.map((item, index) => ({
        id: sidebarListItemId(item),
        key: sidebarListItemId(item),
        disabled: false,
        data: { current: {} },
        node: { current: null },
        rect: { current: rects[index]! },
      })),
      pointerCoordinates: null,
    } satisfies Parameters<CollisionDetection>[0];
  }

  it.each([
    { sourceSection: "active", pins: 0 },
    { sourceSection: "active", pins: 1 },
    { sourceSection: "pinned", pins: 1 },
    { sourceSection: "settled", pins: 1 },
  ] as const)(
    "switches on crossing the divider row from $sourceSection with $pins pins",
    ({ sourceSection, pins }) => {
      const items = [
        pinnedHeader,
        ...(pins ? [thread("p", "pinned")] : []),
        ...(sourceSection === "pinned" ? [thread("source", "pinned")] : []),
        divider,
        thread("a", "active"),
        ...(sourceSection === "active" ? [thread("source", "active")] : []),
        settledHeader,
        ...(sourceSection === "settled" ? [thread("source", "settled")] : []),
      ];
      const { rects, activeIndex } = layout(items, "source", "a");
      const sourceRect = rects[activeIndex]!;
      let boundaryTop = 300;
      const boundaryNode = {
        querySelector: () => ({
          getBoundingClientRect: () => ({
            top: boundaryTop,
            bottom: boundaryTop + 16,
            left: 0,
            right: 260,
          }),
        }),
      } as unknown as HTMLElement;
      const detector = createSidebarCollisionDetection(() => true, {
        items,
        activationY: sourceSection === "pinned" ? 200 : 600,
      });
      const at = (center: number) => {
        const collisionRect = {
          ...sourceRect,
          top: center - sourceRect.height / 2,
          bottom: center + sourceRect.height / 2,
        };
        const args = {
          ...collisionArgs(),
          active: {
            id: "source",
            data: { current: {} },
            rect: { current: { initial: sourceRect, translated: collisionRect } },
          },
          collisionRect,
          pointerCoordinates: { x: 130, y: center },
          droppableRects: new Map(
            items.map((item, index) => [sidebarListItemId(item), rects[index]!]),
          ),
          droppableContainers: items.map((item, index) => ({
            id: sidebarListItemId(item),
            key: sidebarListItemId(item),
            disabled: false,
            data: { current: {} },
            node: {
              current:
                item === divider
                  ? boundaryNode
                  : item === settledHeader
                    ? ({ getBoundingClientRect: () => ({ top: 600 }) } as unknown as HTMLElement)
                    : null,
            },
            rect: { current: rects[index]! },
          })),
        };
        const over = detector(args)[0];
        return over ? resolveSidebarDropTarget(items, "source", String(over.id))?.section : null;
      };
      expect(at(330)).toBe("active");
      expect(at(317)).toBe("active");
      expect(at(316)).toBe("pinned");
      boundaryTop = 400;
      expect(at(316)).toBe("pinned");
      expect(at(399)).toBe("pinned");
      expect(at(400)).toBe("active");
      boundaryTop = 300;
      expect(at(400)).toBe("active");
      expect(at(317)).toBe("active");
      // Autoscroll carries the divider past a stationary pointer.
      for (const rect of rects) rect.top += 10;
      boundaryTop += 10;
      expect(at(317)).toBe("pinned");
    },
  );
});

describe("sidebar drag projection", () => {
  it.each([["a2", "a1"]])(
    "restores every row and marker when dragging %s out after hovering %s",
    (active, over) => {
      const items = [
        pinnedHeader,
        thread("p", "pinned"),
        divider,
        marker("active-placeholder"),
        thread("a1", "active"),
        thread("a2", "active"),
        marker("snoozed-header"),
        thread("z", "snoozed"),
        settledHeader,
        marker("settled-placeholder"),
        thread("s", "settled"),
      ];
      const input = {
        items,
        settledOrder: ["z", "s"],
        settledExpanded: true,
        snoozedThreadCount: 1,
      };
      const reordered = preview(input, active, over);
      expect([...reordered.values()].some((transform) => transform?.y !== 0)).toBe(true);

      const restored = preview({ ...input, enabled: false }, active, over);
      for (const transform of restored.values()) expect(transform).toEqual(stationary);

      expect(preview({ ...input, enabled: true }, active, over)).toEqual(reordered);
    },
  );

  const pinned = [
    pinnedHeader,
    thread("p1", "pinned"),
    thread("p2", "pinned"),
    divider,
    thread("a1", "active"),
    settledHeader,
    thread("s1", "settled"),
  ];

  it("keeps the pinned header above the gap when a lower pin moves to the top", () => {
    const result = preview(
      { items: pinned, settledOrder: [], settledExpanded: true },
      "p2",
      sidebarMarkerId("pinned-header"),
    );
    expect(result.get(sidebarMarkerId("pinned-header"))).toEqual(stationary);
    expect(result.get("p1")).toEqual({ ...stationary, y: 83 });
    expect(result.get(sidebarMarkerId("pinned-divider"))).toEqual(stationary);
    expect(result.get("a1")).toEqual(stationary);
  });

  it.each([["a1", -83, 0]] as const)(
    "opens the active pointer slot over %s without adding an empty pinned row",
    (over, a1Offset, a2Offset) => {
      const items = [
        pinnedHeader,
        thread("p", "pinned"),
        divider,
        thread("a1", "active"),
        thread("a2", "active"),
        settledHeader,
        thread("s", "settled"),
      ];
      const result = preview({ items, settledOrder: [], settledExpanded: true }, "p", over);
      expect(result.get(sidebarMarkerId("pinned-header"))).toEqual(stationary);
      expect(result.get(sidebarMarkerId("pinned-divider"))?.y).toBe(-83);
      expect(result.get("a1")?.y).toBe(a1Offset);
      expect(result.get("a2")?.y).toBe(a2Offset);
      expect(result.get(sidebarMarkerId("settled-header"))?.y).toBe(0);
    },
  );

  it("uses the canonical settled rank and the destination's slim height", () => {
    const items = [
      pinnedHeader,
      thread("p", "pinned"),
      divider,
      thread("a", "active"),
      settledHeader,
      thread("s1", "settled"),
      thread("s2", "settled"),
    ];
    const result = preview(
      { items, settledOrder: ["s1", "a", "s2"], settledExpanded: true },
      "a",
      "s2",
    );
    expect(result.get(sidebarMarkerId("settled-header"))?.y).toBe(-46);
    expect(result.get("s1")?.y).toBe(-46);
    expect(result.get("s2")?.y).toBe(-9);
  });

  it.each([["a1", 83]] as const)(
    "reserves a full card at the pointer slot over %s when a slim row enters Active",
    (over, firstOffset) => {
      const items = [
        pinnedHeader,
        thread("p", "pinned"),
        divider,
        thread("a1", "active"),
        thread("a2", "active"),
        settledHeader,
        thread("s", "settled"),
      ];
      const result = preview({ items, settledOrder: [], settledExpanded: true }, "s", over);
      expect(result.get("a1")?.y).toBe(firstOffset);
      expect(result.get("a2")?.y).toBe(83);
      expect(result.get(sidebarMarkerId("settled-header"))?.y).toBe(83);
    },
  );

  it("updates the projection when the target or measured geometry changes", () => {
    const strategy = createSidebarSortingStrategy({
      items: pinned,
      settledOrder: [],
      settledExpanded: true,
    });
    const args = layout(pinned, "p1", "p1");
    expect(strategy({ ...args, index: 2 })?.y).toBe(0);
    expect(strategy({ ...args, index: 2, overIndex: 4 })?.y).toBe(-83);
    const smaller = layout(pinned, "p1", "a1", 0.75);
    expect(strategy({ ...smaller, index: 2 })?.y).toBe(-62.5);
  });
});

describe("lifted card clearance", () => {
  const rect = (top: number, height: number) => ({
    top,
    bottom: top + height,
    height,
    left: 0,
    right: 260,
    width: 260,
  });
  const apply = (cardTop: number, cardHeight: number, y: number, listTop = 136, offset = 32) =>
    restrictBelowSidebarLabel(
      {
        transform: { ...stationary, y },
        containerNodeRect: rect(listTop, 500),
        draggingNodeRect: rect(cardTop, cardHeight),
        activatorEvent: null,
        active: null,
        activeNodeRect: null,
        over: null,
        overlayNodeRect: null,
        scrollableAncestors: [],
        scrollableAncestorRects: [],
        windowRect: null,
      },
      offset,
    );

  it("lets a row reach the first pinned slot, and keeps it below the label only when Pins is empty", () => {
    // A pinned row sits at 192 under a header at 191. The old limit put the floor a label (24)
    // below the header, 215, which left that row's slot out of reach.
    expect(sidebarDragFloor({ headerTop: 191, firstPinnedTop: 192, labelHeight: 24 })).toBe(192);
    expect(sidebarDragFloor({ headerTop: 191, firstPinnedTop: null, labelHeight: 24 })).toBe(215);
    const limited = (floor: number) =>
      restrictBelowSidebarLabel(
        {
          transform: { ...stationary, y: -500 },
          containerNodeRect: rect(100, 500),
          draggingNodeRect: rect(230, 38),
          activatorEvent: null,
          active: null,
          activeNodeRect: null,
          over: null,
          overlayNodeRect: null,
          scrollableAncestors: [],
          scrollableAncestorRects: [],
          windowRect: null,
        },
        floor - 100,
      ).y;
    // The lifted row (at 230) can travel 38 up to the first pinned row, not 15.
    expect(
      limited(sidebarDragFloor({ headerTop: 191, firstPinnedTop: 192, labelHeight: 24 })),
    ).toBe(-38);
  });

  // regression: #10453 the label clamp must not swallow drags that are already below it
  it("preserves pointer movement below the label", () => {
    expect(apply(511, 36, -200).y).toBe(-200);
  });
});

describe("a drop while one pinned thread waits on the person", () => {
  // A, B and C are pinned with saved keys b, c and z. B is drawn in the need-you group, so the
  // sortable list holds A and C only.
  const savedKeys = new Map<string, string | null>([
    ["A", "b"],
    ["B", "c"],
    ["C", "z"],
  ]);
  const drawn = [pinnedHeader, thread("A", "pinned"), thread("C", "pinned"), divider];
  const planFor = (activeKey: string, overId: string, pinnedOrder: readonly string[]) => {
    const target = resolveSidebarDropTarget(drawn, activeKey, overId)!;
    return planSidebarThreadDrop({
      activeKey,
      activeSection: "pinned",
      activePinned: true,
      activeSettled: false,
      supportsSettlement: true,
      target,
      pinnedOrder,
      pinnedKeysById: savedKeys,
      reorderableKeys: new Set(["A", "B", "C"]),
      activeOrder: [],
      activeKeysById: new Map(),
    });
  };

  it("writes nothing for a drop in place when the planner is given the list that is drawn", () => {
    expect(planFor("A", "A", ["A", "C"]).kind).toBe("none");
    // Given the pinned list with the waiting thread in it, the same drop looked like a move and
    // wrote a new key for A.
    expect(planFor("A", "A", ["A", "B", "C"]).kind).toBe("reorder-pinned");
  });

  it("moves a row among the drawn rows and leaves the waiting thread's saved key alone", () => {
    const plan = planFor("C", "A", ["A", "C"]);
    if (plan.kind !== "reorder-pinned") throw new Error(`expected a reorder, got ${plan.kind}`);
    expect(plan.order).toEqual(["C", "A"]);
    expect(plan.assignments.map(({ id }) => id)).toEqual(["C"]);
    // Placed before A's key, so B (key c) still sorts after A when it rejoins.
    expect(plan.assignments[0]!.orderKey < "b").toBe(true);
  });

  it("holds a drop until the server catches up when the destination is the drawn list", () => {
    const shell = (id: string, key: string) =>
      ({
        environmentId: "local",
        id,
        pinnedAt: "2026-01-01T00:00:00.000Z",
        pinOrderKey: key,
        archivedAt: null,
        settledOverride: null,
        snoozedUntil: null,
      }) as never;
    const threads = [shell("A", "b"), shell("B", "c"), shell("C", "z")];
    const optimisticDrop = {
      key: "local:C",
      sourceSection: "pinned" as const,
      section: "pinned" as const,
      occurredAt: "2026-01-02T00:00:00.000Z",
      clearsSnooze: false,
      order: ["local:C", "local:A"],
      keysAtDrop: new Map([
        ["local:A", "b"],
        ["local:B", "c"],
        ["local:C", "z"],
      ]),
      assignedKeys: new Map([["local:C", "a"]]),
    };
    const released = (pinnedKeys: readonly string[]) =>
      isOptimisticDropReleased({
        optimisticDrop,
        threads,
        pinnedKeys,
        activeKeys: [],
        now: "2026-01-02T00:00:01.000Z",
      });
    expect(released(["local:A", "local:C"])).toBe(false);
    // With the waiting thread counted, the held order is one row short and was let go at once.
    expect(released(["local:A", "local:B", "local:C"])).toBe(true);
  });
});
