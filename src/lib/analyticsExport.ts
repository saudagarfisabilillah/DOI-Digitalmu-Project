import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { TranslationSet } from './i18n';
import type { Division, LanguageCode, MemberProfile } from '../types/portal';

export interface ExportMemberRow {
  member: MemberProfile;
  assignedCount: number;
  completedCount: number;
  avgProgress: number;
  reportsCount: number;
  onTimeRate: number;
}

export interface ExportDivisionRow {
  division: Division;
  total: number;
  done: number;
  avg: number;
}

export interface PerformanceExportPayload {
  language: LanguageCode;
  t: TranslationSet;
  periodLabel: string;
  periodSlug: string;
  divisionLabel: string;
  generatedAtDisplay: string;
  kpis: {
    totalTasks: number;
    completionRate: number;
    onTimeRate: number;
    reportedTasks: number;
    activeCount: number;
    overdueCount: number;
  };
  statusCounts: {
    completed: number;
    in_progress: number;
    review: number;
    todo: number;
  };
  divisionStats: ExportDivisionRow[];
  memberMetrics: ExportMemberRow[];
}

function escapeCsvCell(val: string | number): string {
  const str = String(val ?? '');
  return `"${str.replace(/"/g, '""')}"`;
}

export function exportPerformanceCsv(payload: PerformanceExportPayload): void {
  const { t, periodLabel, divisionLabel, generatedAtDisplay, kpis, statusCounts, divisionStats, memberMetrics } = payload;

  const lines: Array<Array<string | number>> = [
    [t.brand, t.analytics.pdfTitle],
    [t.analytics.periodLabel, periodLabel],
    [t.analytics.divisionCol, divisionLabel],
    [t.analytics.generatedAtLabel, generatedAtDisplay],
    [],
    [t.analytics.summarySection],
    [t.analytics.totalTasksCol, kpis.totalTasks],
    [t.analytics.completionRate, `${kpis.completionRate}%`],
    [t.analytics.onTimeRate, `${kpis.onTimeRate}%`],
    [t.analytics.totalReports, kpis.reportedTasks],
    [t.analytics.activeWorkload, kpis.activeCount],
    [t.analytics.overdueTasks, kpis.overdueCount],
    [],
    [t.analytics.statusSection],
    [t.tasks.completed, statusCounts.completed],
    [t.tasks.in_progress, statusCounts.in_progress],
    [t.tasks.review, statusCounts.review],
    [t.tasks.todo, statusCounts.todo],
    [],
    [t.analytics.divisionSection],
    [t.analytics.divisionCol, t.analytics.completedCol, t.analytics.totalTasksCol, `${t.analytics.avgProgressCol} (%)`],
    ...divisionStats.map((d) => [d.division, d.done, d.total, `${d.avg}%`]),
    [],
    [t.analytics.memberSection],
    [
      t.analytics.memberCol,
      t.jobTitle,
      t.analytics.divisionCol,
      t.analytics.assignedCol,
      t.analytics.completedCol,
      t.analytics.reportsCol,
      `${t.analytics.onTimeCol} (%)`,
      `${t.analytics.avgProgressCol} (%)`,
    ],
    ...memberMetrics.map((row) => [
      row.member.displayName,
      row.member.jobTitle,
      row.member.division,
      row.assignedCount,
      row.completedCount,
      row.reportsCount,
      `${row.onTimeRate}%`,
      `${row.avgProgress}%`,
    ]),
  ];

  const csvBody = '\uFEFF' + lines.map((r) => r.map(escapeCsvCell).join(',')).join('\n');
  const blob = new Blob([csvBody], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `doi-digitalmu-performance-${payload.periodSlug}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportPerformancePdf(payload: PerformanceExportPayload): void {
  const { t, periodLabel, divisionLabel, generatedAtDisplay, kpis, statusCounts, divisionStats, memberMetrics } = payload;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;

  // Branded Midnight Slate Header Band
  doc.setFillColor(15, 23, 42); // #0F172A
  doc.rect(0, 0, pageWidth, 34, 'F');
  doc.setFillColor(37, 99, 235); // #2563EB accent strip
  doc.rect(0, 34, pageWidth, 1.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(t.analytics.pdfTitle, marginX, 15);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(t.analytics.pdfSubtitle, marginX, 21.5);

  doc.setFontSize(8.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `${t.analytics.periodLabel}: ${periodLabel}  |  ${t.analytics.divisionCol}: ${divisionLabel}  |  ${t.analytics.generatedAtLabel}: ${generatedAtDisplay}`,
    marginX,
    28.5
  );

  let cursorY = 43;

  // Section 1: Executive KPI Summary Cards
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(t.analytics.summarySection, marginX, cursorY);
  cursorY += 4;

  const kpiCards = [
    { label: t.analytics.completionRate, value: `${kpis.completionRate}%`, sub: `${statusCounts.completed}/${kpis.totalTasks} ${t.analytics.completedCol.toLowerCase()}` },
    { label: t.analytics.onTimeRate, value: `${kpis.onTimeRate}%`, sub: `${kpis.overdueCount} ${t.analytics.overdueTasks.toLowerCase()}` },
    { label: t.analytics.totalReports, value: String(kpis.reportedTasks), sub: t.analytics.totalTasksCol },
    { label: t.analytics.activeWorkload, value: String(kpis.activeCount), sub: `${kpis.totalTasks} total` },
  ];

  const cardGap = 4;
  const cardWidth = (contentWidth - cardGap * 3) / 4;
  const cardHeight = 20;

  kpiCards.forEach((card, idx) => {
    const x = marginX + idx * (cardWidth + cardGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, cursorY, cardWidth, cardHeight, 2, 2, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(card.label, x + 3, cursorY + 5.5, { maxWidth: cardWidth - 6 });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text(card.value, x + 3, cursorY + 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(card.sub, x + 3, cursorY + 17.5, { maxWidth: cardWidth - 6 });
  });

  cursorY += cardHeight + 9;

  // Section 2: Status Distribution & Division Breakdown side-by-side / sequential tables
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(t.analytics.statusSection, marginX, cursorY);

  const halfWidth = (contentWidth - 6) / 2;
  doc.text(t.analytics.divisionSection, marginX + halfWidth + 6, cursorY);
  cursorY += 3;

  const totalForPct = Math.max(1, kpis.totalTasks);
  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: pageWidth - (marginX + halfWidth) },
    tableWidth: halfWidth,
    head: [[ 'Status', t.analytics.totalTasksCol, '%' ]],
    body: [
      [t.tasks.completed, String(statusCounts.completed), `${Math.round((statusCounts.completed / totalForPct) * 100)}%`],
      [t.tasks.in_progress, String(statusCounts.in_progress), `${Math.round((statusCounts.in_progress / totalForPct) * 100)}%`],
      [t.tasks.review, String(statusCounts.review), `${Math.round((statusCounts.review / totalForPct) * 100)}%`],
      [t.tasks.todo, String(statusCounts.todo), `${Math.round((statusCounts.todo / totalForPct) * 100)}%`],
    ],
    styles: { fontSize: 8, cellPadding: 2.3, textColor: [30, 41, 59] },
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
    },
  });

  const leftFinalY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 35;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX + halfWidth + 6, right: marginX },
    tableWidth: halfWidth,
    head: [[t.analytics.divisionCol, t.analytics.completedCol, t.analytics.totalTasksCol, t.analytics.avgProgressCol]],
    body: divisionStats.map((d) => [d.division, String(d.done), String(d.total), `${d.avg}%`]),
    styles: { fontSize: 8, cellPadding: 2.3, textColor: [30, 41, 59] },
    headStyles: { fillColor: [37, 99, 235], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
    },
  });

  const rightFinalY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 35;

  cursorY = Math.max(leftFinalY, rightFinalY) + 9;

  // Section 3: Per-Member Performance Breakdown
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(t.analytics.memberSection, marginX, cursorY);
  cursorY += 3;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    head: [[
      t.analytics.memberCol,
      t.analytics.divisionCol,
      t.analytics.assignedCol,
      t.analytics.completedCol,
      t.analytics.reportsCol,
      t.analytics.onTimeCol,
      t.analytics.avgProgressCol,
    ]],
    body:
      memberMetrics.length === 0
        ? [[t.analytics.noData, '', '-', '-', '-', '-', '-']]
        : memberMetrics.map((row) => [
            `${row.member.displayName}\n${row.member.jobTitle}`,
            row.member.division,
            String(row.assignedCount),
            String(row.completedCount),
            String(row.reportsCount),
            `${row.onTimeRate}%`,
            `${row.avgProgress}%`,
          ]),
    styles: { fontSize: 8, cellPadding: 2.6, textColor: [30, 41, 59], valign: 'middle' },
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
    },
  });

  // Page Footers
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(marginX, pageHeight - 12, pageWidth - marginX, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`${t.brand} · ${t.memberPortal}`, marginX, pageHeight - 7);
    doc.text(`${i} / ${totalPages}`, pageWidth - marginX, pageHeight - 7, { align: 'right' });
  }

  doc.save(`doi-digitalmu-performance-${payload.periodSlug}.pdf`);
}
