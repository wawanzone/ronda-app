import ExcelJS from 'exceljs';
import type { Transaction } from '@/types';

const rupiahFormat = '"Rp" #,##0.00;-"Rp" #,##0.00;;@';

function excelDate(value: string) {
    const parts = value.trim().split(/[- /]+/);
    if (parts.length !== 3) return value;
    const iso = parts[0].length === 4;
    const year = Number(iso ? parts[0] : parts[2]);
    const month = Number(parts[1]) || ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec']
        .indexOf(parts[1].toLowerCase().slice(0, 3)) + 1;
    const day = Number(iso ? parts[2] : parts[0]);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : value;
}

export async function annualWorkbook(year: string, transactions: Transaction[], opening: number) {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet(year, { views: [{ state: 'frozen', ySplit: 2 }] });
    sheet.mergeCells('A1:D1');
    sheet.getCell('E1').value = 'Saldo awal ' + year;
    sheet.getCell('F1').value = opening;
    sheet.getCell('F1').numFmt = rupiahFormat;
    for (const address of ['E1', 'F1']) {
        sheet.getCell(address).font = { bold: true, size: 12 };
        sheet.getCell(address).alignment = { vertical: 'middle', horizontal: 'right' };
    }
    sheet.getCell('A1').value = `Ronda Pro • Transaksi tahunan ${year}`;
    sheet.getCell('A1').font = { bold: true, size: 16 };
    sheet.getRow(1).height = 30;
    sheet.addRow(['Tanggal', 'Belum Disetor', 'Uang Masuk', 'Uang Keluar', 'Keterangan', 'Info Tambahan']);
    for (const t of transactions) {
        sheet.addRow([excelDate(t.tanggal), t.belumDisetor, t.uangMasuk, t.uangKeluar, t.keterangan, t.info]);
    }
    const last = Math.max(3, sheet.rowCount);
    if (!transactions.length) sheet.addRow(['Belum ada transaksi']);
    sheet.autoFilter = `A2:F${last}`;
    sheet.addRow(['Total', ...['B','C','D'].map((col, i) => ({
        formula: `SUBTOTAL(109,${col}3:${col}${last})`,
        result: transactions.reduce((sum, t) => sum + [t.belumDisetor, t.uangMasuk, t.uangKeluar][i], 0)
    })), '', '']);
    sheet.addRow([`Saldo akhir ${year}`, '', '', {
        formula: `F1+SUM(C3:C${last})-SUM(D3:D${last})`,
        result: transactions.reduce((balance, t) => balance + t.uangMasuk - t.uangKeluar, opening),
    }, '', '']);
    sheet.mergeCells(last + 2, 1, last + 2, 3);
    sheet.columns.forEach((column, i) => {
        let width = i === 0 ? 17 : 22;
        if (i >= 4) sheet.getColumn(i + 1).eachCell(cell => { width = Math.max(width, cell.text.length + 4); });
        column.width = Math.min(55, width);
    });
    sheet.eachRow((row, n) => {
        if (n === 1) return;
        const highlight = n === 2 || n > last;
        if (highlight) row.height = 24;
        row.eachCell((cell, col) => {
            cell.border = { bottom: { style: 'thin', color: { argb: 'FFD7E2DD' } } };
            if (highlight) {
                cell.font = { bold: true };
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: n === 2 ? 'FF63D8A3' : 'FFDCF6EB' } };
            }
            if (n > 2 && n <= last && col === 1) cell.numFmt = 'dd-mmm-yyyy';
            if (n > 2 && col >= 2 && col <= 4) cell.numFmt = rupiahFormat;
            if (col >= 5) cell.alignment = { wrapText: true };
        });
    });
    return book.xlsx.writeBuffer();
}
