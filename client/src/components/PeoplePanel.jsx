import Avatar from './Avatar.jsx';
import SpeakerMapper from './SpeakerMapper.jsx';

export default function PeoplePanel({
  meeting,
  isOrganizer,
  segments,
  partials,
  speakerMap,
  onMapSpeaker,
}) {
  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          People ({1 + (meeting.participants?.length || 0)})
        </h3>
        <ul className="mt-3 space-y-2.5">
          {meeting.organizer && (
            <li className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <Avatar name={meeting.organizer.name} size="sm" />
                <span className="truncate text-sm font-medium text-slate-900">
                  {meeting.organizer.name}
                </span>
              </div>
              <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700">
                Organizer
              </span>
            </li>
          )}
          {(meeting.participants || []).map((p) => (
            <li key={p._id} className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <Avatar name={p.name} size="sm" />
                <span className="truncate text-sm text-slate-800">{p.name}</span>
              </div>
              <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                Participant
              </span>
            </li>
          ))}
        </ul>
      </div>

      {isOrganizer && (
        <div className="border-t border-slate-200 pt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Detected voices
          </h3>
          <p className="mt-1 mb-3 text-xs text-slate-500">
            Assign detected voices to people. Changes update live for everyone.
          </p>
          <SpeakerMapper
            meeting={meeting}
            segments={segments}
            partials={partials}
            speakerMap={speakerMap}
            onMapSpeaker={onMapSpeaker}
          />
        </div>
      )}
    </div>
  );
}
