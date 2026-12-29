// Excel workbook of a purchase request ("Demande d'achat").
//
// Export: a real .xlsx file the supplier opens in Excel / LibreOffice and fills in person or by
// e-mail. Only the "Prix unitaire" column is meant to be typed in (highlighted); every other line
// total is a formula (= Quantité x Prix unitaire) and the grand total is =SUM(...), so Excel
// recalculates everything as soon as the supplier types a price.
//
// Import: the same file, after the supplier saved it. Rows are matched by the line number (first
// column); the price is read from the "Prix unitaire" column. Formulas, numbers stored as text
// ("12,50") and untouched cells are all handled. Returns the prices found per line number.
import ExcelJS from 'exceljs';

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF07294D' } };
const PRICE_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF3C4' } };
const TOTAL_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF6' } };
const WHITE_BOLD = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
const BOLD = { bold: true, size: 11 };
const THIN = { style: 'thin', color: { argb: 'FFB8C3D1' } };
const BORDER = { top: THIN, left: THIN, bottom: THIN, right: THIN };

const COLUMNS = {
  position: 1, // A  N°
  sku: 2, // B  Réf.
  name: 3, // C  Désignation
  quantity: 4, // D  Quantité
  unit: 5, // E  Unité
  unitPrice: 6, // F  Prix unitaire (filled by the supplier)
  lineTotal: 7, // G  Total = D * F
};

const toNumber = (value) => {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'object') {
    // Rich text / formula result objects
    if (Array.isArray(value.richText)) return toNumber(value.richText.map((part) => part.text || '').join(''));
    if (value.result !== undefined) return toNumber(value.result);
    if (value.text !== undefined) return toNumber(value.text);
    return 0;
  }
  const parsed = Number.parseFloat(String(value).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
};

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

/**
 * Builds the workbook buffer of a request.
 * @param {object} request - { reference, request_date, supplier_name, notes, items: [{line_no, sku, name, quantity, unit, unit_price, line_total}] }
 * @param {object} labels - i18n texts (see purchaseRequests.excel in sales_manager locales)
 * @returns {Promise<Buffer>}
 */
