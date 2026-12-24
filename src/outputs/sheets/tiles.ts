/**
 * 1:1 templates over several pages [OUT-04]: the content is cut into page-sized windows that
 * overlap, so the pages can be trimmed or lined up and taped together.
 */

export interface Tile {
  row: number;
  col: number;
  /** "A1", "A2", …: rows are letters, columns numbers. */
  label: string;
  /** The window into the content (content units): x, y, width, height. */
  window: [number, number, number, number];
}

export interface TileLayout {
  /** The printable area of each page (inside the margins). */
  printable: [number, number];
  rows: number;
  cols: number;
  tiles: Tile[];
}

/**
 * Tile content of size w × h on pages of size pw × ph, inside a margin, overlapping by `overlap`.
 * Each tile's window is the full printable area; the last row and column may run past the content.
 */
export function tileLayout(
  w: number,
  h: number,
  pw: number,
  ph: number,
  margin: number,
  overlap: number,
): TileLayout {
  const px = pw - 2 * margin;
  const py = ph - 2 * margin;
  if (px <= overlap || py <= overlap) throw new Error("The paper is too small for that overlap.");
  const count = (size: number, page: number) =>
    size <= page ? 1 : Math.ceil((size - overlap) / (page - overlap) - 1e-9);
  const cols = count(w, px);
  const rows = count(h, py);
  // Center the content in the tiled area.
  const ox = (cols * px - (cols - 1) * overlap - w) / 2;
  const oy = (rows * py - (rows - 1) * overlap - h) / 2;
  const tiles: Tile[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      tiles.push({
        row: r,
        col: c,
        label: `${String.fromCharCode(65 + (r % 26))}${c + 1}`,
        window: [c * (px - overlap) - ox, r * (py - overlap) - oy, px, py],
      });
  return { printable: [px, py], rows, cols, tiles };
}
