export default function SpeakerMapper({ meeting, segments, partials, speakerMap, onMapSpeaker }) {
  const seenLabels = Array.from(
    new Set([
      ...segments.map((s) => s.speakerLabel),
      ...Object.values(partials).map((p) => p.speakerLabel),
      ...Object.keys(speakerMap || {}),
    ])
  )
    .filter((label) => Boolean(label) && label !== 'PENDING')
    .sort();

  const members = [meeting.organizer, ...(meeting.participants || [])].filter(Boolean);

  if (seenLabels.length === 0) {
    return (
      <p className="text-sm text-slate-500">
        Detected speaker voices will appear here once speech begins.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {seenLabels.map((label) => {
        const currentUserId = speakerMap?.[label]?.userId || '';
        return (
          <div key={label} className="space-y-1">
            <label
              htmlFor={`speaker-map-${label}`}
              className="block text-xs font-medium text-slate-700"
            >
              Who is Speaker {label}?
            </label>
            <select
              id={`speaker-map-${label}`}
              value={currentUserId}
              onChange={(e) => {
                const userId = e.target.value;
                if (!userId) return;
                const member = members.find((m) => m._id === userId);
                onMapSpeaker(label, userId, member?.name);
              }}
              className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <option value="">Select person...</option>
              {members.map((member) => (
                <option key={member._id} value={member._id}>
                  {member.name}
                  {member._id === meeting.organizer?._id ? ' (Organizer)' : ''}
                </option>
              ))}
            </select>
          </div>
        );
      })}
    </div>
  );
}
