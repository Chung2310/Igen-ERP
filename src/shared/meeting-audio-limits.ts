const mb = 1024 * 1024;
export const meetingAudioLimit = 50 * mb;
export const recordingWarningBytes = meetingAudioLimit - 5 * mb;
// Leave room for the last MediaRecorder event emitted by stop().
export const recordingStopBytes = meetingAudioLimit - mb;
export const recordingSizeLabel = `${meetingAudioLimit / mb} MB`;
export function recordingStopReason(bytes: number) {
  if (bytes >= recordingStopBytes) return `Đã tự dừng ghi âm để không vượt quá ${recordingSizeLabel}.`;
  return "";
}
