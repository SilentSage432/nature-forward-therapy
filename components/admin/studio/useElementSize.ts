"use client";

import { useCallback, useEffect, useState } from "react";

export type ElementSize = { width: number; height: number };

/**
 * Measures an element's content box with a ResizeObserver (H5.1).
 * Sizes are floored to whole pixels so sub-pixel jitter does not re-render.
 * `{0, 0}` means "not measured yet".
 */
export function useElementSize<T extends HTMLElement>(): readonly [
  (node: T | null) => void,
  ElementSize,
] {
  const [node, setNode] = useState<T | null>(null);
  const [size, setSize] = useState<ElementSize>({ width: 0, height: 0 });
  const ref = useCallback((el: T | null) => setNode(el), []);

  useEffect(() => {
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const width = Math.floor(rect.width);
      const height = Math.floor(rect.height);
      setSize((previous) =>
        previous.width === width && previous.height === height
          ? previous
          : { width, height },
      );
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);

  return [ref, size] as const;
}
