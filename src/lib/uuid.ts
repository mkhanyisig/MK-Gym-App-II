import * as Crypto from 'expo-crypto';

/**
 * UUIDs for record IDs (RFC 9562).
 *
 * - **v4 (random):** every new record. `expo-crypto` uses the platform's secure random
 *   generator.
 * - **v5 (name-based):** the same namespace + name always gives the same ID. Used to
 *   give migrated legacy rows IDs that are identical on every install (see
 *   src/db/weighInsMigration.ts).
 *
 * IDs are stored as lowercase canonical text: `xxxxxxxx-xxxx-Mxxx-Nxxx-xxxxxxxxxxxx`,
 * where M is the version and N's top bits are the variant.
 */

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** True for a lowercase canonical UUID string. */
export const isUuid = (value: string): boolean => UUID_PATTERN.test(value);

/** The version digit of a canonical UUID (4 = random, 5 = name-based). */
export const uuidVersion = (uuid: string): number => parseInt(uuid[14], 16);

/** A new random (v4) UUID. */
export function newUuid(): string {
  return Crypto.randomUUID().toLowerCase();
}

/** SHA-1 over raw bytes. Injectable so tests can simulate failures. */
export type Sha1 = (data: Uint8Array<ArrayBuffer>) => Promise<Uint8Array>;

/** The runtime SHA-1: native on iOS/Android via expo-crypto. */
export const expoSha1: Sha1 = async (data) =>
  new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA1, data));

function uuidToBytes(uuid: string): Uint8Array {
  if (!isUuid(uuid)) throw new Error(`Not a canonical UUID: "${uuid}"`);
  const hex = uuid.replace(/-/g, '');
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

function bytesToUuid(bytes: Uint8Array): string {
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * A name-based v5 UUID (RFC 9562 §5.5): SHA-1 of the namespace's 16 bytes followed by
 * the name's UTF-8 bytes, truncated to 16 bytes, with the version (5) and variant (10)
 * bits set.
 */
export async function uuidV5(namespace: string, name: string, sha1: Sha1 = expoSha1): Promise<string> {
  const namespaceBytes = uuidToBytes(namespace);
  const nameBytes = new TextEncoder().encode(name);
  const input = new Uint8Array(namespaceBytes.length + nameBytes.length);
  input.set(namespaceBytes);
  input.set(nameBytes, namespaceBytes.length);

  const hash = await sha1(input);
  if (hash.length < 16) throw new Error('SHA-1 returned too few bytes');
  const bytes = hash.slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50; // version 5
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant 10
  return bytesToUuid(bytes);
}
