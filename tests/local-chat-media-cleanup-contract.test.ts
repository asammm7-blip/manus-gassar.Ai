import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const read = (relative: string) => readFileSync(resolve(root, relative), "utf8");

describe("local chat media temporary-file lifecycle", () => {
  it("covers history and current-message preparation with the same cleanup finally", () => {
    const source = read("lib/chat-context.tsx");
    const localRoute = source.slice(
      source.indexOf("if (request.route === 'local')"),
      source.indexOf("\n      }\n      return cloudModelService.generateResponse"),
    );
    const cleanupScope = localRoute.indexOf("try {");
    const historyPreparation = localRoute.indexOf("for (const item of request.history)");
    const currentPreparation = localRoute.indexOf("const userContent = await makeContent(promptWithWeb, request.attachments");
    const cleanup = localRoute.indexOf("finally {");
    expect(cleanupScope).toBeGreaterThanOrEqual(0);
    expect(historyPreparation).toBeGreaterThan(cleanupScope);
    expect(currentPreparation).toBeGreaterThan(historyPreparation);
    expect(cleanup).toBeGreaterThan(currentPreparation);
    expect(localRoute).toContain("cleanupLocalChatTempFiles(FileSystem, mediaRoot, materializedPaths)");
    expect(localRoute).toContain("cleanup.failed.length > 0");
  });

  it("registers the cleanup barrier before scanning stale files", () => {
    const source = read("lib/chat-context.tsx");
    const localRoute = source.slice(
      source.indexOf("if (request.route === 'local')"),
      source.indexOf("\\n      }\\n      return cloudModelService.generateResponse"),
    );
    const barrier = localRoute.indexOf("localCleanupSettled = localCleanup");
    const tryStart = localRoute.indexOf("try {", barrier);
    const staleScan = localRoute.indexOf("cleanupLocalChatTempFiles(FileSystem, mediaRoot)", tryStart);
    const history = localRoute.indexOf("for (const item of request.history)", staleScan);
    expect(barrier).toBeGreaterThanOrEqual(0);
    expect(tryStart).toBeGreaterThan(barrier);
    expect(staleScan).toBeGreaterThan(tryStart);
    expect(history).toBeGreaterThan(staleScan);
  });

  it("waits for local temporary-media cleanup after native stop returns", () => {
    const source = read("lib/chat-context.tsx");
    expect(source).toContain("const cleanup = localCleanupSettled;");
    expect(source).toContain("await localModelManager.stopGeneration();");
    expect(source).toContain("if (cleanup) await cleanup;");
    expect(source).toContain("if (localCleanupSettled === localCleanup) localCleanupSettled = null;");
    expect(source).toContain("resolveLocalCleanup();");
  });

  it("registers each temporary file only after the write succeeds", () => {
    const source = read("lib/chat-context.tsx");
    const write = source.indexOf("await FileSystem.writeAsStringAsync(path, base64");
    const register = source.indexOf("materializedPaths.push(path)", write);
    expect(write).toBeGreaterThanOrEqual(0);
    expect(register).toBeGreaterThan(write);
  });
});
