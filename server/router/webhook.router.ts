import { publicErpPurchaseService } from "../service/public-erp-purchase.service";
import { timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { WebhookController } from '../modules/student-management/controllers/webhook.controller';
import { retailSePayController } from '../modules/retail/controllers/retail-sepay.controller';

import { sepayPaymentCode } from '../modules/marketing-suite/message/service/company-sepay.service';
import { aiCreditService } from '../modules/marketing-suite/shared/service/ai-credit.service';
import { heygenAvatarSetupService } from '../modules/marketing-suite/shared/service/heygen-avatar-setup.service';

export const webhookRouter = Router();

// Keep the legacy SePay URL working while using the same company-aware
// payment processor as the student-management webhook route.
webhookRouter.post('/payment', WebhookController.handlePaymentWebhook);
webhookRouter.post('/sepay/retail-payment', retailSePayController.webhook);

webhookRouter.post('/sepay/ai-credit', async (req, res, next) => {
  const secret = process.env.AI_CREDIT_SEPAY_API_KEY?.trim();
  if (!secret) return res.status(503).json({ success: false });
  const expected = Buffer.from(`Apikey ${secret}`);
  const received = Buffer.from(req.get('authorization') || '');
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    return res.status(401).json({ success: false });
  }
  try {
    const tx = req.body;
    if (tx?.transferType !== 'in' || String(tx.id) === '0') return res.json({ success: true });
    const legacyAvatarSetupCode = sepayPaymentCode(tx, 'AVTR');
    if (/^AVTR[A-F0-9]{12}$/.test(legacyAvatarSetupCode)) {
      if (!/^[1-9][0-9]*$/.test(String(tx.id)) || !Number.isSafeInteger(tx.transferAmount) || tx.transferAmount <= 0 || typeof tx.accountNumber !== 'string') {
        return res.status(400).json({ success: false });
      }
      const result = await heygenAvatarSetupService.processSePayPayment({
        paymentCode: legacyAvatarSetupCode,
        accountNumber: tx.accountNumber.trim(),
        transactionId: String(tx.id),
        transferAmount: tx.transferAmount,
        transactionDate: tx.transactionDate,
        referenceCode: tx.referenceCode,
      });
      if (!result.matched || result.status !== 'paid') console.warn('[HeyGen avatar setup] SePay reconciliation', tx.id, result.status || 'unmatched');
      return res.json({ success: true });
    }
    const current = sepayPaymentCode(tx, 'IGERP');
    const paymentCode = /^IGERP[A-F0-9]{12}$/.test(current) ? current : sepayPaymentCode(tx, 'AI');
    if (!/^(?:IGERP|AI)[A-F0-9]{12}$/.test(paymentCode)) return res.json({ success: true });
    if (!/^[1-9][0-9]*$/.test(String(tx.id)) || !Number.isSafeInteger(tx.transferAmount) || tx.transferAmount <= 0 || typeof tx.accountNumber !== 'string') {
      return res.status(400).json({ success: false });
    }
    if (paymentCode.startsWith('IGERP')) {
      const registration = await publicErpPurchaseService.processSePayPayment({
        paymentCode, accountNumber: tx.accountNumber.trim(), transactionId: String(tx.id),
      }, tx.transferAmount);
      if (registration.matched) {
        if (!registration.accepted) console.warn('[ERP registration] SePay reconciliation required', tx.id);
        return res.json({ success: true });
      }
      const setupResult = await heygenAvatarSetupService.processSePayPayment({
        paymentCode,
        accountNumber: tx.accountNumber.trim(),
        transactionId: String(tx.id),
        transferAmount: tx.transferAmount,
        transactionDate: tx.transactionDate,
        referenceCode: tx.referenceCode,
      });
      if (setupResult.matched) {
        if (setupResult.status !== 'paid') console.warn('[HeyGen avatar setup] SePay reconciliation', tx.id, setupResult.status || 'unmatched');
        return res.json({ success: true });
      }
    }
    const result = await aiCreditService.processSePayPayment({
      paymentCode, accountNumber: tx.accountNumber.trim(), transactionId: String(tx.id),
      transferAmount: tx.transferAmount, transactionDate: tx.transactionDate, referenceCode: tx.referenceCode,
    });
    if (!result.matched || result.status !== 'paid') console.warn('[AI Credit] SePay reconciliation', tx.id, result.status || 'unmatched');
    return res.json({ success: true });
  } catch (error) { next(error); }
});
