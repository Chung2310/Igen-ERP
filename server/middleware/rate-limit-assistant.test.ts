import { expect, it } from "vitest";
import { chatbotRateClass } from "./rate-limit-assistant";

const id = "fe23b51a-e71b-4fc6-aac0-70d2d5fc2210";
const turn = "/turns/" + id + "/status";
const job = "/jobs/" + id;
const classify = (path:string, method="GET") => chatbotRateClass({
  originalUrl: "/api/v1/chatbot/assistant" + path, method, body: {},
});

it("keeps progress reads out of the AI quota across long turns", () => {
  const counts = { legal: 0, session: 0, progress: 0, meeting: 0, expensive: 0 };
  for (let n=0; n<4; n++) {
    counts[classify("/turns","POST")]++;
    for(let poll=0;poll<40;poll++) counts[classify(turn)]++;
  }
  expect(counts).toEqual({legal:0,session:0,progress:160,meeting:0,expensive:4});
  expect(classify(job+"?x=1")).toBe("progress");
  expect(classify(turn+"/")).toBe("progress");
  expect(classify("/meetings/"+id)).toBe("meeting");
});

it.each([turn,job])("keeps non-reads on the existing limiter for %s",path=>{
  for (const method of ["POST","PATCH","DELETE"]) expect(classify(path,method)).toBe("expensive");
});

it.each(["/turns","/turns/images",job+"/cancel",turn+"/extra","/turns/not-an-id/status","/turns?next="+turn,job.replace("4fc6","1fc6")])("does not classify %s as progress",path=>{
  expect(classify(path)).toBe("expensive");
});

it.each(["/conversations?limit=10","/conversations/"+id,"/projects","/workflows","/settings"])("separates only session GETs at %s",path=>{
  expect(classify(path)).toBe("session");
  expect(classify(path,"POST")).toBe("expensive");
});
it("keeps files, malformed paths and mutations on the protected route",()=>{
  expect(classify("/conversations/"+id+"/files/"+id)).toBe("expensive");
  expect(classify("/conversations/"+id,"DELETE")).toBe("expensive");
  expect(classify("/projects/"+id+"/files")).toBe("expensive");
  expect(classify("/turns/"+id+"/status/more")).toBe("expensive");
});

it("gives the legal text turn its own budget without changing other operations",()=>{
  const legal={method:"POST",originalUrl:"/api/v1/chatbot/assistant/turns",body:{text:"Quy định",mode:"qa",legalMode:true}};
  expect(chatbotRateClass(legal)).toBe("legal");
  for(const patch of [{schemaVersion:2},{mode:"work"},{legalMode:"true"},{attachment:{}},{legalMode:false}])
    expect(chatbotRateClass({...legal,body:{...legal.body,...patch}})).toBe("expensive");
  expect(chatbotRateClass({...legal,originalUrl:legal.originalUrl+"/images"})).toBe("expensive");
});
