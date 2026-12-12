// Synthetic reference records for offline assistant integration tests only.
import { defaultAssistantSettings } from '../../../src/shared/assistant-workflow';
export function extendedFunctionFixture(op: any, url: URL, row: any, envelope: any) {
  const p=url.pathname, id=row.id, branchId=row.branchId;
  // Endpoint-specific envelopes: the generic list fixture is not a valid substitute
  // for these APIs (and must not bypass reference ownership/status checks).
  if (/\/customers\/[^/]+\/transactions$/.test(p)) row.kind='sale';
  if (p.endsWith('/omni-inbox/accounts')) Object.assign(row,{platform:op.id.includes('zalo-')?'Zalo':op.id.includes('tiktok-')?'TikTok':'Facebook',username:id,isConnected:true});
  if (p.endsWith('/lead-intake-profiles')) envelope.data={profiles:[{...row,platform:'facebook',status:'draft',version:1,goal:'QA',fields:[]}]};
  if (p.includes('/chat-flows/')) row.version=1;
  if (p.endsWith('/gemini/media-history')) envelope.history=[{...row,mediaType:url.searchParams.get('type')||'image',url:'https://res.cloudinary.com/fixture/image/upload/qa.png',metadata:{title:'QA'}}];
  if (p.endsWith('/elevenlabs/voices')) envelope.voices=[{voice_id:id,name:'QA',category:'cloned'}];
  if (p.endsWith('/elevenlabs/models')) envelope.models=[{model_id:'eleven_multilingual_v2',name:'QA',can_do_text_to_speech:true}];
  if (p.includes('/bulk-create/templates')) Object.assign(row,{createdBy:'507f1f77bcf86cd799439011',visibility:'public',status:'active'});
  if (p.endsWith('/bulk-create/jobs')) Object.assign(row,{status:op.id.endsWith('.retry')?'failed':'processing',failedItems:1});
  if (p.includes('/video-caption-projects')) {
    row.status=op.id.endsWith('.retry')?'failed':'draft';
    envelope.data={projects:[row],project:row};
  }
  if (p.includes('/faq-candidates')) {row.status='pending';envelope.candidates=[row];}
  if (p.includes('/resources') && op.module==='resource') row.type='folder';
  if (/\/chat\/rooms\/[^/]+$/.test(p)) envelope.data={...row,isGroup:true,members:[{userId:{_id:'507f1f77bcf86cd799439011',displayName:'Admin'},role:'admin'},{userId:{_id:id,displayName:'QA'},role:'member'}]};
  if (p.endsWith('/chatbot/assistant/settings')) envelope.data=defaultAssistantSettings;
  const variant={id,_id:id,sku:'QA-SKU',name:'QA',status:'active',price:1000,unitCost:1000,trackingMode:'quantity',productId:id};
  Object.assign(row,{productId:id,variantId:id,sku:'QA-SKU',productCode:'QA',workerId:id,workerName:'QA',partnerId:id,partnerName:'QA',employeeName:'QA',amount:1000,quantity:1,version:1,sourceType:'manual',occurredOn:'2026-11-01',date:'2026-11-01'});
  if(p.includes('/inventory/')) {
    row.variants=[variant];envelope.product=row;
    envelope.products=[row];
    if(p.includes('/catalog/products')) {row.status='active';row.productType='physical';}
    if(p.includes('/serial')) row.status='in_stock';
    if(p.includes('/counts/')) row.items=[{...variant,productName:'QA',systemQty:10,countedQty:10}];
  }
  if(p.includes('/stock-logs')) Object.assign(row,{type:'xuất',status:'Hoàn thành',purpose:'nội bộ'});
  if(p.endsWith('/resources')) Object.assign(row,{type:op.module==='resource'?'folder':'file',mimeType:'image/png'});
  if(p.includes('/worker-management/')) {
    envelope.workers=[row];
    row.workerIds=[id];
    if(p.endsWith('/settlements')) Object.assign(row,{partnerId:{_id:id,name:'QA',code:'QA'},partnerName:'QA',partnerCode:'QA',periodStart:'2026-11-01',periodEnd:'2026-11-30',status:'approved',totalAmount:1000,paidAmount:1000,balanceAmount:0});
    if(p.includes('/workers')) row.status='active';
    if(p.includes('/referrals')) row.status='pending';
    if(p.includes('/payouts')) Object.assign(row,{status:'paid',paidAt:'2026-11-01T00:00:00Z',method:'cash'});
    if(p.includes('/settlements/')) { row.partnerId={_id:id,name:'QA',code:'QA'};row.payouts=[{_id:id,amount:1000,method:'cash',paidAt:'2026-11-01T00:00:00Z'}]; }
    if(p.includes('/kpi')) envelope.data={items:[{partner:{name:'QA',code:'QA'},status:'achieved',targetReferrals:1,actualReferrals:1,remainingReferrals:0,completionRate:100}],total:1};
    if(p.includes('/standard-fields')) envelope.data=[{...row,key:'fullName',label:'Họ tên',isRequired:true,isVisible:true,isArchived:false}];
  }
  if(p.includes('/retail/')) {
    if(p.includes('/shifts')) Object.assign(row,{status:'open',cashierId:'507f1f77bcf86cd799439011',terminalId:'fixture-pos',shiftCode:'QA-SHIFT'});
    if(p.includes('/partners')) Object.assign(row,{role:'collaborator',roles:['collaborator'],isActive:true});
    if(p.includes('/pos-sessions/current') || p.includes('/shifts/current')) envelope.data={...row,status:'open',cashierId:'507f1f77bcf86cd799439011',terminalId:op.id==='retail.shift.resume'?'old-device':'fixture-pos',shiftCode:'QA-SHIFT'};
    if(p.endsWith('/quote')) envelope.data={...row,grandTotal:0,items:[variant]};
    if(p.includes('/orders/') && !p.endsWith('/quote')) Object.assign(row,{orderCode:'QA-ORDER',status:'draft',items:[{...variant,quantity:1}],paidTotal:0,grandTotal:0,customerId:id,dueDate:'2026-12-01'});
    if(op.id==='retail.after-sale.create' && p.includes('/orders')) Object.assign(row,{status:'completed',paymentStatus:'paid',paidTotal:1000,grandTotal:1000,subtotal:1000,items:[{...variant,quantity:1,unitPrice:1000,lineTotal:1000}]});
    if(p.includes('/debt-reminders/runs') || p.includes('/after-sale')) {envelope.data={items:[row],total:1}; if(p.endsWith(id)) envelope.data=row;}
    if(p.includes('/points/policy')) envelope.data={...row,version:1};
    if(p.includes('/invoices')) row.status='issued';
    if(p.includes('/finance/commission')) envelope.data={items:[row],levels:[],total:1};
    if(op.id==='api.patch.2776df6160261ce4' && p.endsWith('/commission-policies')) {
      const item={...row,partnerName:'QA',scope:'partner',kind:'phone',sku:'QA-SKU',status:'active',effectiveAt:'2026-11-01',config:{phoneAmount:150000,accessoryBps:1000,repairBps:1000}};
      envelope.data={items:[item],legacy:[],assistantItems:[{...item,_policyId:id}]};
    }
  }
  if(p.includes('/finance/')) {
    if(p.includes('/breakeven')) envelope.data={plan:{version:1,revenue:1000,cost:100}};
    if(p.endsWith('/treasury') && op.id==='finance.treasury.bank-lines.match') {
      envelope.data={
        accounts:[{...row,accountName:'QA',accountNo:'QA-ACCOUNT',status:'active'}],
        vouchers:[{...row,description:'QA',kind:'income',amount:1000,status:'approved',reference:'QA'}],
        bankLines:[{...row,description:'QA',bankKey:'QA',amount:1000,occurredOn:'2026-11-01',voucherId:null}],
        periods:[{...row,month:'2026-11',status:'open'}],
        version:1,
      };
    } else if(p.endsWith('/treasury')) {row.kind='bank';envelope.data={accounts:[row],vouchers:[row],bankLines:[row],periods:[{...row,month:'2026-11',status:'open'}],version:1};}
    if(p.includes('/receivables/')) envelope.data={receivable:{...row,status:'open',balance:1000},entries:[{...row,type:'payment'}]};
    if(p.includes('/management/debts')) envelope.data={receivables:[{...row,receivableCode:'QA',customerName:'QA',originalAmount:1000,balance:1000}],payables:[],unregisteredReceipts:[{...row,receiptCode:'QA',supplierName:'QA',subtotal:1000}]};
  }
  if(op.analysis && ['partner.analysis','api.get.78da159ec226e07e'].includes(op.id)) {
    for(const [key,field] of Object.entries(op.analysis.fields) as [string,any][]) row[key]=field.type==='number'?1:'QA';
    if(op.id==='partner.analysis') envelope.partners=[row];else envelope.data=[row];
  }
  if (p.includes('/gemini/') || p.includes('/elevenlabs/')) row.url='https://res.cloudinary.com/fixture/image/upload/qa.png';
  if (p.endsWith('/ai-reply-logs')) envelope.logs=[{...row,channel:'facebook',status:'sent',createdAt:'2026-11-01T00:00:00Z'}];
  if (p.endsWith('/legal-reference/review-queue')) {delete envelope.data;envelope.tasks=[{id,taskType:'extraction',document:{_id:id,title:'QA'},version:{id,versionNumber:1}}];}
  if (p.endsWith('/marketing-campaigns/assistant/summaries')) {
    const campaign={_id:id,id,title:'CHIEN-DICH-NOI-DUNG-QA',campaignType:'content',status:'draft',startDate:'2026-11-01',endDate:'2026-11-30',postsPerDay:1};
    envelope.data={items:[campaign],total:1,page:1,limit:10};
    envelope.items=[campaign];
  }
  if (p.includes('/marketing-campaigns/') && p.includes('/jobs')) Object.assign(row,{jobId:id,status:op.id.endsWith('.cancel')?'processing':op.id.endsWith('.retry')?'failed':'completed'});
  if (p.includes('/marketing-campaigns/') && p.endsWith('/revisions')) Object.assign(row,{operation:'update_row',baseRevision:1,changes:[{rowId:id,before:{title:'Before'},after:{title:'QA'}}]});
  if (p.includes('/marketing-campaigns') && p.endsWith('/calendar')) envelope.data={slots:[{...row,campaignId:id,campaignTitle:'QA',scheduledAt:'2026-11-20T08:00:00+07:00',platform:'Facebook',mediaType:'text',topicBrief:'QA',status:op.id.endsWith('.retry')?'failed':'pending_approval'}]};
  if (op.id==='resource.google-drive.move' && p.includes('google-drive')) envelope.data=[{...row,mimeType:'text/plain'},{...row,id:'507f1f77bcf86cd799439022',_id:'507f1f77bcf86cd799439022',name:'Folder QA',mimeType:'application/vnd.google-apps.folder'}];
  return envelope;
}
