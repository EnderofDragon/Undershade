import { inflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { pictureToPdf } from '../../src/pdf';

it('writes a valid one-page PDF that keeps every pixel', async () => {
  const [width, height] = [7, 5];
  const data = Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => (i % 4 === 3 ? 255 : (i * 37) % 256));
  const blob = await pictureToPdf({ width, height, data } as unknown as ImageData);
  expect(blob.type).toBe('application/pdf');
  const file = Buffer.from(await blob.arrayBuffer());
  const text = file.toString('latin1');
  expect(text.startsWith('%PDF-1.4\n')).toBe(true);
  expect(text.endsWith('%%EOF\n')).toBe(true);
  expect(text).toContain('/Count 1');

  // The table of objects must point at each object exactly.
  const table = Number(/startxref\n(\d+)/.exec(text)![1]);
  expect(text.slice(table, table + 4)).toBe('xref');
  const entries = [...text.slice(table).matchAll(/^(\d{10}) 00000 n $/gm)];
  expect(entries).toHaveLength(5);
  entries.forEach(([, offset], i) =>
    expect(text.slice(Number(offset)).startsWith(`${i + 1} 0 obj\n`)).toBe(true),
  );

  const length = Number(/FlateDecode \/Length (\d+)/.exec(text)![1]);
  const start = text.indexOf('stream\n', text.indexOf('/FlateDecode')) + 7;
  const pixels = inflateSync(file.subarray(start, start + length));
  expect([...pixels]).toEqual([...data].filter((_, i) => i % 4 !== 3));
});
