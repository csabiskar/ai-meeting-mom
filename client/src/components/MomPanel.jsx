import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import ConfirmDialog from './ConfirmDialog.jsx';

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
  const [actionError, setActionError] = useState('');
  const [savedNotice, setSavedNotice] = useState('');
  const [confirmKind, setConfirmKind] = useState(null); // 'finalize' | 'regenerate' | null

  useEffect(() => {
    setDraft(mom ? toEditableDraft(mom) : null);
  }, [mom]);

  if (!['Generating MoM', 'Completed', 'Failed'].includes(status)) {
    return null;
  }

  async function handleRetry() {
    setActionError('');
    try {
      await api.generateMom(meeting._id);
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function confirmRegenerate() {
    setConfirmKind(null);
    setActionError('');
    setSavedNotice('');
    try {
      await api.generateMom(meeting._id);
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    setActionError('');
    setSavedNotice('');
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
      setSavedNotice('Minutes saved.');
    } catch (err) {
      setActionError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function confirmFinalize() {
    setConfirmKind(null);
    setActionError('');
    setSavedNotice('');
    try {
      const res = await api.finalizeMom(meeting._id);
      onMomUpdated(res.mom);
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function handleToggleDone(item) {
    setActionError('');
    try {
      const res = await api.toggleActionItem(meeting._id, item._id, !item.completed);
      onMomUpdated(res.mom);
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

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-slate-900">Minutes of Meeting</h2>
        {mom?.isFinalized && (
          <span className="rounded-full bg-blue-50 border border-blue-200 px-3 py-0.5 text-xs font-medium text-blue-700">
            Finalized
          </span>
        )}
      </div>

      {status === 'Generating MoM' && (
        <div className="flex items-center gap-3 rounded-xl bg-blue-50 px-4 py-3 text-sm text-blue-800">
          <span className="h-4 w-4 animate-spin motion-reduce:animate-none rounded-full border-2 border-blue-600 border-t-transparent" />
          <span>Generating minutes...</span>
        </div>
      )}

      {status === 'Failed' && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex flex-wrap items-center justify-between gap-3">
          <span>{failureReason || 'Failed to generate Minutes of Meeting'}</span>
          {isOrganizer && (
            <button
              type="button"
              onClick={handleRetry}
              className="min-h-[40px] rounded-xl bg-red-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              Retry generation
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
          className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
        >
          {actionError}
        </div>
      )}

      {momError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
        >
          {momError}
        </div>
      )}

      {savedNotice && (
        <div
          role="status"
          className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-sm text-blue-800"
        >
          {savedNotice}
        </div>
      )}

      {status === 'Completed' && !noSpeechDetected && isParticipant && !mom?.isFinalized && (
        <p className="text-sm text-slate-600">
          The minutes will be available once the organizer finalizes them.
        </p>
      )}

      {status === 'Completed' && !noSpeechDetected && loadingMom && (
        <p className="text-sm text-slate-500">Loading minutes...</p>
      )}

      {status === 'Completed' && !noSpeechDetected && mom && isOrganizer && !mom.isFinalized && draft && (
        <form onSubmit={handleSave} className="space-y-5">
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
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700">Key Discussion Points</span>
              <button
                type="button"
                onClick={() => addListItem('keyDiscussionPoints')}
                className="min-h-[40px] px-2 text-xs font-medium text-blue-600 hover:underline"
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
                    className="min-h-[40px] flex-1 rounded-xl border border-slate-300 px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => removeListItem('keyDiscussionPoints', idx)}
                    className="min-h-[40px] rounded-xl border border-slate-300 px-3 py-1 text-xs text-slate-600 hover:bg-slate-100"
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
                className="min-h-[40px] px-2 text-xs font-medium text-blue-600 hover:underline"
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
                    className="min-h-[40px] flex-1 rounded-xl border border-slate-300 px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => removeListItem('decisions', idx)}
                    className="min-h-[40px] rounded-xl border border-slate-300 px-3 py-1 text-xs text-slate-600 hover:bg-slate-100"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700">Action Items</span>
              <button
                type="button"
                onClick={addActionItem}
                className="min-h-[40px] px-2 text-xs font-medium text-blue-600 hover:underline"
              >
                + Add action item
              </button>
            </div>
            <div className="mt-2 space-y-3">
              {draft.actionItems.map((item, idx) => (
                <div key={item._id || idx} className="rounded-xl border border-slate-200 p-3 space-y-2">
                  <div className="grid gap-2 sm:grid-cols-3">
                    <input
                      type="text"
                      aria-label={`Action item task ${idx + 1}`}
                      placeholder="Task description"
                      value={item.task}
                      onChange={(e) => updateActionItem(idx, 'task', e.target.value)}
                      className="min-h-[40px] sm:col-span-2 rounded-xl border border-slate-300 px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    />
                    <input
                      type="text"
                      aria-label={`Action item due date ${idx + 1}`}
                      placeholder="Due date (optional)"
                      value={item.dueDate}
                      onChange={(e) => updateActionItem(idx, 'dueDate', e.target.value)}
                      className="min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={`Action item owner ${idx + 1}`}
                        value={item.ownerUserId}
                        onChange={(e) => updateActionItem(idx, 'ownerUserId', e.target.value)}
                        className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        <option value="">Unassigned</option>
                        {members.map((m) => (
                          <option key={m._id} value={m._id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                      {!item.ownerUserId && (
                        <span className="rounded-full bg-slate-100 border border-slate-300 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                          No owner — cannot be marked Done
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeActionItem(idx)}
                      className="min-h-[40px] rounded-xl border border-slate-300 px-3 py-1 text-xs text-slate-600 hover:bg-slate-100"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmKind('finalize')}
              className="min-h-[42px] rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              Finalize
            </button>
            <button
              type="button"
              onClick={() => setConfirmKind('regenerate')}
              className="min-h-[42px] rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              Regenerate
            </button>
          </div>
        </form>
      )}

      {status === 'Completed' &&
        !noSpeechDetected &&
        mom &&
        (mom.isFinalized || !isOrganizer) &&
        (!isParticipant || mom.isFinalized) && (
          <div className="space-y-5">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Summary
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-800">{mom.summary}</p>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Key Discussion Points
              </h3>
              {mom.keyDiscussionPoints.length === 0 ? (
                <p className="mt-1 text-sm text-slate-500">None recorded.</p>
              ) : (
                <ul className="mt-1.5 list-disc list-inside space-y-1 text-sm text-slate-800">
                  {mom.keyDiscussionPoints.map((pt, idx) => (
                    <li key={idx}>{pt}</li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Decisions
              </h3>
              {mom.decisions.length === 0 ? (
                <p className="mt-1 text-sm text-slate-500">None recorded.</p>
              ) : (
                <ul className="mt-1.5 list-disc list-inside space-y-1 text-sm text-slate-800">
                  {mom.decisions.map((dec, idx) => (
                    <li key={idx}>{dec}</li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Action Items
              </h3>
              {mom.actionItems.length === 0 ? (
                <p className="mt-1 text-sm text-slate-500">No action items.</p>
              ) : (
                <div className="mt-2 space-y-2.5">
                  {mom.actionItems.map((item) => {
                    const isOwner =
                      mom.isFinalized && item.ownerUserId && item.ownerUserId === user._id;
                    return (
                      <div
                        key={item._id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
                      >
                        <div>
                          <p
                            className={
                              item.completed ? 'line-through text-slate-400' : 'text-slate-900'
                            }
                          >
                            {item.task}
                          </p>
                          <p className="text-xs text-slate-500">
                            Owner: {item.owner || 'Unassigned'}
                            {item.dueDate ? ` · Due: ${item.dueDate}` : ''}
                            {item.completed ? ' · Done' : ''}
                          </p>
                        </div>

                        {isOwner && (
                          <label className="min-h-[40px] inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(item.completed)}
                              onChange={() => handleToggleDone(item)}
                              className="h-4 w-4 rounded text-blue-600 focus:ring-blue-500"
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
  );
}
