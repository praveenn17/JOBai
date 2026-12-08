import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  GraduationCap, Building2, Calendar, Clock, CheckCircle2, AlertTriangle,
  XCircle, HelpCircle, Paperclip, ClipboardPaste, Trash2, Edit3,
  ExternalLink, Plus, Sparkles, RefreshCw, X, MapPin, Upload,
  FileText, ChevronRight, Save,
} from 'lucide-react';
import api from '../services/api';
import { ENDPOINTS, buildUrl } from '../services/endpoints';
import {
  Card, Btn, Input, Select, Textarea, Badge, Alert, Empty,
  SectionTitle, StatCard,
} from '../components/UI';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/Confirm';
import Loader from '../components/Loader';
import { AIThinking } from '../components/Progress';

const STATUS_META = {
  interested:  { label: 'Interested',  color: 'orange' },
  registered:  { label: 'Registered',  color: 'purple' },
  shortlisted: { label: 'Shortlisted', color: 'yellow' },
  in_process:  { label: 'In Process',  color: 'orange' },
  offered:     { label: 'Offered',     color: 'green' },
  rejected:    { label: 'Rejected',    color: 'red' },
  skipped:     { label: 'Skipped',     color: 'gray' },
};

const MODE_OPTIONS = [
  { value: '', label: 'Select mode (optional)' },
  { value: 'on_campus', label: 'On-Campus' },
  { value: 'pool_campus', label: 'Pool Campus' },
  { value: 'off_campus', label: 'Off-Campus' },
  { value: 'virtual', label: 'Virtual' },
  { value: 'hybrid', label: 'Hybrid' },
  { value: 'onsite', label: 'Onsite' },
];

const ROUND_STATUSES = ['pending', 'upcoming', 'cleared', 'failed', 'skipped'];

const MAX_FILES = 5;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXTS = ['.png', '.jpg', '.jpeg', '.webp', '.pdf', '.docx', '.txt'];

const EMPTY_FORM = {
  company: '',
  role: '',
  drive_date: '',
  registration_deadline: '',
  ctc_lpa: '',
  location: '',
  mode: '',
  eligibility_text: '',
  min_cgpa: '',
  max_backlogs: '',
  allowed_branches_text: '',
  batch_year: '',
  rounds_json: [],
  status: 'interested',
  link: '',
  notes: '',
};

function formatDateIST(raw) {
  if (!raw) return 'Not set';
  const s = String(raw).trim();
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(s);
  const parsed = isDateOnly ? new Date(`${s}T23:59:59+05:30`) : new Date(s);
  if (Number.isNaN(parsed.getTime())) return s;
  return parsed.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(isDateOnly ? {} : { hour: '2-digit', minute: '2-digit' }),
  });
}

function driveToForm(drive) {
  return {
    company: drive.company || '',
    role: drive.role || '',
    drive_date: drive.drive_date || '',
    registration_deadline: drive.registration_deadline || '',
    ctc_lpa: drive.ctc_lpa !== null && drive.ctc_lpa !== undefined ? String(drive.ctc_lpa) : '',
    location: drive.location || '',
    mode: drive.mode || '',
    eligibility_text: drive.eligibility_text || '',
    min_cgpa: drive.min_cgpa !== null && drive.min_cgpa !== undefined ? String(drive.min_cgpa) : '',
    max_backlogs: drive.max_backlogs !== null && drive.max_backlogs !== undefined ? String(drive.max_backlogs) : '',
    allowed_branches_text: Array.isArray(drive.allowed_branches) ? drive.allowed_branches.join(', ') : '',
    batch_year: drive.batch_year || '',
    rounds_json: Array.isArray(drive.rounds_json) ? drive.rounds_json : [],
    status: drive.status || 'interested',
    link: drive.link || '',
    notes: drive.notes || '',
  };
}

function formToPayload(f) {
  return {
    company: f.company.trim(),
    role: f.role.trim(),
    drive_date: f.drive_date.trim() || null,
    registration_deadline: f.registration_deadline.trim() || null,
    ctc_lpa: f.ctc_lpa === '' ? null : Number(f.ctc_lpa),
    location: f.location.trim() || null,
    mode: f.mode || null,
    eligibility_text: f.eligibility_text.trim() || null,
    min_cgpa: f.min_cgpa === '' ? null : Number(f.min_cgpa),
    max_backlogs: f.max_backlogs === '' ? null : parseInt(f.max_backlogs, 10),
    allowed_branches: f.allowed_branches_text
      .split(/[,;/]+/)
      .map((s) => s.trim())
      .filter(Boolean),
    batch_year: f.batch_year.trim() || null,
    rounds_json: Array.isArray(f.rounds_json) ? f.rounds_json : [],
    status: f.status || 'interested',
    link: f.link.trim() || null,
    notes: f.notes.trim() || null,
  };
}

function isDuplicateDrive(candidate, existingList, excludeId = null) {
  const cComp = (candidate.company || '').trim().toLowerCase();
  const cRole = (candidate.role || '').trim().toLowerCase();
  const cDate = (candidate.drive_date || candidate.registration_deadline || '').trim().slice(0, 10);
  if (!cComp || !cRole) return null;

  return existingList.find((d) => {
    if (excludeId && d.id === excludeId) return false;
    const dComp = (d.company || '').trim().toLowerCase();
    const dRole = (d.role || '').trim().toLowerCase();
    const dDate = (d.drive_date || d.registration_deadline || '').trim().slice(0, 10);
    return dComp === cComp && dRole === cRole && dDate === cDate;
  }) || null;
}

