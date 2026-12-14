import { crc32, deflateRawSync } from "node:zlib";
import { expect, it } from "vitest";
import { inspectArchive } from "./archive";

interface Options {
  descriptor?: boolean;
  size?: number;
  comment?: string;
  stored?: boolean;
  badCrc?: boolean;
}

function archive(content: Uint8Array, options: Options = {}) {
  const name = Buffer.from("xl/workbook.xml");
  const payload = options.stored ? content : deflateRawSync(content);
  const local = Buffer.alloc(30);
  const central = Buffer.alloc(46);
  const end = Buffer.alloc(22);
  const descriptor = Buffer.alloc(options.descriptor ? 16 : 0);
  const comment = Buffer.from(options.comment ?? "");
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(options.descriptor ? 8 : 0, 6);
  local.writeUInt16LE(options.stored ? 0 : 8, 8);
  local.writeUInt16LE(name.length, 26);
  central.writeUInt32LE(0x02014b50);
  local.copy(central, 8, 6, 10);
  central.writeUInt32LE(options.badCrc ? 1 : crc32(content), 16);
  central.writeUInt32LE(payload.length, 20);
  central.writeUInt32LE(options.size ?? content.length, 24);
  central.writeUInt16LE(name.length, 28);
  if (options.descriptor) {
    descriptor.writeUInt32LE(0x08074b50);
    central.copy(descriptor, 4, 16, 28);
  } else {
    central.copy(local, 14, 16, 28);
  }
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(local.length + name.length + payload.length + descriptor.length, 16);
  end.writeUInt16LE(comment.length, 20);
  const parts = [local, name, payload, descriptor, central, name, end, comment];
  return Uint8Array.from(Buffer.concat(parts)).buffer;
}

it("SEC-001 rejects a zero size for a compressed stream of zeros", async () => {
  await expect(inspectArchive(archive(new Uint8Array(10000), { size: 0 }))).rejects.toThrow(
    "corrupt",
  );
});

it("SEC-001 rejects a second EOCD signature inside the ZIP comment", async () => {
  const zip = archive(Buffer.from("xml"), { comment: "fake PK\x05\x06" });
  await expect(inspectArchive(zip)).rejects.toThrow("corrupt");
});

it.each([true, false])("SEC-001 checks CRC-32 with stored=%s", async (stored) => {
  const zip = archive(Buffer.from("xml"), { badCrc: true, stored });
  await expect(inspectArchive(zip)).rejects.toThrow("corrupt");
});

it("ES8 accepts bit 3 and zero local sizes only for the actual expanded length", async () => {
  const bytes = Buffer.from("sheet");
  const valid = await inspectArchive(archive(bytes, { descriptor: true }));
  expect(valid.get("xl/workbook.xml")).toEqual(Uint8Array.from(bytes));
  for (const size of [4, 6]) {
    const zip = archive(bytes, { descriptor: true, size });
    await expect(inspectArchive(zip)).rejects.toThrow("corrupt");
  }
});

it("ES7 distinguishes an unrelated OLE container from an encrypted package", async () => {
  const ole = new Uint8Array(512);
  ole.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  await expect(inspectArchive(ole.buffer)).rejects.toThrow("unsupported");
  ole.set(Buffer.from("EncryptedPackage", "utf16le"), 128);
  await expect(inspectArchive(ole.buffer)).rejects.toThrow("encrypted");
});

it("ES8 refuses a descriptor with a different CRC even when the central CRC is correct", async () => {
  const zip = archive(Buffer.from("data"), { descriptor: true });
  const view = new DataView(zip);
  const central = view.getUint32(zip.byteLength - 6, true);
  view.setUint32(central - 12, 0, true);
  await expect(inspectArchive(zip)).rejects.toThrow("corrupt");
});

it("SEC-001 rejects truncated DEFLATE data and mismatched stored lengths", async () => {
  const bad = archive(Buffer.from("data"));
  const bytes = new Uint8Array(bad);
  bytes[30 + "xl/workbook.xml".length] = 7;
  await expect(inspectArchive(bad)).rejects.toThrow("corrupt");
  const stored = archive(Buffer.from("data"), { stored: true, size: 3 });
  await expect(inspectArchive(stored)).rejects.toThrow("corrupt");
});

it("R7 rejects a stored XML with zero local sizes and a valid signed descriptor", async () => {
  const xml = Buffer.from('<?xml version="1.0"?><workbook/>');
  const zip = archive(xml, { stored: true, descriptor: true });
  await expect(inspectArchive(zip)).rejects.toMatchObject({ code: "unsupported" });
});