export const buildPurchaseRequestWorkbook = async (request, labels) => {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'SOHOFI BRICO';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(labels.sheet || 'Demande d’achat', {
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1 },
  });

  sheet.columns = [
    { width: 6 },
    { width: 16 },
    { width: 46 },
    { width: 10 },
    { width: 12 },
    { width: 20 },
    { width: 16 },
  ];

  // ---- title block
  sheet.mergeCells('A1:G1');
  sheet.getCell('A1').value = labels.title || 'DEMANDE D’ACHAT';
  sheet.getCell('A1').font = { bold: true, size: 16, color: { argb: 'FF07294D' } };
  sheet.getRow(1).height = 26;

  sheet.getCell('A3').value = `${labels.reference} :`;
  sheet.getCell('A3').font = BOLD;
  sheet.mergeCells('B3:C3');
  sheet.getCell('B3').value = request.reference || '';
  sheet.getCell('B3').font = { bold: true, size: 12, color: { argb: 'FFF76B03' } };

  sheet.getCell('D3').value = `${labels.date} :`;
  sheet.getCell('D3').font = BOLD;
  sheet.mergeCells('E3:G3');
  sheet.getCell('E3').value = String(request.request_date || '').slice(0, 10);

  sheet.getCell('A4').value = `${labels.supplier} :`;
  sheet.getCell('A4').font = BOLD;
  sheet.mergeCells('B4:G4');
  sheet.getCell('B4').value = request.supplier_name || '';

  // ---- table header (row 6)
  const headerRow = sheet.getRow(6);
  const headers = [
    labels.header.position,
    labels.header.sku,
    labels.header.name,
    labels.header.quantity,
    labels.header.unit,
    labels.header.unitPrice,
    labels.header.lineTotal,
  ];
  headers.forEach((text, index) => {
    const cell = headerRow.getCell(index + 1);
    cell.value = text;
    cell.font = WHITE_BOLD;
    cell.fill = HEADER_FILL;
    cell.border = BORDER;
    cell.alignment = { horizontal: index === 2 ? 'left' : 'center', vertical: 'middle', wrapText: true };
  });
  headerRow.height = 30;

  // Reminder line on the price column: what the supplier has to fill
  const hintRow = sheet.getRow(7);
  hintRow.getCell(COLUMNS.unitPrice).value = labels.fillHint;
  hintRow.getCell(COLUMNS.unitPrice).font = { italic: true, size: 9, color: { argb: 'FF8A5A00' } };
  hintRow.getCell(COLUMNS.unitPrice).fill = PRICE_FILL;
  hintRow.getCell(COLUMNS.unitPrice).alignment = { horizontal: 'center', wrapText: true };
  hintRow.height = 24;

  // ---- lines (start row 8)
  const items = Array.isArray(request.items) ? request.items : [];
  const firstLineRow = 8;
  items.forEach((item, index) => {
    const rowNumber = firstLineRow + index;
    const row = sheet.getRow(rowNumber);
    const position = index + 1;
    row.getCell(COLUMNS.position).value = position;
    row.getCell(COLUMNS.sku).value = item.sku || '';
    row.getCell(COLUMNS.name).value = item.name || '';
    row.getCell(COLUMNS.quantity).value = Number(item.quantity) || 0;
    row.getCell(COLUMNS.unit).value = item.unit || '';
    row.getCell(COLUMNS.unitPrice).value = Number(item.unit_price) > 0 ? Number(item.unit_price) : null;
    row.getCell(COLUMNS.lineTotal).value = {
      formula: `IF(F${rowNumber}="","",ROUND(D${rowNumber}*F${rowNumber},2))`,
    };

    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.border = BORDER;
      cell.alignment = { horizontal: colNumber === 3 ? 'left' : colNumber >= 4 ? 'right' : 'center', vertical: 'middle' };
    });
    row.getCell(COLUMNS.position).alignment = { horizontal: 'center' };
    row.getCell(COLUMNS.quantity).numFmt = '0';
    row.getCell(COLUMNS.unitPrice).numFmt = '#,##0.00';
    row.getCell(COLUMNS.unitPrice).fill = PRICE_FILL;
    row.getCell(COLUMNS.lineTotal).numFmt = '#,##0.00';
    row.getCell(COLUMNS.lineTotal).font = { bold: true };
  });

  const lastLineRow = firstLineRow + Math.max(items.length, 1) - 1;
  const totalRowNumber = lastLineRow + 2;

  // ---- total row
  const totalRow = sheet.getRow(totalRowNumber);
  sheet.mergeCells(`A${totalRowNumber}:F${totalRowNumber}`);
  const totalLabel = totalRow.getCell(COLUMNS.position);
  totalLabel.value = labels.total || 'TOTAL';
  totalLabel.font = { bold: true, size: 12, color: { argb: 'FF07294D' } };
  totalLabel.alignment = { horizontal: 'right', vertical: 'middle' };
  totalLabel.fill = TOTAL_FILL;
  for (let col = 1; col <= 6; col += 1) totalRow.getCell(col).fill = TOTAL_FILL;
  const totalCell = totalRow.getCell(COLUMNS.lineTotal);
  totalCell.value = {
    formula: items.length ? `ROUND(SUM(G${firstLineRow}:G${lastLineRow}),2)` : '0',
  };
  totalCell.numFmt = '#,##0.00';
  totalCell.font = { bold: true, size: 12, color: { argb: 'FF07294D' } };
  totalCell.alignment = { horizontal: 'right', vertical: 'middle' };
  totalCell.fill = TOTAL_FILL;
  totalCell.border = BORDER;
  totalRow.height = 24;

  // ---- counters (items = quantity total, lines = product lines)
  const countersRow = sheet.getRow(totalRowNumber + 1);
  const itemsCount = items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
  countersRow.getCell(COLUMNS.quantity).value = itemsCount;
  countersRow.getCell(COLUMNS.quantity).numFmt = '0';
  countersRow.getCell(COLUMNS.quantity).font = BOLD;
  countersRow.getCell(COLUMNS.unit).value = labels.items || 'Articles';
  countersRow.getCell(COLUMNS.unit).font = BOLD;
  countersRow.getCell(COLUMNS.unitPrice).value = items.length;
  countersRow.getCell(COLUMNS.unitPrice).numFmt = '0';
  countersRow.getCell(COLUMNS.unitPrice).font = BOLD;
  countersRow.getCell(COLUMNS.lineTotal).value = labels.lines || 'Lignes';
  countersRow.getCell(COLUMNS.lineTotal).font = BOLD;

  // ---- notes
  if (request.notes) {
    const notesRow = sheet.getRow(totalRowNumber + 3);
    notesRow.getCell(COLUMNS.position).value = `${labels.notes || 'Notes'} : ${request.notes}`;
    sheet.mergeCells(`A${totalRowNumber + 3}:G${totalRowNumber + 3}`);
    notesRow.getCell(COLUMNS.position).alignment = { wrapText: true, vertical: 'top' };
    notesRow.height = 36;
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
};

/**
 * Reads the prices the supplier typed into the workbook.
 * @param {Buffer} buffer - .xlsx file saved by the supplier
 * @returns {Promise<Map<number, number>>} line number (1-based, first column) -> unit price found
 */
export const readSupplierPrices = async (buffer) => {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  const prices = new Map();
  if (!sheet) return prices;

  let headerRowNumber = 0;
  sheet.eachRow((row, rowNumber) => {
    if (headerRowNumber) return;
    const first = String(row.getCell(1).value ?? '').trim().toLowerCase();
    const third = String(row.getCell(3).value ?? '').trim().toLowerCase();
    const sixth = String(row.getCell(6).value ?? '').trim().toLowerCase();
    if (third.includes('désignation') || third.includes('designation') || third.includes('تسمية') ||
        sixth.includes('prix') || sixth.includes('سعر') || first === 'n°' || first === '#') {
      headerRowNumber = rowNumber;
    }
  });
  if (!headerRowNumber) return prices;

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber <= headerRowNumber) return;
    const positionValue = row.getCell(COLUMNS.position).value;
    const position = Number.parseInt(String(positionValue ?? ''), 10);
    if (!Number.isSafeInteger(position) || position <= 0) return;
    const price = toNumber(row.getCell(COLUMNS.unitPrice).value);
    if (!Number.isFinite(price) || price <= 0) return;
    prices.set(position, round2(price));
  });

  return prices;
};
