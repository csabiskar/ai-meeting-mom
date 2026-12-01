import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Clock } from 'lucide-react';
import { formatDuration } from '../hooks/useElapsedTime.js';
import { formatDateTime } from '../utils/formatDateTime.js';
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
    <div className="min-h-screen bg-slate-50 print:min-h-0 print:bg-white">
      <Navbar />

      <main className="mx-auto max-w-6xl p-4 sm:p-6 space-y-5 print:max-w-none print:p-0 print:space-y-0">
        <div className="no-print rounded-lg border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-slate-500">
                Meeting ended
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-semibold text-slate-900">{meeting.title}</h1>
                <StatusBadge status={status} />
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 tabular-nums">
                <span>{formatDateTime(meeting.scheduledAt)}</span>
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
              className="btn-secondary"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to meetings
            </Link>
          </div>

          <div className="flex items-center gap-1 border-t border-slate-200 pt-3">
            {[
              { id: 'minutes', label: 'Minutes' },
              { id: 'transcript', label: 'Transcript' },
              { id: 'people', label: 'People' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`min-h-[36px] rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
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

        <div className="no-print">
          <ConnectionBanner
            connectionState={connectionState}
            notice={notice}
            sttError={sttError}
            meetingError={meetingError}
          />
        </div>

        {tab === 'minutes' && (
          <div className="mx-auto max-w-[44rem] print:max-w-none">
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
          <div className="no-print mx-auto max-w-[44rem] rounded-lg border border-slate-200 bg-white p-5 sm:p-6 max-h-[36rem] flex flex-col">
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
          <div className="no-print mx-auto max-w-[44rem] rounded-lg border border-slate-200 bg-white p-5 sm:p-6">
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
