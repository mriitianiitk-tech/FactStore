import React, { useEffect, useState } from 'react';
import { X, Save, History, Pencil } from 'lucide-react';
import { Doc, Fact, ImportFactInput } from '../types';
import { CATEGORIES } from '../data/sampleFacts';

interface Props {
  open: boolean;
  editingFact: Fact | null;
  revisingFact: Fact | null;
  docs: Doc[];
  onClose: () => void;
  onSubmit: (fact: ImportFactInput, supersedeId: string | null, docId: string | null) => Promise<void>;
}

export const FactFormModal: React.FC<Props> = ({
  open,
  editingFact,
  revisingFact,
  docs,
  onClose,
  onSubmit,
}) => {
  const [entity, setEntity] = useState('');
  const [attribute, setAttribute] = useState('');
  const [valueText, setValueText] = useState('');
  const [valueNum, setValueNum] = useState('');
  const [unit, setUnit] = useState('');
  const [category, setCategory] = useState('Loco Specs');
  const [aliases, setAliases] = useState('');
  const [contextNote, setContextNote] = useState('');
  const [sourceRef, setSourceRef] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [docId, setDocId] = useState<string>('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (editingFact) {
      setEntity(editingFact.entity);
      setAttribute(editingFact.attribute);
      setValueText(editingFact.value_text);
      setValueNum(editingFact.value_num !== null && editingFact.value_num !== undefined ? String(editingFact.value_num) : '');
      setUnit(editingFact.unit || '');
      setCategory(editingFact.category);
      setAliases((editingFact.aliases || []).join(', '));
      setContextNote(editingFact.context_note || '');
      setSourceRef(editingFact.source_ref || '');
      setEffectiveDate(editingFact.effective_date || '');
      setDocId(editingFact.doc_id || '');
    } else if (revisingFact) {
      setEntity(revisingFact.entity);
      setAttribute(revisingFact.attribute);
      setValueText('');
      setValueNum('');
      setUnit(revisingFact.unit || '');
      setCategory(revisingFact.category);
      setAliases((revisingFact.aliases || []).join(', '));
      setContextNote(revisingFact.context_note || '');
      setSourceRef('');
      setEffectiveDate(new Date().toISOString().slice(0, 10));
      setDocId(revisingFact.doc_id || '');
    } else {
      setEntity('');
      setAttribute('');
      setValueText('');
      setValueNum('');
      setUnit('');
      setCategory('Loco Specs');
      setAliases('');
      setContextNote('');
      setSourceRef('');
      setEffectiveDate('');
      setDocId('');
    }
  }, [editingFact, revisingFact, open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!entity.trim() || !attribute.trim() || !valueText.trim()) return;
    setSaving(true);
    try {
      const parsedNum = valueNum.trim() ? Number(valueNum.replace(/,/g, '')) : null;
      await onSubmit(
        {
          entity: entity.trim(),
          attribute: attribute.trim(),
          value_text: valueText.trim(),
          value_num: Number.isFinite(parsedNum) ? parsedNum : null,
          unit: unit.trim() || null,
          category,
          aliases: aliases
            .split(',')
            .map((a) => a.trim())
            .filter(Boolean),
          context_note: contextNote.trim() || null,
          source_ref: sourceRef.trim() || 'Manual entry',
          effective_date: effectiveDate || null,
        },
        revisingFact ? revisingFact.id : null,
        docId || null
      );
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm dark:bg-black/70">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            {editingFact && <Pencil className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />}
            {!editingFact && revisingFact && <History className="h-5 w-5 text-amber-500 dark:text-amber-400" />}
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {editingFact
                ? 'Edit Fact'
                : revisingFact
                ? 'Revise & Supersede Fact'
                : 'Add New Fact'}
            </h2>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="max-h-[80vh] space-y-3.5 overflow-y-auto p-5 text-xs">
          {!editingFact && revisingFact && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
              Superseding <span className="font-semibold">{revisingFact.entity} / {revisingFact.attribute}</span> (previous value: <span className="font-mono">{revisingFact.value_text}</span>). The old record stays in history.
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">Entity *</label>
              <input
                required
                value={entity}
                onChange={(e) => setEntity(e.target.value)}
                placeholder="e.g., BLW Varanasi"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">Attribute *</label>
              <input
                required
                value={attribute}
                onChange={(e) => setAttribute(e.target.value)}
                placeholder="e.g., Total Area"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">Display Value *</label>
              <input
                required
                value={valueText}
                onChange={(e) => setValueText(e.target.value)}
                placeholder="e.g., 4,255 mm"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">Numeric Value</label>
              <input
                value={valueNum}
                onChange={(e) => setValueNum(e.target.value)}
                placeholder="e.g., 4255"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">Unit</label>
              <input
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="e.g., mm, acres"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {CATEGORIES.filter((c) => c !== 'All').map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">Effective Date</label>
              <input
                type="date"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-slate-600 dark:text-slate-400">Doc (optional — auto-created from Entity if blank)</label>
            <select
              value={docId}
              onChange={(e) => setDocId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="">Auto (match Entity name)</option>
              {docs.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-slate-600 dark:text-slate-400">Aliases (comma-separated for instant search)</label>
            <input
              value={aliases}
              onChange={(e) => setAliases(e.target.value)}
              placeholder="e.g., DLW, Bareka, loco height"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">Source Reference</label>
              <input
                value={sourceRef}
                onChange={(e) => setSourceRef(e.target.value)}
                placeholder="e.g., RDSO Mod Sheet MS-2026-04"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-600 dark:text-slate-400">Context Note</label>
              <input
                value={contextNote}
                onChange={(e) => setContextNote(e.target.value)}
                placeholder="e.g., Under tare load"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
            >
              <Save className="h-4 w-4" />
              <span>
                {saving
                  ? 'Saving...'
                  : editingFact
                  ? 'Save Changes'
                  : revisingFact
                  ? 'Save Revision'
                  : 'Save Fact'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
