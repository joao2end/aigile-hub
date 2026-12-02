// The transcript of one meeting outside the rites. The state the pages share (GET /api/state)
// leaves the transcripts out; the text is fetched here when someone opens it. Team only: the
// client channel never reaches a meeting.
import { meetingById } from 'aigile-kit/hub/lib/meetings.mjs';

export default defineEventHandler(async (event) => {
  const person = await requireTeam(event);
  const id = String(getRouterParam(event, 'id') ?? '');
  const store = await person.hub.snapshot();
  let meeting: Record<string, any>;
  try {
    meeting = meetingById(store, id);
  } catch {
    throw createError({ statusCode: 404, statusMessage: `Reunião não encontrada: ${id}` });
  }
  return { meeting: meeting.meeting, transcript: String(meeting.transcript ?? ''), source: String(meeting.transcript_source ?? '') };
});
