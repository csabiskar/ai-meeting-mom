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
      const labelStyle = !speaker.mapped
        ? 'italic text-slate-500'
        : partialStyle
        ? 'text-blue-700'
        : 'text-slate-900';

      return (
        <span className={`font-medium truncate ${labelStyle}`} title={speaker.name}>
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
          className="rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-medium italic text-slate-600 underline decoration-slate-400 underline-offset-2 transition-colors duration-150 hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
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
            className="rounded-lg border border-blue-600/40 bg-white px-2 py-0.5 text-xs text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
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
        <div className="flex items-start justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
          <span>Voices detected. Click a speaker name to say who it is.</span>
          <button
            type="button"
            onClick={() => setHintDismissed(true)}
            aria-label="Dismiss hint"
            title="Dismiss"
            className="shrink-0 rounded p-0.5 text-blue-700 hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto pr-1">
        {sortedFinals.length === 0 && activePartials.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            No speech transcribed yet.
          </p>
        ) : (
          <div>
            {sortedFinals.map((seg, idx) => {
              const speaker = resolveSpeaker(seg.speakerLabel, speakerMap);
              const prevSpeaker = idx > 0 ? sortedFinals[idx - 1].speakerLabel : null;
              const gapClass = idx === 0 ? '' : prevSpeaker === seg.speakerLabel ? 'mt-2' : 'mt-4';

              return (
                <div key={seg.turnOrder} className={`flex items-start gap-2.5 ${gapClass}`}>
                  <Avatar name={speaker.name} size="xs" neutral={!speaker.mapped} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      {renderSpeakerHeading(`final-${seg.turnOrder}`, seg.speakerLabel, speaker)}
                      <span className="shrink-0 text-slate-400 tabular-nums">
                        {formatTurnTime(seg)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-sm leading-relaxed text-slate-800">{seg.text}</p>
                  </div>
                </div>
              );
            })}

            {activePartials.map((partial, idx) => {
              const speaker = resolveSpeaker(partial.speakerLabel, speakerMap);
              const prevLabel =
                idx === 0
                  ? sortedFinals[sortedFinals.length - 1]?.speakerLabel
                  : activePartials[idx - 1].speakerLabel;
              const gapClass =
                sortedFinals.length === 0 && idx === 0
                  ? ''
                  : prevLabel === partial.speakerLabel
                  ? 'mt-2'
                  : 'mt-4';

              return (
                <div
                  key={`partial-${partial.turnOrder}`}
                  className={`flex items-start gap-2.5 rounded-lg bg-blue-50/70 p-2 ${gapClass}`}
                >
                  <Avatar name={speaker.name} size="xs" neutral={!speaker.mapped} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs">
                      {renderSpeakerHeading(
                        `partial-${partial.turnOrder}`,
                        partial.speakerLabel,
                        speaker,
                        true
                      )}
                      <span className="text-[11px] text-blue-700">Live</span>
                    </div>
                    <p className="mt-0.5 text-sm italic text-slate-600">{partial.text}</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {scrolledUp && (sortedFinals.length > 0 || activePartials.length > 0) && (
        <button
          type="button"
          onClick={jumpToLatest}
          className="btn-primary absolute bottom-2 left-1/2 -translate-x-1/2 shadow-md"
        >
          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
          Jump to latest
        </button>
      )}
    </div>
  );
}
