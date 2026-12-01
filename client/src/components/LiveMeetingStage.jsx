import { useState } from 'react';
import {
  FileText,
  LogOut,
  MessageSquareText,
  Mic,
  MicOff,
  PhoneOff,
  Users,
  X,
} from 'lucide-react';
import { useElapsedTime } from '../hooks/useElapsedTime.js';
import ParticipantTile from './ParticipantTile.jsx';
import ConnectionBanner from './ConnectionBanner.jsx';
import TranscriptPanel from './TranscriptPanel.jsx';
import PeoplePanel from './PeoplePanel.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';

export default function LiveMeetingStage({
  meeting,
  user,
  isOrganizer,
  startedAt,
  connectionState,
  isCapturing,
  activeSpeaker,
  speakerMap,
  segments,
  partials,
  notice,
  sttError,
  micError,
  meetingError,
  momAvailable,
  onToggleMic,
  onEndMeeting,
  onLeaveMeeting,
  onMapSpeaker,
}) {
  // Desktop opens Transcript by default; mobile starts collapsed so tiles are visible first.
  const [openPanel, setOpenPanel] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth >= 768 ? 'transcript' : null
  );
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);

  const elapsed = useElapsedTime(startedAt || meeting.startedAt, true);

  function togglePanel(tab) {
    setOpenPanel((prev) => (prev === tab ? null : tab));
  }

  const people = [
    meeting.organizer ? { ...meeting.organizer, isOrganizer: true } : null,
    ...(meeting.participants || []).map((p) => ({ ...p, isOrganizer: false })),
  ].filter(Boolean);

  function isMemberActive(memberId) {
    if (!activeSpeaker) return false;
    return speakerMap?.[activeSpeaker]?.userId === memberId;
  }

  const unmappedLabels = Array.from(
    new Set([
      ...segments.map((s) => s.speakerLabel),
      ...Object.values(partials).map((p) => p.speakerLabel),
      activeSpeaker,
    ])
  )
    .filter((label) => Boolean(label) && label !== 'PENDING' && !speakerMap?.[label]?.userId)
    .sort();

  const connLabel =
    connectionState === 'connected'
      ? 'Connected'
      : connectionState === 'reconnecting'
      ? 'Reconnecting...'
      : 'Disconnected';

  const connDot =
    connectionState === 'connected'
      ? 'bg-emerald-400'
      : connectionState === 'reconnecting'
      ? 'bg-amber-400 animate-pulse motion-reduce:animate-none'
      : 'bg-red-500';

  return (
    <div className="h-dvh bg-neutral-950 text-white flex flex-col overflow-hidden">
      {/* Top bar */}
      <header className="shrink-0 border-b border-neutral-800 px-4 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="truncate text-sm sm:text-base font-semibold text-white" title={meeting.title}>
            {meeting.title}
          </h1>
          <span className="shrink-0 inline-flex items-center gap-1.5 rounded-full border border-red-500/40 bg-red-500/20 px-2.5 py-0.5 text-xs font-medium text-red-200 tabular-nums">
            <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse motion-reduce:animate-none" />
            Live · {elapsed}
          </span>
        </div>

        <div className="shrink-0 flex items-center gap-2 text-xs text-neutral-300">
          <span className={`h-2 w-2 rounded-full ${connDot}`} aria-hidden="true" />
          <span className="hidden min-[420px]:inline">{connLabel}</span>
        </div>
      </header>

      {(connectionState !== 'connected' || notice || sttError || micError || meetingError) && (
        <div className="shrink-0 px-4 pt-2">
          <ConnectionBanner
            connectionState={connectionState}
            notice={notice}
            sttError={sttError}
            micError={micError}
            meetingError={meetingError}
          />
        </div>
      )}

      {/* Stage + side panel */}
      <div className="flex-1 min-h-0 flex gap-4 p-3 sm:p-4 overflow-hidden">
        <main className="flex-1 min-w-0 overflow-y-auto">
          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {people.map((person) => (
              <ParticipantTile
                key={person._id}
                name={person.name}
                isOrganizer={person.isOrganizer}
                isYou={person._id === user._id}
                isActive={isMemberActive(person._id)}
              />
            ))}

            {unmappedLabels.map((label) => (
              <ParticipantTile
                key={`speaker-${label}`}
                name={`Speaker ${label}`}
                neutral
                isActive={activeSpeaker === label}
              />
            ))}
          </div>
        </main>

        {openPanel && (
          <aside className="fixed inset-0 z-40 flex flex-col bg-white text-slate-900 md:static md:z-auto md:w-96 md:shrink-0 md:rounded-lg md:border md:border-slate-200 md:shadow-lg overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2.5">
              <div className="flex items-center gap-1">
                {[
                  { id: 'transcript', label: 'Transcript' },
                  { id: 'people', label: 'People' },
                  { id: 'minutes', label: 'Minutes' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setOpenPanel(tab.id)}
                    className={`min-h-[40px] sm:min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                      openPanel === tab.id
                        ? 'bg-blue-50 text-blue-700'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setOpenPanel(null)}
                aria-label="Close panel"
                title="Close panel"
                className="inline-flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 min-h-0 p-4 overflow-y-auto">
              {openPanel === 'transcript' && (
                <TranscriptPanel
                  segments={segments}
                  partials={partials}
                  speakerMap={speakerMap}
                  isOrganizer={isOrganizer}
                  members={people}
                  onMapSpeaker={onMapSpeaker}
                  showUnmappedHint
                />
              )}
              {openPanel === 'people' && (
                <PeoplePanel
                  meeting={meeting}
                  isOrganizer={isOrganizer}
                  segments={segments}
                  partials={partials}
                  speakerMap={speakerMap}
                  onMapSpeaker={onMapSpeaker}
                />
              )}
              {openPanel === 'minutes' && (
                <p className="text-sm text-slate-600">
                  Minutes will be generated when the meeting ends.
                </p>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Floating control bar */}
      <footer className="shrink-0 pb-4 px-3 flex justify-center">
        <div className="inline-flex items-center gap-1.5 sm:gap-2 rounded-full border border-neutral-800 bg-neutral-900/95 px-3 py-1.5 shadow-lg">
          {isOrganizer ? (
            <button
              type="button"
              onClick={onToggleMic}
              aria-label={isCapturing ? 'Stop microphone' : 'Resume microphone'}
              title={isCapturing ? 'Microphone on (click to mute)' : 'Microphone off (resume)'}
              className={`min-h-[40px] sm:min-h-[36px] min-w-[40px] inline-flex items-center justify-center gap-2 rounded-full px-3 text-xs sm:text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                isCapturing
                  ? 'bg-neutral-800 text-neutral-100 hover:bg-neutral-700'
                  : 'bg-neutral-800 text-neutral-300 border border-neutral-700 hover:bg-neutral-700'
              }`}
            >
              {isCapturing ? (
                <>
                  <Mic className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  <span className="hidden sm:inline">Microphone on</span>
                </>
              ) : (
                <>
                  <MicOff className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                  <span className="hidden sm:inline">Resume mic</span>
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              disabled
              aria-label="View only"
              title="View only"
              className="min-h-[40px] sm:min-h-[36px] min-w-[40px] inline-flex items-center justify-center gap-2 rounded-full bg-neutral-800/60 px-3 text-xs sm:text-sm text-neutral-400 opacity-60 cursor-not-allowed"
            >
              <MicOff className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">View only</span>
            </button>
          )}

          {[
            { id: 'transcript', label: 'Transcript', Icon: MessageSquareText },
            { id: 'people', label: 'People', Icon: Users },
            { id: 'minutes', label: 'Minutes', Icon: FileText, dot: momAvailable },
          ].map(({ id, label, Icon, dot }) => {
            const active = openPanel === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => togglePanel(id)}
                aria-label={label}
                title={label}
                aria-pressed={active}
                className={`relative min-h-[40px] sm:min-h-[36px] min-w-[40px] inline-flex items-center justify-center gap-2 rounded-full px-3 text-xs sm:text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'bg-neutral-800 text-neutral-200 hover:bg-neutral-700'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">{label}</span>
                {dot && (
                  <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-blue-400" />
                )}
              </button>
            );
          })}

          {isOrganizer ? (
            <button
              type="button"
              onClick={() => setConfirmEndOpen(true)}
              aria-label="End meeting"
              title="End meeting"
              className="min-h-[40px] sm:min-h-[36px] min-w-[40px] inline-flex items-center justify-center gap-2 rounded-full bg-red-600 px-3.5 text-xs sm:text-sm font-medium text-white transition-colors duration-150 hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              <PhoneOff className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">End meeting</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onLeaveMeeting}
              aria-label="Leave meeting"
              title="Leave meeting"
              className="min-h-[40px] sm:min-h-[36px] min-w-[40px] inline-flex items-center justify-center gap-2 rounded-full bg-neutral-800 px-3.5 text-xs sm:text-sm font-medium text-neutral-200 transition-colors duration-150 hover:bg-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Leave</span>
            </button>
          )}
        </div>
      </footer>

      <ConfirmDialog
        open={confirmEndOpen}
        title="End meeting?"
        message="This stops live transcription for everyone and generates the meeting minutes."
        confirmLabel="End meeting"
        onConfirm={() => {
          setConfirmEndOpen(false);
          onEndMeeting();
        }}
        onCancel={() => setConfirmEndOpen(false)}
      />
    </div>
  );
}
