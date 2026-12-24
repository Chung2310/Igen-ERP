import { ERP_LLM_FALLBACK_MODEL, ERP_LLM_MODEL } from "../llm-model";
/** Customer replies use the same language model policy as the rest of ERP. */
export const AI_REPLY_PRIMARY_MODEL = ERP_LLM_MODEL;
export const AI_REPLY_FALLBACK_MODEL = ERP_LLM_FALLBACK_MODEL;
