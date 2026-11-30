import { expect, it } from "vitest";
import { isZaloHumanReply } from "./zalo-human-reply";
import { isZaloNativeHumanReplyCandidate } from "./zalo-native-handoff";

it("keeps OA cards and templates out of the staff handoff", () => {
  expect(isZaloHumanReply({ event_name: "oa_send_list", sender: { admin_id: "staff" } })).toBe(false);
  expect(isZaloNativeHumanReplyCandidate({ type: "list", message: "Promotion" })).toBe(false);
  expect(isZaloNativeHumanReplyCandidate({ type: "template", message: "Promotion" })).toBe(false);
  expect(isZaloNativeHumanReplyCandidate({ type: "text", message: "", url: "" })).toBe(false);
});

it("keeps direct staff text and media as handoffs", () => {
  expect(isZaloHumanReply({ event_name: "oa_send_text", sender: { admin_id: "staff" } })).toBe(true);
  expect(isZaloHumanReply({ event_name: "oa_send_image", sender: { admin_id: "staff" } })).toBe(true);
  expect(isZaloNativeHumanReplyCandidate({ type: "text", message: "I can help" })).toBe(true);
  expect(isZaloNativeHumanReplyCandidate({ type: "photo", url: "https://example.com/photo.png" })).toBe(true);
});
