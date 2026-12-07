import { isUuid, newUuid, uuidV5, uuidVersion } from '@/lib/uuid';

const DNS = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

describe('uuidV5', () => {
  it('matches the RFC 9562 example vector', async () => {
    await expect(uuidV5(DNS, 'www.example.com')).resolves.toBe('2ed6657d-e927-568b-95e1-2665a8aea6a2');
  });

  it("matches Python's documented vector", async () => {
    // uuid.uuid5(uuid.NAMESPACE_DNS, 'python.org') in the Python docs
    await expect(uuidV5(DNS, 'python.org')).resolves.toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d');
  });

  it('is deterministic, and different names give different IDs', async () => {
    const a = await uuidV5(DNS, 'name-a');
    expect(await uuidV5(DNS, 'name-a')).toBe(a);
    expect(await uuidV5(DNS, 'name-b')).not.toBe(a);
  });

  it('sets version 5 and the RFC variant bits', async () => {
    const id = await uuidV5(DNS, 'anything');
    expect(isUuid(id)).toBe(true);
    expect(uuidVersion(id)).toBe(5);
    expect('89ab').toContain(id[19]); // variant 10xx
  });

  it('rejects a malformed namespace', async () => {
    await expect(uuidV5('not-a-uuid', 'x')).rejects.toThrow('Not a canonical UUID');
  });
});

describe('newUuid', () => {
  it('returns distinct lowercase version 4 UUIDs', () => {
    const ids = new Set(Array.from({ length: 100 }, () => newUuid()));
    expect(ids.size).toBe(100);
    for (const id of ids) {
      expect(isUuid(id)).toBe(true);
      expect(uuidVersion(id)).toBe(4);
    }
  });
});
