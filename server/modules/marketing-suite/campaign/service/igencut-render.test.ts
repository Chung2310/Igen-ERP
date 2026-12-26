import { strict as assert } from "node:assert";
import { test } from "node:test";
import { createHmac } from "node:crypto";
import { campaignRenderJobs, validateRender, validateAssignments, ticketOwner } from "./igencut-render";
test("ten distinct renders, one shared render, and overlapping destinations", () => {
  const edit = { sourceId:"source",style:"clean-os",notes:"Cắt khoảng lặng", posts:[1] };
  assert.equal(validateAssignments(Array.from({length:10},(_,i)=>({...edit,posts:[i+1]})),10).size,10);
  assert.equal(validateAssignments([{...edit,posts:[1,3,5]}],10).size,3);
  assert.throws(()=>validateAssignments([edit,edit],10));
  assert.throws(()=>validateAssignments([{...edit,posts:[11]}],10));
});
test("worker identity is bound to the signed ERP account and expiry", () => {
  const secret="x".repeat(32), id="a".repeat(24), now=Date.now(), expires=Math.floor(now/1000)+90;
  const payload=id+"."+expires;
  const token=payload+"."+createHmac("sha256",secret).update("igencut-render:"+payload).digest("hex");
  assert.equal(ticketOwner(token,secret,now),id);
  assert.equal(ticketOwner(token.replace(id,"b".repeat(24)),secret,now),null);
  assert.equal(ticketOwner(token,secret,now+91_000),null);
});

test("slides and uploaded videos can share a campaign with distinct destinations", () => {
  const slide = { posts:[1], style:"chalkboard-quiz", notes:"Luyện nghe", aspectRatio:"9:16" as const };
  const video = { posts:[2], style:"clean-os", sourceId:"source", notes:"" };
  assert.equal(validateAssignments([slide,video],2).size,2);
  const blank = { ...slide, notes: "" };
  assert.equal(validateAssignments([blank],2).size,1);
  assert.equal(campaignRenderJobs([blank],[])[0].status,"awaiting_approval");
  assert.throws(()=>validateRender(blank));
  assert.throws(()=>validateAssignments([{...slide,notes:"abc"}],2));
  assert.throws(()=>validateAssignments([{...slide,sourceId:"source"}],2));
  assert.throws(()=>validateAssignments([{...video,sourceId:undefined}],2));
});
