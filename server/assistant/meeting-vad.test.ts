import { expect, it } from "vitest";
import { speechFrames } from "./meeting-vad";

it("trims long gaps while keeping both ends of short speech and respecting stream boundaries", async () => {
  const input = Buffer.alloc(640 * 300);
  for (let i = 0; i < 300; i++) input.writeInt16LE(i, i * 640);
  async function* source() {
    for (let i = 0; i < input.length; i += 2023) yield input.subarray(i, i + 2023);
  }
  const blocks: Buffer[] = [];
  for await (const block of speechFrames(source(), {
    processFrame: ([n]) => Number((n >= 50 && n < 60) || (n >= 230 && n < 234) || n === 150),
    destroy: () => {},
  })) blocks.push(block);
  expect(Buffer.concat(blocks).equals(Buffer.concat([
    input.subarray(35 * 640, 75 * 640), input.subarray(215 * 640, 249 * 640),
  ]))).toBe(true);
});
