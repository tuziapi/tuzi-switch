import type {
  Board,
  BoardMetadata,
} from "../upstream/packages/drawnix/src/types/workspace.types";

// This worker is read-only. Never upgrade an old database or create a new one.
self.onmessage = ({
  data,
}: MessageEvent<{ database: string; store: string }>) => {
  const request = indexedDB.open(data.database);
  const fail = () => self.postMessage(null);
  request.onupgradeneeded = () => request.transaction?.abort();
  request.onblocked = request.onerror = fail;
  request.onsuccess = () => {
    const db = request.result;
    try {
      const tx = db.transaction(data.store, "readonly");
      const boards: BoardMetadata[] = [];
      const cursor = tx.objectStore(data.store).openCursor();
      cursor.onsuccess = () => {
        const current = cursor.result;
        if (!current) return;
        const value: Board = current.value;
        if (value?.id) {
          const {
            id,
            name,
            folderId,
            order,
            viewport,
            theme,
            createdAt,
            updatedAt,
          } = value;
          boards.push({
            id,
            name,
            folderId,
            order,
            viewport,
            theme,
            createdAt,
            updatedAt,
          });
        }
        current.continue();
      };
      tx.onabort = fail;
      tx.oncomplete = () =>
        self.postMessage(boards.sort((a, b) => a.order - b.order));
    } finally {
      db.close();
    }
  };
};
