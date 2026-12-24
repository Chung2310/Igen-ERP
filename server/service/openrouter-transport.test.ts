import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const state=vi.hoisted(()=>({agents:[] as {url:string;close:ReturnType<typeof vi.fn>}[],requests:vi.fn()}));
vi.mock('undici',()=>({ProxyAgent:class {
  close=vi.fn(async()=>{});
  constructor(public url:string){state.agents.push(this);}
}}));
import {fetchOpenRouter} from './openrouter-transport';
const endpoint='https://openrouter.ai/api/v1/chat/completions';
beforeEach(()=>{
  state.requests.mockReset().mockResolvedValue(Response.json({ok:true}));
  vi.stubGlobal('fetch',state.requests);
  vi.stubEnv('OPENROUTER_PROXY_URL','');
});
afterEach(async()=>{
  vi.stubEnv('OPENROUTER_PROXY_URL','');
  await fetchOpenRouter(endpoint,{method:'POST'});
  vi.unstubAllEnvs();vi.unstubAllGlobals();state.agents.length=0;
});
it('keeps direct calls unchanged and never inherits the proxy of another service',async()=>{
  vi.stubEnv('HEYGEN_PROXY_URL','http://unrelated.invalid:3128');
  const init={method:'POST',headers:{Authorization:'Bearer fixture'},body:'{}'};
  await fetchOpenRouter(endpoint,init);
  expect(state.requests).toHaveBeenCalledExactlyOnceWith(endpoint,init);
  expect(state.agents).toHaveLength(0);
});
it('routes through an explicitly configured proxy without changing auth, body or cancellation',async()=>{
  vi.stubEnv('OPENROUTER_PROXY_URL','http://fixture-user:fixture-password@proxy.invalid:3128');
  const signal=new AbortController().signal;
  const init={method:'POST',headers:{Authorization:'Bearer fixture'},body:'{}',signal};
  await fetchOpenRouter(endpoint,init);
  expect(state.requests).toHaveBeenCalledExactlyOnceWith(endpoint,{...init,dispatcher:state.agents[0]});
  expect(state.agents).toHaveLength(1);
});
it('sends the tested provider-diverse model chain for text requests',async()=>{
  const body={model:'openai/gpt-6-luna',messages:[{role:'user',content:'fixture'}],max_tokens:8};
  await fetchOpenRouter(endpoint,{method:'POST',headers:{Authorization:'Bearer fixture'},body:JSON.stringify(body)});
  const sent=JSON.parse(String(state.requests.mock.calls[0][1].body));
  expect(sent).not.toHaveProperty('model');
  expect(sent.models).toEqual(['openai/gpt-6-luna', 'qwen/qwen3.7-flash', 'deepseek/deepseek-v4.1-flash-1214']);
  expect(sent.messages).toEqual(body.messages);
  expect(sent.max_tokens).toBe(8);
});
it('uses only image-capable fallbacks for vision requests',async()=>{
  const body={model:'openai/gpt-6-luna',messages:[{role:'user',content:[{type:'image_url',image_url:{url:'data:image/png;base64,fixture'}}]}]};
  await fetchOpenRouter(endpoint,{method:'POST',body:JSON.stringify(body)});
  const sent=JSON.parse(String(state.requests.mock.calls[0][1].body));
  expect(sent.models).toEqual(['openai/gpt-6-luna', 'qwen/qwen3.7-flash', 'deepseek/deepseek-v4.1-flash-1214']);
});
it('continues through model batches after a region denial while keeping each batch under OpenRouter limits',async()=>{
  state.requests
    .mockResolvedValueOnce(Response.json({error:{code:403,message:'This model is not available in your region.'}},{status:403}))
    .mockResolvedValueOnce(Response.json({error:{code:429,message:'Provider busy'}},{status:429}))
    .mockResolvedValueOnce(Response.json({model:'microsoft/phi-4',choices:[{message:{content:'ok'}}]}));
  const body={model:'openai/gpt-6-luna',messages:[{role:'user',content:'fixture'}]};
  const response=await fetchOpenRouter(endpoint,{method:'POST',body:JSON.stringify(body)});
  expect(response.status).toBe(200);
  const sent=state.requests.mock.calls.map(([,init])=>JSON.parse(String(init.body)));
  expect(sent.map(request=>request.models)).toEqual([
    ['openai/gpt-6-luna','qwen/qwen3.7-flash','deepseek/deepseek-v4.1-flash-1214'],
    ['thinkingmachines/inkling-2-mini','mistralai/mistral-5-nano','meta-llama/llama-3.1-8b-instruct'],
    ['microsoft/phi-4','openrouter/auto'],
  ]);
  expect(sent.every(request=>request.models.length<=3)).toBe(true);
});
it('uses the broad router for file inputs and leaves image generation models alone',async()=>{
  const fileBody={model:'openai/gpt-6-luna',messages:[{role:'user',content:[{type:'file',file:{filename:'brief.pdf',file_data:'data:application/pdf;base64,fixture'}}]}]};
  await fetchOpenRouter(endpoint,{method:'POST',body:JSON.stringify(fileBody)});
  expect(JSON.parse(String(state.requests.mock.calls[0][1].body)).models).toEqual(['openai/gpt-6-luna','openrouter/auto']);
  const imageBody={model:'google/gemini-3.1-flash-image',modalities:['image','text'],messages:[{role:'user',content:'fixture'}]};
  await fetchOpenRouter(endpoint,{method:'POST',body:JSON.stringify(imageBody)});
  expect(JSON.parse(String(state.requests.mock.calls[1][1].body))).toEqual(imageBody);
});
it('keeps the caller-selected model when model fallback is disabled',async()=>{
  const body={model:'openai/gpt-6-luna',messages:[{role:'user',content:'fixture'}]};
  await fetchOpenRouter(endpoint,{method:'POST',modelFallback:false,body:JSON.stringify(body)});
  expect(JSON.parse(String(state.requests.mock.calls[0][1].body))).toEqual(body);
  expect(state.requests.mock.calls[0][1]).not.toHaveProperty('modelFallback');
});
it('reuses an agent and closes an old route when configuration changes or returns to direct',async()=>{
  vi.stubEnv('OPENROUTER_PROXY_URL','https://proxy-one.invalid:3128');
  await fetchOpenRouter(endpoint,{method:'POST'});await fetchOpenRouter(endpoint,{method:'POST'});
  expect(state.agents).toHaveLength(1);
  vi.stubEnv('OPENROUTER_PROXY_URL','http://proxy-two.invalid:3128');
  await fetchOpenRouter(endpoint,{method:'POST'});
  expect(state.agents[0].close).toHaveBeenCalledTimes(1);
  expect(state.agents).toHaveLength(2);
  vi.stubEnv('OPENROUTER_PROXY_URL','');
  await fetchOpenRouter(endpoint,{method:'POST'});
  expect(state.agents[1].close).toHaveBeenCalledTimes(1);
  expect(state.requests.mock.calls.at(-1)?.[1]).not.toHaveProperty('dispatcher');
});
it.each(['socks5://user:password@proxy.invalid:1080','not-a-proxy'])('rejects invalid proxy settings before sending and keeps credentials out of errors: %s',async proxy=>{
  vi.stubEnv('OPENROUTER_PROXY_URL',proxy);
  expect(()=>fetchOpenRouter(endpoint,{method:'POST'})).toThrow('OPENROUTER_PROXY_URL');
  try{fetchOpenRouter(endpoint,{method:'POST'});}catch(e){expect((e as Error).message).not.toContain('password');}
  expect(state.requests).not.toHaveBeenCalled();
});
