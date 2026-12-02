import { useLayoutEffect, useRef, useState } from "react";

/** Reuse unchanged images across batch progress; release only removed previews. */
export function useImagePreviewUrls(blobs: Blob[]): string[] {
  const cache = useRef(new Map<Blob, string>());
  const [, refresh] = useState(0);
  useLayoutEffect(() => {
    const wanted = new Set(blobs);
    let changed = false;
    for (const [blob, url] of cache.current) {
      if (!wanted.has(blob)) {
        URL.revokeObjectURL(url);
        cache.current.delete(blob);
        changed = true;
      }
    }
    for (const blob of wanted) {
      if (!cache.current.has(blob)) {
        cache.current.set(blob, URL.createObjectURL(blob));
        changed = true;
      }
    }
    if (changed) refresh(value => value + 1);
  }, [blobs]);
  useLayoutEffect(() => () => {
    cache.current.forEach(url => URL.revokeObjectURL(url));
    cache.current.clear();
  }, []);
  return blobs.map(blob => cache.current.get(blob) || "");
}
