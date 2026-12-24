/** Save a text file through the save picker, or as a download where there is none. */

export interface TextFileType {
  ext: `.${string}`;
  mime: `${string}/${string}`;
  description: string;
}

export const FILE_TYPES: Record<"csv" | "svg" | "dxf" | "png", TextFileType> = {
  csv: { ext: ".csv", mime: "text/csv", description: "CSV spreadsheet" },
  svg: { ext: ".svg", mime: "image/svg+xml", description: "SVG drawing" },
  dxf: { ext: ".dxf", mime: "application/dxf", description: "DXF drawing" },
  png: { ext: ".png", mime: "image/png", description: "PNG image" },
};

export function saveText(
  name: string,
  type: TextFileType,
  text: string,
): Promise<"saved" | "cancelled"> {
  return saveBlob(name, type, new Blob([text], { type: `${type.mime};charset=utf-8` }));
}

export async function saveBlob(
  name: string,
  type: TextFileType,
  blob: Blob,
): Promise<"saved" | "cancelled"> {
  const file = `${name.replace(/[\\/:*?"<>|]+/g, "-")}${type.ext}`;
  if ("showSaveFilePicker" in window) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: file,
        types: [{ description: type.description, accept: { [type.mime]: [type.ext] } }],
      });
      const w = await handle.createWritable();
      await w.write(blob);
      await w.close();
      return "saved";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
      throw e;
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return "saved";
}
