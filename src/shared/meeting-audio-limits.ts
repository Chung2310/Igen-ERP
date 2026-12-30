const mb = 1024 * 1024;
export const meetingAudioLimit = 50 * mb;
export const recordingWarningBytes = meetingAudioLimit - 5 * mb;
// Leave room for the last MediaRecorder event emitted by stop().
export const recordingStopBytes = meetingAudioLimit - mb;
export const maxRecordingSeconds = 50 * 60;
export const recordingWarningSeconds = maxRecordingSeconds - 180;
export const recordingLimitLabel = `${maxRecordingSeconds / 60} phút`;
export const recordingSizeLabel = `${meetingAudioLimit / mb} MB`;
export function recordingStopReason(seconds: number, bytes: number) {
  if (bytes >= recordingStopBytes) return `Đã tự dừng ghi âm để không vượt quá ${recordingSizeLabel}.`;
  if (seconds >= maxRecordingSeconds) return `Đã tự dừng ghi âm sau ${recordingLimitLabel}.`;
  return "";
}
