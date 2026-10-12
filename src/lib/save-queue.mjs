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
    } finally {
      running = null;
    }
  }

  return {
    enqueue(snapshot) {
      if (failed) return;
      pending = copyStudySnapshot(snapshot);
      if (!running) running = drain();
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
