import { Info, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { storage } from '../../lib/storage';
import { Subject, SomaDocument, DocumentType } from '../../types';
import {
  listDocuments, uploadDocument, updateDocument, deleteDocument, getDocumentUrl,
  extractDocumentText, DocumentError, ACCEPT_ATTR, DOCUMENT_TYPES,
} from '../../lib/documents';
import { SkeletonBlock, SkeletonPage } from '../UI/Skeleton';
import PageHeader from '../shared/PageHeader';
import ui from '../shared/ui.module.css';
import UndoNote from '../shared/UndoNote';
import frame from '../shared/PageHeader.module.css';
import styles from './DocumentsTab.module.css';
import ReadingLists from './ReadingLists';
import CourseSiteImport from '../Settings/CourseSiteImport';
import { nextUnusedColor } from '../../lib/subjectColors';

type LoadState = 'loading' | 'ready' | 'not_set_up' | 'error';

function extLabel(fileName: string, fileType: string): string {
  const fromName = fileName.split('.').pop();
  if (fromName && fromName.length <= 5) return fromName.toUpperCase();
  return fileType.split('/').pop()?.slice(0, 5).toUpperCase() ?? 'FILE';
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export default function DocumentsTab() {
  const [subjects, setSubjects] = useState<Subject[]>(() => storage.getSubjects().filter(s => !s.archived));
  const [docs, setDocs] = useState<SomaDocument[]>([]);
  const [state, setState] = useState<LoadState>('loading');
  const [actionError, setActionError] = useState('');
  // A syllabus or guide being read for its dates (CourseSiteImport, in place).
  const [reading, setReading] = useState<SomaDocument | null>(null);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<DocumentType | 'all'>('all');
  const [subjectFilter, setSubjectFilter] = useState<'all' | 'unassigned' | string>('all');

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadMode, setUploadMode] = useState<'file' | 'paste'>('file');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteContent, setPasteContent] = useState('');
  const [uploadSubjectId, setUploadSubjectId] = useState<string>('');
  const [uploadType, setUploadType] = useState<DocumentType>('other');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [openingId, setOpeningId] = useState<string | null>(null);

  useEffect(() => {
    load();
    const onSubjectsChanged = () => setSubjects(storage.getSubjects().filter(s => !s.archived));
    window.addEventListener('soma_subjects_changed', onSubjectsChanged);
    // getSubjects() reads an in-memory list populated asynchronously by
    // loadTokens(). If this page mounts before that resolves, the initial
    // useState can capture an empty list even though subjects genuinely
    // exist — re-check once loading settles.
    let cancelled = false;
    storage.whenTokensLoaded().then(() => {
      if (!cancelled) setSubjects(storage.getSubjects().filter(s => !s.archived));
    });
    return () => {
      cancelled = true;
      window.removeEventListener('soma_subjects_changed', onSubjectsChanged);
    };
  }, []);

  async function load() {
    setState('loading');
    try {
      const fetched = await listDocuments();
      setDocs(fetched);
      setState('ready');
      // Pick up any document whose extraction never ran (e.g. the tab closed
      // right after upload) or is still mid-flight from a previous visit.
      const stuck = fetched.filter(d => d.extractionStatus === 'pending' || d.extractionStatus === 'processing');
      if (stuck.length > 0) {
        void Promise.all(stuck.map(d => extractDocumentText(d))).then(() => {
          void listDocuments().then(setDocs).catch(() => {});
        });
      }
    } catch (e) {
      if (e instanceof DocumentError && e.message === 'not_set_up') {
        setState('not_set_up');
      } else {
        setState('error');
      }
    }
  }

  const subjectById = useMemo(() => new Map(subjects.map(s => [s.id, s])), [subjects]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return docs.filter(d => {
      if (q && !d.fileName.toLowerCase().includes(q)) return false;
      if (typeFilter !== 'all' && d.docType !== typeFilter) return false;
      if (subjectFilter === 'unassigned' && d.subjectId) return false;
      if (subjectFilter !== 'all' && subjectFilter !== 'unassigned' && d.subjectId !== subjectFilter) return false;
      return true;
    });
  }, [docs, search, typeFilter, subjectFilter]);

  function openUploadModal() {
    setUploadMode('file');
    setUploadFile(null);
    setPasteTitle('');
    setPasteContent('');
    setUploadSubjectId('');
    setUploadType('other');
    setActionError('');
    setUploadOpen(true);
  }

  async function handleUpload() {
    let fileToUpload: File | null = uploadFile;
    if (uploadMode === 'paste') {
      const title = pasteTitle.trim();
      const content = pasteContent;
      if (!title || !content.trim()) return;
      const fileName = /\.txt$/i.test(title) ? title : `${title}.txt`;
      fileToUpload = new File([content], fileName, { type: 'text/plain' });
    }
    if (!fileToUpload) return;
    setUploading(true);
    setActionError('');
    try {
      const doc = await uploadDocument(fileToUpload, uploadSubjectId || null, uploadType);
      setDocs(prev => [doc, ...prev]);
      setUploadOpen(false);
      void extractDocumentText(doc).then(() => {
        void listDocuments().then(setDocs).catch(() => {});
      });
    } catch (err) {
      setActionError(err instanceof DocumentError ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function handleOpen(doc: SomaDocument) {
    setOpeningId(doc.id);
    try {
      const url = await getDocumentUrl(doc);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch {
      setActionError("Couldn't open that file. Try again.");
    } finally {
      setOpeningId(null);
    }
  }

  // A file is gone for good, so it waits a few seconds for an Undo first.
  const [removing, setRemoving] = useState<SomaDocument | null>(null);
  const pendingRemove = useRef<{ doc: SomaDocument; timer: number } | null>(null);
  const finishRemove = () => {
    const p = pendingRemove.current; if (!p) return;
    window.clearTimeout(p.timer); pendingRemove.current = null; setRemoving(null);
    void handleDelete(p.doc);
  };
  function removeSoon(doc: SomaDocument) {
    finishRemove();
    setDocs(prev => prev.filter(d => d.id !== doc.id));
    setRemoving(doc);
    pendingRemove.current = { doc, timer: window.setTimeout(finishRemove, 8000) };
  }
  /** On the message, or on its button from the keyboard: the time starts over when they leave it. */
  function holdRemove(on: boolean) {
    const p = pendingRemove.current; if (!p) return;
    window.clearTimeout(p.timer);
    if (!on) p.timer = window.setTimeout(finishRemove, 8000);
  }
  function undoRemove() {
    const p = pendingRemove.current; if (!p) return;
    window.clearTimeout(p.timer); pendingRemove.current = null; setRemoving(null);
    setDocs(prev => [p.doc, ...prev].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  }
  // Leaving the page is not an Undo.
  useEffect(() => () => { if (pendingRemove.current) { window.clearTimeout(pendingRemove.current.timer); void deleteDocument(pendingRemove.current.doc).catch(() => {}); } }, []);

  async function handleDelete(doc: SomaDocument) {
    setDocs(prev => prev.filter(d => d.id !== doc.id));
    try {
      await deleteDocument(doc);
    } catch {
      setDocs(prev => [doc, ...prev]);
      setActionError("Couldn't delete that file. Try again.");
    }
  }

  async function handleRetag(doc: SomaDocument, changes: { subjectId?: string | null; docType?: DocumentType }) {
    const optimistic = { ...doc, ...(changes.subjectId !== undefined ? { subjectId: changes.subjectId } : {}), ...(changes.docType !== undefined ? { docType: changes.docType } : {}) };
    setDocs(prev => prev.map(d => d.id === doc.id ? optimistic : d));
    try {
      const updated = await updateDocument(doc, changes);
      setDocs(prev => prev.map(d => d.id === doc.id ? updated : d));
    } catch {
      setDocs(prev => prev.map(d => d.id === doc.id ? doc : d));
      setActionError("Couldn't update that file. Try again.");
    }
  }

  if (state === 'loading') {
    // Shaped like the page it becomes — header, toolbar, then file rows — so
    // nothing jumps when the real content replaces it.
    return (
      <div className={frame.frame}>
        <SkeletonPage label="Loading documents…">
          <div className={styles.header}>
            <SkeletonBlock width={168} height={27} />
            <SkeletonBlock width="min(460px, 80%)" height={13} />
          </div>
          <div className={styles.toolbar}>
            <SkeletonBlock width={220} height={34} borderRadius={8} />
            <SkeletonBlock width={120} height={34} borderRadius={8} />
            <SkeletonBlock width={140} height={34} borderRadius={8} />
            <SkeletonBlock width={92} height={34} borderRadius={8} />
          </div>
          <div className={styles.list}>
            {[78, 62, 84, 55, 70, 66].map((name, i) => (
              <div key={i} className={styles.fileRow}>
                <SkeletonBlock width={34} height={18} borderRadius={4} />
                {/* The name takes the slack, as the real one does, so the
                    fixed badges beside it cannot push the row off screen. */}
                <span style={{ flex: 1, minWidth: 0 }}><SkeletonBlock width={`${name}%`} height={13} /></span>
                <SkeletonBlock width={78} height={20} borderRadius={6} />
                <SkeletonBlock width={64} height={20} borderRadius={6} />
                <SkeletonBlock width={104} height={11} />
              </div>
            ))}
          </div>
        </SkeletonPage>
      </div>
    );
  }

  if (state === 'not_set_up') {
    return (
      <div className={frame.frame}>
        <div className={styles.setupNotice}>
          <h2 className={styles.setupTitle}>Documents isn't set up yet</h2>
          <p className={styles.setupBody}>
            Run <code>documents_migration.sql</code> (and <code>documents_doctype_migration.sql</code> if upgrading)
            in your Supabase SQL editor, then reload this page.
          </p>
        </div>
      </div>
    );
  }

  if (state === 'error') {
    return (
      <div className={frame.frame}>
        <div className={styles.setupNotice}>
          <h2 className={styles.setupTitle}>Couldn't load documents</h2>
          <button type="button" className={styles.retryBtn} onClick={load}>Try again</button>
        </div>
      </div>
    );
  }

  function subjectBadge(doc: SomaDocument) {
    return (
      <select
        className={styles.tagSelect}
        value={doc.subjectId ?? ''}
        onChange={e => handleRetag(doc, { subjectId: e.target.value || null })}
        aria-label={`Course: ${doc.fileName}`}
        onClick={e => e.stopPropagation()}
      >
        <option value="">No course</option>
        {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    );
  }

  function typeBadge(doc: SomaDocument) {
    return (
      <select
        className={styles.tagSelect}
        value={doc.docType}
        aria-label={`Type: ${doc.fileName}`}
        onChange={e => handleRetag(doc, { docType: e.target.value as DocumentType })}
        onClick={e => e.stopPropagation()}
      >
        {DOCUMENT_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
      </select>
    );
  }

  function extractionHint(doc: SomaDocument): string | null {
    switch (doc.extractionStatus) {
      case 'pending':
      case 'processing': return 'Soma is reading this file…';
      case 'failed':      return "Soma couldn’t read this file";
      case 'unsupported': return "Soma can’t read this file type yet. You can still open it.";
      default:            return null;
    }
  }

  function renderListRow(doc: SomaDocument) {
    const hint = extractionHint(doc);
    return (
      <div key={doc.id} className={styles.fileRow}>
        <span className={styles.fileExt}>{extLabel(doc.fileName, doc.fileType)}</span>
        <button
          type="button"
          className={styles.fileName}
          onClick={() => handleOpen(doc)}
          disabled={openingId === doc.id}
          title="Open"
        >
          {doc.fileName}
        </button>
        {hint && <span className={styles.fileExtractionHint} title={hint}>{doc.extractionStatus === 'failed' ? <TriangleAlert size={14}/> : <Info size={14}/>}</span>}
        <span className={styles.courseCell}><i style={{ background: subjectById.get(doc.subjectId ?? '')?.color ?? 'var(--border)' }} />{subjectBadge(doc)}</span>
        {typeBadge(doc)}
        <span className={styles.fileMeta}>{formatDate(doc.createdAt)}</span>
        {(doc.docType === 'syllabus' || doc.docType === 'guide') && doc.extractionStatus === 'done' && doc.extractedText && (
          <button type="button" className={ui.textBtn} onClick={() => setReading(doc)} title="Find exams and deadlines in this document">Find dates</button>
        )}
        <button type="button" className={ui.icon} aria-label={`Delete ${doc.fileName}`} title="Delete" onClick={() => removeSoon(doc)}><Trash2 size={15} strokeWidth={1.75}/></button>
      </div>
    );
  }

  return (
    <div className={frame.frame}>
      <PageHeader tour="documents" title="Documents" description="Syllabi, readings and guides. Soma reads these when you ask about a course.">
        <button type="button" className={ui.primary} onClick={openUploadModal}><Plus size={15}/>Upload</button>
      </PageHeader>

      <ReadingLists subjects={subjects} docs={docs} />

      {reading && (
        <CourseSiteImport
          key={reading.id}
          source={{ text: reading.extractedText ?? '', fileName: reading.fileName, courseId: reading.subjectId ?? undefined }}
          onClose={() => setReading(null)}
          courses={subjects}
          createCourse={name => {
            const current = storage.getSubjects();
            const existing = current.find(s => !s.archived && s.name.toLowerCase() === name.toLowerCase());
            if (existing) return existing;
            const subject: Subject = { id: crypto.randomUUID(), name, color: nextUnusedColor(current), totalTimeToday: 0, archived: false, source: 'manual' };
            storage.setSubjects([...current, subject]);
            setSubjects(s => [...s, subject]);
            return subject;
          }}
        />
      )}

      <div className={ui.filters}>
        <input
          className={styles.searchInput}
          type="search"
          placeholder="Search documents…" aria-label="Search documents"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <select className={ui.select} value={typeFilter} onChange={e => setTypeFilter(e.target.value as DocumentType | 'all')}>
          <option value="all">All types</option>
          {DOCUMENT_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
        <select className={ui.select} value={subjectFilter} onChange={e => setSubjectFilter(e.target.value)}>
          <option value="all">All courses</option>
          <option value="unassigned">No course</option>
          {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>

      {actionError && <div className={styles.uploadError} role="alert">{actionError}</div>}
      <UndoNote note={removing && `Deleted “${removing.fileName}”`} onUndo={undoRemove} onHold={holdRemove} />

      {docs.length === 0 ? (
        <div className={styles.empty}>
          <h2 className={styles.emptyHeading}>No documents yet</h2>
          <p className={styles.emptyBody}>Upload a syllabus, reading, or guide to get started.</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className={styles.empty}>
          <p className={styles.emptyBody}>No documents match your search or filters.</p>
        </div>
      ) : (
        <div className={styles.list}>{filtered.map(renderListRow)}</div>
      )}

      {uploadOpen && (
        <div className={styles.modalOverlay} onClick={() => !uploading && setUploadOpen(false)}>
          <div className={styles.modal} role="dialog" aria-modal="true" aria-label="Upload document" onKeyDown={e => { if (e.key === 'Escape' && !uploading) setUploadOpen(false); }} onClick={e => e.stopPropagation()}>
            <span className={styles.modalTitle}>Upload document</span>

            <div className={styles.modalModeToggle}>
              <button
                type="button"
                className={`${styles.modalModeBtn}${uploadMode === 'file' ? ` ${styles.modalModeBtnActive}` : ''}`}
                onClick={() => setUploadMode('file')}
              >Upload file</button>
              <button
                type="button"
                className={`${styles.modalModeBtn}${uploadMode === 'paste' ? ` ${styles.modalModeBtnActive}` : ''}`}
                onClick={() => setUploadMode('paste')}
              >Paste text</button>
            </div>

            {uploadMode === 'file' ? (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPT_ATTR}
                  className={styles.hiddenInput}
                  onChange={e => setUploadFile(e.target.files?.[0] ?? null)}
                />
                <button type="button" className={styles.chooseFileBtn} onClick={() => fileInputRef.current?.click()}>
                  {uploadFile ? uploadFile.name : 'Choose file…'}
                </button>
              </>
            ) : (
              <>
                <input
                  type="text"
                  className={styles.modalTextInput}
                  placeholder="Title (e.g. AP Chem Syllabus)"
                  value={pasteTitle}
                  onChange={e => setPasteTitle(e.target.value)}
                />
                <textarea
                  className={styles.modalPasteArea}
                  placeholder="Paste the syllabus text here…"
                  value={pasteContent}
                  onChange={e => setPasteContent(e.target.value)}
                  rows={10}
                  spellCheck={false}
                />
              </>
            )}

            <label className={styles.modalLabel}>
              Course
              <select className={styles.modalSelect} value={uploadSubjectId} onChange={e => setUploadSubjectId(e.target.value)}>
                <option value="">No course</option>
                {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>

            <label className={styles.modalLabel}>
              Type
              <select className={styles.modalSelect} value={uploadType} onChange={e => setUploadType(e.target.value as DocumentType)}>
                {DOCUMENT_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </label>

            {actionError && <span className={styles.modalError}>{actionError}</span>}

            <div className={styles.modalFoot}>
            <button type="button" className={ui.btn} onClick={() => setUploadOpen(false)} disabled={uploading}>
              Cancel
            </button>
            <button
              type="button"
              className={ui.primary}
              onClick={handleUpload}
              disabled={uploading || (uploadMode === 'file' ? !uploadFile : !pasteTitle.trim() || !pasteContent.trim())}
            >
              {uploading ? 'Uploading…' : 'Upload'}
            </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
