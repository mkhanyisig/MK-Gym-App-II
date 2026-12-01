/**
 * Jest stand-in for expo-crypto (its native module isn't available in Node), backed by
 * Node's crypto. Only the functions the app uses. Because this isn't the native
 * implementation, the migration also self-tests the runtime SHA-1 on device (#36,
 * decision 13).
 */
type NodeCrypto = {
  createHash(algorithm: string): { update(data: Uint8Array): { digest(): Uint8Array } };
  randomUUID(): string;
};
const { createHash, randomUUID: nodeRandomUUID } = jest.requireActual<NodeCrypto>('node:crypto');

export enum CryptoDigestAlgorithm {
  SHA1 = 'SHA-1',
  SHA256 = 'SHA-256',
}

export function randomUUID(): string {
  return nodeRandomUUID();
}

export async function digest(algorithm: CryptoDigestAlgorithm, data: BufferSource): Promise<ArrayBuffer> {
  const name = { [CryptoDigestAlgorithm.SHA1]: 'sha1', [CryptoDigestAlgorithm.SHA256]: 'sha256' }[algorithm];
  const bytes =
    data instanceof ArrayBuffer
      ? new Uint8Array(data)
      : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const out = createHash(name).update(bytes).digest();
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}
