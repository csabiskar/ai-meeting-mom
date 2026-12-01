import mongoose from 'mongoose';

const transcriptSegmentSchema = new mongoose.Schema(
  {
    meetingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Meeting',
      required: true,
      index: true,
    },
    turnOrder: {
      type: Number,
      required: true,
    },
    // Store the raw diarization letter ("A", "B", ...) so speakerMap lookups stay decoupled.
    speakerLabel: {
      type: String,
      required: true,
      trim: true,
    },
    text: {
      type: String,
      required: true,
      trim: true,
    },
    startMs: {
      type: Number,
      default: null,
    },
    endMs: {
      type: Number,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Guarantees each formatted turn is saved at most once per meeting.
transcriptSegmentSchema.index({ meetingId: 1, turnOrder: 1 }, { unique: true });

transcriptSegmentSchema.set('toJSON', {
  transform(_doc, ret) {
    delete ret.__v;
    return ret;
  },
});

export const TranscriptSegment = mongoose.model('TranscriptSegment', transcriptSegmentSchema);
