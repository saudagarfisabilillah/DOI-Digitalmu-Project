import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileCode2,
  FileText,
  LayoutTemplate,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { getLocalDateStr } from '../lib/dateUtils';
import { extractReadableError, isSafeHttpUrl } from '../lib/http';
import {
  decodeInlineTextDataUrl,
  DOCUMENT_TEMPLATES,
  encodeMarkdownDataUrl,
  type DocumentTemplate,
} from '../lib/docTemplates';
import { LIMITS, type DocCategory, type ProjectDocument } from '../types/portal';

const DOC_CATEGORIES: DocCategory[] = ['Design', 'Engineering', 'SOP', 'Assets', 'Reports'];

function formatBytes(bytes: number): string {
  if (bytes <= 0) return 'Cloud Link';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function renderFormattedMarkdown(markdown: string): React.ReactNode {
  const lines = markdown.split(/\r?\n/);
  return (
    <div className="space-y-2 text-sm leading-relaxed text-slate-800 dark:text-slate-200 max-w-none">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={idx} className="h-2" />;
        }
        if (trimmed.startsWith('# ')) {
          return (
            <h1
              key={idx}
              className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 pt-1 pb-2 border-b border-slate-200 dark:border-slate-800"
            >
              {trimmed.slice(2)}
            </h1>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h2
              key={idx}
              className="font-display text-base font-semibold text-blue-700 dark:text-amber-400 pt-3"
            >
              {trimmed.slice(3)}
            </h2>
          );
        }
        if (trimmed.startsWith('### ')) {
          return (
            <h3
              key={idx}
              className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 pt-2"
            >
              {trimmed.slice(4)}
            </h3>
          );
        }
        if (trimmed.startsWith('- [ ] ') || trimmed.startsWith('- [x] ')) {
          const checked = trimmed.startsWith('- [x] ');
          return (
            <div key={idx} className="flex items-start gap-2 pl-2">
              <span
                className={`mt-1 w-3.5 h-3.5 rounded border inline-flex items-center justify-center text-[10px] shrink-0 ${
                  checked
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'border-slate-400 dark:border-slate-600'
                }`}
              >
                {checked ? '✓' : ''}
              </span>
              <span>{trimmed.slice(6)}</span>
            </div>
          );
        }
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-2">
              <span className="text-blue-600 dark:text-blue-400 shrink-0">•</span>
              <span>{trimmed.slice(2)}</span>
            </div>
          );
        }
        if (trimmed.startsWith('|')) {
          return (
            <div
              key={idx}
              className="font-mono-tabular text-xs bg-slate-100 dark:bg-[#111827] px-3 py-1.5 rounded border border-slate-200 dark:border-slate-800 overflow-x-auto whitespace-pre"
            >
              {trimmed}
            </div>
          );
        }
        return <p key={idx}>{line}</p>;
      })}
    </div>
  );
}

