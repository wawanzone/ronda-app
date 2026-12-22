import { NextRequest, NextResponse } from 'next/server';
import Papa from 'papaparse';
import { Transaction } from '@/types';

// Robust Currency Parser
const parseCurrency = (value: string | undefined): number => {
    if (!value) return 0;
    let str = value.toString().replace(/[^\d.,-]/g, "");

    const lastComma = str.lastIndexOf(',');
    const lastDot = str.lastIndexOf('.');

    if (lastComma > lastDot) {
        str = str.replace(/\./g, "").replace(",", ".");
    } else {
        str = str.replace(/,/g, "");
    }

    return parseFloat(str) || 0;
};

async function fetchCSV(sheetId: string, year: string) {
    const url = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(year)}&headers=0`;
    try {
        const response = await fetch(url, { cache: 'no-store' });
        if (!response.ok) throw new Error(`Failed to fetch CSV: ${response.statusText}`);
        const text = await response.text();
        return Papa.parse(text, { header: false, skipEmptyLines: false }).data as string[][];
    } catch (error) {
        throw error;
    }
}

export async function GET(request: NextRequest) {
    const searchParams = request.nextUrl.searchParams;
    const year = searchParams.get('year');
    const type = searchParams.get('type') || 'expense'; // expense, income, unpaid, all

    if (!year || !/^20\d{2}$|^2100$/.test(year)) {
        return NextResponse.json({ error: 'Year parameter required' }, { status: 400 });
    }

    const sheetId = process.env.GOOGLE_SHEET_ID;
    if (!sheetId) {
        return NextResponse.json({ error: 'Sheet ID not configured' }, { status: 500 });
    }

    try {
        const data = await fetchCSV(sheetId, year);

        const exporting = type === 'all' && searchParams.get('format') === 'xlsx';
        // Google Visualization omits blank rows, so locate the carry-forward by date.
        const previous = Number(year) - 1;
        const closingDate = new RegExp(`^(?:31[- /](?:dec|des|12)[- /]${previous}|12/31/${previous}|${previous}-12-31)$`, 'i');
        const carryIndex = data.findIndex(row =>
            closingDate.test(row[0]?.trim()) || /^saldo awal$/i.test(row[4]?.trim() ?? '')
        );
        const carriesBalance = carryIndex >= 0;
        const opening = carriesBalance ? parseCurrency(data[carryIndex][2]) : 0;
        const transactions: Transaction[] = [];

        // Determine which column to filter by
        const filterColumnIndex = type === 'unpaid' ? 1 : type === 'income' ? 2 : 3;

        for (let i = carriesBalance ? carryIndex : 3; i < data.length; i++) {
            const row = data[i];
            if (!row) continue;
            if (exporting && i === carryIndex) row[2] = '';

            const filterValue = type === 'all'
                ? [row[1], row[2], row[3]].some((value) => parseCurrency(value) !== 0)
                : parseCurrency(row[filterColumnIndex]) > 0;

            // Filter: only include rows where the target column has content (amount > 0)
            if (filterValue) {
                transactions.push({
                    tanggal: row[0] || '',
                    belumDisetor: parseCurrency(row[1]),
                    uangMasuk: parseCurrency(row[2]),
                    uangKeluar: parseCurrency(row[3]),
                    keterangan: row[4] || '',
                    info: row[5] || '',
                });
            }
        }

        if (exporting) {
            if (!transactions.length && !carriesBalance) return new Response(null, { status: 204 });
            const { annualWorkbook } = await import('@/lib/annualWorkbook');
            return new Response(new Uint8Array(await annualWorkbook(year, transactions, opening)), {
                headers: {
                    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    'Content-Disposition': `attachment; filename="transaksi-tahunan-${year}.xlsx"`,
                    'Cache-Control': 'private, no-store',
                },
            });
        }
        return NextResponse.json({ transactions, count: transactions.length, type });
    } catch (error) {
        console.error('Error fetching transactions:', error);
        return NextResponse.json({ error: 'Failed to fetch transactions' }, { status: 500 });
    }
}
