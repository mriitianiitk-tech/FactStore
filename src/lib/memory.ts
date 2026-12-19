import { Fact } from '../types';

export interface MemoryStats {
  /** Estimated bytes occupied by loaded fact records + MiniSearch index in JS memory. */
  dataBytes: number;
  /** Estimated bytes occupied by cached Float32Array semantic embeddings. */
  embeddingBytes: number;
  /** Total estimated app data bytes (data + embeddings). */
  totalEstimatedBytes: number;
  /** Real JS heap bytes reported by Chromium (`performance.memory.usedJSHeapSize`), or null on Safari/Firefox. */
  jsHeapUsedBytes: number | null;
  /** Real JS heap limit bytes reported by Chromium, or null. */
  jsHeapLimitBytes: number | null;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Estimates the in-memory footprint of loaded facts + MiniSearch overhead,
 * plus optional Chromium `performance.memory` JS heap telemetry.
 */
export function estimateMemoryUsage(
  loadedFacts: Fact[],
  embeddingCount = 0,
  embeddingDims = 384
): MemoryStats {
  let rawCharCount = 0;
  for (const f of loadedFacts) {
    rawCharCount += f.id.length;
    rawCharCount += (f.doc_id || '').length;
    rawCharCount += f.entity.length;
    rawCharCount += f.attribute.length;
    rawCharCount += f.value_text.length;
    rawCharCount += (f.unit || '').length;
    rawCharCount += f.category.length;
    rawCharCount += (f.context_note || '').length;
    rawCharCount += f.source_ref.length;
    if (f.aliases) {
      for (const a of f.aliases) rawCharCount += a.length;
    }
  }

  // UTF-16 chars (2 bytes each) + JS object overhead (~240 bytes/fact) + MiniSearch inverted index (~1.6x)
  const stringBytes = rawCharCount * 2;
  const objectOverhead = loadedFacts.length * 240;
  const indexOverhead = Math.round(stringBytes * 0.6);
  const dataBytes = stringBytes + objectOverhead + indexOverhead;

  // Float32Array = 4 bytes per dimension
  const embeddingBytes = embeddingCount * embeddingDims * 4;

  const perfMem = (
    performance as Performance & {
      memory?: { usedJSHeapSize?: number; jsHeapSizeLimit?: number };
    }
  ).memory;

  const jsHeapUsedBytes =
    perfMem && typeof perfMem.usedJSHeapSize === 'number'
      ? perfMem.usedJSHeapSize
      : null;
  const jsHeapLimitBytes =
    perfMem && typeof perfMem.jsHeapSizeLimit === 'number'
      ? perfMem.jsHeapSizeLimit
      : null;

  return {
    dataBytes,
    embeddingBytes,
    totalEstimatedBytes: dataBytes + embeddingBytes,
    jsHeapUsedBytes,
    jsHeapLimitBytes,
  };
}
