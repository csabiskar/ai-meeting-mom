import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Clock } from 'lucide-react';
import { formatDuration } from '../hooks/useElapsedTime.js';
import Navbar from './Navbar.jsx';
import StatusBadge from './StatusBadge.jsx';
import ConnectionBanner from './ConnectionBanner.jsx';
import MomPanel from './MomPanel.jsx';
import TranscriptPanel from './TranscriptPanel.jsx';
import PeoplePanel from './PeoplePanel.jsx';

export default function PostMeetingView({
  meeting,
  user,
  isOrganizer,
  status,
  startedAt,
  endedAt,
  noSpeechDetected,
  failureReason,
  mom,
  loadingMom,
  momError,
  segments,
  speakerMap,
  connectionState,
  notice,
  sttError,
  meetingError,
  onMomUpdated,
  onMapSpeaker,
}) {
  const [tab, setTab] = useState('minutes');

  const startMs = startedAt ? new Date(startedAt).getTime() : NaN;
  const endMs = endedAt ? new Date(endedAt).getTime() : NaN;
  const durationText =
    !Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs
      ? formatDuration(endMs - startMs)
      : null;

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />

      <main className="mx-auto max-w-5xl p-4 sm:p-6 space-y-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Meeting ended
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-bold text-slate-900">{meeting.title}</h1>
                <StatusBadge status={status} />
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                <span>{new Date(meeting.scheduledAt).toLocaleString()}</span>
                {durationText && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    Duration: {durationText}
                  </span>
                )}
              </div>
              {meeting.agenda && <p className="text-sm text-slate-600">{meeting.agenda}</p>}
            </div>

            <Link
              to="/"
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to home
            </Link>
          </div>

          <div className="flex items-center gap-1 border-t border-slate-100 pt-4">
            {[
              { id: 'minutes', label: 'Minutes' },
              { id: 'transcript', label: 'Transcript' },
              { id: 'people', label: 'People' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`min-h-[40px] rounded-xl px-4 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  tab === item.id
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <ConnectionBanner
          connectionState={connectionState}
          notice={notice}
          sttError={sttError}
          meetingError={meetingError}
        />

        {tab === 'minutes' && (
          <div className="mx-auto max-w-3xl">
            <MomPanel
              meeting={meeting}
              user={user}
              status={status}
              noSpeechDetected={noSpeechDetected}
              failureReason={failureReason}
              mom={mom}
              loadingMom={loadingMom}
              momError={momError}
              onMomUpdated={onMomUpdated}
            />
          </div>
        )}

        {tab === 'transcript' && (
          <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm max-h-[36rem] flex flex-col">
            <TranscriptPanel
              segments={segments}
              partials={{}}
              speakerMap={speakerMap}
              isOrganizer={isOrganizer}
              members={[
                meeting.organizer ? { ...meeting.organizer, isOrganizer: true } : null,
                ...(meeting.participants || []).map((p) => ({ ...p, isOrganizer: false })),
              ].filter(Boolean)}
              onMapSpeaker={onMapSpeaker}
            />
          </div>
        )}

        {tab === 'people' && (
          <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <PeoplePanel
              meeting={meeting}
              isOrganizer={isOrganizer}
              segments={segments}
              partials={{}}
              speakerMap={speakerMap}
              onMapSpeaker={onMapSpeaker}
            />
          </div>
        )}
      </main>
    </div>
  );
}
