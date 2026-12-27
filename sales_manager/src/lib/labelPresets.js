// Label batch presets for the QR-labels screen (NF-07).
// A preset only decides how many labels each selected product gets: product data (id, name,
// price, QR content) is never touched, and the browser print flow stays the same.

import { labelsPerSheet } from "./print.js";

/**
 * manual: copies chosen product by product (the screen's original behaviour)
 * one / two: the same number of labels for every product
 * sheet: one full A4 sheet spread over the selection (A4 sheet layout only)
 */
export const LABEL_PRESETS = ["manual", "one", "two", "sheet"];
export const DEFAULT_PRESET = "manual";

/** Unknown / hand-edited value -> manual. "sheet" only exists for the A4 sheet layout. */
export const sanitizePreset = (value, layout = "sheet") => {
  const preset = LABEL_PRESETS.includes(value) ? value : DEFAULT_PRESET;
  return preset === "sheet" && layout !== "sheet" ? DEFAULT_PRESET : preset;
};

/**
 * Spread one sheet of `perSheet` labels over `count` products, as evenly as possible:
 * the first products in the selection get the extra labels (24 over 5 -> 5, 5, 5, 5, 4).
 * More products than places -> 1 label each, and the batch runs onto more sheets.
 */
export const spreadOverSheet = (count, perSheet) => {
  if (!Number.isSafeInteger(count) || count <= 0) return [];
  const places = Math.max(1, Math.floor(perSheet) || 1);
  const base = Math.max(1, Math.floor(places / count));
  const extra = count < places ? places % count : 0;
  return Array.from(
    { length: count },
    (_, index) => base + (index < extra ? 1 : 0),
  );
};

/** Copies per product for a preset, in selection order; null for "manual". */
export const presetCopies = (preset, count, size) => {
  const length = Number.isSafeInteger(count) && count > 0 ? count : 0;
  switch (preset) {
    case "one":
      return Array(length).fill(1);
    case "two":
      return Array(length).fill(2);
    case "sheet":
      return spreadOverSheet(length, labelsPerSheet(size));
    default:
      return null;
  }
};

/**
 * Rewrite the copies of the selected items for a preset. Only `copies` changes; the same
 * array is returned when nothing changes (manual, or copies already right).
 */
export const applyPreset = (items, preset, size) => {
  const copies = presetCopies(preset, items.length, size);
  if (!copies) return items;
  let changed = false;
  const next = items.map((item, index) => {
    if (item.copies === copies[index]) return item;
    changed = true;
    return { ...item, copies: copies[index] };
  });
  return changed ? next : items;
};

/** Labels a preset would print for `count` products; manual keeps the current total. */
export const presetTotal = (preset, count, size, manualTotal = 0) => {
  const copies = presetCopies(preset, count, size);
  return copies ? copies.reduce((sum, value) => sum + value, 0) : manualTotal;
};

/** A4 sheets needed for `labels` labels of a size (0 when there is nothing to print). */
export const sheetsNeeded = (labels, size) =>
  labels > 0 ? Math.ceil(labels / labelsPerSheet(size)) : 0;

/** The "sheet" preset cannot fit every product on one sheet (each gets 1 label instead). */
export const sheetOverflows = (count, size) => count > labelsPerSheet(size);
