import { limits } from "../limits";
import { CleanerError } from "../model";

function check(valid: boolean) {
  if (!valid) throw new CleanerError("corrupt");
}

function directory(view: DataView) {
  const end = view.byteLength - 22;
  for (let i = Math.max(0, end - 65535); i <= end; i++) {
    if (view.getUint32(i, true) !== 0x06054b50) continue;
    if (i + view.getUint16(i + 20, true) !== end) continue;
    const start = view.getUint32(i + 16, true);
    const count = view.getUint16(i + 10, true);
    check(start + view.getUint32(i + 12, true) === i);
    check(view.getUint32(i + 4, true) === 0 && count === view.getUint16(i + 8, true));
    // SheetJS locates the last signature, including signatures inside comments.
    for (let j = i + 1; j <= end + 18; j++) check(view.getUint32(j, true) !== 0x06054b50);
    return { start, count, end: i };
  }
  throw new CleanerError("corrupt");
}

// ZIP64 sizes can override the ordinary size fields. This reader's memory
// budget is far below the point where a ZIP64 archive would be necessary.
function checkExtra(view: DataView, start: number, length: number) {
  const end = start + length;
  let cursor = start;
  while (cursor < end) {
    check(cursor + 4 <= end && view.getUint16(cursor, true) !== 1);
    cursor += 4 + view.getUint16(cursor + 2, true);
    check(cursor <= end);
  }
}

function descriptor(view: DataView, start: number, boundary: number, expected: number[]) {
  check(start + 12 <= boundary);
  const offset = view.getUint32(start, true) === 0x08074b50 ? start + 4 : start;
  check(offset + 12 <= boundary);
  check(expected.every((value, i) => value === view.getUint32(offset + i * 4, true)));
}

function entry(view: DataView, index: number, boundary: number) {
  check(index + 46 <= view.byteLength && view.getUint32(index, true) === 0x02014b50);
  const flags = view.getUint16(index + 8, true);
  if (flags & 1) throw new CleanerError("encrypted");
  const method = view.getUint16(index + 10, true);
  const crc = view.getUint32(index + 16, true);
  const compressed = view.getUint32(index + 20, true);
  const expanded = view.getUint32(index + 24, true);
  const length = view.getUint16(index + 28, true);
  const centralExtra = view.getUint16(index + 30, true);
  const next = index + 46 + length + centralExtra + view.getUint16(index + 32, true);
  check(next <= view.byteLength && (method === 0 || method === 8));
  check(expanded !== 0 || compressed <= 2);
  const local = view.getUint32(index + 42, true);
  check(local + 30 <= boundary && view.getUint32(local, true) === 0x04034b50);
  check(view.getUint16(local + 6, true) === flags && view.getUint16(local + 8, true) === method);
  const extra = local + 30 + view.getUint16(local + 26, true);
  const data = extra + view.getUint16(local + 28, true);
  check(data + compressed <= boundary);
  if (flags & 8) descriptor(view, data + compressed, boundary, [crc, compressed, expanded]);
  checkExtra(view, extra, data - extra);
  checkExtra(view, index + 46 + length, centralExtra);
  const fields = [
    [14, crc],
    [18, compressed],
    [22, expanded],
  ] as const;
  for (const [offset, expected] of fields) {
    const actual = view.getUint32(local + offset, true);
    check(actual === expected || Boolean(flags & 8 && !actual));
  }
  const bytes = new Uint8Array(view.buffer);
  const encoded = bytes.subarray(index + 46, index + 46 + length);
  const name = new TextDecoder().decode(encoded);
  check(length === extra - local - 30);
  check(encoded.every((b, i) => b === bytes[local + 30 + i]));
  return { expanded, compressed, name, next, method, data, crc, flags };
}

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let bits = index;
  for (let i = 0; i < 8; i++) bits = (bits >>> 1) ^ (bits & 1 ? 0xedb88320 : 0);
  return bits;
});

function checksum(bytes: Uint8Array) {
  let crc = -1;
  for (const byte of bytes) crc = (crc >>> 8) ^ (crcTable[(crc ^ byte) & 255] ?? 0);
  return (crc ^ -1) >>> 0;
}

async function unpack(input: ArrayBuffer, file: ReturnType<typeof entry>, total: number) {
  const { data, compressed, expanded, method, crc } = file;
  const source = new Uint8Array(input, data, compressed);
  const output = new Uint8Array(expanded);
  if (method === 0) {
    check(compressed === expanded);
    output.set(source);
  } else {
    const stream = new Blob([source]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const reader = stream.getReader();
    let size = 0;
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        const next = size + chunk.value.byteLength;
        if (next > expanded || total + next > limits.expanded) {
          await reader.cancel();
          throw new CleanerError("corrupt");
        }
        output.set(chunk.value, size);
        size = next;
      }
    } catch (error) {
      if (error instanceof RangeError) throw error;
      throw new CleanerError("corrupt", [], error);
    } finally {
      reader.releaseLock();
    }
    check(size === expanded);
  }
  check(checksum(output) === crc);
  if (method === 0 && file.flags & 8) throw new CleanerError("unsupported");
  return output;
}

function checkContainer(data: ArrayBuffer) {
  const view = new DataView(data);
  check(data.byteLength >= 8);
  if (view.getUint32(0) === 0xd0cf11e0 && view.getUint32(4) === 0xa1b11ae1) {
    const names = new TextDecoder("utf-16le").decode(data);
    const encrypted = names.includes("EncryptionInfo") || names.includes("EncryptedPackage");
    throw new CleanerError(encrypted ? "encrypted" : "unsupported");
  }
  check(view.getUint32(0, true) === 0x04034b50);
  return view;
}

export async function inspectArchive(data: ArrayBuffer) {
  const view = checkContainer(data);
  const { start, count, end } = directory(view);
  const files = [];
  let index = start;
  let total = 0;
  for (let i = 0; i < count; i++) {
    const file = entry(view, index, start);
    total += file.expanded;
    if (total > limits.expanded) throw new CleanerError("expanded", [String(total)]);
    if (file.expanded > file.compressed * limits.ratio) {
      throw new CleanerError("ratio", [String(file.expanded / file.compressed)]);
    }
    files.push(file);
    index = file.next;
  }
  check(index === end && files.some((file) => file.name === "xl/workbook.xml"));
  const entries = new Map<string, Uint8Array>();
  let actual = 0;
  for (const file of files) {
    check(!entries.has(file.name));
    const bytes = await unpack(data, file, actual);
    entries.set(file.name, bytes);
    actual += bytes.byteLength;
  }
  return entries;
}
