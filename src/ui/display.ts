import type { Cell, Culture } from "../core/model";
import { formatTime, isTimeFormat } from "../core/dates/time";

export function display(cell: Cell | undefined, culture: Culture): string {
  if (!cell) return "";
  if (cell.t === "d") {
    const [day = "", clock] = cell.v.split("T");
    const [year = "", month = "", date = ""] = day.split("-");
    const parts = culture === "fr-FR" ? [date, month, year] : [month, date, year];
    return parts.join("/") + (clock ? " " + clock : "");
  }
  if (cell.t === "n") {
    if (cell.z && isTimeFormat(cell.z) && !/[yd]/i.test(cell.z)) {
      return formatTime(cell.v, cell.z);
    }
    if (culture === "fr-FR") return String(cell.v).replace(".", ",");
  }
  return String(cell.v);
}
