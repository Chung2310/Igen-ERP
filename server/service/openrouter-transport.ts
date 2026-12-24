import { ProxyAgent } from 'undici';
import { addOpenRouterModelFallbacks } from '../../shared/llm-model';

let cachedProxy: { url: string; agent: ProxyAgent } | undefined;

/** Race connection and body decoding even if a relay ignores abort. A local
 * attempt timeout leaves the assistant turn available for model failover. */
export async function withProviderAttemptTimeout<T>(timeoutMs:number,parent:AbortSignal|undefined,work:(signal:AbortSignal)=>Promise<T>):Promise<T>{
 if(!Number.isFinite(timeoutMs)||timeoutMs<=0)throw new Error('Thời hạn gọi AI không hợp lệ.');
 const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
 let onAbort:()=>void=()=>{};
 const stopped=new Promise<never>((_resolve,reject)=>{
  onAbort=()=>{const error=parent?.reason||new DOMException('Đã hủy yêu cầu.','AbortError');controller.abort(error);reject(error);};
  parent?.addEventListener('abort',onAbort,{once:true});
  timer=setTimeout(()=>{const error=new DOMException('Dịch vụ AI phản hồi quá lâu.','TimeoutError');controller.abort(error);reject(error);},timeoutMs);
  if(parent?.aborted)onAbort();
 });
 try{return await Promise.race([stopped,Promise.resolve().then(()=>{if(controller.signal.aborted)throw controller.signal.reason;return work(controller.signal);})]);}
 finally{if(timer)clearTimeout(timer);parent?.removeEventListener('abort',onAbort);}
}

type OpenRouterRequestInit = RequestInit & { modelFallback?: boolean };

type PreparedOpenRouterRequest = {
  requestInit: RequestInit;
  baseBody?: Record<string, unknown>;
  modelGroups?: string[][];
};

function prepareOpenRouterRequest(url: string, init: OpenRouterRequestInit): PreparedOpenRouterRequest {
  const { modelFallback = true, ...requestInit } = init;
  if (!modelFallback || String(requestInit.method || 'GET').toUpperCase() !== 'POST'
    || !/\/api\/v1\/(?:chat\/completions|responses)$/.test(new URL(url).pathname)
    || typeof requestInit.body !== 'string') return { requestInit };
  try {
    const body = JSON.parse(requestInit.body);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { requestInit };
    const record = body as Record<string, unknown>;
    if (Array.isArray(record.models) || typeof record.model !== 'string' || !record.model.trim()) return { requestInit };
    const modelsBody = addOpenRouterModelFallbacks(record);
    if (modelsBody === record) return { requestInit };
    const models = Array.isArray(modelsBody.models) ? modelsBody.models.filter((model): model is string => typeof model === 'string') : [];
    if (models.length <= 1) return { requestInit: { ...requestInit, body: JSON.stringify(modelsBody) } };
    const baseBody = { ...modelsBody };
    delete baseBody.models;
    return {
      requestInit,
      baseBody,
      modelGroups: Array.from({ length: Math.ceil(models.length / 3) }, (_, index) => models.slice(index * 3, index * 3 + 3)),
    };
  } catch {
    return { requestInit };
  }
}

function requestForModelGroup(baseBody: Record<string, unknown>, group: string[], requestInit: RequestInit): RequestInit {
  const body = { ...baseBody };
  delete body.models;
  if (group.length > 1) {
    delete body.model;
    body.models = group;
  } else {
    body.model = group[0];
  }
  return { ...requestInit, body: JSON.stringify(body) };
}

async function canTryNextModelGroup(response: Response): Promise<boolean> {
  if ([404, 408, 429, 500, 502, 503, 504].includes(response.status)) return true;
  if (response.status !== 403) return false;
  const body = await response.clone().json().catch(() => ({}));
  const message = String((body as { error?: { message?: unknown } })?.error?.message ?? '');
  return /not available in your region|unavailable in your region/i.test(message);
}

/** Optional per-request route; TLS remains verified and other services keep their own transport. */
export function fetchOpenRouter(url: string, init: OpenRouterRequestInit = {}): Promise<Response> {
  const prepared = prepareOpenRouterRequest(url, init);
  if (!prepared.modelGroups?.length || !prepared.baseBody) return sendOpenRouterRequest(url, prepared.requestInit);
  return sendPreparedOpenRouterRequest(url, prepared);
}

async function sendPreparedOpenRouterRequest(url: string, prepared: PreparedOpenRouterRequest): Promise<Response> {
  const send = (requestInit: RequestInit) => sendOpenRouterRequest(url, requestInit);
  if (!prepared.modelGroups?.length || !prepared.baseBody) return send(prepared.requestInit);
  let lastResponse: Response | undefined;
  for (const group of prepared.modelGroups) {
    if (prepared.requestInit.signal?.aborted) throw prepared.requestInit.signal.reason ?? new DOMException('Request cancelled.', 'AbortError');
    const response = await send(requestForModelGroup(prepared.baseBody, group, prepared.requestInit));
    if (prepared.requestInit.signal?.aborted) throw prepared.requestInit.signal.reason ?? new DOMException('Request cancelled.', 'AbortError');
    if (response.ok || !await canTryNextModelGroup(response)) return response;
    lastResponse = response;
  }
  return lastResponse!;
}

function sendOpenRouterRequest(url: string, requestInit: RequestInit): Promise<Response> {
  const proxyUrl = process.env.OPENROUTER_PROXY_URL?.trim();
  if (!proxyUrl) {
    if (cachedProxy) {
      void cachedProxy.agent.close().catch(() => {});
      cachedProxy = undefined;
    }
    return fetch(url, requestInit);
  }
  let parsed: URL;
  try {
    parsed = new URL(proxyUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error();
  } catch {
    throw new Error('OPENROUTER_PROXY_URL phải là địa chỉ HTTP hoặc HTTPS hợp lệ.');
  }
  if (cachedProxy?.url !== proxyUrl) {
    const previous = cachedProxy;
    try { cachedProxy = { url: proxyUrl, agent: new ProxyAgent(proxyUrl) }; }
    catch { throw new Error('Chưa khởi tạo được proxy OpenRouter. Kiểm tra cấu hình proxy.'); }
    if (previous) void previous.agent.close().catch(() => {});
  }
  const options: RequestInit & { dispatcher: ProxyAgent } = { ...requestInit, dispatcher: cachedProxy.agent };
  return fetch(url, options);
}
