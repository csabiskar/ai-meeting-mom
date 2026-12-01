import mongoose from 'mongoose';

export const MEETING_STATUSES = [
  'Scheduled',
  'Live',
  'Generating MoM',
  'Completed',
  'Failed',
];

const meetingSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },
    scheduledAt: {
      type: Date,
      required: true,
    },
    agenda: {
      type: String,
      default: '',
      trim: true,
    },
    organizer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    participants: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    status: {
      type: String,
      enum: MEETING_STATUSES,
      default: 'Scheduled',
    },
    // Plain object keyed by diarization label ("A", "B", ...): { userId, displayName }
    speakerMap: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    startedAt: {
      type: Date,
      default: null,
    },
    endedAt: {
      type: Date,
      default: null,
    },
    noSpeechDetected: {
      type: Boolean,
      default: false,
    },
    failureReason: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
    // Keep empty speakerMap ({}) in stored documents instead of stripping empty objects.
    minimize: false,
  }
);

meetingSchema.set('toJSON', {
  transform(_doc, ret) {
    delete ret.__v;
    return ret;
  },
});

export const Meeting = mongoose.model('Meeting', meetingSchema);
