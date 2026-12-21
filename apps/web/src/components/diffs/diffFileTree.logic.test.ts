import { describe, expect, it } from "vite-plus/test";

import {
  buildDiffFileTreeUpdates,
  collectDirectoryPaths,
  diffFileTreeModel,
} from "./diffFileTree.logic";

describe("buildDiffFileTreeUpdates", () => {
  it("adds a new file's directories before the file", () => {
    expect(buildDiffFileTreeUpdates(["README.md"], ["README.md", "src/lib/a.ts"])).toEqual([
      { type: "add", path: "src/" },
      { type: "add", path: "src/lib/" },
      { type: "add", path: "src/lib/a.ts" },
    ]);
  });

  it("removes a gone file's directories after the file, deepest first", () => {
    expect(buildDiffFileTreeUpdates(["README.md", "src/lib/a.ts"], ["README.md"])).toEqual([
      { type: "remove", path: "src/lib/a.ts" },
      { type: "remove", path: "src/lib/", recursive: true },
      { type: "remove", path: "src/", recursive: true },
    ]);
  });
});

describe("collectDirectoryPaths", () => {
  it("lists each parent directory once, in first-seen order", () => {
    expect(collectDirectoryPaths(["README.md", "src/lib/a.ts", "src/b.ts", "docs/x.md"])).toEqual([
      "src/",
      "src/lib/",
      "docs/",
    ]);
  });

  it("keeps first-seen order when later files reuse collected parents", () => {
    expect(
      collectDirectoryPaths([
        "src/lib/deep/a.ts",
        "src/b.ts",
        "/root.ts",
        "a//b/c.ts",
        "src/lib/c.ts",
        "src/other/d.ts",
      ]),
    ).toEqual(["src/", "src/lib/", "src/lib/deep/", "/", "a/", "a//", "a//b/", "src/other/"]);
  });
});

describe("diffFileTreeModel", () => {
  it("draws the changed files' icons in one flat color, with or without a file that is also a folder", () => {
    expect(diffFileTreeModel(["src/a.ts", "logo.png"]).icons).toMatchObject({ colored: false });
    // The app's own sprite colors a test badge red and pnpm orange; none of it survives.
    expect(diffFileTreeModel(["a.test.ts"]).icons.spriteSheet).not.toMatch(
      /light-dark\(|style="color:|(?:fill|stroke)="#/,
    );
    const withAlias = diffFileTreeModel(["src", "src/a.ts"]);
    expect(withAlias.icons).toMatchObject({ colored: false });
    expect(
      Object.keys(withAlias.icons.byFileName ?? {}).some((name) => name.startsWith("src")),
    ).toBe(true);
  });

  it("keeps conflict-free paths as they are", () => {
    const paths = ["src/a.ts", "README.md"];
    expect(diffFileTreeModel(paths).paths).toBe(paths);
  });

  it("aliases a file that shares a directory's path away from names in other directories", () => {
    const model = diffFileTreeModel(["docs", "docs/a.md", "lib/DOCS\u200b"]);
    expect(model.paths[0]).toBe("docs\u200b\u200b");
    expect(model.selectionPath("docs\u200b\u200b")).toBe("docs");
  });
});
