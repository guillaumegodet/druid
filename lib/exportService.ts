import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { Researcher } from '../types';

/**
 * Reports an export made in the browser to the server audit log (POST /api/audit/export,
 * docs/exploitation/deploiement.md): the file never goes through the server, so without this
 * nobody could tell who took which list. Fire-and-forget: a failure (Cloudflare instance without the
 * route, network) never blocks the download.
 */
export const reportExport = (format: 'csv' | 'xlsx' | 'pdf', name: string, rows: number): void => {
  try {
    void fetch('/api/audit/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format, name, rows }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // fetch refused before sending (read-only instance guard): nothing to report
  }
};

/**
 * Service exporting data in various formats.
 */
export const ExportService = {

  /**
   * Exports a list as CSV
   */
  exportToCSV: (data: any[], fileName: string, separator: ',' | ';' = ',') => {
    if (data.length === 0) return;
    reportExport('csv', fileName, data.length);

    const headers = Object.keys(data[0]);
    const csvContent = [
      headers.join(separator),
      ...data.map(item => headers.map(header => {
        const val = item[header];
        return typeof val === 'string' ? `"${val.replace(/"/g, '""')}"` : val;
      }).join(separator))
    ].join('\n');

    // UTF-8 BOM: Excel (fr) then opens accented characters correctly and honors the « ; » separator.
    const blob = new Blob([separator === ';' ? '\ufeff' + csvContent : csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `${fileName}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  },

  /**
   * Exports a list as Excel (XLSX)
   */
  exportToExcel: (data: any[], fileName: string) => {
    reportExport('xlsx', fileName, data.length);
    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Sheet1");
    XLSX.writeFile(workbook, `${fileName}.xlsx`);
  },

  /**
   * Exports a multi-sheet workbook (XLSX). Each sheet = list of flat objects; an empty
   * sheet is still created (headers only) to keep the file structure.
   */
  exportWorkbook: (sheets: Array<{ name: string; rows: any[]; headers?: string[] }>, fileName: string) => {
    reportExport('xlsx', fileName, sheets.reduce((n, sheet) => n + sheet.rows.length, 0));
    const workbook = XLSX.utils.book_new();
    for (const sheet of sheets) {
      const ws = sheet.rows.length
        ? XLSX.utils.json_to_sheet(sheet.rows, sheet.headers ? { header: sheet.headers } : undefined)
        : XLSX.utils.aoa_to_sheet([sheet.headers || []]);
      XLSX.utils.book_append_sheet(workbook, ws, sheet.name.slice(0, 31));
    }
    XLSX.writeFile(workbook, `${fileName}.xlsx`);
  },

  /**
   * Exports the researcher records as PDF (table format)
   */
  exportResearchersPDF: (researchers: Researcher[]) => {
    reportExport('pdf', 'chercheurs_druid', researchers.length);
    const doc = new jsPDF();
    doc.text('Annuaire de la Recherche - Druid', 14, 15);
    
    const tableData = researchers.map(r => [
      r.displayName,
      r.email,
      r.status,
      r.employment.employer,
      r.affiliations[0]?.structureName || ''
    ]);

    autoTable(doc, {
      head: [['Nom', 'Email', 'Statut', 'Employeur', 'Structure']],
      body: tableData,
      startY: 20,
    });

    doc.save('chercheurs_druid.pdf');
  },

  /**
   * Exports a detailed individual researcher record
   */
  exportSingleResearcherPDF: (researcher: Researcher) => {
    reportExport('pdf', 'fiche_chercheur', 1);
    const doc = new jsPDF();
    
    // Header
    doc.setFontSize(22);
    doc.text(researcher.displayName, 14, 20);
    doc.setFontSize(10);
    doc.text(`ID: ${researcher.id} | UID: ${researcher.uid}`, 14, 28);
    
    // Line separator
    doc.setLineWidth(0.5);
    doc.line(14, 32, 196, 32);

    // General Info
    doc.setFontSize(14);
    doc.text('Informations Générales', 14, 42);
    
    autoTable(doc, {
      startY: 45,
      body: [
        ['Civilité', researcher.civility],
        ['Nom', researcher.lastName],
        ['Prénom', researcher.firstName],
        ['Email', researcher.email],
        ['Nationalité', researcher.nationality || 'N/A'],
        ['Date de naissance', researcher.birthDate || 'N/A'],
      ],
      theme: 'plain',
      styles: { fontSize: 10 }
    });

    // Employment
    doc.setFontSize(14);
    doc.text('Contrat et Emploi', 14, (doc as any).lastAutoTable.finalY + 15);
    
    autoTable(doc, {
      startY: (doc as any).lastAutoTable.finalY + 18,
      body: [
        ['Employeur', researcher.employment.employer],
        ['Type de contrat', researcher.employment.contractType || 'N/A'],
        ['Grade', researcher.employment.grade || 'N/A'],
        ['Sans obligation de recherche', researcher.employment.noResearchDuty ? 'Oui' : 'Non'],
      ],
      theme: 'grid',
      styles: { fontSize: 10 }
    });

    // Affiliations
    doc.setFontSize(14);
    doc.text('Affiliations', 14, (doc as any).lastAutoTable.finalY + 15);
    
    autoTable(doc, {
      startY: (doc as any).lastAutoTable.finalY + 18,
      head: [['Structure', 'Équipe', 'Début', 'Principale']],
      body: researcher.affiliations.map(a => [
        a.structureName,
        a.team,
        a.startDate,
        a.isPrimary ? 'OUI' : 'NON'
      ]),
      styles: { fontSize: 10 }
    });

    doc.save(`fiche_${researcher.lastName.toLowerCase()}.pdf`);
  }
};