export const DocumentsView: React.FC = () => {
  const {
    documents,
    memberProfile,
    isAdmin,
    language,
    t,
    pushToast,
    createDocument,
    updateDocument,
    deleteDocument,
    navigationFocus,
    clearNavigationFocus,
  } = usePortal();

  const [queryText, setQueryText] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | DocCategory>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'alpha'>('newest');

  // Create / Edit Modal state
  const [showModal, setShowModal] = useState(false);
  const [editingDoc, setEditingDoc] = useState<ProjectDocument | null>(null);
  const [creationMode, setCreationMode] = useState<'template' | 'link' | 'inline'>('template');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(DOCUMENT_TEMPLATES[0].id);
  const [templateBody, setTemplateBody] = useState('');

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<DocCategory>('Reports');
  const [urlOrData, setUrlOrData] = useState('');
  const [fileType, setFileType] = useState('text/markdown');
  const [fileSizeBytes, setFileSizeBytes] = useState(0);
  const [tagsText, setTagsText] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Preview Modal state
  const [previewDoc, setPreviewDoc] = useState<ProjectDocument | null>(null);
  const [copiedPreview, setCopiedPreview] = useState(false);
  const [highlightedDocId, setHighlightedDocId] = useState<string | null>(null);

  useEffect(() => {
    if (navigationFocus?.view !== 'documents' || !navigationFocus.itemId) return;
    const targetId = navigationFocus.itemId;
    const targetDoc = documents.find((d) => d.id === targetId);
    setCategoryFilter('all');
    setQueryText('');
    setHighlightedDocId(targetId);
    if (targetDoc && targetDoc.storageMode === 'inline') {
      setPreviewDoc(targetDoc);
    }
    window.setTimeout(() => {
      const safeSelector = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(targetId) : targetId;
      const el = document.querySelector(`[data-doc-id="${safeSelector}"]`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
    clearNavigationFocus();
  }, [navigationFocus, documents, clearNavigationFocus]);

  useEffect(() => {
    if (!highlightedDocId) return;
    const timer = window.setTimeout(() => setHighlightedDocId(null), 3000);
    return () => window.clearTimeout(timer);
  }, [highlightedDocId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowModal(false);
        setPreviewDoc(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const categoryCounts = useMemo(() => {
    const counts: Record<'all' | DocCategory, number> = {
      all: documents.length,
      Design: 0,
      Engineering: 0,
      SOP: 0,
      Assets: 0,
      Reports: 0,
    };
    documents.forEach((docItem) => {
      counts[docItem.category] = (counts[docItem.category] || 0) + 1;
    });
    return counts;
  }, [documents]);

  const filteredDocs = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    const list = documents.filter((docItem) => {
      if (categoryFilter !== 'all' && docItem.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        docItem.title.toLowerCase().includes(q) ||
        docItem.description.toLowerCase().includes(q) ||
        docItem.uploaderName.toLowerCase().includes(q) ||
        docItem.fileType.toLowerCase().includes(q) ||
        docItem.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
    if (sortBy === 'alpha') {
      return [...list].sort((a, b) => a.title.localeCompare(b.title));
    }
    return list;
  }, [documents, queryText, categoryFilter, sortBy]);

  const applyTemplate = (tpl: DocumentTemplate) => {
    const todayStr = getLocalDateStr();
    setSelectedTemplateId(tpl.id);
    setTitle(tpl.defaultDocTitle[language]);
    setDescription(tpl.description[language]);
    setCategory(tpl.category);
    setTagsText(tpl.tags.join(', '));
    setTemplateBody(
      tpl.buildContent({
        lang: language,
        authorName: memberProfile?.displayName || 'DOI Digitalmu Member',
        division: memberProfile?.division || 'Product',
        dateStr: todayStr,
      })
    );
    setFileError(null);
  };

  const openFromTemplate = (tpl: DocumentTemplate) => {
    setEditingDoc(null);
    setCreationMode('template');
    applyTemplate(tpl);
    setShowModal(true);
  };

  const openCreateModal = (mode: 'template' | 'link' | 'inline' = 'link') => {
    setEditingDoc(null);
    setCreationMode(mode);
    setFileError(null);
    if (mode === 'template') {
      applyTemplate(DOCUMENT_TEMPLATES[0]);
    } else {
      setTitle('');
      setDescription('');
      setCategory('Engineering');
      setUrlOrData('');
      setTemplateBody('');
      setTagsText('');
      setFileSizeBytes(0);
      setFileType(mode === 'link' ? 'Cloud URL' : 'application/octet-stream');
    }
    setShowModal(true);
  };

  const openEditModal = (docItem: ProjectDocument) => {
    setPreviewDoc(null);
    setEditingDoc(docItem);
    setFileError(null);
    setTitle(docItem.title);
    setDescription(docItem.description);
    setCategory(docItem.category);
    setTagsText(docItem.tags.join(', '));
    setFileType(docItem.fileType);
    setFileSizeBytes(docItem.fileSizeBytes);
    setUrlOrData(docItem.urlOrData);

    const decoded = docItem.storageMode === 'inline' ? decodeInlineTextDataUrl(docItem.urlOrData) : null;
    if (decoded !== null) {
      setCreationMode('template');
      setTemplateBody(decoded);
    } else if (docItem.storageMode === 'link') {
      setCreationMode('link');
      setTemplateBody('');
    } else {
      setCreationMode('inline');
      setTemplateBody('');
    }
    setShowModal(true);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > LIMITS.INLINE_DOC_MAX_BYTES) {
      setFileError(t.documents.fileTooLarge);
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUrlOrData(reader.result);
        setFileType(file.type || 'application/octet-stream');
        setFileSizeBytes(file.size);
        if (!title.trim()) {
          setTitle(file.name.slice(0, LIMITS.TITLE_MAX));
        }
      }
    };
    reader.onerror = () => {
      setFileError(
        language === 'id'
          ? 'Gagal membaca berkas dari perangkat.'
          : 'Failed to read the selected file.'
      );
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 2) return;

    let finalStorageMode: 'link' | 'inline' = creationMode === 'link' ? 'link' : 'inline';
    let finalFileType = fileType;
    let finalSize = fileSizeBytes;
    let finalUrlOrData = urlOrData.trim();

    if (creationMode === 'template') {
      if (!templateBody.trim()) return;
      const encoded = encodeMarkdownDataUrl(templateBody);
      if (encoded.byteLength > LIMITS.INLINE_DOC_MAX_BYTES) {
        setFileError(t.documents.fileTooLarge);
        return;
      }
      finalStorageMode = 'inline';
      finalFileType = 'text/markdown';
      finalSize = encoded.byteLength;
      finalUrlOrData = encoded.urlOrData;
    } else if (!finalUrlOrData) {
      return;
    } else if (creationMode === 'link') {
      if (!isSafeHttpUrl(finalUrlOrData)) {
        setFileError(
          language === 'id'
            ? 'Masukkan URL tautan yang valid (http:// atau https://).'
            : 'Please enter a valid link URL (http:// or https://).'
        );
        return;
      }
      finalFileType = 'Cloud URL';
      finalSize = 0;
    }

    const parsedTags = tagsText
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);

    setFileError(null);
    setSaving(true);
    try {
      if (editingDoc) {
        await updateDocument(editingDoc.id, {
          title,
          description,
          category,
          fileType: finalFileType,
          fileSizeBytes: finalSize,
          storageMode: finalStorageMode,
          urlOrData: finalUrlOrData,
          tags: parsedTags,
        });
      } else {
        await createDocument({
          title,
          description,
          category,
          fileType: finalFileType,
          fileSizeBytes: finalSize,
          storageMode: finalStorageMode,
          urlOrData: finalUrlOrData,
          tags: parsedTags,
        });
      }
      setShowModal(false);
      setEditingDoc(null);
    } catch (err) {
      const msg = extractReadableError(err);
      setFileError(msg);
      pushToast(t.documents.title, msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const decodedPreviewText = useMemo(() => {
    if (!previewDoc || previewDoc.storageMode !== 'inline') return null;
    return decodeInlineTextDataUrl(previewDoc.urlOrData);
  }, [previewDoc]);

  const handleCopyPreviewText = async () => {
    if (!decodedPreviewText) return;
    try {
      await navigator.clipboard.writeText(decodedPreviewText);
      setCopiedPreview(true);
      window.setTimeout(() => setCopiedPreview(false), 2000);
    } catch (err) {
      pushToast(t.documents.title, extractReadableError(err), 'error');
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    try {
      await deleteDocument(docId);
    } catch (err) {
      pushToast(t.documents.deleteDoc, extractReadableError(err), 'error');
    }
  };

  const canSubmit =
    title.trim().length >= 2 &&
    (creationMode === 'template' ? templateBody.trim().length >= 10 : urlOrData.trim().length >= 1);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          {t.documents.title}
        </h1>
        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => openCreateModal('template')}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-amber-400/70 dark:border-amber-500/50 bg-amber-50 dark:bg-amber-950/25 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/45 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LayoutTemplate className="w-4 h-4" />
            <span>{t.documents.useTemplate}</span>
          </button>
          <button
            type="button"
            onClick={() => openCreateModal('link')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t.documents.uploadDoc}</span>
          </button>
        </div>
      </div>

      {/* Quick Standard Template Launch Strip */}
      <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <LayoutTemplate className="w-4 h-4 text-amber-500 dark:text-amber-400 shrink-0" />
            <span>{t.documents.quickTemplatesTitle}</span>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
            {DOCUMENT_TEMPLATES.length}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {DOCUMENT_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => openFromTemplate(tpl)}
              className="text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#090E1A]/70 hover:border-blue-500/60 dark:hover:border-amber-500/50 transition-colors cursor-pointer group"
            >
              <div className="text-[11px] font-medium text-blue-600 dark:text-amber-400">
                {tpl.category}
              </div>
              <div className="mt-1 text-xs font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors truncate">
                {tpl.title[language]}
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                {tpl.description[language]}
              </p>
            </button>
          ))}
        </div>
      </section>

      {/* Fast Search + Accurate Category Filters + Sort */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-1 items-center gap-2.5 max-w-2xl">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder={t.documents.searchPlaceholder}
              className="w-full pl-9 pr-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'newest' | 'alpha')}
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
            aria-label="Sort documents"
          >
            <option value="newest">{t.documents.sortNewest}</option>
            <option value="alpha">{t.documents.sortAlpha}</option>
          </select>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/70 overflow-x-auto">
          {(['all', ...DOC_CATEGORIES] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                categoryFilter === cat
                  ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {cat === 'all' ? t.documents.allCategories : cat}{' '}
              <span className="font-mono-tabular opacity-75">({categoryCounts[cat] || 0})</span>
            </button>
          ))}
        </div>
      </div>

      {/* Documents List */}
      <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden">
        {documents.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.documents.emptyTitle}
            </h3>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {t.documents.emptyBody}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => openCreateModal('template')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-amber-400/70 dark:border-amber-500/50 bg-amber-50 dark:bg-amber-950/25 text-amber-800 dark:text-amber-300 text-sm font-medium cursor-pointer"
              >
                <LayoutTemplate className="w-4 h-4" />
                <span>{t.documents.useTemplate}</span>
              </button>
              <button
                type="button"
                onClick={() => openCreateModal('link')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{t.documents.uploadDoc}</span>
              </button>
            </div>
          </div>
        ) : filteredDocs.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            {t.documents.noSearchResults}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {filteredDocs.map((docItem) => {
              const isMarkdown = docItem.fileType === 'text/markdown' || docItem.fileType === 'text/plain';
              const canEdit = isAdmin || docItem.uploaderUid === memberProfile?.uid;
              const downloadName =
                isMarkdown && !docItem.title.toLowerCase().endsWith('.md')
                  ? `${docItem.title.replace(/[^\w\s-]/g, '').trim() || 'document'}.md`
                  : docItem.title;

              return (
                <div
                  key={docItem.id}
                  data-doc-id={docItem.id}
                  className={`px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${
                    highlightedDocId === docItem.id ? 'bg-blue-600/8 dark:bg-blue-500/15' : ''
                  }`}
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-blue-600 dark:text-blue-400 shrink-0">
                      {isMarkdown ? (
                        <FileCode2 className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                      ) : (
                        <FileText className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-medium text-sm text-slate-900 dark:text-slate-100 truncate">
                        {docItem.title}
                      </div>
                      {docItem.description && (
                        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 line-clamp-1">
                          {docItem.description}
                        </p>
                      )}
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span>{docItem.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular">
                          {isMarkdown ? 'Markdown' : formatBytes(docItem.fileSizeBytes)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{docItem.uploaderName}</span>
                        {docItem.tags.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{docItem.tags.join(', ')}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {docItem.storageMode === 'link' ? (
                      isSafeHttpUrl(docItem.urlOrData) ? (
                        <a
                          href={docItem.urlOrData}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>{t.documents.openLink}</span>
                        </a>
                      ) : (
                        <span className="text-xs text-slate-400">Invalid URL</span>
                      )
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(docItem)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{t.documents.preview}</span>
                        </button>
                        <a
                          href={docItem.urlOrData}
                          download={downloadName}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-medium text-white"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{t.documents.downloadFile}</span>
                        </a>
                      </>
                    )}
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(docItem)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                          aria-label={t.documents.editDoc}
                          title={t.documents.editDoc}
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteDoc(docItem.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                          aria-label={t.documents.deleteDoc}
                          title={t.documents.deleteDoc}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add / Edit Document Modal (with Standard Templates) */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                {editingDoc ? t.documents.editDoc : t.documents.uploadDoc}
              </h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {!editingDoc && (
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/70">
                  <button
                    type="button"
                    onClick={() => {
                      setCreationMode('template');
                      if (!templateBody) {
                        applyTemplate(
                          DOCUMENT_TEMPLATES.find((tpl) => tpl.id === selectedTemplateId) ||
                            DOCUMENT_TEMPLATES[0]
                        );
                      }
                    }}
                    className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer truncate ${
                      creationMode === 'template'
                        ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {t.documents.modeTemplate}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCreationMode('link');
                      setUrlOrData('');
                      setFileError(null);
                    }}
                    className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer truncate ${
                      creationMode === 'link'
                        ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {t.documents.modeLink}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCreationMode('inline');
                      setUrlOrData('');
                      setFileError(null);
                    }}
                    className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer truncate ${
                      creationMode === 'inline'
                        ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {t.documents.modeInline}
                  </button>
                </div>
              )}

              {creationMode === 'template' && !editingDoc && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {t.documents.chooseTemplate}
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {DOCUMENT_TEMPLATES.map((tpl) => {
                      const active = selectedTemplateId === tpl.id;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => applyTemplate(tpl)}
                          className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                            active
                              ? 'border-blue-600 bg-blue-600/10 dark:bg-blue-600/15'
                              : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {tpl.title[language]}
                            </span>
                            <span className="text-[11px] text-blue-600 dark:text-amber-400 font-medium">
                              {tpl.category}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                            {tpl.description[language]}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {creationMode === 'link' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.documents.docUrl}
                  </label>
                  <input
                    type="url"
                    required
                    placeholder="https://drive.google.com/..."
                    value={urlOrData}
                    onChange={(e) => {
                      setFileError(null);
                      setUrlOrData(e.target.value);
                    }}
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                  />
                  {fileError && <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{fileError}</p>}
                </div>
              )}

              {creationMode === 'inline' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {t.documents.chooseFile}
                  </label>
                  <label className="flex items-center justify-center gap-2 px-4 py-4 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-600 cursor-pointer text-xs text-slate-600 dark:text-slate-300">
                    <Upload className="w-4 h-4" />
                    <span>
                      {fileSizeBytes > 0 ? `${title} (${formatBytes(fileSizeBytes)})` : t.documents.chooseFile}
                    </span>
                    <input type="file" onChange={handleFileChange} className="hidden" />
                  </label>
                  {fileError && <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{fileError}</p>}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.documents.docTitle}
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={140}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.documents.docCategory}
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as DocCategory)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                  >
                    {DOC_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.documents.docDescription}
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                />
              </div>

              {creationMode === 'template' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.documents.templateContent}
                  </label>
                  <textarea
                    required
                    rows={10}
                    value={templateBody}
                    onChange={(e) => setTemplateBody(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] font-mono-tabular text-xs leading-relaxed"
                  />
                  {fileError && <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{fileError}</p>}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.documents.docTags}
                </label>
                <input
                  type="text"
                  placeholder="sprint-4, proposal, architecture"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={saving || !canSubmit}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium cursor-pointer"
              >
                {editingDoc ? t.documents.saveChanges : t.documents.saveDoc}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rich Inline File & Template Preview Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-3xl max-h-[88vh] rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {previewDoc.title}
                </h3>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {previewDoc.category} · {previewDoc.uploaderName}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {decodedPreviewText && (
                  <button
                    type="button"
                    onClick={() => void handleCopyPreviewText()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {copiedPreview ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedPreview ? t.documents.copiedContent : t.documents.copyContent}</span>
                  </button>
                )}
                {(isAdmin || previewDoc.uploaderUid === memberProfile?.uid) && (
                  <button
                    type="button"
                    onClick={() => openEditModal(previewDoc)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{t.documents.editDoc}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-6 bg-slate-50 dark:bg-[#090E1A]">
              {decodedPreviewText !== null ? (
                <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6">
                  {renderFormattedMarkdown(decodedPreviewText)}
                </div>
              ) : previewDoc.fileType.startsWith('image/') ? (
                <div className="flex items-center justify-center">
                  <img
                    src={previewDoc.urlOrData}
                    alt={previewDoc.title}
                    referrerPolicy="no-referrer"
                    className="max-h-[65vh] object-contain rounded-lg"
                  />
                </div>
              ) : previewDoc.fileType === 'application/pdf' ? (
                <iframe
                  src={previewDoc.urlOrData}
                  title={previewDoc.title}
                  className="w-full h-[65vh] rounded-lg border border-slate-200 dark:border-slate-800 bg-white"
                />
              ) : (
                <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-8 text-center">
                  <FileText className="w-8 h-8 text-slate-400 mx-auto mb-3" />
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {previewDoc.title}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {previewDoc.fileType} · {formatBytes(previewDoc.fileSizeBytes)}
                  </p>
                  <a
                    href={previewDoc.urlOrData}
                    download={previewDoc.title}
                    className="mt-5 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-medium text-white"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t.documents.downloadFile}</span>
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
