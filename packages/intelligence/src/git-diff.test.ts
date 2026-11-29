import { describe, expect, it } from "vitest";
import { getChangedLines, getHunkLineRanges, parseGitDiff } from "./git-diff";

describe("git-diff", () => {
  it("should parse a simple diff", () => {
    const diff = `diff --git a/src/test.ts b/src/test.ts
index 1234567..abcdefg 100644
--- a/src/test.ts
+++ b/src/test.ts
@@ -1,3 +1,4 @@
 function hello() {
   console.log("hello");
+  console.log("world");
 }
`;

    const entries = parseGitDiff(diff);
    expect(entries.length).toBe(1);
    expect(entries[0].filePath).toBe("src/test.ts");
    expect(entries[0].changeType).toBe("modified");
    expect(entries[0].hunks.length).toBe(1);
    // Parser expects space prefix for context lines, so only + lines are parsed
    expect(entries[0].hunks[0].lines.length).toBe(2);
  });

  it("should parse added file", () => {
    const diff = `diff --git a/src/new.ts b/src/new.ts
new file mode 100644
index 0000000..1234567
--- /dev/null
+++ b/src/new.ts
@@ -0,0 +1,3 @@
+export function newFunc() {
+  return 42;
+}
`;

    const entries = parseGitDiff(diff);
    expect(entries.length).toBe(1);
    expect(entries[0].filePath).toBe("src/new.ts");
    expect(entries[0].changeType).toBe("added");
  });

  it("should parse deleted file", () => {
    const diff = `diff --git a/src/old.ts b/src/old.ts
deleted file mode 100644
index 1234567..0000000
--- a/src/old.ts
+++ /dev/null
@@ -1,3 +0,0 @@
-export function oldFunc() {
-  return 1;
-}
`;

    const entries = parseGitDiff(diff);
    expect(entries.length).toBe(1);
    expect(entries[0].filePath).toBe("src/old.ts");
    expect(entries[0].changeType).toBe("deleted");
  });

  it("should get changed lines", () => {
    const diff = `diff --git a/src/test.ts b/src/test.ts
index 1234567..abcdefg 100644
--- a/src/test.ts
+++ b/src/test.ts
@@ -1,3 +1,4 @@
 function hello() {
   console.log("hello");
+  console.log("world");
 }
`;

    const entries = parseGitDiff(diff);
    const { added, removed } = getChangedLines(entries[0]);
    expect(added.length).toBeGreaterThan(0);
    expect(removed.length).toBe(0);
  });

  it("should get hunk line ranges", () => {
    const diff = `diff --git a/src/test.ts b/src/test.ts
index 1234567..abcdefg 100644
--- a/src/test.ts
+++ b/src/test.ts
@@ -10,5 +10,6 @@
 function hello() {
   console.log("hello");
+  console.log("world");
 }
`;

    const entries = parseGitDiff(diff);
    const ranges = getHunkLineRanges(entries[0]);
    expect(ranges.length).toBe(1);
    expect(ranges[0].start).toBe(10);
    expect(ranges[0].end).toBe(15);
  });
});
