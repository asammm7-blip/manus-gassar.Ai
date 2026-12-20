export const LOCAL_CHAT_TEMP_FILE_PREFIX = 'gassar-chat-';

export interface LocalChatTempFileSystem {
  readDirectoryAsync(uri: string): Promise<string[]>;
  deleteAsync(uri: string, options?: { idempotent?: boolean }): Promise<void>;
}

export interface LocalChatTempCleanupReport {
  scanned: number;
  deleted: number;
  failed: string[];
  scanFailed: boolean;
}

function hasLocalChatTempPrefix(path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name.startsWith(LOCAL_CHAT_TEMP_FILE_PREFIX);
}

/**
 * Removes only files owned by the local-chat media staging pipeline.
 * With paths omitted, it scans the supplied app-owned directory for leftovers
 * from a process that exited before its normal finally block could run.
 */
export async function cleanupLocalChatTempFiles(
  fileSystem: LocalChatTempFileSystem,
  root: string | null | undefined,
  paths?: string[],
): Promise<LocalChatTempCleanupReport> {
  let targets: string[];
  let scanFailed = false;

  if (paths) {
    targets = [...new Set(paths)].filter(hasLocalChatTempPrefix);
  } else if (root) {
    try {
      const names = await fileSystem.readDirectoryAsync(root);
      const directory = root.endsWith('/') ? root : `${root}/`;
      targets = names
        .filter((name) => name.startsWith(LOCAL_CHAT_TEMP_FILE_PREFIX))
        .map((name) => `${directory}${name}`);
    } catch {
      targets = [];
      scanFailed = true;
    }
  } else {
    targets = [];
    scanFailed = true;
  }

  let deleted = 0;
  const failed: string[] = [];
  for (const path of targets) {
    let removed = false;
    // A transient filesystem failure should not leave a staged image/audio
    // file behind without a second cleanup attempt.
    for (let attempt = 0; attempt < 2 && !removed; attempt += 1) {
      try {
        await fileSystem.deleteAsync(path, { idempotent: true });
        removed = true;
      } catch {
        if (attempt === 1) failed.push(path);
      }
    }
    if (removed) deleted += 1;
  }

  return { scanned: targets.length, deleted, failed, scanFailed };
}
