export async function createMeetingMinutes(transcript: string, notes: string, chat: (agent: { instructions: string; avoid: string; tone: string; knowledge: never[] }, messages: { role: "user"; content: string }[]) => Promise<{ reply: string }>): Promise<string> {
  if (!transcript.trim()) throw new Error("Không có nội dung lời nói để tạo biên bản.");

  const agent = {
    instructions: "Phân tích nội dung cuộc họp và soạn biên bản tiếng Việt, không chỉ chép lại lời thoại. Trình bày các mục: Tóm tắt; Phân tích (mục tiêu, vấn đề chính, nguyên nhân và tác động được nêu, điểm còn thiếu hoặc mâu thuẫn); Quyết định; Việc cần làm (người phụ trách và hạn nếu được nói rõ); Vấn đề chưa thống nhất. Chỉ dùng thông tin có trong đầu vào; mục nào không có thông tin thì ghi 'Chưa ghi nhận'.",
    avoid: "Không suy đoán nguyên nhân, tác động, tên, thời hạn, quyết định hoặc nội dung không được đề cập.",
    tone: "Rõ ràng, chuyên nghiệp",
    knowledge: [] as never[],
  };
  const parts = transcript.match(/[\s\S]{1,9000}/g) || [];
  const summaries: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const result = await chat(agent, [{ role: "user", content: `Bản chép lời, phần ${i + 1}/${parts.length}:\n${parts[i]}${i === 0 && notes ? `\n\nGhi chú của người dùng:\n${notes.slice(0, 1500)}` : ""}` }]);
    summaries.push(result.reply);
  }
  if (summaries.length === 1) return summaries[0];
  let combined = summaries.join("\n\n");
  for (let round = 0; combined.length > 11000 && round < 3; round++) {
    const pieces = combined.match(/[\s\S]{1,9000}/g) || [];
    const reduced: string[] = [];
    for (const piece of pieces) {
      const result = await chat(agent, [{ role: "user", content: `Rút gọn phần biên bản sau, giữ nguyên các quyết định và việc cần làm:\n${piece}` }]);
      reduced.push(result.reply);
    }
    combined = reduced.join("\n\n");
  }
  if (combined.length > 11000) throw new Error("Biên bản quá dài để tổng hợp trong một lần.");
  const final = await chat(agent, [{ role: "user", content: `Hợp nhất các phần biên bản sau thành một biên bản không trùng lặp:\n${combined}` }]);
  return final.reply;
}
