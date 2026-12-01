import { useEffect, useRef, useState } from 'react';
import { ArrowDown, X } from 'lucide-react';
import Avatar from './Avatar.jsx';

function resolveSpeaker(speakerLabel, speakerMap) {
  if (!speakerLabel || speakerLabel === 'PENDING') {
    return { name: 'Unknown', mapped: false, isUnknown: true };
  }
  const mapped = speakerMap?.[speakerLabel];
  if (mapped?.displayName) {
    return { name: mapped.displayName, mapped: true, isUnknown: false };
  }
  return { name: `Speaker ${speakerLabel}`, mapped: false, isUnknown: false };
}

function formatTurnTime(seg) {
  if (typeof seg.startMs === 'number') {
    const totalSec = Math.max(0, Math.floor(seg.startMs / 1000));
    const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const ss = String(totalSec % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }
  if (seg.createdAt) {
    return new Date(seg.createdAt).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return 'Live';
}

export default function TranscriptPanel({
  segments,
  partials,
  speakerMap,
  isOrganizer = false,
  members = [],
  onMapSpeaker,
  showUnmappedHint = false,
}) {
  const scrollRef = useRef(null);
  const [scrolledUp, setScrolledUp] = useState(false);
  const [openDropdownKey, setOpenDropdownKey] = useState(null);
  const [hintDismissed, setHintDismissed] = useState(false);

  const sortedFinals = [...segments].sort((a, b) => a.turnOrder - b.turnOrder);
  const finalOrders = new Set(sortedFinals.map((seg) => seg.turnOrder));

  const activePartials = Object.values(partials)
    .filter((p) => !finalOrders.has(p.turnOrder))
    .sort((a, b) => a.turnOrder - b.turnOrder);

  const hasUnmappedDetected = [...sortedFinals, ...activePartials].some((turn) => {
    const label = turn.speakerLabel;
    return Boolean(label) && label !== 'PENDING' && !speakerMap?.[label]?.displayName;
  });

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setScrolledUp(distanceFromBottom > 40);
  }

  function jumpToLatest() {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    setScrolledUp(false);
  }

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || scrolledUp) return;
    el.scrollTop = el.scrollHeight;
  }, [segments, partials, scrolledUp]);

  function renderSpeakerHeading(itemKey, speakerLabel, speaker, partialStyle = false) {
    const canMapInline =
      isOrganizer && onMapSpeaker && !speaker.mapped && !speaker.isUnknown && members.length > 0;

    if (!canMapInline) {
      return (
        <span
          className={`font-semibold truncate ${
            partialStyle ? 'text-blue-700' : 'text-slate-900'
          }`}
        >
          {speaker.name}
        </span>
      );
    }

    const isOpen = openDropdownKey === itemKey;
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setOpenDropdownKey(isOpen ? null : itemKey)}
          aria-expanded={isOpen}
          title={`Assign ${speaker.name} to a person`}
          className="rounded-md bg-blue-50 px-1.5 py-0.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          {speaker.name}
        </button>

        {isOpen && (
          <select
            autoFocus
            aria-label={`Who is ${speaker.name}?`}
            defaultValue=""
            onBlur={() => setOpenDropdownKey(null)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpenDropdownKey(null);
            }}
            onChange={(e) => {
              const userId = e.target.value;
              setOpenDropdownKey(null);
              if (!userId) return;
              const member = members.find((m) => m._id === userId);
              onMapSpeaker(speakerLabel, userId, member?.name);
            }}
            className="rounded-lg border border-blue-300 bg-white px-2 py-0.5 text-xs text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <option value="">Assign speaker...</option>
            {members.map((member) => (
              <option key={member._id} value={member._id}>
                {member.name}
                {member.isOrganizer ? ' (Organizer)' : ''}
              </option>
            ))}
          </select>
        )}
      </div>
    );
  }

  return (
    <div className="relative flex h-full flex-col gap-3">
      {showUnmappedHint && isOrganizer && hasUnmappedDetected && !hintDismissed && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
          <span>Voices detected. Click a speaker name to say who it is.</span>
          <button
            type="button"
            onClick={() => setHintDismissed(true)}
            aria-label="Dismiss hint"
            title="Dismiss"
            className="shrink-0 rounded p-0.5 text-blue-700 hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto space-y-4 pr-1"
      >
        {sortedFinals.length === 0 && activePartials.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            No transcript segments yet. Speech will appear here in real time.
          </p>
        ) : (
          <>
            {sortedFinals.map((seg) => {
              const speaker = resolveSpeaker(seg.speakerLabel, speakerMap);
              return (
                <div key={seg.turnOrder} className="flex items-start gap-3">
                  <Avatar name={speaker.name} size="sm" neutral={!speaker.mapped} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      {renderSpeakerHeading(`final-${seg.turnOrder}`, seg.speakerLabel, speaker)}
                      <span className="shrink-0 text-slate-400">{formatTurnTime(seg)}</span>
                    </div>
                    <p className="mt-1 text-sm leading-relaxed text-slate-700">{seg.text}</p>
                  </div>
                </div>
              );
            })}

            {activePartials.map((partial) => {
              const speaker = resolveSpeaker(partial.speakerLabel, speakerMap);
              return (
                <div
                  key={`partial-${partial.turnOrder}`}
                  className="flex items-start gap-3 rounded-xl bg-blue-50/70 p-2.5"
                >
                  <Avatar name={speaker.name} size="sm" neutral={!speaker.mapped} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs">
                      {renderSpeakerHeading(
                        `partial-${partial.turnOrder}`,
                        partial.speakerLabel,
                        speaker,
                        true
                      )}
                      <span
                        aria-label="Transcribing"
                        className="inline-flex items-center gap-0.5 text-blue-500"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-blue-500 animate-bounce motion-reduce:animate-none" />
                        <span className="h-1.5 w-1.5 rounded-full bg-blue-500 animate-bounce [animation-delay:120ms] motion-reduce:animate-none" />
                        <span className="h-1.5 w-1.5 rounded-full bg-blue-500 animate-bounce [animation-delay:240ms] motion-reduce:animate-none" />
                      </span>
                    </div>
                    <p className="mt-1 text-sm italic text-slate-600">{partial.text}</p>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>

      {scrolledUp && (sortedFinals.length > 0 || activePartials.length > 0) && (
        <button
          type="button"
          onClick={jumpToLatest}
          className="absolute bottom-2 left-1/2 -translate-x-1/2 min-h-[40px] inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-md hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
          Jump to latest
        </button>
      )}
    </div>
  );
}
