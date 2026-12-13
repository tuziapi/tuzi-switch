import DirectoryWorker from "./board-directory.worker?worker&inline";
import type { BoardMetadata } from "../upstream/packages/drawnix/src/types/workspace.types";

/** Isolate structured cloning of old boards from the UI. Unsupported WebViews
 * fall back to the same localForage reader used by earlier releases. */
export async function readBoardDirectory(database: string, store: string) {
  if (typeof Worker === "undefined") return null;
  let worker: Worker | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const reader = (worker = new DirectoryWorker({ name: "board-directory" }));
    return await new Promise<BoardMetadata[] | null>((resolve) => {
      timer = setTimeout(() => resolve(null), 15000);
      reader.onmessage = ({ data }) =>
        resolve(Array.isArray(data) ? data : null);
      reader.onerror = (event) => {
        event.preventDefault();
        resolve(null);
      };
      reader.onmessageerror = () => resolve(null);
      reader.postMessage({ database, store });
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    worker?.terminate();
  }
}
