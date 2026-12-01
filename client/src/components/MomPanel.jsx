import { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { api } from '../api/client.js';
import { formatDateTime } from '../utils/formatDateTime.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import { showToast } from './Toast.jsx';

function toEditableDraft(mom) {
  return {
    summary: mom.summary || '',
    keyDiscussionPoints: [...(mom.keyDiscussionPoints || [])],
    decisions: [...(mom.decisions || [])],
    actionItems: (mom.actionItems || []).map((item) => ({
      _id: item._id,
      task: item.task || '',
      ownerUserId: item.ownerUserId || '',
      dueDate: item.dueDate || '',
    })),
  };
}

function MomSkeleton() {
  return (
    <div className="space-y-5 animate-pulse motion-reduce:animate-none" aria-hidden="true">
      <div className="space-y-2">
        <div className="h-3 w-20 rounded bg-slate-200" />
        <div className="h-4 w-full rounded bg-slate-100" />
        <div className="h-4 w-5/6 rounded bg-slate-100" />
      </div>
      <div className="space-y-2">
        <div className="h-3 w-36 rounded bg-slate-200" />
        <div className="h-4 w-4/5 rounded bg-slate-100" />
        <div className="h-4 w-3/4 rounded bg-slate-100" />
      </div>
      <div className="space-y-2">
        <div className="h-3 w-24 rounded bg-slate-200" />
        <div className="h-4 w-2/3 rounded bg-slate-100" />
      </div>
    </div>
  );
}

export default function MomPanel({
  meeting,
  user,
  status,
  noSpeechDetected,
  failureReason,
  mom,
  loadingMom,
  momError,
  onMomUpdated,
}) {
  const isOrganizer = meeting.organizer?._id === user._id;
  const isParticipant = user.role === 'participant';
  const members = [meeting.organizer, ...(meeting.participants || [])].filter(Boolean);

  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [actionError, setActionError] = useState('');
  const [confirmKind, setConfirmKind] = useState(null); // 'finalize' | 'regenerate' | null

  useEffect(() => {
    setDraft(mom ? toEditableDraft(mom) : null);
  }, [mom]);

  if (!['Generating MoM', 'Completed', 'Failed'].includes(status)) {
    return null;
  }

  async function handleRetry() {
    setRetrying(true);
    setActionError('');
    try {
      await api.generateMom(meeting._id);
    } catch (err) {
      setActionError(err.message);
    } finally {
      setRetrying(false);
    }
  }

  async function confirmRegenerate() {
    setConfirmKind(null);
    setRegenerating(true);
    setActionError('');
    try {
      await api.generateMom(meeting._id);
    } catch (err) {
      setActionError(err.message);
    } finally {
      setRegenerating(false);
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    setActionError('');
    try {
      const payload = {
        summary: draft.summary,
        keyDiscussionPoints: draft.keyDiscussionPoints.map((s) => s.trim()).filter(Boolean),
        decisions: draft.decisions.map((s) => s.trim()).filter(Boolean),
        actionItems: draft.actionItems
          .filter((item) => item.task.trim())
          .map((item) => ({
            ...(item._id ? { _id: item._id } : {}),
            task: item.task.trim(),
            ownerUserId: item.ownerUserId || null,
            dueDate: item.dueDate.trim() || null,
          })),
      };
      const res = await api.updateMom(meeting._id, payload);
      onMomUpdated(res.mom);
      showToast('Saved');
    } catch (err) {
      setActionError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function confirmFinalize() {
    setConfirmKind(null);
    setFinalizing(true);
    setActionError('');
    try {
      const res = await api.finalizeMom(meeting._id);
      onMomUpdated(res.mom);
      showToast('Finalized');
    } catch (err) {
      setActionError(err.message);
    } finally {
      setFinalizing(false);
    }
  }

  async function handleToggleDone(item) {
    setActionError('');
    try {
      const nextDone = !item.completed;
      const res = await api.toggleActionItem(meeting._id, item._id, nextDone);
      onMomUpdated(res.mom);
      if (nextDone) showToast('Marked done');
    } catch (err) {
      setActionError(err.message);
    }
  }

  function updateListItem(field, index, value) {
    setDraft((prev) => {
      const next = [...prev[field]];
      next[index] = value;
      return { ...prev, [field]: next };
    });
  }

  function addListItem(field) {
    setDraft((prev) => ({ ...prev, [field]: [...prev[field], ''] }));
  }

  function removeListItem(field, index) {
    setDraft((prev) => ({ ...prev, [field]: prev[field].filter((_, i) => i !== index) }));
  }

  function updateActionItem(index, key, value) {
    setDraft((prev) => {
      const next = [...prev.actionItems];
      next[index] = { ...next[index], [key]: value };
      return { ...prev, actionItems: next };
    });
  }

  function addActionItem() {
    setDraft((prev) => ({
      ...prev,
      actionItems: [...prev.actionItems, { task: '', ownerUserId: '', dueDate: '' }],
    }));
  }

  function removeActionItem(index) {
    setDraft((prev) => ({
      ...prev,
      actionItems: prev.actionItems.filter((_, i) => i !== index),
    }));
  }

  const canExportPdf =
    status === 'Completed' && !noSpeechDetected && Boolean(mom) && (!isParticipant || Boolean(mom?.isFinalized));

  function handleExportPdf() {
    const previousTitle = document.title;
    document.title = `${meeting.title} - Minutes`;
    const restoreTitle = () => {
      document.title = previousTitle;
      window.removeEventListener('afterprint', restoreTitle);
    };
    window.addEventListener('afterprint', restoreTitle);
    window.print();
  }

  const participantNames = (meeting.participants || []).map((p) => p.name).join(', ') || 'None';

  return (
    <>
      <section className="no-print rounded-lg border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-semibold text-slate-900">Minutes of meeting</h2>
            {mom?.isFinalized && (
              <span className="rounded-full bg-green-50 border border-green-200 px-2.5 py-0.5 text-xs font-medium text-green-700">
                Finalized
              </span>
            )}
          </div>
          {canExportPdf && (
            <button type="button" onClick={handleExportPdf} className="btn-secondary">
              <Printer className="h-4 w-4" aria-hidden="true" />
              Export PDF
            </button>
          )}
        </div>

      {status === 'Generating MoM' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-sm text-blue-800">
            <span className="h-4 w-4 animate-spin motion-reduce:animate-none rounded-full border-2 border-blue-600 border-t-transparent" />
            <span>Generating minutes from transcript...</span>
          </div>
          <MomSkeleton />
        </div>
      )}

      {status === 'Failed' && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex flex-wrap items-center justify-between gap-3">
          <span>{failureReason || 'Failed to generate minutes of meeting.'}</span>
          {isOrganizer && (
            <button
              type="button"
              disabled={retrying}
              onClick={handleRetry}
              className="btn-danger"
            >
              {retrying ? 'Retrying...' : 'Retry generation'}
            </button>
          )}
        </div>
      )}

      {status === 'Completed' && noSpeechDetected && (
        <p className="text-sm text-slate-600">
          No speech was detected, so no minutes were generated.
        </p>
      )}

      {actionError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
        >
          {actionError}
        </div>
      )}

      {momError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
        >
          {momError}
        </div>
      )}

      {status === 'Completed' && !noSpeechDetected && isParticipant && !mom?.isFinalized && (
        <p className="text-sm text-slate-600">
          Minutes will appear here once the organizer finalizes them.
        </p>
      )}

      {status === 'Completed' && !noSpeechDetected && loadingMom && <MomSkeleton />}

      {status === 'Completed' && !noSpeechDetected && mom && isOrganizer && !mom.isFinalized && draft && (
        <form onSubmit={handleSave} className="space-y-6">
          <div>
            <label htmlFor="mom-summary" className="block text-sm font-medium text-slate-700">
              Summary
            </label>
            <textarea
              id="mom-summary"
              rows={3}
              required
              value={draft.summary}
              onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
              className="input-field mt-1.5 min-h-[88px] py-2"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700">Key discussion points</span>
              <button
                type="button"
                onClick={() => addListItem('keyDiscussionPoints')}
                className="btn-ghost text-xs text-blue-600 hover:text-blue-700"
              >
                + Add point
              </button>
            </div>
            <div className="mt-2 space-y-2">
              {draft.keyDiscussionPoints.map((point, idx) => (
                <div key={idx} className="flex gap-2">
                  <input
                    type="text"
                    aria-label={`Discussion point ${idx + 1}`}
                    value={point}
                    onChange={(e) => updateListItem('keyDiscussionPoints', idx, e.target.value)}
                    className="input-field flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => removeListItem('keyDiscussionPoints', idx)}
                    className="btn-secondary shrink-0 text-xs"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700">Decisions</span>
              <button
                type="button"
                onClick={() => addListItem('decisions')}
                className="btn-ghost text-xs text-blue-600 hover:text-blue-700"
              >
                + Add decision
              </button>
            </div>
            <div className="mt-2 space-y-2">
              {draft.decisions.map((dec, idx) => (
                <div key={idx} className="flex gap-2">
                  <input
                    type="text"
                    aria-label={`Decision ${idx + 1}`}
                    value={dec}
                    onChange={(e) => updateListItem('decisions', idx, e.target.value)}
                    className="input-field flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => removeListItem('decisions', idx)}
                    className="btn-secondary shrink-0 text-xs"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700">Action items</span>
              <button
                type="button"
                onClick={addActionItem}
                className="btn-ghost text-xs text-blue-600 hover:text-blue-700"
              >
                + Add action item
              </button>
            </div>
            <div className="mt-2 divide-y divide-slate-200 border-t border-b border-slate-200">
              {draft.actionItems.map((item, idx) => (
                <div key={item._id || idx} className="py-3 space-y-2">
                  <div className="grid gap-2 sm:grid-cols-3">
                    <input
                      type="text"
                      aria-label={`Action item task ${idx + 1}`}
                      placeholder="Task description"
                      value={item.task}
                      onChange={(e) => updateActionItem(idx, 'task', e.target.value)}
                      className="input-field sm:col-span-2"
                    />
                    <input
                      type="text"
                      aria-label={`Action item due date ${idx + 1}`}
                      placeholder="Due date (optional)"
                      value={item.dueDate}
                      onChange={(e) => updateActionItem(idx, 'dueDate', e.target.value)}
                      className="input-field"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={`Action item owner ${idx + 1}`}
                        value={item.ownerUserId}
                        onChange={(e) => updateActionItem(idx, 'ownerUserId', e.target.value)}
                        className="input-field w-auto"
                      >
                        <option value="">Unassigned</option>
                        {members.map((m) => (
                          <option key={m._id} value={m._id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                      {!item.ownerUserId && (
                        <span className="rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                          Needs an owner to mark done
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeActionItem(idx)}
                      className="btn-ghost text-xs text-slate-600"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
              {draft.actionItems.length === 0 && (
                <p className="py-3 text-sm text-slate-500">No action items.</p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="submit"
              disabled={saving || finalizing || regenerating}
              className="btn-secondary"
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
            <button
              type="button"
              disabled={saving || finalizing || regenerating}
              onClick={() => setConfirmKind('finalize')}
              className="btn-primary"
            >
              {finalizing ? 'Finalizing...' : 'Finalize'}
            </button>
            <button
              type="button"
              disabled={saving || finalizing || regenerating}
              onClick={() => setConfirmKind('regenerate')}
              className="btn-ghost"
            >
              {regenerating ? 'Regenerating...' : 'Regenerate'}
            </button>
          </div>
        </form>
      )}

      {status === 'Completed' &&
        !noSpeechDetected &&
        mom &&
        (mom.isFinalized || !isOrganizer) &&
        (!isParticipant || mom.isFinalized) && (
          <div className="space-y-6">
            <div>
              <h3 className="text-xs font-medium text-slate-500">Summary</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-800">{mom.summary}</p>
            </div>

            <div>
              <h3 className="text-xs font-medium text-slate-500">Key discussion points</h3>
              {mom.keyDiscussionPoints.length === 0 ? (
                <p className="mt-1 text-sm text-slate-500">None recorded.</p>
              ) : (
                <ul className="mt-1.5 list-disc list-inside space-y-1.5 text-sm text-slate-800">
                  {mom.keyDiscussionPoints.map((pt, idx) => (
                    <li key={idx}>{pt}</li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h3 className="text-xs font-medium text-slate-500">Decisions</h3>
              {mom.decisions.length === 0 ? (
                <p className="mt-1 text-sm text-slate-500">None recorded.</p>
              ) : (
                <ul className="mt-1.5 list-disc list-inside space-y-1.5 text-sm text-slate-800">
                  {mom.decisions.map((dec, idx) => (
                    <li key={idx}>{dec}</li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h3 className="text-xs font-medium text-slate-500">Action items</h3>
              {mom.actionItems.length === 0 ? (
                <p className="mt-1 text-sm text-slate-500">No action items.</p>
              ) : (
                <div className="mt-2 divide-y divide-slate-200 border-t border-b border-slate-200">
                  {mom.actionItems.map((item) => {
                    const isOwner =
                      mom.isFinalized && item.ownerUserId && item.ownerUserId === user._id;
                    return (
                      <div
                        key={item._id}
                        className="flex items-center justify-between gap-3 py-3 text-sm"
                      >
                        <div className="min-w-0">
                          <p
                            className={
                              item.completed ? 'line-through text-slate-400' : 'text-slate-900'
                            }
                          >
                            {item.task}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                            {item.owner || 'Unassigned'}
                            {item.dueDate ? ` · Due ${item.dueDate}` : ''}
                            {item.completed ? ' · Done' : ''}
                          </p>
                        </div>

                        {isOwner && (
                          <label className="min-h-[36px] shrink-0 inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(item.completed)}
                              onChange={() => handleToggleDone(item)}
                              className="h-4 w-4 rounded accent-blue-600 focus:ring-blue-600"
                            />
                            Done
                          </label>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

      <ConfirmDialog
        open={confirmKind === 'finalize'}
        title="Finalize minutes?"
        message="Participants will be able to view these minutes and further edits will be locked."
        confirmLabel="Finalize"
        variant="primary"
        onConfirm={confirmFinalize}
        onCancel={() => setConfirmKind(null)}
      />

      <ConfirmDialog
        open={confirmKind === 'regenerate'}
        title="Regenerate minutes?"
        message="Regenerating from the transcript will overwrite your manual edits."
        confirmLabel="Regenerate"
        variant="danger"
        onConfirm={confirmRegenerate}
        onCancel={() => setConfirmKind(null)}
      />
      </section>

      {canExportPdf && (
        <article className="hidden print-only space-y-5 text-black">
          <header className="border-b border-black pb-3 print-avoid-break">
            <h1 className="text-xl font-bold">{meeting.title}</h1>
            {!mom.isFinalized && (
              <p className="mt-1 text-xs font-bold uppercase tracking-widest">DRAFT</p>
            )}
            <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-xs">
              <div>
                <dt className="inline font-semibold">Date: </dt>
                <dd className="inline">{formatDateTime(meeting.scheduledAt)}</dd>
              </div>
              <div>
                <dt className="inline font-semibold">Status: </dt>
                <dd className="inline">
                  {status} ({mom.isFinalized ? 'Finalized' : 'Draft'})
                </dd>
              </div>
              <div>
                <dt className="inline font-semibold">Organizer: </dt>
                <dd className="inline">{meeting.organizer?.name || 'Unknown'}</dd>
              </div>
              <div>
                <dt className="inline font-semibold">Participants: </dt>
                <dd className="inline">{participantNames}</dd>
              </div>
            </dl>
          </header>

          <section className="space-y-1.5">
            <h2 className="text-sm font-bold uppercase tracking-wide">Summary</h2>
            <p className="leading-relaxed">{mom.summary}</p>
          </section>

          <section className="space-y-1.5">
            <h2 className="text-sm font-bold uppercase tracking-wide">Key discussion points</h2>
            {mom.keyDiscussionPoints.length === 0 ? (
              <p>None recorded.</p>
            ) : (
              <ul className="list-disc pl-5 space-y-1">
                {mom.keyDiscussionPoints.map((pt, idx) => (
                  <li key={idx} className="print-avoid-break">
                    {pt}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-1.5">
            <h2 className="text-sm font-bold uppercase tracking-wide">Decisions</h2>
            {mom.decisions.length === 0 ? (
              <p>None recorded.</p>
            ) : (
              <ul className="list-disc pl-5 space-y-1">
                {mom.decisions.map((dec, idx) => (
                  <li key={idx} className="print-avoid-break">
                    {dec}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-bold uppercase tracking-wide">Action items</h2>
            {mom.actionItems.length === 0 ? (
              <p>No action items.</p>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-black print-avoid-break">
                    <th className="py-1.5 pr-3 font-bold">Task</th>
                    <th className="py-1.5 pr-3 font-bold">Owner</th>
                    <th className="py-1.5 pr-3 font-bold">Due date</th>
                    <th className="py-1.5 font-bold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {mom.actionItems.map((item) => (
                    <tr key={item._id} className="border-b border-neutral-300 print-avoid-break">
                      <td className="py-1.5 pr-3 align-top">{item.task}</td>
                      <td className="py-1.5 pr-3 align-top">{item.owner || 'Unassigned'}</td>
                      <td className="py-1.5 pr-3 align-top">{item.dueDate || '—'}</td>
                      <td className="py-1.5 align-top">{item.completed ? 'Done' : 'Pending'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </article>
      )}
    </>
  );
}
