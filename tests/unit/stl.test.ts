import { describe, expect, it } from 'vitest';
import { parseStl, StlError } from '../../src/stl';
import { asciiStl, binaryStl, box, sphere } from '../models';

const text = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
const facet = (v: string) =>
  `facet normal 0 0 1\nouter loop\n${v}\nendloop\nendfacet\n`;

describe('parseStl', () => {
  it('reads binary', () => {
    expect([...parseStl(binaryStl(box()))]).toEqual(box());
  });
  it('gives identical results for binary and ASCII', () => {
    const model = sphere(24, 17.3, 0.1);
    expect(parseStl(text(asciiStl(model)))).toEqual(parseStl(binaryStl(model)));
  });
  it('reads a binary file whose header starts with "solid"', () => {
    expect(parseStl(binaryStl(box(), 'solid facet vertex'))).toHaveLength(108);
  });
  it('accepts trailing bytes after binary data', () => {
    const padded = new Uint8Array(binaryStl(box()).byteLength + 7);
    padded.set(new Uint8Array(binaryStl(box())));
    expect(parseStl(padded.buffer)).toHaveLength(108);
  });
  it('accepts unusual ASCII formatting', () => {
    const source =
      '\ufeff  SOLID my vertex facet part\r\n' +
      facet('VERTEX +1.5e+1 -.5 0\r\n\tvertex 1E-2 2. 3\r\nvertex -0 7 8').toUpperCase() +
      'endsolid my vertex part';
    expect([...parseStl(text(source))]).toEqual(
      [15, -0.5, 0, Math.fround(0.01), 2, 3, -0, 7, 8],
    );
  });
  it.each([
    ['empty file', new ArrayBuffer(0), /empty/],
    ['short junk', text('hello'), /not a readable/],
    ['long junk', text('not a model '.repeat(50)), /not a readable/],
    ['truncated binary', binaryStl(box()).slice(0, 300), /part of it is missing/],
    ['binary with no triangles', binaryStl([]), /no triangles/],
    ['ASCII with no triangles', text('solid x\nendsolid x'), /no triangles/],
    ['truncated ASCII', text(asciiStl(box()).slice(0, 900)), /damaged|incomplete/],
    ['ASCII cut between facets', text('solid x\n' + facet('vertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0')), /incomplete/],
    ['bad number', text('solid x\n' + facet('vertex 0 0 zero\nvertex 1 0 0\nvertex 0 1 0') + 'endsolid'), /damaged/],
    ['two corners', text('solid x\n' + facet('vertex 0 0 0\nvertex 1 0 0') + 'endsolid'), /damaged/],
    ['NaN coordinates', binaryStl([NaN, 0, 0, 1, 0, 0, 0, 1, 0]), /invalid coordinates/],
  ])('rejects %s', (_name, data, message) => {
    expect(() => parseStl(data)).toThrow(StlError);
    expect(() => parseStl(data)).toThrow(message);
  });
});
