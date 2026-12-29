import { syncCampaignRenderFiles } from "../service/igencut-drive-sync";
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import express from "express";
import bcrypt from "bcryptjs";
import { requireAuth } from "../../../../middleware/auth";
import { UserModel } from "../../../../model/user.model";
import { CompanyModel } from "../../../../model/company.model";
import { authService } from "../../../../service/auth.service";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { renderWeb, renderWorker, studioRender } from "./igencut-render.router";
import { fingerprint } from "../service/igencut-catalog";
import { RenderDevice, RenderTask, campaignRenderJobs, validateAssignments, listRenderDevices, validateSources, waitingRenderCampaigns } from "../service/igencut-render";
import { MarketingCampaignSlotModel } from "../model/marketing-campaign-slot.model";
import { cloudinaryService } from "../../shared/service/cloudinary.service";
import { scanAndEnqueueDuePublishSlots } from "../service/campaign-scheduler.service";
import { MarketingCampaignModel } from "../model/marketing-campaign.model";
import { campaignQueueService } from "../queue/campaign-queue";
import { getRateLimitRedisClient } from "../../../../infrastructure/rate-limit-redis";
import { igenCutCloudApi } from "../../../igencut/cloud-api";

test("source ownership, concurrent workers, expired lease, shared delivery and retry", {timeout:120000}, async () => {
  const mongo = await MongoMemoryReplSet.create({ replSet:{count:1} });
  const owner = "a".repeat(24), other = "b".repeat(24), company="PAIRTEST", key="k".repeat(32);
  const prev = process.env.IGENCUT_WORKER_SECRET, upload = cloudinaryService.uploadMediaBuffer;
  const app = express();
  app.use("/api/v1/igencut-cloud",(req,res,next)=>{void igenCutCloudApi(req,res).catch(next);});
  app.use(express.json());
  app.use("/worker",renderWorker);
  app.use("/studio",(req,_res,next)=>{Object.assign(req,{user:{id:req.get("x-test-owner"),companyCode:company}});next();},studioRender);
  app.use("/authenticated",requireAuth as never,renderWeb);
  app.use("/web",(req,_res,next)=>{Object.assign(req,{user:{id:req.get("x-test-owner"),companyCode:company}});next();},renderWeb);
  const server=app.listen(0,"127.0.0.1");
  try {
    await once(server,"listening");
    await mongoose.connect(mongo.getUri());
    process.env.IGENCUT_WORKER_SECRET=key;
    const base="http://127.0.0.1:"+(server.address() as AddressInfo).port;
    process.env.IGEN_ERP_ORIGIN=base;
    process.env.JWT_ACCESS_SECRET ||= "only-for-local-pairing-integration-tests";
    process.env.JWT_REFRESH_SECRET ||= "refresh-only-for-local-pairing-integration-tests";
    await CompanyModel.collection.insertOne({code:company,lifecycleStatus:"active",enabledModules:["social-marketing"],
      serviceSubscription:{status:"active",expiresAt:new Date(Date.now()+86400000),contract:{pricing:{plan:"complete"}}}} as never);
    const employee = await UserModel.create({_id:owner,email:"employee@example.test",displayName:"Employee",password:bcrypt.hashSync("fixture-password",4),companyCode:"PAIRTEST"});
    const login = await authService.login(employee.email,"fixture-password");
    const headers = {Authorization:"Bearer "+login.accessToken};
    const sid = (await UserModel.findById(employee.id))!.activeSessionId;
    const cloud = base+"/api/v1/igencut-cloud/api";
    const desktopLogin=(password:string)=>fetch(cloud+"/auth/erp/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:employee.email,password})});
    assert.equal((await desktopLogin("incorrect")).status,401);
    const desktop = await desktopLogin("fixture-password");
    assert.equal(desktop.status,200);
    const session = await desktop.json();
    const ticket = await fetch(cloud+"/account/render-ticket",{method:"POST",headers:{Authorization:"Bearer "+session.token}});
    assert.equal(ticket.status,200);
    const workerIdentity = await ticket.json();
    assert.equal(workerIdentity.origin,base);
    assert.equal(workerIdentity.ticket.split(".")[0],employee.id);
    assert.equal((await UserModel.findById(employee.id))!.activeSessionId,sid);
    assert.equal((await fetch(base+"/authenticated/test/render-tasks",{headers})).status,200);
    assert.equal((await fetch(base+"/authenticated/test/render-tasks")).status,401);
    const web=(path:string,id:string,options:RequestInit={})=>fetch(base+"/web/"+path,{...options,headers:{"x-test-owner":id,...options.headers}});
    const worker=(path:string,id:string,options:RequestInit={})=>{
      const payload=id+"."+(Math.floor(Date.now()/1000)+75);
      const signature=createHmac("sha256",key).update("igencut-render:"+payload).digest("hex");
      return fetch(base+"/worker/"+path,{method:"POST",...(path==="claim"?{body:'{"ready":true}'}:{}),...options,headers:{...(path==="claim"?{"content-type":"application/json","x-igencut-device":"11111111-1111-4111-8111-111111111111"}:{}),authorization:"Bearer "+payload+"."+signature,...options.headers}});
    };
    const deviceLogin = await desktopLogin("fixture-password");
    assert.equal(deviceLogin.status,200);
    const secondSession = await deviceLogin.json();
    assert.notEqual(secondSession.token,session.token);
    const ticket2 = await fetch(cloud+"/account/render-ticket",{method:"POST",headers:{Authorization:"Bearer "+secondSession.token}});
    assert.equal(ticket2.status,200);
    const secondIdentity = await ticket2.json();
    assert.equal(secondIdentity.ticket.split(".")[0],employee.id);
    assert.equal((await UserModel.findById(employee.id))!.activeSessionId,sid);
    const waitingCampaign = String(new mongoose.Types.ObjectId());
    const pending = await RenderTask.insertMany(Array.from({length:10},(_,i)=>({campaign:waitingCampaign,owner,company,style:"clean-os",posts:[i+1]})));
    const progress = async()=>(await (await web(waitingCampaign+"/render-tasks",owner)).json()).data;
    assert.equal((await progress()).online,0);
    assert.ok((await waitingRenderCampaigns(company,[waitingCampaign])).has(waitingCampaign));
    assert.equal((await progress()).tasks.filter((t:{status:string})=>t.status==="waiting").length,10);
    const deviceClaim = (token:string,device:string)=>fetch(base+"/worker/claim",{method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json","x-igencut-device":device},body:JSON.stringify({ready:true})}).then(r=>r.json());
    const firstDevice = "11111111-1111-4111-8111-111111111111", secondDevice = "22222222-2222-4222-8222-222222222222";
    const claimed = new Set<string>();
    const firstClaim = await deviceClaim(workerIdentity.ticket,firstDevice);
    claimed.add(firstClaim.id);
    assert.equal((await progress()).online,1);
    assert.ok(!(await waitingRenderCampaigns(company,[waitingCampaign])).has(waitingCampaign));
    for(let batch=0;batch<5;batch++){
      const jobs = await Promise.all([deviceClaim(workerIdentity.ticket,firstDevice),deviceClaim(secondIdentity.ticket,secondDevice)]);
      for(const job of jobs.filter(Boolean)){
        assert.ok(!claimed.has(job.id));
        claimed.add(job.id);
      }
    }
    assert.equal(claimed.size,10);
    assert.equal((await progress()).online,2);
    await UserModel.updateOne({_id:employee._id},{$set:{lockedAt:new Date()}});
    assert.equal((await desktopLogin("fixture-password")).status,403);
    assert.equal((await fetch(cloud+"/account/render-ticket",{method:"POST",headers:{Authorization:"Bearer "+session.token}})).status,403);
    await UserModel.updateOne({_id:employee._id},{$unset:{lockedAt:1}});
    assert.equal((await (await web(waitingCampaign+"/render-tasks",other)).json()).data.online,0);
    await RenderTask.deleteMany({_id:{$in:pending.map(task=>task._id)}});
    const content=Buffer.from([0,0,0,20,102,116,121,112,0,0,0,0]);
    const source=await web("render-sources",owner,{method:"POST",headers:{"content-type":"video/mp4"},body:content});
    assert.equal(source.status,201);
    const {data:{id:sourceId}}=await source.json();
    const input={posts:[1,2],sourceId,style:"clean-os",notes:"Cắt khoảng lặng"};
    await validateSources([input],owner,company);
    await assert.rejects(validateSources([input],other,company));
    const campaign=new mongoose.Types.ObjectId(), slots=[new mongoose.Types.ObjectId(),new mongoose.Types.ObjectId()];
    await MarketingCampaignSlotModel.collection.insertMany(slots.map((_id,index)=>({_id,campaignId:campaign,companyCode:company,awaitingIgenCut:true,status:"planned",mediaType:"video",mediaSource:index?"upload":"drive",realImageDirectUrls:index?["https://example.invalid/manual.mp4"]:[],publishIdempotencyKey:String(_id)} as never)));
    const slide = {posts:[1],style:"chinese-saying",notes:"Đi ăn",aspectRatio:"16:9" as const};
    await validateSources([slide],owner,company);
    const drafts = campaignRenderJobs([{...slide,posts:[1,2]}],[]);
    assert.deepEqual(drafts.map(d=>d.posts),[[1],[2]]);
    await MarketingCampaignModel.collection.insertOne({_id:campaign,companyCode:company,createdBy:owner,status:"draft",prepareInDraft:true} as never);
    const slideJob = await RenderTask.create({...drafts[0],owner,company,campaign:String(campaign),slots:[String(slots[0])]});
    assert.equal(await (await worker("claim",owner,{body:JSON.stringify({ready:true,slides:true})})).json(),null);
    const edited = "Slide 1 – Đi ăn sáng";
    const approve = (id:string,notes=edited)=>web(campaign+"/render-tasks/"+slideJob.id+"/approve",id,{
      method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({notes}),
    });
    assert.equal((await approve(other)).status,409);
    assert.equal((await approve(owner,"   ")).status,400);
    const prepare = campaignQueueService.addPrepareJob;
    const writes: string[] = [];
    campaignQueueService.addPrepareJob = async id => { writes.push(id); return {id}; };
    try {
      const approvals=await Promise.all([approve(owner),approve(owner)]);
      assert.deepEqual(approvals.map(a=>a.status).sort(),[200,409]);
      assert.deepEqual(writes,[String(slots[0])]);
      assert.equal(await MarketingCampaignSlotModel.countDocuments({
        _id:slots[0],status:"queued",approvedSlideScript:edited,awaitingIgenCut:true,
      }),1);
    } finally { campaignQueueService.addPrepareJob = prepare; }
    await MarketingCampaignModel.deleteOne({_id:campaign});
    assert.equal(await (await worker("claim",owner)).json(),null);
    const slideClaim = await (await worker("claim",owner,{body:JSON.stringify({ready:true,slides:true})})).json();
    assert.equal(slideClaim.id,slideJob.id);
    assert.equal(slideClaim.aspectRatio,slide.aspectRatio);
    assert.equal(slideClaim.notes,edited);
    const resumedSlide = await (await worker("claim",owner,{body:JSON.stringify({ready:false,slides:true,resume:{id:slideJob.id,lease:slideClaim.lease}})})).json();
    assert.equal(resumedSlide.aspectRatio,slide.aspectRatio);
    const media = campaignQueueService.addMediaJob;
    const attached: string[] = [];
    campaignQueueService.addMediaJob = async id => { attached.push(id); return {id}; };
    const slideUrl = "/api/test-media/slide.mp4";
    cloudinaryService.uploadMediaBuffer = async () => slideUrl;
    try {
      const finish = (id:string,lease:string)=>worker(id+"/result",owner,{
        headers:{"x-render-lease":lease,"content-type":"video/mp4"},body:content,
      });
      await MarketingCampaignSlotModel.updateOne({_id:slots[0]},{$set:{status:"awaiting_assets",customBodyText:"Bản đã sửa"}});
      assert.equal((await finish(slideJob.id,slideClaim.lease)).status,200);
      assert.equal((await finish(slideJob.id,slideClaim.lease)).status,200);
      assert.deepEqual(attached,[String(slots[0])]);
      assert.equal(await MarketingCampaignSlotModel.countDocuments({
        _id:slots[0],status:"generating_media",customBodyText:"Bản đã sửa",awaitingIgenCut:false,realImageDirectUrls:slideUrl,
      }),1);
      // A faster video must not change the writing lease or enqueue media prematurely.
      const early = await RenderTask.create({...slide,owner,company,campaign:String(campaign),slots:[String(slots[0])]});
      await MarketingCampaignSlotModel.updateOne({_id:slots[0]},{$set:{
        status:"writing",lockId:"writer",mediaSource:"drive",realImageDirectUrls:[],awaitingIgenCut:true,
      }});
      const earlyClaim=await (await worker("claim",owner,{body:JSON.stringify({ready:true,slides:true})})).json();
      assert.equal((await finish(early.id,earlyClaim.lease)).status,200);
      assert.equal(await MarketingCampaignSlotModel.countDocuments({
        _id:slots[0],status:"writing",lockId:"writer",awaitingIgenCut:false,realImageDirectUrls:slideUrl,
      }),1);
      assert.deepEqual(attached,[String(slots[0])]);
      await RenderTask.deleteOne({_id:early.id});
      await MarketingCampaignSlotModel.updateOne({_id:slots[0]},{
        $set:{status:"planned",mediaSource:"drive",realImageDirectUrls:[],awaitingIgenCut:true},
        $unset:{approvedSlideScript:1,lockId:1,customBodyText:1},
      });
    } finally { campaignQueueService.addMediaJob = media; cloudinaryService.uploadMediaBuffer = upload; }
    await RenderTask.deleteOne({_id:slideJob.id});
    const job=await RenderTask.create({...input,owner,company,campaign:String(campaign),slots:slots.map(String)});
    assert.equal(await (await worker("claim",other)).json(),null);
    const claims=await Promise.all([worker("claim",owner),worker("claim",owner)].map(async p=>(await p).json()));
    assert.equal(claims.filter(Boolean).length,1);
    const first=claims.find(Boolean), header={"x-render-lease":first.lease};
    assert.equal((await worker(job.id+"/source",other,{method:"GET",headers:header})).status,409);
    assert.deepEqual(Buffer.from(await (await worker(job.id+"/source",owner,{method:"GET",headers:header})).arrayBuffer()),content);
    await RenderTask.updateOne({_id:job._id},{$set:{until:new Date(0)}});
    const resume=(lease:string,id=owner)=>worker("claim",id,{headers:{"content-type":"application/json"},body:JSON.stringify({ready:false,resume:{id:job.id,lease}})});
    assert.equal((await resume(first.lease,other)).status,409);
    assert.equal((await (await resume(first.lease)).json()).lease,first.lease);
    await RenderTask.updateOne({_id:job._id},{$set:{until:new Date(0)}});
    const second=await (await worker("claim",owner)).json();
    assert.notEqual(second.lease,first.lease);
    assert.equal((await resume(first.lease)).status,409);
    assert.equal((await worker(job.id+"/progress",owner,{headers:{...header,"content-type":"application/json"},body:'{"progress":9}'})).status,409);
    assert.equal((await worker(job.id+"/progress",owner,{headers:{"x-render-lease":second.lease,"content-type":"application/json"},body:'{"progress":9,"error":"test"}'})).status,200);
    assert.equal((await web(campaign+"/render-tasks/"+job.id+"/retry",other,{method:"POST"})).status,409);
    assert.equal((await web(campaign+"/render-tasks/"+job.id+"/retry",owner,{method:"POST"})).status,200);
    const third=await (await worker("claim",owner)).json();
    assert.equal(third.generation,1);
    const result="/api/test-media/result.mp4";
    let uploads=0;
    cloudinaryService.uploadMediaBuffer=async()=>{uploads++;return result;};
    await RenderTask.updateOne({_id:job._id},{$set:{until:new Date(0)}});
    const done=await worker(job.id+"/result",owner,{headers:{"x-render-lease":third.lease,"content-type":"video/mp4"},body:content});
    assert.equal(done.status,200,await done.text());
    const replay=await worker(job.id+"/result",owner,{headers:{"x-render-lease":third.lease,"content-type":"video/mp4"},body:content});
    assert.equal(replay.status,200);
    assert.deepEqual(await (await resume(third.lease)).json(),{done:true});
    assert.equal(uploads,1);
    assert.equal(await RenderTask.countDocuments({_id:job._id,status:"done",delivering:false,progress:100,driveSyncAt:{$exists:true}}),1);
    let copies = 0;
    await syncCampaignRenderFiles(async () => { copies++; throw new Error("Drive offline"); });
    assert.equal(copies,1);
    assert.equal(await RenderTask.countDocuments({_id:job._id,status:"done",result,driveSyncAt:{$gt:new Date()}}),1);
    await RenderTask.updateOne({_id:job._id},{$set:{driveSyncAt:new Date(0)}});
    await syncCampaignRenderFiles(async input => {
      copies++;
      assert.equal(input.fileUrl,result);
      assert.equal(input.sourceKey,`igencut:${job.id}`);
    });
    assert.equal(copies,2);
    assert.equal(await RenderTask.countDocuments({_id:job._id,driveSyncAt:{$exists:false}}),1);
    assert.equal(uploads,1);
    const studio = (id:string, body?:object) => fetch(base+"/studio/tasks", {
      method:body ? "POST" : "GET", headers:{"x-test-owner":id,"content-type":"application/json"},body:JSON.stringify(body)
    });
    const video = {style:input.style,sourceId};
    assert.equal((await studio(other,video)).status,400);
    assert.equal((await studio(owner,input)).status,400);
    const created = await studio(owner,video);
    assert.equal(created.status,201);
    const standalone = await (await worker("claim",owner)).json();
    assert.equal(standalone.id,(await created.json()).data.id);
    assert.equal((await RenderTask.findById(standalone.id))?.campaign,undefined);
    assert.equal((await worker(standalone.id+"/result",owner,{headers:{"x-render-lease":standalone.lease,"content-type":"video/mp4"},body:content})).status,200);
    assert.deepEqual((await (await studio(other)).json()).data,[]);
    const history = (await (await studio(owner)).json()).data;
    assert.equal(history.length,1);
    assert.equal(history[0].result,result);
    const cancel = (id:string, user=owner, generation=0) => fetch(base+"/studio/tasks/"+id+"/cancel", {
      method:"POST",headers:{"x-test-owner":user,"content-type":"application/json"},body:JSON.stringify({generation})
    });
    assert.equal((await cancel(standalone.id)).status,409);
    const queued = (await (await studio(owner,{style:slide.style,notes:slide.notes,aspectRatio:slide.aspectRatio})).json()).data.id;
    assert.equal((await cancel(queued)).status,200);
    assert.equal(await (await worker("claim",owner,{body:JSON.stringify({ready:true,slides:true})})).json(),null);
    const active = (await (await studio(owner,video)).json()).data.id;
    const old = await (await worker("claim",owner)).json();
    assert.equal(old.id,active);
    assert.equal((await cancel(active,other)).status,409);
    assert.equal((await cancel(active)).status,200);
    assert.equal((await (await studio(owner)).json()).data[0].status,"cancelled");
    assert.equal((await worker(active+"/progress",owner,{headers:{"x-render-lease":old.lease,"content-type":"application/json"},body:'{"progress":45}'})).status,409);
    assert.equal((await fetch(base+"/studio/tasks/"+active+"/retry",{method:"POST",headers:{"x-test-owner":owner}})).status,200);
    const next = await (await worker("claim",owner)).json();
    assert.equal(next.generation,1);
    assert.equal((await cancel(active)).status,409);
    assert.equal((await worker(active+"/result",owner,{headers:{"x-render-lease":old.lease,"content-type":"video/mp4"},body:content})).status,409);
    cloudinaryService.uploadMediaBuffer=async()=>{assert.equal((await cancel(active,owner,1)).status,200);return result;};
    assert.equal((await worker(active+"/result",owner,{headers:{"x-render-lease":next.lease,"content-type":"video/mp4"},body:content})).status,409);
    assert.equal((await RenderTask.findById(active))?.status,"cancelled");
    assert.equal(await MarketingCampaignSlotModel.countDocuments({_id:slots[0],realImageDirectUrls:result,awaitingIgenCut:false}),1);
    assert.equal(await MarketingCampaignSlotModel.countDocuments({_id:slots[1],realImageDirectUrls:"https://example.invalid/manual.mp4",awaitingIgenCut:false}),1);
    assert.deepEqual((await RenderTask.findById(job.id).lean())?.skippedPosts,[2]);
    assert.equal((await RenderTask.findById(job.id))?.status,"done");
    await MarketingCampaignModel.collection.insertOne({_id:campaign,companyCode:company,status:"active"} as never);
    await MarketingCampaignSlotModel.updateMany({_id:{$in:slots}},{$set:{status:"ready_to_publish",scheduledAt:new Date(0)}});
    await MarketingCampaignSlotModel.updateOne({_id:slots[1]},{$set:{awaitingIgenCut:true}});
    const publish = campaignQueueService.addPublishJob;
    campaignQueueService.addPublishJob=async id=>({id});
    try {
      assert.deepEqual((await scanAndEnqueueDuePublishSlots({campaignId:String(campaign)})).slotIds,[String(slots[0])]);
      await MarketingCampaignSlotModel.updateOne({_id:slots[1]},{$set:{awaitingIgenCut:false}});
      assert.deepEqual((await scanAndEnqueueDuePublishSlots({campaignId:String(campaign)})).slotIds,[String(slots[1])]);
    } finally {campaignQueueService.addPublishJob=publish;}
    const device = "22222222-2222-4222-8222-222222222222";
    const machineHeaders = {"x-igencut-device":device,"content-type":"application/json"};
    const newSlide = {id:"studio-news",name:"Bản tin",category:"Slide",description:"Tin mới",tags:["tin"],fromText:true,previewHash:fingerprint(content)};
    const catalog = JSON.stringify({version:"0.4.0",styles:[newSlide]});
    const register = (body:string)=>worker("catalog",owner,{headers:machineHeaders,body});
    assert.equal((await register(JSON.stringify({version:"0.4.0",styles:[newSlide,newSlide]}))).status,400);
    assert.deepEqual(await (await register(catalog)).json(),{missing:[newSlide.previewHash]});
    const uploadPreview = (id:string)=>worker("catalog/"+newSlide.previewHash,id,{headers:{...machineHeaders,"content-type":"application/octet-stream"},body:content});
    assert.equal((await uploadPreview(other)).status,403);
    assert.equal((await uploadPreview(owner)).status,201);
    assert.deepEqual(await (await register(catalog)).json(),{missing:[]});
    const claimCatalog = (data:string,ready:boolean)=>worker("claim",owner,{headers:machineHeaders,body:JSON.stringify({
      catalogRevision:fingerprint(data),deviceName:"Windows",slides:true,ready,
    })});
    assert.equal((await claimCatalog(catalog,false)).status,200);
    const devices = await listRenderDevices(owner,true);
    const pc = devices.find(d=>d.device===device)!;
    assert.equal(pc.version,"0.4.0");
    assert.equal(pc.online,true);
    assert.equal(pc.styles?.length,1);
    assert.equal(pc.styles?.[0].previewUrl,"/api/v1/igencut-worker/previews/"+newSlide.previewHash);
    const preview = await fetch(base+"/worker/previews/"+newSlide.previewHash,{headers:{range:"bytes=0-7"}});
    assert.equal(preview.status,206);
    assert.deepEqual(Buffer.from(await preview.arrayBuffer()),content.subarray(0,8));
    assert.ok(!(await listRenderDevices(other,true)).some(d=>d.device===device));
    const draft = {style:newSlide.id,notes:"Tin mới",aspectRatio:"9:16" as const};
    assert.equal(validateAssignments([{...draft,targetDevice:device,posts:[1]}],1,devices).size,1);
    assert.equal((await studio(owner,{...video,targetDevice:device})).status,400);
    const fresh = await studio(owner,draft);
    assert.equal(fresh.status,201);
    assert.equal(await (await worker("claim",owner,{body:JSON.stringify({ready:true,slides:true})})).json(),null);
    const running = await (await claimCatalog(catalog,true)).json();
    assert.equal(running.id,(await fresh.json()).data.id);
    assert.equal((await cancel(running.id)).status,200);
    const png = await (await import("sharp")).default({create:{width:1,height:1,channels:3,background:"white"}}).png().toBuffer();
    const image = await web("render-sources/opening-image",owner,{method:"POST",headers:{"content-type":"image/png"},body:new Uint8Array(png)});
    assert.equal(image.status,201);
    const openingImageId = (await image.json()).data.id;
    const photo = {...draft,style:"podcast-cam-hung",posts:[1],openingImageId};
    await validateSources([photo],owner,company);
    await assert.rejects(validateSources([photo],other,company));
    await assert.rejects(validateSources([{...input,sourceId:openingImageId}],owner,company));
    await assert.rejects(validateSources([{...photo,openingImageId:sourceId}],owner,company));
    const podcast = JSON.stringify({version:"0.4.1",styles:[{...newSlide,id:photo.style}]});
    await register(podcast);
    await claimCatalog(podcast,false);
    assert.throws(()=>validateAssignments([photo],1,[]));
    const photoClaim = (ready:boolean)=>worker("claim",owner,{headers:machineHeaders,body:JSON.stringify({
      catalogRevision:fingerprint(podcast),slides:true,openingImage:true,ready,
    })});
    await photoClaim(false);
    validateAssignments([photo],1,await listRenderDevices(owner));
    const photoJob = await RenderTask.create({...photo,owner,company,campaign:String(campaign)});
    assert.equal(await (await claimCatalog(podcast,true)).json(),null);
    const claimedPhoto = await (await photoClaim(true)).json();
    assert.equal(claimedPhoto.openingImage,true);
    const getImage = (account:string)=>worker(photoJob.id+"/opening-image",account,{method:"GET",headers:{...machineHeaders,"x-render-lease":claimedPhoto.lease}});
    assert.equal((await getImage(other)).status,409);
    assert.deepEqual(Buffer.from(await (await getImage(owner)).arrayBuffer()),png);
    await RenderTask.deleteOne({_id:photoJob._id});
    const updated = JSON.stringify({version:"0.4.1",styles:[{...newSlide,id:"new-edit",fromText:false}]});
    await register(updated);
    assert.deepEqual(await (await claimCatalog(catalog,true)).json(),{syncCatalog:true});
    await claimCatalog(updated,false);
    assert.equal((await studio(owner,{...draft,targetDevice:device})).status,400);
    assert.equal((await studio(owner,{...video,style:"new-edit",targetDevice:device})).status,201);
    await RenderDevice.deleteOne({owner,device});
    const offline = (await listRenderDevices(owner,true)).find(d=>d.device===device)!;
    assert.equal(offline.online,false);
    assert.equal(offline.styles?.[0].id,"new-edit");
    assert.equal((await studio(owner,{...video,style:"new-edit",targetDevice:device})).status,409);
  } finally {
    cloudinaryService.uploadMediaBuffer=upload;
    if(prev===undefined) delete process.env.IGENCUT_WORKER_SECRET; else process.env.IGENCUT_WORKER_SECRET=prev;
    server.close();getRateLimitRedisClient().disconnect();await mongoose.disconnect();await mongo.stop();
  }
});
