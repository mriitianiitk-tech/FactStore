/// <reference lib="webworker" />

const MODEL_ID = 'Xenova/bge-small-en-v1.5';
const BGE_QUERY_PREFIX = 'Represent this sentence for searching relevant passages: ';

type WorkerRequest =
  | { type: 'init'; requestId: number }
  | { type: 'embed-batch'; requestId: number; texts: string[] }
  | { type: 'embed-query'; requestId: number; query: string };

type FeatureExtractor = (
  text: string | string[],
  options?: { pooling?: 'mean' | 'cls'; normalize?: boolean }
) => Promise<{ data: Float32Array; dims: number[] }>;

let extractor: FeatureExtractor | null = null;
let activeDevice: 'webgpu' | 'wasm' = 'wasm';
let initPromise: Promise<FeatureExtractor> | null = null;

function post(msg: Record<string, unknown>) {
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg);
}

async function hasWebGPU(): Promise<boolean> {
  try {
    const nav = self.navigator as Navigator & { gpu?: { requestAdapter?: () => Promise<unknown | null> } };
    if (!nav?.gpu?.requestAdapter) return false;
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function ensureModel(): Promise<FeatureExtractor> {
  if (extractor) return extractor;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const { env, pipeline } = await import('@huggingface/transformers');
    env.useBrowserCache = true;
    env.allowLocalModels = false;

    const progressCallback = (evt: { progress?: number; file?: string; status?: string }) => {
      if (typeof evt?.progress === 'number') {
        post({
          type: 'progress',
          file: evt.file || 'model',
          progress: Math.round(evt.progress),
        });
      }
    };

    const preferWebGpu = await hasWebGPU();
    if (preferWebGpu) {
      try {
        const pipe = await pipeline('feature-extraction', MODEL_ID, {
          device: 'webgpu',
          dtype: 'q8',
          progress_callback: progressCallback,
        });
        extractor = pipe as unknown as FeatureExtractor;
        activeDevice = 'webgpu';
        return extractor;
      } catch {
        // Automatic fallback to WASM
      }
    }

    const pipe = await pipeline('feature-extraction', MODEL_ID, {
      device: 'wasm',
      dtype: 'q8',
      progress_callback: progressCallback,
    });
    extractor = pipe as unknown as FeatureExtractor;
    activeDevice = 'wasm';
    return extractor;
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    if (req.type === 'init') {
      await ensureModel();
      post({ type: 'init-done', requestId: req.requestId, device: activeDevice });
      return;
    }

    const pipe = await ensureModel();

    if (req.type === 'embed-batch') {
      const vectors: ArrayBuffer[] = [];
      for (const text of req.texts) {
        const out = await pipe(text, { pooling: 'cls', normalize: true });
        const copy = new Float32Array(out.data);
        vectors.push(copy.buffer);
      }
      (self as unknown as DedicatedWorkerGlobalScope).postMessage(
        { type: 'embed-batch-done', requestId: req.requestId, vectors, device: activeDevice },
        vectors
      );
      return;
    }

    if (req.type === 'embed-query') {
      const out = await pipe(`${BGE_QUERY_PREFIX}${req.query}`, {
        pooling: 'cls',
        normalize: true,
      });
      const copy = new Float32Array(out.data);
      (self as unknown as DedicatedWorkerGlobalScope).postMessage(
        { type: 'embed-query-done', requestId: req.requestId, vector: copy.buffer, device: activeDevice },
        [copy.buffer]
      );
    }
  } catch (err) {
    post({
      type: 'error',
      requestId: req.requestId,
      message: err instanceof Error ? err.message : 'Semantic worker error',
    });
  }
};
