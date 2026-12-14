import { limits } from "../limits";
import { CleanerError, type Book, type ReadOptions } from "../model";
import { readText } from "./text";
import { readWorkbook } from "./workbook";

export async function readFile(
  name: string,
  data: ArrayBuffer,
  options: ReadOptions = {},
): Promise<Book> {
  if (!/\.(xlsx|csv|txt)$/i.test(name)) throw new CleanerError("unsupported");
  if (!data.byteLength) throw new CleanerError("empty");
  if (data.byteLength > limits.size) throw new CleanerError("size", [String(data.byteLength)]);
  return /\.xlsx$/i.test(name) ? readWorkbook(data) : readText(data, options);
}