export default function PlacementTracker() {
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();

  const [drives, setDrives] = useState([]);
  const [upcoming, setUpcoming] = useState([]);
  const [stats, setStats] = useState({ total: 0, upcoming_7_days: 0, offers: 0, by_status: {} });
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Add / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDrive, setEditingDrive] = useState(null);
  const [addTab, setAddTab] = useState('manual'); // 'manual' | 'notice'
  const [manualForm, setManualForm] = useState(EMPTY_FORM);
  const [savingManual, setSavingManual] = useState(false);
  const [saveError, setSaveError] = useState('');

  // Notice parser state (preserved if parsing/saving fails)
  const [noticeText, setNoticeText] = useState('');
  const [noticeFiles, setNoticeFiles] = useState([]); // [{ id, file, name, size, previewUrl, isImage }]
  const [dragActive, setDragActive] = useState(false);
  const [parsingNotice, setParsingNotice] = useState(false);
  const [parseError, setParseError] = useState('');
  const [parseWarnings, setParseWarnings] = useState([]);
  const [reviewItems, setReviewItems] = useState([]); // [{ tempId, form, confidence, saving }]
  const fileInputRef = useRef(null);

  // Detail modal state
  const [detailDrive, setDetailDrive] = useState(null);
  const [eligData, setEligData] = useState(null);
  const [eligLoading, setEligLoading] = useState(false);
  const [detailNotes, setDetailNotes] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [newRoundName, setNewRoundName] = useState('');
  const [newRoundDate, setNewRoundDate] = useState('');

  const loadAll = async (statusFilter = filter) => {
    setLoading(true);
    setLoadError('');
    try {
      const params = statusFilter !== 'all' ? { status: statusFilter } : {};
      const [listRes, statsRes] = await Promise.all([
        api.get(ENDPOINTS.placements.list, { params }),
        api.get(ENDPOINTS.placements.stats),
      ]);
      setDrives(listRes.data?.drives || []);
      setUpcoming(listRes.data?.upcoming || []);
      setStats(statsRes.data || { total: 0, upcoming_7_days: 0, offers: 0, by_status: {} });
    } catch (err) {
      const msg = err.response?.data?.error || 'Failed to load placement drives.';
      setLoadError(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll(filter);
  }, [filter]);

  // Revoke object URLs on unmount
  useEffect(() => {
    return () => {
      noticeFiles.forEach((f) => {
        if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
      });
    };
  }, [noticeFiles]);

  const openAddModal = (initialTab = 'manual') => {
    setEditingDrive(null);
    setManualForm(EMPTY_FORM);
    setSaveError('');
    setParseError('');
    setAddTab(initialTab);
    setModalOpen(true);
  };

  const openEditModal = (drive) => {
    setEditingDrive(drive);
    setManualForm(driveToForm(drive));
    setSaveError('');
    setAddTab('manual');
    setModalOpen(true);
  };

  const openDetailModal = async (drive) => {
    setDetailDrive(drive);
    setDetailNotes(drive.notes || '');
    setNewRoundName('');
    setNewRoundDate('');
    setEligData(null);
    setEligLoading(true);
    try {
      const res = await api.post(buildUrl(ENDPOINTS.placements.eligibility, { id: drive.id }));
      setEligData(res.data);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not evaluate eligibility.');
    } finally {
      setEligLoading(false);
    }
  };

  const refreshDetailEligibility = async (driveId) => {
    setEligLoading(true);
    try {
      const res = await api.post(buildUrl(ENDPOINTS.placements.eligibility, { id: driveId }));
      setEligData(res.data);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Eligibility check failed.');
    } finally {
      setEligLoading(false);
    }
  };

  const saveDrivePayload = async (payload, excludeId = null) => {
    if (!payload.company || !payload.role) {
      throw new Error('Company and Role are required.');
    }

    const dup = isDuplicateDrive(payload, drives, excludeId);
    if (dup) {
      const dateStr = payload.drive_date || payload.registration_deadline || 'same date';
      const proceed = await confirm(
        `A drive for "${dup.company}" (${dup.role}, ${dateStr}) already exists. Save anyway?`,
        { confirmLabel: 'Save Anyway' }
      );
      if (!proceed) return { cancelled: true };
    }

    if (excludeId) {
      const res = await api.put(buildUrl(ENDPOINTS.placements.update, { id: excludeId }), payload);
      return { drive: res.data?.drive };
    }
    const res = await api.post(ENDPOINTS.placements.create, payload);
    return { drive: res.data?.drive };
  };

  const handleSaveManual = async (e) => {
    e.preventDefault();
    setSaveError('');
    setSavingManual(true);
    try {
      const payload = formToPayload(manualForm);
      const out = await saveDrivePayload(payload, editingDrive?.id || null);
      if (out.cancelled) return;
      toast.success(editingDrive ? 'Placement drive updated!' : 'Placement drive added!');
      setModalOpen(false);
      await loadAll(filter);
      if (detailDrive && out.drive && detailDrive.id === out.drive.id) {
        setDetailDrive(out.drive);
        setDetailNotes(out.drive.notes || '');
        refreshDetailEligibility(out.drive.id);
      }
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'Failed to save drive.';
      setSaveError(msg);
      toast.error(msg);
    } finally {
      setSavingManual(false);
    }
  };

  const handleDeleteDrive = async (drive) => {
    const ok = await confirm(`Delete "${drive.company} — ${drive.role}"? This cannot be undone.`, {
      danger: true,
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    try {
      await api.delete(buildUrl(ENDPOINTS.placements.delete, { id: drive.id }));
      toast.info('Drive deleted.');
      if (detailDrive?.id === drive.id) setDetailDrive(null);
      await loadAll(filter);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to delete drive.');
    }
  };

  const handleQuickStatus = async (drive, nextStatus) => {
    if (!nextStatus || drive.status === nextStatus) return;
    try {
      const res = await api.put(buildUrl(ENDPOINTS.placements.update, { id: drive.id }), { status: nextStatus });
      const updated = res.data?.drive;
      toast.success(`Marked as ${STATUS_META[nextStatus]?.label || nextStatus}`);
      if (detailDrive?.id === drive.id && updated) setDetailDrive(updated);
      await loadAll(filter);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to update status.');
    }
  };

  // ── Notice Files Handling ─────────────────────────────────────────────────
  const appendNoticeFiles = (incomingList) => {
    const incoming = Array.from(incomingList || []);
    if (incoming.length === 0) return;

    setParseError('');
    const next = [...noticeFiles];

    for (const file of incoming) {
      if (next.length >= MAX_FILES) {
        toast.warning(`Maximum ${MAX_FILES} files allowed per parse.`);
        break;
      }
      const lower = (file.name || '').toLowerCase();
      if (lower.endsWith('.doc') || file.type === 'application/msword') {
        const msg = 'Legacy .doc files are not supported. Use .docx, PDF, TXT, or an image.';
        setParseError(msg);
        toast.error(msg);
        continue;
      }
      const hasAllowedExt = ALLOWED_EXTS.some((ext) => lower.endsWith(ext));
      const hasAllowedMime =
        file.type === 'text/plain' ||
        file.type === 'application/pdf' ||
        file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
        file.type.startsWith('image/');

      if (!hasAllowedExt && !hasAllowedMime) {
        const msg = `Unsupported file "${file.name}". Allowed: PNG, JPG, WEBP, PDF, DOCX, TXT.`;
        setParseError(msg);
        toast.error(msg);
        continue;
      }
      if (file.size === 0) {
        const msg = `"${file.name}" is empty.`;
        setParseError(msg);
        toast.error(msg);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        const msg = `"${file.name}" exceeds the 10 MB file size limit.`;
        setParseError(msg);
        toast.error(msg);
        continue;
      }

      const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(lower);
      next.push({
        id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        file,
        name: file.name || `pasted-image-${next.length + 1}.png`,
        size: file.size,
        isImage,
        previewUrl: isImage ? URL.createObjectURL(file) : null,
      });
    }

    setNoticeFiles(next);
  };

  const removeNoticeFile = (id) => {
    setNoticeFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((f) => f.id !== id);
    });
  };

  const handlePasteNotice = (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const pastedImages = [];
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          const ext = file.type.split('/')[1] || 'png';
          pastedImages.push(new File([file], `pasted-notice-${Date.now()}.${ext}`, { type: file.type }));
        }
      }
    }
    if (pastedImages.length > 0) {
      appendNoticeFiles(pastedImages);
      toast.info(`Attached ${pastedImages.length} pasted image(s).`);
    }
  };

  const handleParseNotice = async () => {
    setParseError('');
    if (!noticeText.trim() && noticeFiles.length === 0) {
      const msg = 'Paste notice text or attach at least one file (PNG, JPG, WEBP, PDF, DOCX, TXT).';
      setParseError(msg);
      toast.error(msg);
      return;
    }

    setParsingNotice(true);
    try {
      let res;
      if (noticeFiles.length > 0) {
        const fd = new FormData();
        if (noticeText.trim()) fd.append('text', noticeText.trim());
        noticeFiles.forEach((f) => fd.append('files', f.file));
        res = await api.post(ENDPOINTS.placements.parse, fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
          timeout: 120_000,
        });
      } else {
        res = await api.post(ENDPOINTS.placements.parse, { text: noticeText.trim() });
      }

      const extracted = res.data?.drives || [];
      const warnings = res.data?.warnings || [];
      setParseWarnings(warnings);

      if (extracted.length === 0) {
        setReviewItems([]);
        setParseError('No drives were detected in the notice. Adjust your input or switch to Manual Entry.');
        return;
      }

      setReviewItems(
        extracted.map((d, idx) => ({
          tempId: `rev-${Date.now()}-${idx}`,
          form: driveToForm(d),
          confidence: d.confidence || {},
          saving: false,
          error: '',
        }))
      );
      toast.success(`Extracted ${extracted.length} drive${extracted.length > 1 ? 's' : ''}. Review before saving.`);
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'Notice parsing failed. Your inputs were kept.';
      setParseError(msg);
      toast.error(msg);
    } finally {
      setParsingNotice(false);
    }
  };

  const updateReviewField = (tempId, key, val) => {
    setReviewItems((prev) =>
      prev.map((item) =>
        item.tempId === tempId
          ? { ...item, error: '', form: { ...item.form, [key]: val } }
          : item
      )
    );
  };

  const handleDiscardReviewItem = (tempId) => {
    setReviewItems((prev) => prev.filter((item) => item.tempId !== tempId));
  };

  const handleSaveReviewItem = async (tempId) => {
    const target = reviewItems.find((r) => r.tempId === tempId);
    if (!target) return;

    setReviewItems((prev) => prev.map((r) => (r.tempId === tempId ? { ...r, saving: true, error: '' } : r)));
    try {
      const payload = formToPayload(target.form);
      const out = await saveDrivePayload(payload, null);
      if (out.cancelled) {
        setReviewItems((prev) => prev.map((r) => (r.tempId === tempId ? { ...r, saving: false } : r)));
        return;
      }

      toast.success(`Saved "${payload.company} — ${payload.role}"!`);
      const remaining = reviewItems.filter((r) => r.tempId !== tempId);
      setReviewItems(remaining);
      await loadAll(filter);
      if (remaining.length === 0) {
        setModalOpen(false);
      }
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'Failed to save drive.';
      setReviewItems((prev) =>
        prev.map((r) => (r.tempId === tempId ? { ...r, saving: false, error: msg } : r))
      );
      toast.error(msg);
    }
  };

  // ── Detail Rounds & Notes Helpers ─────────────────────────────────────────
  const handleToggleRoundStatus = async (roundIdx, nextRoundStatus) => {
    if (!detailDrive) return;
    const nextRounds = (detailDrive.rounds_json || []).map((r, i) =>
      i === roundIdx ? { ...r, status: nextRoundStatus } : r
    );
    try {
      const res = await api.put(buildUrl(ENDPOINTS.placements.update, { id: detailDrive.id }), {
        rounds_json: nextRounds,
      });
      const updated = res.data?.drive;
      if (updated) setDetailDrive(updated);
      toast.success('Round updated.');
      await loadAll(filter);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to update round.');
    }
  };

  const handleAddRound = async (e) => {
    e.preventDefault();
    if (!detailDrive || !newRoundName.trim()) return;
    const nextRounds = [
      ...(detailDrive.rounds_json || []),
      { name: newRoundName.trim(), date: newRoundDate.trim() || null, status: 'pending' },
    ];
    try {
      const res = await api.put(buildUrl(ENDPOINTS.placements.update, { id: detailDrive.id }), {
        rounds_json: nextRounds,
      });
      if (res.data?.drive) setDetailDrive(res.data.drive);
      setNewRoundName('');
      setNewRoundDate('');
      toast.success('Round added.');
      await loadAll(filter);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to add round.');
    }
  };

  const handleSaveNotes = async () => {
    if (!detailDrive) return;
    setSavingNotes(true);
    try {
      const res = await api.put(buildUrl(ENDPOINTS.placements.update, { id: detailDrive.id }), {
        notes: detailNotes,
      });
      if (res.data?.drive) setDetailDrive(res.data.drive);
      toast.success('Notes saved.');
      await loadAll(filter);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to save notes.');
    } finally {
      setSavingNotes(false);
    }
  };

  // Highlight ONLY fields that need verification (confidence === 'low') in review form
  const lowConfStyle = (confidenceMap, field) => {
    if (confidenceMap?.[field] === 'low') {
      return {
        borderColor: 'var(--yellow)',
        background: 'var(--yellow-bg)',
      };
    }
    return undefined;
  };

  const lowConfLabel = (baseLabel, confidenceMap, field) => {
    if (confidenceMap?.[field] === 'low') {
      return `${baseLabel} (Check)`;
    }
    return baseLabel;
  };

  const inProgressCount =
    (stats.by_status?.registered || 0) +
    (stats.by_status?.shortlisted || 0) +
    (stats.by_status?.in_process || 0);

  return (
    <div style={{ maxWidth: 1080, margin: '0 auto', paddingBottom: 40 }}>
      {/* Header */}
      <div className="warm-page-header">
        <SectionTitle sub="Track campus placement drives, verify academic eligibility, and stay ahead of 48-hour deadlines.">
          Placement Tracker
        </SectionTitle>
        <div className="warm-header-actions">
          <Btn
            onClick={() => openAddModal('manual')}
            style={{ height: 44, padding: '0 20px', borderRadius: 999 }}
          >
            <Plus size={15} /> Add Drive
          </Btn>
          <Btn
            variant="ghost"
            size="sm"
            onClick={() => loadAll(filter)}
            title="Refresh"
            style={{ width: 44, height: 44, padding: 0, borderRadius: 999 }}
          >
            <RefreshCw size={16} />
          </Btn>
        </div>
      </div>

      {/* Upcoming Next 7 Days */}
      {upcoming.length > 0 && (
        <Card glow style={{ marginBottom: 22, border: '1px solid var(--peach-200)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Calendar size={17} color="var(--orange-500)" />
              <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                Upcoming in Next 7 Days ({upcoming.length})
              </h2>
            </div>
            <Badge color="orange">Asia/Kolkata (IST)</Badge>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            {upcoming.map((d) => (
              <div
                key={`up-${d.id}`}
                onClick={() => openDetailModal(d)}
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--r-md)',
                  padding: '12px 14px',
                  cursor: 'pointer',
                  minWidth: 0,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                  <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {d.company}
                  </span>
                  <Badge color={STATUS_META[d.status]?.color || 'gray'} size="xs">
                    {STATUS_META[d.status]?.label || d.status}
                  </Badge>
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {d.role}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--info)', fontFamily: 'var(--font-mono)' }}>
                  {d.registration_deadline ? `Deadline: ${formatDateIST(d.registration_deadline)}` : `Drive: ${formatDateIST(d.drive_date)}`}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Stats Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 14, marginBottom: 22 }}>
        <StatCard label="Total Drives" value={stats.total || 0} icon={Building2} color="#F2630F" />
        <StatCard label="Upcoming (7 Days)" value={stats.upcoming_7_days || 0} icon={Calendar} color="#D44F05" />
        <StatCard label="Active Pipeline" value={inProgressCount} icon={Clock} color="#8A5A00" />
        <StatCard label="Offers Received" value={stats.offers || 0} icon={CheckCircle2} color="#1E6B2E" />
      </div>

      {/* Status Filter Pills */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
        {[
          { val: 'all', label: `All (${stats.total || 0})` },
          ...Object.entries(STATUS_META).map(([val, m]) => ({
            val,
            label: `${m.label}${stats.by_status?.[val] ? ` (${stats.by_status[val]})` : ''}`,
          })),
        ].map((item) => {
          const active = filter === item.val;
          return (
            <button
              key={item.val}
              type="button"
              onClick={() => setFilter(item.val)}
              style={{
                padding: '6px 14px',
                borderRadius: 'var(--r-pill)',
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
                border: `1px solid ${active ? 'var(--orange-500)' : 'var(--border)'}`,
                fontFamily: 'var(--font-body)',
                background: active ? 'var(--orange-500)' : 'var(--surface)',
                color: active ? '#fff' : 'var(--text-secondary)',
                transition: 'all 0.15s',
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Drives List */}
      {loading ? (
        <div style={{ padding: '32px 0' }}><Loader text="Loading placement drives..." /></div>
      ) : loadError ? (
        <Alert type="error" style={{ marginBottom: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span>{loadError}</span>
            <Btn size="xs" variant="secondary" onClick={() => loadAll(filter)}>Retry</Btn>
          </div>
        </Alert>
      ) : drives.length === 0 ? (
        <Empty
          icon={GraduationCap}
          title={filter === 'all' ? 'No placement drives yet' : `No drives marked "${STATUS_META[filter]?.label || filter}"`}
          sub={
            filter === 'all'
              ? 'Add drives manually or paste/upload a college placement notice (text, PDF, Word, or screenshot).'
              : 'Switch filters above or add a new drive to track here.'
          }
          action={
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <Btn onClick={() => openAddModal('notice')}>
                <Sparkles size={15} /> Add from Notice
              </Btn>
              <Btn variant="secondary" onClick={() => openAddModal('manual')}>
                <Plus size={15} /> Add Manually
              </Btn>
            </div>
          }
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {drives.map((d) => {
            const st = STATUS_META[d.status] || { label: d.status, color: 'gray' };
            return (
              <Card key={d.id} hover>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
                  <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                      <h3 style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
                        {d.company}
                      </h3>
                      <Badge color={st.color}>{st.label}</Badge>
                      {d.ctc_lpa !== null && d.ctc_lpa !== undefined && (
                        <Badge color="green">{d.ctc_lpa} LPA</Badge>
                      )}
                      {d.mode && <Badge color="gray">{d.mode.replace('_', ' ')}</Badge>}
                    </div>

                    <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
                      {d.role}
                      {d.location && (
                        <span style={{ marginLeft: 10, fontSize: 12.5, color: 'var(--text-tertiary)', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          <MapPin size={12} /> {d.location}
                        </span>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12, color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>
                      <span>Deadline: {formatDateIST(d.registration_deadline)}</span>
                      <span>Drive: {formatDateIST(d.drive_date)}</span>
                      {Array.isArray(d.rounds_json) && d.rounds_json.length > 0 && (
                        <span>Rounds: {d.rounds_json.filter((r) => r.status === 'cleared').length}/{d.rounds_json.length} cleared</span>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <select
                      aria-label={`Status for ${d.company}`}
                      value={d.status}
                      onChange={(e) => handleQuickStatus(d, e.target.value)}
                      style={{
                        background: 'var(--cream)',
                        border: '1px solid var(--border-strong)',
                        borderRadius: 'var(--r-pill)',
                        padding: '6px 12px',
                        fontSize: 12.5,
                        fontWeight: 600,
                        color: 'var(--text-primary)',
                        cursor: 'pointer',
                      }}
                    >
                      {Object.entries(STATUS_META).map(([k, v]) => (
                        <option key={k} value={k}>{v.label}</option>
                      ))}
                    </select>
                    <Btn size="xs" variant="secondary" onClick={() => openDetailModal(d)}>
                      Details <ChevronRight size={13} />
                    </Btn>
                    <Btn size="xs" variant="ghost" onClick={() => openEditModal(d)} title="Edit drive">
                      <Edit3 size={13} />
                    </Btn>
                    <Btn size="xs" variant="danger" onClick={() => handleDeleteDrive(d)} title="Delete drive">
                      <Trash2 size={13} />
                    </Btn>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* ── ADD / EDIT DRIVE MODAL ───────────────────────────────────────────── */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setModalOpen(false)}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(28, 12, 5, 0.48)',
            backdropFilter: 'blur(4px)', zIndex: 'var(--z-modal)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: 'var(--surface)', border: '1px solid var(--border)',
              borderRadius: 'var(--r-xl)', boxShadow: 'var(--shadow-xl)',
              maxWidth: 760, width: '100%', maxHeight: '90vh', overflowY: 'auto', padding: 24,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: 'var(--text-primary)' }}>
                {editingDrive ? `Edit Drive — ${editingDrive.company}` : 'Add Placement Drive'}
              </h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setModalOpen(false)}
                style={{
                  width: 34, height: 34, borderRadius: 'var(--r-pill)', border: '1px solid var(--border)',
                  background: 'var(--bg-alt)', color: 'var(--text-secondary)', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}
              >
                <X size={16} />
              </button>
            </div>

            {!editingDrive && (
              <div style={{
                display: 'inline-flex', gap: 4, background: 'var(--bg-alt)',
                border: '1px solid var(--border)', borderRadius: 'var(--r-pill)',
                padding: 4, marginBottom: 18, flexWrap: 'wrap',
              }}>
                {[
                  { id: 'manual', label: 'Manual Entry', icon: Plus },
                  { id: 'notice', label: 'Add from notice', icon: Sparkles },
                ].map(({ id, label, icon: TabIcon }) => {
                  const active = addTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setAddTab(id)}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: 6,
                        padding: '7px 16px', borderRadius: 'var(--r-pill)', border: 'none',
                        cursor: 'pointer', fontSize: 13, fontWeight: 600, fontFamily: 'var(--font-body)',
                        background: active ? 'var(--orange-500)' : 'transparent',
                        color: active ? '#fff' : 'var(--text-secondary)',
                      }}
                    >
                      <TabIcon size={14} /> {label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Tab A: Manual / Edit Form */}
            {(editingDrive || addTab === 'manual') && (
              <form onSubmit={handleSaveManual} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {saveError && (
                  <Alert type="error" onClose={() => setSaveError('')}>{saveError}</Alert>
                )}
                <div className="resp-grid-2">
                  <Input label="Company *" placeholder="e.g. Kaveri Cloud Systems" value={manualForm.company} onChange={(e) => setManualForm({ ...manualForm, company: e.target.value })} required />
                  <Input label="Role *" placeholder="e.g. Software Development Engineer" value={manualForm.role} onChange={(e) => setManualForm({ ...manualForm, role: e.target.value })} required />
                </div>
                <div className="resp-grid-2">
                  <Input label="Drive Date (IST)" type="date" value={manualForm.drive_date?.slice(0, 10) || ''} onChange={(e) => setManualForm({ ...manualForm, drive_date: e.target.value })} />
                  <Input label="Registration Deadline (IST)" type="date" value={manualForm.registration_deadline?.slice(0, 10) || ''} onChange={(e) => setManualForm({ ...manualForm, registration_deadline: e.target.value })} />
                </div>
                <div className="resp-grid-3">
                  <Input label="CTC (LPA)" type="number" step="0.1" placeholder="e.g. 12.5" value={manualForm.ctc_lpa} onChange={(e) => setManualForm({ ...manualForm, ctc_lpa: e.target.value })} />
                  <Input label="Location" placeholder="Bengaluru / Remote" value={manualForm.location} onChange={(e) => setManualForm({ ...manualForm, location: e.target.value })} />
                  <Select label="Mode" value={manualForm.mode} onChange={(e) => setManualForm({ ...manualForm, mode: e.target.value })}>
                    {MODE_OPTIONS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                  </Select>
                </div>
                <div className="resp-grid-3">
                  <Input label="Min CGPA" type="number" step="0.1" placeholder="e.g. 7.5" value={manualForm.min_cgpa} onChange={(e) => setManualForm({ ...manualForm, min_cgpa: e.target.value })} />
                  <Input label="Max Active Backlogs" type="number" min="0" placeholder="e.g. 0" value={manualForm.max_backlogs} onChange={(e) => setManualForm({ ...manualForm, max_backlogs: e.target.value })} />
                  <Input label="Batch Year" placeholder="e.g. 2027" value={manualForm.batch_year} onChange={(e) => setManualForm({ ...manualForm, batch_year: e.target.value })} />
                </div>
                <div className="resp-grid-2">
                  <Input label="Allowed Branches (comma-separated)" placeholder="CSE, IT, ECE or All Branches" value={manualForm.allowed_branches_text} onChange={(e) => setManualForm({ ...manualForm, allowed_branches_text: e.target.value })} />
                  <Select label="Pipeline Status" value={manualForm.status} onChange={(e) => setManualForm({ ...manualForm, status: e.target.value })}>
                    {Object.entries(STATUS_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </Select>
                </div>
                <Input label="Registration / Job Link" placeholder="https://..." value={manualForm.link} onChange={(e) => setManualForm({ ...manualForm, link: e.target.value })} />
                <Textarea label="Eligibility Notes" placeholder="Any extra eligibility instructions..." value={manualForm.eligibility_text} onChange={(e) => setManualForm({ ...manualForm, eligibility_text: e.target.value })} style={{ minHeight: 74, fontFamily: 'var(--font-body)' }} />
                <Textarea label="Personal Notes" placeholder="Prep notes, referrals, bond details..." value={manualForm.notes} onChange={(e) => setManualForm({ ...manualForm, notes: e.target.value })} style={{ minHeight: 74, fontFamily: 'var(--font-body)' }} />

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 6 }}>
                  <Btn variant="ghost" onClick={() => setModalOpen(false)}>Cancel</Btn>
                  <Btn type="submit" loading={savingManual}>
                    <Save size={14} /> {editingDrive ? 'Save Changes' : 'Save Drive'}
                  </Btn>
                </div>
              </form>
            )}

            {/* Tab B: Add from Notice */}
            {!editingDrive && addTab === 'notice' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {parseError && (
                  <Alert type="error" onClose={() => setParseError('')}>{parseError}</Alert>
                )}

                <Textarea
                  label="Paste Placement Notice Text (or Ctrl+V a screenshot here)"
                  placeholder="Paste WhatsApp/email notice text, or paste a screenshot directly with Ctrl+V..."
                  value={noticeText}
                  onChange={(e) => setNoticeText(e.target.value)}
                  onPaste={handlePasteNotice}
                  style={{ minHeight: 110, fontFamily: 'var(--font-body)', fontSize: 13.5 }}
                />

                {/* Drag-drop + click zone */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => !parsingNotice && fileInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !parsingNotice) {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!parsingNotice) setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    if (!parsingNotice && e.dataTransfer?.files?.length) {
                      appendNoticeFiles(e.dataTransfer.files);
                    }
                  }}
                  style={{
                    border: `2px dashed ${dragActive ? 'var(--orange-500)' : 'var(--peach-200)'}`,
                    borderRadius: 'var(--r-md)',
                    padding: '22px 16px',
                    textAlign: 'center',
                    cursor: parsingNotice ? 'not-allowed' : 'pointer',
                    background: dragActive ? 'var(--peach-100)' : 'var(--surface-alt)',
                  }}
                >
                  <Upload size={22} color="var(--orange-500)" style={{ marginBottom: 6 }} />
                  <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
                    Drop screenshots or files here, or click to upload
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', display: 'flex', justifyContent: 'center', gap: 12, flexWrap: 'wrap' }}>
                    <span>PNG, JPG, WEBP, PDF, DOCX, TXT</span>
                    <span>Max 5 files · 10 MB each</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <ClipboardPaste size={12} /> Supports image paste
                    </span>
                  </div>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".png,.jpg,.jpeg,.webp,.pdf,.docx,.txt"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    if (e.target.files?.length) appendNoticeFiles(e.target.files);
                    e.target.value = '';
                  }}
                />

                {/* File Preview List */}
                {noticeFiles.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                    {noticeFiles.map((f) => (
                      <div key={f.id} style={{
                        display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px',
                        background: 'var(--bg-alt)', border: '1px solid var(--border)', borderRadius: 'var(--r-sm)',
                        maxWidth: 240,
                      }}>
                        {f.isImage && f.previewUrl ? (
                          <img src={f.previewUrl} alt={f.name} style={{ width: 32, height: 32, objectFit: 'cover', borderRadius: 6 }} />
                        ) : (
                          <Paperclip size={15} color="var(--orange-500)" />
                        )}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {f.name}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
                            {(f.size / 1024).toFixed(0)} KB
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${f.name}`}
                          onClick={() => removeNoticeFile(f.id)}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: 2 }}
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <Btn onClick={handleParseNotice} loading={parsingNotice}>
                    <Sparkles size={15} /> {parsingNotice ? 'Parsing Notice...' : 'Extract Drives from Notice'}
                  </Btn>
                </div>

                {parsingNotice && (
                  <AIThinking active messages={[
                    'Reading attached files & notice text…',
                    'Parsing dates using DD/MM/YYYY (Asia/Kolkata)…',
                    'Checking eligibility requirements & rounds…',
                  ]} />
                )}

                {/* Parse Warnings */}
                {parseWarnings.length > 0 && !parsingNotice && (
                  <Alert type="warning">
                    <div>
                      <strong>Notice warnings:</strong>
                      <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                        {parseWarnings.map((w, idx) => <li key={idx}>{w}</li>)}
                      </ul>
                    </div>
                  </Alert>
                )}

                {/* Extracted Review Cards */}
                {reviewItems.length > 0 && !parsingNotice && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                      Review Extracted Drives ({reviewItems.length}) — highlighted fields need verification
                    </div>

                    {reviewItems.map((item, idx) => (
                      <Card key={item.tempId} style={{ background: 'var(--surface-alt)', border: '1px solid var(--peach-200)', padding: 18 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
                          <Badge color="orange">Extracted Drive #{idx + 1}</Badge>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <Btn size="xs" variant="ghost" disabled={item.saving} onClick={() => handleDiscardReviewItem(item.tempId)}>
                              <X size={13} /> Discard
                            </Btn>
                            <Btn size="xs" loading={item.saving} onClick={() => handleSaveReviewItem(item.tempId)}>
                              <Save size={13} /> Save Drive
                            </Btn>
                          </div>
                        </div>

                        {item.error && (
                          <Alert type="error" style={{ marginBottom: 12 }}>{item.error}</Alert>
                        )}

                        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                          <div className="resp-grid-2">
                            <Input
                              label={lowConfLabel('Company *', item.confidence, 'company')}
                              placeholder="Not found in notice"
                              value={item.form.company}
                              style={lowConfStyle(item.confidence, 'company')}
                              onChange={(e) => updateReviewField(item.tempId, 'company', e.target.value)}
                            />
                            <Input
                              label={lowConfLabel('Role *', item.confidence, 'role')}
                              placeholder="Not found in notice"
                              value={item.form.role}
                              style={lowConfStyle(item.confidence, 'role')}
                              onChange={(e) => updateReviewField(item.tempId, 'role', e.target.value)}
                            />
                          </div>

                          <div className="resp-grid-2">
                            <Input
                              label={lowConfLabel('Drive Date (YYYY-MM-DD)', item.confidence, 'drive_date')}
                              placeholder="Not found in notice"
                              value={item.form.drive_date}
                              style={lowConfStyle(item.confidence, 'drive_date')}
                              onChange={(e) => updateReviewField(item.tempId, 'drive_date', e.target.value)}
                            />
                            <Input
                              label={lowConfLabel('Registration Deadline (YYYY-MM-DD)', item.confidence, 'registration_deadline')}
                              placeholder="Not found in notice"
                              value={item.form.registration_deadline}
                              style={lowConfStyle(item.confidence, 'registration_deadline')}
                              onChange={(e) => updateReviewField(item.tempId, 'registration_deadline', e.target.value)}
                            />
                          </div>

                          <div className="resp-grid-3">
                            <Input
                              label={lowConfLabel('CTC (LPA)', item.confidence, 'ctc_lpa')}
                              placeholder="Not found in notice"
                              value={item.form.ctc_lpa}
                              style={lowConfStyle(item.confidence, 'ctc_lpa')}
                              onChange={(e) => updateReviewField(item.tempId, 'ctc_lpa', e.target.value)}
                            />
                            <Input
                              label={lowConfLabel('Location', item.confidence, 'location')}
                              placeholder="Not found in notice"
                              value={item.form.location}
                              style={lowConfStyle(item.confidence, 'location')}
                              onChange={(e) => updateReviewField(item.tempId, 'location', e.target.value)}
                            />
                            <Select
                              label={lowConfLabel('Mode', item.confidence, 'mode')}
                              value={item.form.mode}
                              style={lowConfStyle(item.confidence, 'mode')}
                              onChange={(e) => updateReviewField(item.tempId, 'mode', e.target.value)}
                            >
                              {MODE_OPTIONS.map((m) => (
                                <option key={m.value} value={m.value}>
                                  {m.value === '' ? 'Not found in notice' : m.label}
                                </option>
                              ))}
                            </Select>
                          </div>

                          <div className="resp-grid-3">
                            <Input
                              label={lowConfLabel('Min CGPA', item.confidence, 'min_cgpa')}
                              placeholder="Not found in notice"
                              value={item.form.min_cgpa}
                              style={lowConfStyle(item.confidence, 'min_cgpa')}
                              onChange={(e) => updateReviewField(item.tempId, 'min_cgpa', e.target.value)}
                            />
                            <Input
                              label={lowConfLabel('Max Backlogs', item.confidence, 'max_backlogs')}
                              placeholder="Not found in notice"
                              value={item.form.max_backlogs}
                              style={lowConfStyle(item.confidence, 'max_backlogs')}
                              onChange={(e) => updateReviewField(item.tempId, 'max_backlogs', e.target.value)}
                            />
                            <Input
                              label={lowConfLabel('Batch Year', item.confidence, 'batch_year')}
                              placeholder="Not found in notice"
                              value={item.form.batch_year}
                              style={lowConfStyle(item.confidence, 'batch_year')}
                              onChange={(e) => updateReviewField(item.tempId, 'batch_year', e.target.value)}
                            />
                          </div>

                          <div className="resp-grid-2">
                            <Input
                              label={lowConfLabel('Allowed Branches', item.confidence, 'allowed_branches')}
                              placeholder="Not found in notice"
                              value={item.form.allowed_branches_text}
                              style={lowConfStyle(item.confidence, 'allowed_branches')}
                              onChange={(e) => updateReviewField(item.tempId, 'allowed_branches_text', e.target.value)}
                            />
                            <Input
                              label={lowConfLabel('Registration Link', item.confidence, 'link')}
                              placeholder="Not found in notice"
                              value={item.form.link}
                              style={lowConfStyle(item.confidence, 'link')}
                              onChange={(e) => updateReviewField(item.tempId, 'link', e.target.value)}
                            />
                          </div>
                        </div>
                      </Card>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── DETAIL MODAL (Eligibility + Rounds + Notes) ──────────────────────── */}
      {detailDrive && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setDetailDrive(null)}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(28, 12, 5, 0.48)',
            backdropFilter: 'blur(4px)', zIndex: 'var(--z-modal)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: 'var(--surface)', border: '1px solid var(--border)',
              borderRadius: 'var(--r-xl)', boxShadow: 'var(--shadow-xl)',
              maxWidth: 740, width: '100%', maxHeight: '90vh', overflowY: 'auto', padding: 24,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 16 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                  <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: 'var(--text-primary)' }}>
                    {detailDrive.company}
                  </h2>
                  <Badge color={STATUS_META[detailDrive.status]?.color || 'gray'}>
                    {STATUS_META[detailDrive.status]?.label || detailDrive.status}
                  </Badge>
                </div>
                <div style={{ fontSize: 14.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                  {detailDrive.role}
                </div>
              </div>
              <button
                type="button"
                aria-label="Close details"
                onClick={() => setDetailDrive(null)}
                style={{
                  width: 34, height: 34, borderRadius: 'var(--r-pill)', border: '1px solid var(--border)',
                  background: 'var(--bg-alt)', color: 'var(--text-secondary)', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}
              >
                <X size={16} />
              </button>
            </div>

            {/* Key info & link */}
            <div style={{
              display: 'flex', gap: 14, flexWrap: 'wrap', padding: '12px 14px',
              background: 'var(--bg-alt)', borderRadius: 'var(--r-md)', border: '1px solid var(--border)',
              marginBottom: 18, fontSize: 13, color: 'var(--text-secondary)',
            }}>
              <span><strong>Deadline:</strong> {formatDateIST(detailDrive.registration_deadline)}</span>
              <span><strong>Drive:</strong> {formatDateIST(detailDrive.drive_date)}</span>
              {detailDrive.ctc_lpa !== null && detailDrive.ctc_lpa !== undefined && (
                <span><strong>CTC:</strong> {detailDrive.ctc_lpa} LPA</span>
              )}
              {detailDrive.location && <span><strong>Location:</strong> {detailDrive.location}</span>}
              {detailDrive.link && detailDrive.link.startsWith('http') && (
                <a href={detailDrive.link} target="_blank" rel="noreferrer" style={{ color: 'var(--orange-500)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  Registration Link <ExternalLink size={12} />
                </a>
              )}
            </div>

            {/* Eligibility Breakdown */}
            <div style={{ marginBottom: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                  Profile Eligibility Check
                </h3>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <Btn variant="link" size="xs" onClick={() => { setDetailDrive(null); navigate('/profile-setup'); }}>
                    Edit Academic Profile <ExternalLink size={12} />
                  </Btn>
                  <Btn variant="ghost" size="xs" onClick={() => refreshDetailEligibility(detailDrive.id)} loading={eligLoading}>
                    Re-check
                  </Btn>
                </div>
              </div>

              {eligLoading ? (
                <Loader text="Checking against your profile..." />
              ) : eligData?.checks ? (
                <div className="resp-grid-2">
                  {[
                    { key: 'cgpa', label: 'CGPA' },
                    { key: 'backlogs', label: 'Active Backlogs' },
                    { key: 'branch', label: 'Branch' },
                    { key: 'batch', label: 'Graduation Batch' },
                  ].map(({ key, label }) => {
                    const c = eligData.checks[key];
                    if (!c) return null;
                    const palette =
                      c.status === 'met'
                        ? { bg: 'var(--green-bg)', border: 'var(--green-border)', color: 'var(--green)', Icon: CheckCircle2, tag: 'Met' }
                        : c.status === 'not_met'
                        ? { bg: 'var(--red-bg)', border: 'var(--red-border)', color: 'var(--red)', Icon: XCircle, tag: 'Not Met' }
                        : c.status === 'no_requirement'
                        ? { bg: 'var(--surface)', border: 'var(--border)', color: 'var(--text-tertiary)', Icon: CheckCircle2, tag: 'No requirement' }
                        : { bg: 'var(--bg-alt)', border: 'var(--border-strong)', color: 'var(--text-secondary)', Icon: HelpCircle, tag: 'Unknown' };

                    const actualText = c.actual !== null && c.actual !== undefined && c.actual !== ''
                      ? String(c.actual)
                      : 'Not set in profile';
                    const requiredText = Array.isArray(c.required)
                      ? (c.required.length ? c.required.join(', ') : 'No requirement')
                      : (c.required !== null && c.required !== undefined ? String(c.required) : 'No requirement');

                    return (
                      <div key={key} style={{
                        background: palette.bg, border: `1px solid ${palette.border}`,
                        borderRadius: 'var(--r-md)', padding: 12,
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <palette.Icon size={15} color={palette.color} /> {label}
                          </span>
                          <span style={{ fontSize: 11, fontWeight: 700, color: palette.color, textTransform: 'uppercase' }}>
                            {palette.tag}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                          <div><strong>Required:</strong> {requiredText}</div>
                          <div><strong>Your Profile:</strong> {actualText}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>

            {/* Rounds Timeline */}
            <div style={{ marginBottom: 20 }}>
              <h3 style={{ margin: '0 0 10px', fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                Selection Rounds
              </h3>
              {(detailDrive.rounds_json || []).length === 0 ? (
                <p style={{ fontSize: 13, color: 'var(--text-tertiary)', margin: '0 0 10px' }}>No rounds added yet.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 10 }}>
                  {detailDrive.rounds_json.map((r, idx) => (
                    <div key={idx} style={{
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap',
                      background: 'var(--bg-alt)', border: '1px solid var(--border)', borderRadius: 'var(--r-sm)', padding: '8px 12px',
                    }}>
                      <div>
                        <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>{r.name}</div>
                        {r.date && <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)', fontFamily: 'var(--font-mono)' }}>{formatDateIST(r.date)}</div>}
                      </div>
                      <select
                        aria-label={`Round ${r.name} status`}
                        value={r.status || 'pending'}
                        onChange={(e) => handleToggleRoundStatus(idx, e.target.value)}
                        style={{
                          background: 'var(--surface)', border: '1px solid var(--border-strong)',
                          borderRadius: 'var(--r-pill)', padding: '4px 10px', fontSize: 12, fontWeight: 600, color: 'var(--text-primary)',
                        }}
                      >
                        {ROUND_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                      </select>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleAddRound} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <Input placeholder="Add round (e.g. Technical Interview)" value={newRoundName} onChange={(e) => setNewRoundName(e.target.value)} containerStyle={{ flex: '2 1 180px' }} />
                <Input type="date" value={newRoundDate} onChange={(e) => setNewRoundDate(e.target.value)} containerStyle={{ flex: '1 1 130px' }} />
                <Btn type="submit" size="sm" variant="secondary"><Plus size={13} /> Add Round</Btn>
              </form>
            </div>

            {/* Notes */}
            <div style={{ marginBottom: 16 }}>
              <Textarea
                label="Notes"
                placeholder="Preparation topics, recruiter contacts, instructions..."
                value={detailNotes}
                onChange={(e) => setDetailNotes(e.target.value)}
                style={{ minHeight: 80, fontFamily: 'var(--font-body)' }}
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Btn size="xs" variant="ghost" onClick={() => openEditModal(detailDrive)}>
                    <Edit3 size={13} /> Edit Full Drive
                  </Btn>
                  <Btn size="xs" variant="danger" onClick={() => handleDeleteDrive(detailDrive)}>
                    <Trash2 size={13} /> Delete
                  </Btn>
                </div>
                <Btn size="sm" loading={savingNotes} onClick={handleSaveNotes}>
                  <Save size={13} /> Save Notes
                </Btn>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
