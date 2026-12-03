/**
 * promptguard.test.ts - CW-160 D9: presence check and the inference seam.
 * The real ONNX model (~1.1 GB) is validated in the deployment spike, not
 * here: unit tests only cover the presence flag and the mock seam that the
 * composite layers rely on.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { __setPromptGuardInferForTest, promptGuardInfer, promptGuardPresent } from './promptguard';

const ONNX_PATH = join(__dirname, '..', 'models', 'promptguard', 'onnx', 'model.onnx');

afterEach(() => {
  __setPromptGuardInferForTest(null);
});

describe('promptGuard', () => {
  test('presence flag reflects the onnx weights on disk', () => {
    expect(promptGuardPresent()).toBe(existsSync(ONNX_PATH));
  });

  test('infer seam: mock result is returned verbatim', async () => {
    __setPromptGuardInferForTest(async () => ({ verdict: 'malicious', score: 0.97 }));
    expect(await promptGuardInfer('x')).toEqual({ verdict: 'malicious', score: 0.97 });
  });

  test('infer seam: mock errors propagate to the caller (layer maps to error)', async () => {
    __setPromptGuardInferForTest(async () => {
      throw new Error('model files missing');
    });
    await expect(promptGuardInfer('x')).rejects.toThrow('model files missing');
  });
});
