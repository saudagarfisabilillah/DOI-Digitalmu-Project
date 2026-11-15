import type { DocCategory, LanguageCode } from '../types/portal';

export interface DocumentTemplate {
  id: string;
  category: DocCategory;
  tags: string[];
  title: Record<LanguageCode, string>;
  description: Record<LanguageCode, string>;
  defaultDocTitle: Record<LanguageCode, string>;
  buildContent: (ctx: {
    lang: LanguageCode;
    authorName: string;
    division: string;
    dateStr: string;
  }) => string;
}

export const DOCUMENT_TEMPLATES: DocumentTemplate[] = [
  {
    id: 'project-proposal',
    category: 'Reports',
    tags: ['proposal', 'planning', 'doi-digitalmu'],
    title: {
      id: 'Proposal Proyek',
      en: 'Project Proposal',
    },
    description: {
      id: 'Struktur standar pengajuan proyek baru: latar belakang, ruang lingkup, linimasa, dan risiko.',
      en: 'Standard new project proposal: background, scope, milestones, resources, and risks.',
    },
    defaultDocTitle: {
      id: 'Proposal Proyek — [Nama Inisiatif]',
      en: 'Project Proposal — [Initiative Name]',
    },
    buildContent: ({ lang, authorName, division, dateStr }) =>
      lang === 'id'
        ? `# Proposal Proyek — DOI Digitalmu

Tanggal: ${dateStr}
Disusun oleh: ${authorName} (${division})

## 1. Ringkasan Eksekutif
Jelaskan secara singkat tujuan utama proyek, masalah yang diselesaikan, dan dampak bisnis yang diharapkan bagi tim DOI Digitalmu.

## 2. Latar Belakang & Tujuan
- Masalah utama saat ini:
- Target terukur (KPI / OKR):
- Kriteria keberhasilan proyek:

## 3. Ruang Lingkup & Deliverables
### Termasuk dalam Ruang Lingkup (In-Scope)
- Deliverable 1:
- Deliverable 2:

### Di Luar Ruang Lingkup (Out-of-Scope)
- Item yang ditunda ke fase berikutnya:

## 4. Rencana Linimasa & Milestone
| Fase | Target Tanggal | Penanggung Jawab | Output |
| :--- | :--- | :--- | :--- |
| Fase 1: Riset & Desain | ${dateStr} | ${division} | Spesifikasi & Wireframe |
| Fase 2: Implementasi | +14 Hari | Engineering | Modul Terintegrasi |
| Fase 3: Pengujian & Rilis | +21 Hari | Tim Proyek | Rilis Produksi |

## 5. Kebutuhan Sumber Daya & Mitigasi Risiko
- Kebutuhan tim / alat:
- Risiko utama & rencana mitigasi:

## 6. Persetujuan Project Lead
- Status: Menunggu Peninjauan
- Catatan peninjau:`
        : `# Project Proposal — DOI Digitalmu

Date: ${dateStr}
Author: ${authorName} (${division})

## 1. Executive Summary
Summarize the initiative goal, core problem statement, and expected operational impact for DOI Digitalmu.

## 2. Background & Objectives
- Current pain points:
- Measurable targets (KPI / OKR):
- Success criteria:

## 3. Scope & Deliverables
### In-Scope
- Deliverable 1:
- Deliverable 2:

### Out-of-Scope
- Deferred items for future phases:

## 4. Timeline & Milestones
| Phase | Target Date | Owner | Output |
| :--- | :--- | :--- | :--- |
| Phase 1: Discovery & Design | ${dateStr} | ${division} | Spec & Wireframes |
| Phase 2: Implementation | +14 Days | Engineering | Integrated Build |
| Phase 3: QA & Launch | +21 Days | Project Team | Production Release |

## 5. Resource Requirements & Risk Mitigation
- Team / tooling requirements:
- Key risks & mitigation plan:

## 6. Project Lead Sign-Off
- Status: Pending Review
- Reviewer notes:`,
  },
  {
    id: 'project-report',
    category: 'Reports',
    tags: ['laporan', 'sprint', 'progres'],
    title: {
      id: 'Laporan Progres Proyek',
      en: 'Project Progress Report',
    },
    description: {
      id: 'Format pelaporan berkala untuk merangkum pencapaian, metrik tugas, kendala, dan langkah lanjut.',
      en: 'Periodic status report covering accomplishments, task metrics, blockers, and next steps.',
    },
    defaultDocTitle: {
      id: 'Laporan Progres Proyek — Sprint Berjalan',
      en: 'Project Progress Report — Current Sprint',
    },
    buildContent: ({ lang, authorName, division, dateStr }) =>
      lang === 'id'
        ? `# Laporan Progres Proyek — DOI Digitalmu

Tanggal Laporan: ${dateStr}
Pelapor: ${authorName} (${division})
Status Keseluruhan: Berjalan Sesuai Rencana (On Track)

## 1. Ringkasan Periode
Uraikan secara ringkas fokus pengerjaan tim selama periode atau sprint ini.

## 2. Pencapaian Utama
- [Selesai] Item pencapaian 1
- [Selesai] Item pencapaian 2
- [Dalam Tinjauan] Item dalam proses review

## 3. Ringkasan Status Tugas
- Total Tugas Aktif:
- Tugas Selesai Periode Ini:
- Rata-rata Progres Divisi:

## 4. Kendala & Eskalasi (Blockers)
- Kendala 1: (Tuliskan dampak dan tindakan mitigasi)
- Dukungan yang dibutuhkan dari Project Lead:

## 5. Rencana Kerja Periode Berikutnya
1. Prioritas 1:
2. Prioritas 2:
3. Target tanggal tinjauan berikutnya:`
        : `# Project Progress Report — DOI Digitalmu

Report Date: ${dateStr}
Prepared by: ${authorName} (${division})
Overall Status: On Track

## 1. Period Summary
Brief overview of the team's primary focus and delivery outcomes during this sprint or reporting window.

## 2. Key Accomplishments
- [Completed] Milestone 1
- [Completed] Milestone 2
- [In Review] Deliverable pending sign-off

## 3. Task & Delivery Metrics
- Active Tasks:
- Completed This Period:
- Division Average Progress:

## 4. Blockers & Mitigation
- Blocker 1: (Describe impact and mitigation actions)
- Support needed from Project Lead:

## 5. Next Period Plan
1. Priority 1:
2. Priority 2:
3. Next review date:`,
  },
  {
    id: 'sop-workflow',
    category: 'SOP',
    tags: ['sop', 'prosedur', 'operasional'],
    title: {
      id: 'SOP Operasional Tim',
      en: 'Team Standard Operating Procedure',
    },
    description: {
      id: 'Panduan langkah baku operasional, pembagian peran, standar kualitas, dan alur eskalasi.',
      en: 'Standardized workflow guide detailing roles, step-by-step execution, QA checks, and escalation.',
    },
    defaultDocTitle: {
      id: 'SOP — [Nama Proses Operasional]',
      en: 'SOP — [Operational Workflow Name]',
    },
    buildContent: ({ lang, authorName, division, dateStr }) =>
      lang === 'id'
        ? `# Standard Operating Procedure (SOP)

Kode Dokumen: SOP-${division.slice(0, 3).toUpperCase()}-01
Berlaku Sejak: ${dateStr}
Penanggung Jawab: ${authorName} (${division})

## 1. Tujuan & Ruang Lingkup
Jelaskan proses apa yang distandarkan dan siapa saja anggota tim yang wajib mengikuti SOP ini.

## 2. Peran & Tanggung Jawab
- Pelaksana Utama:
- Peninjau (Reviewer):
- Project Lead (Approval):

## 3. Langkah Prosedur Baku
1. Persiapan:
2. Eksekusi:
3. Verifikasi & Pelaporan Real-Time:
4. Dokumentasi & Arsip:

## 4. Checklist Kualitas (Definition of Done)
- [ ] Seluruh langkah verifikasi telah dijalankan
- [ ] Laporan progres di portal telah diperbarui ke 100%
- [ ] Dokumen pendukung tertaut pada kategori yang sesuai

## 5. Alur Eskalasi Kendala
Jika ditemukan kendala teknis atau keterlambatan > 24 jam, laporkan melalui fitur blocker tugas dan saluran #sprint-updates.`
        : `# Standard Operating Procedure (SOP)

Document Code: SOP-${division.slice(0, 3).toUpperCase()}-01
Effective Date: ${dateStr}
Owner: ${authorName} (${division})

## 1. Purpose & Scope
Define the workflow being standardized and which divisions or roles must follow this procedure.

## 2. Roles & Responsibilities
- Primary Executor:
- Peer Reviewer:
- Project Lead (Approver):

## 3. Standard Procedure Steps
1. Preparation:
2. Execution:
3. Verification & Real-Time Reporting:
4. Archival & Handover:

## 4. Quality Checklist (Definition of Done)
- [ ] All verification checks passed
- [ ] Task progress updated to 100% in the portal
- [ ] Supporting artifacts linked under the appropriate category

## 5. Escalation Path
If a blocker or delay > 24 hours occurs, flag the task blocker and notify the team in #sprint-updates.`,
  },
  {
    id: 'tech-rfc',
    category: 'Engineering',
    tags: ['rfc', 'arsitektur', 'teknis'],
    title: {
      id: 'Spesifikasi Teknis (RFC)',
      en: 'Technical Specification (RFC)',
    },
    description: {
      id: 'Dokumen desain teknis untuk arsitektur sistem, kontrak API, skema database, dan keamanan.',
      en: 'Engineering RFC template for system architecture, API contracts, data models, and rollout.',
    },
    defaultDocTitle: {
      id: 'RFC — [Nama Fitur / Sistem]',
      en: 'RFC — [Feature / System Name]',
    },
    buildContent: ({ lang, authorName, division, dateStr }) =>
      lang === 'id'
        ? `# Spesifikasi Teknis (RFC)

Tanggal: ${dateStr}
Penulis: ${authorName} (${division})
Status: Draft untuk Diskusi

## 1. Konteks & Permasalahan
Mengapa perubahan arsitektur atau fitur teknis ini diperlukan?

## 2. Desain & Arsitektur Usulan
- Komponen Frontend:
- Layanan Backend / Endpoint API:
- Skema & Aturan Keamanan Data:

## 3. Pertimbangan Keamanan & Performa
- Autentikasi & Otorisasi:
- Batas Ukuran Payload / Latensi Target:

## 4. Rencana Pengujian & Rollout
- Unit & Integration Checklist:
- Strategi Deployment & Rollback:`
        : `# Technical Specification (RFC)

Date: ${dateStr}
Author: ${authorName} (${division})
Status: Draft for Review

## 1. Context & Problem Statement
Why is this system change or technical capability required?

## 2. Proposed Architecture & Design
- Frontend Components:
- Backend Services / API Endpoints:
- Data Schema & Security Rules:

## 3. Security & Performance Considerations
- Authentication & Authorization:
- Payload Limits / Target Latency:

## 4. Testing & Rollout Plan
- Verification Checklist:
- Deployment & Rollback Strategy:`,
  },
  {
    id: 'design-brief',
    category: 'Design',
    tags: ['design', 'ui-ux', 'brief'],
    title: {
      id: 'Brief Desain & UI/UX',
      en: 'Design & UI/UX Brief',
    },
    description: {
      id: 'Panduan kreatif dan UI/UX mencakup target pengguna, alur layar, sistem komponen, dan tautan Figma.',
      en: 'Creative and UI/UX brief covering user goals, key flows, visual system, and Figma handoff.',
    },
    defaultDocTitle: {
      id: 'Brief Desain — [Nama Modul / Kampanye]',
      en: 'Design Brief — [Module / Campaign Name]',
    },
    buildContent: ({ lang, authorName, division, dateStr }) =>
      lang === 'id'
        ? `# Brief Desain & UI/UX — DOI Digitalmu

Tanggal: ${dateStr}
Desainer / PIC: ${authorName} (${division})

## 1. Tujuan Desain & Audiens
Siapa pengguna utama modul ini dan perilaku apa yang ingin didorong?

## 2. Alur Pengguna Utama (User Flows)
1. Titik Masuk (Entry Point):
2. Aksi Utama:
3. Status Sukses & Error:

## 3. Panduan Visual & Komponen
- Palet Utama: Midnight Slate, Cobalt Blue, Warm Amber
- Tipografi & Hierarki:
- Catatan Responsif (Desktop & Mobile):

## 4. Tautan Aset & Handoff
- Link Figma:
- Referensi Aset Pendukung:`
        : `# Design & UI/UX Brief — DOI Digitalmu

Date: ${dateStr}
Designer / Owner: ${authorName} (${division})

## 1. Design Goal & Target Audience
Who is the primary user and what core workflow are we optimizing?

## 2. Key User Flows
1. Entry Point:
2. Primary Interaction:
3. Success & Error States:

## 3. Visual Direction & Components
- Core Palette: Midnight Slate, Cobalt Blue, Warm Amber
- Typography & Hierarchy:
- Responsive Breakpoints (Desktop & Mobile):

## 4. Asset & Handoff Links
- Figma File URL:
- Supporting Assets:`,
  },
];

export function encodeMarkdownDataUrl(markdown: string): { urlOrData: string; byteLength: number } {
  const bytes = new TextEncoder().encode(markdown);
  const urlOrData = `data:text/markdown;charset=utf-8,${encodeURIComponent(markdown)}`;
  return { urlOrData, byteLength: bytes.byteLength };
}

export function decodeInlineTextDataUrl(urlOrData: string): string | null {
  if (!urlOrData.startsWith('data:')) return null;
  const commaIdx = urlOrData.indexOf(',');
  if (commaIdx === -1) return null;
  const header = urlOrData.slice(0, commaIdx).toLowerCase();
  const body = urlOrData.slice(commaIdx + 1);
  if (!header.includes('text/markdown') && !header.includes('text/plain')) {
    return null;
  }
  try {
    if (header.includes(';base64')) {
      const binary = atob(body);
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      return new TextDecoder().decode(bytes);
    }
    return decodeURIComponent(body);
  } catch {
    return null;
  }
}
