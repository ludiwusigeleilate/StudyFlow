// IPC cannot structured-clone Vue Proxy instances. Round-tripping the JSON
// study snapshot also keeps future UI mutations from altering queued writes.
export function copyStudySnapshot(snapshot) {
  return JSON.parse(JSON.stringify(snapshot));
}

// At most one SQLite IPC request runs at once. Rapid edits replace only the
// pending snapshot, avoiding a queue of stale full-database rewrites.
export function createSaveQueue(write, onError) {
  let pending = null;
  let running = null;
  let failed = false;

  async function drain() {
    try {
      while (pending) {
        const next = pending;
        pending = null;
        const result = await write(next);
        if (!result?.ok) throw new Error(result?.error || '保存未成功');
      }
    } catch (error) {
      failed = true;
      pending = null;
      onError(error);
    }
  }

  return {
    enqueue(snapshot) {
      if (failed) return;
      pending = copyStudySnapshot(snapshot);
      if (!running) {
        // Also clear the marker when the IPC bridge throws before returning a Promise.
        running = drain().finally(() => {
          running = null;
          if (pending && !failed) this.enqueue(pending);
        });
      }
    },
    async flush() {
      while (running) await running;
    },
    retry(snapshot) {
      failed = false;
      this.enqueue(snapshot);
    },
    get failed() { return failed; },
  };
}
