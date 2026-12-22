/** A problem with the file itself. The message is written for the user. */
export class StlError extends Error {}

/**
 * Parses binary or ASCII STL into triangle corners: 9 floats per triangle.
 * Stored normals are ignored because many exporters write them incorrectly;
 * the order of the corners defines which way a triangle faces.
 */
export function parseStl(buffer: ArrayBuffer): Float32Array {
  const bytes = new Uint8Array(buffer);
  if (bytes.length === 0) throw new StlError('This file is empty.');

  const positions = looksAscii(bytes) ? parseAscii(bytes) : parseBinary(buffer);
  if (positions.length === 0) throw new StlError('This STL file contains no triangles.');
  for (let i = 0; i < positions.length; i++) {
    if (!Number.isFinite(positions[i])) {
      throw new StlError('This STL file is damaged: it contains invalid coordinates.');
    }
  }
  return positions;
}

function looksAscii(bytes: Uint8Array): boolean {
  // Some binary files also start with "solid", so an exact binary size wins.
  if (bytes.length >= 84) {
    const count = new DataView(bytes.buffer).getUint32(80, true);
    if (count > 0 && bytes.length === 84 + count * 50) return false;
  }
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
  return /^\s*solid\b/i.test(head.replace(/^\u00ef\u00bb\u00bf/, '')) && !head.includes('\0');
}

function parseBinary(buffer: ArrayBuffer): Float32Array {
  if (buffer.byteLength < 84) throw new StlError('This is not a readable STL file.');
  const view = new DataView(buffer);
  const count = view.getUint32(80, true);
  if (84 + count * 50 > buffer.byteLength) {
    throw new StlError('This is not a readable STL file, or part of it is missing.');
  }
  const out = new Float32Array(count * 9);
  for (let t = 0, o = 0; t < count; t++) {
    const start = 84 + t * 50 + 12;
    for (let k = 0; k < 9; k++) out[o++] = view.getFloat32(start + k * 4, true);
  }
  return out;
}

/** Works on bytes: a large ASCII file can exceed the browser's string size limit. */
function parseAscii(b: Uint8Array): Float32Array {
  const n = b.length;
  let out = new Float32Array(9 * 1024);
  let len = 0;
  let inFacet = 0; // corners seen in the current facet
  let i = 0;
  let ended = false;

  const damaged = () => new StlError('This STL file is damaged: a triangle could not be read.');
  const skipSpace = () => {
    while (i < n && b[i] <= 32) i++;
  };
  const skipLine = () => {
    while (i < n && b[i] !== 10 && b[i] !== 13) i++;
  };
  const wordIs = (start: number, end: number, word: string) => {
    if (end - start !== word.length) return false;
    for (let k = 0; k < word.length; k++) {
      if ((b[start + k] | 32) !== word.charCodeAt(k)) return false;
    }
    return true;
  };
  const isDigit = (c: number) => c >= 48 && c <= 57;

  const readNumber = (): number => {
    skipSpace();
    let sign = 1;
    if (b[i] === 45 || b[i] === 43) sign = b[i++] === 45 ? -1 : 1;
    let mantissa = 0;
    let exponent = 0;
    let digits = 0;
    for (; i < n && isDigit(b[i]); i++, digits++) mantissa = mantissa * 10 + b[i] - 48;
    if (b[i] === 46) {
      for (i++; i < n && isDigit(b[i]); i++, digits++) {
        mantissa = mantissa * 10 + b[i] - 48;
        exponent--;
      }
    }
    if (digits === 0) throw damaged();
    if ((b[i] | 32) === 101) {
      i++;
      let expSign = 1;
      if (b[i] === 45 || b[i] === 43) expSign = b[i++] === 45 ? -1 : 1;
      if (!isDigit(b[i])) throw damaged();
      let e = 0;
      for (; i < n && isDigit(b[i]); i++) e = e * 10 + b[i] - 48;
      exponent += expSign * e;
    }
    if (i < n && b[i] > 32) throw damaged();
    const scaled = exponent < 0 ? mantissa / 10 ** -exponent : mantissa * 10 ** exponent;
    return sign * scaled;
  };

  while (i < n) {
    skipSpace();
    const start = i;
    while (i < n && b[i] > 32) i++;
    if (wordIs(start, i, 'vertex')) {
      if (++inFacet > 3) throw damaged();
      if (len + 3 > out.length) {
        const bigger = new Float32Array(out.length * 2);
        bigger.set(out);
        out = bigger;
      }
      out[len++] = readNumber();
      out[len++] = readNumber();
      out[len++] = readNumber();
    } else if (wordIs(start, i, 'endfacet')) {
      if (inFacet !== 3) throw damaged();
      inFacet = 0;
    } else if (wordIs(start, i, 'solid')) {
      skipLine(); // the name may contain any words
    } else if (wordIs(start, i, 'endsolid')) {
      ended = true;
      skipLine();
    }
  }
  if (inFacet !== 0) throw damaged();
  if (!ended) throw new StlError('This STL file is incomplete: the end of it is missing.');
  return out.slice(0, len);
}
