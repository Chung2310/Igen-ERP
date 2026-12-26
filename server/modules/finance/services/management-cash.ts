import { RepairPaymentModel } from "../../repair/repair-payment.model";
import { CashierShiftModel } from "../../retail/models/cashier-shift.model";
import { RetailCashVoucherModel } from "../../retail/models/retail-cash-voucher.model";
import { Payment } from "../../student-management/models/payment.model";
import { User } from "../../student-management/models/user.model";
import { parsePaymentDate } from "../../student-management/utils/payment-date.util";
import { LaborPartnerPayoutModel } from "../../worker-management/labor-partners/models/payout.model";
import type { FinanceBranchScope } from "../contracts";
import { FinanceCashAccountModel, FinanceCashVoucherModel } from "../models/finance-treasury.model";
import { businessDay } from "./management-calculations";

type CashRow = {
    source: string;
    category: string;
    code: string;
    date: string;
    amount: number;
    kind: "receipt" | "payment";
    method?: string;
    counterparty?: string;
    createdByName?: string;
};

export async function additionalCashRows(scope: FinanceBranchScope, range: { from: string; to: string }, buybacks: { code: string; _id: unknown }[]) {
    const dates = { $gte: range.from, $lte: range.to };
    const times = { $gte: new Date(range.from + "T00:00:00+07:00"), $lte: new Date(range.to + "T23:59:59.999+07:00") };
    // Student payments use ownerId and branchId instead of companyCode.
    const tuition = async () => {
        const owners = await User.find({ companyCode: scope.companyCode, $or: [{ branchId: scope.branchId }, { role: "admin" }] }).select("_id").lean();
        return Payment.find({
            branchId: scope.branchId, ownerId: { $in: [scope.branchId, ...owners.map(o => String(o._id))] },
            $or: [{ paidOn: times }, { paidOn: null }],
        }).select("studentName amount method date paidOn").lean();
    };
    const [payments, repairs, payouts, vouchers, accounts, retail, shifts] = await Promise.all([
        tuition(),
        RepairPaymentModel.find({ ...scope, createdAt: times }).select("ticketCode amount createdAt").lean(),
        LaborPartnerPayoutModel.find().where("companyCode").equals(scope.companyCode).where("branchId").equals(scope.branchId)
            .where("paidAt").gte(times.$gte.getTime()).lte(times.$lte.getTime()).select("reference amount paidAt method createdBy.name reversalOfPayoutId").lean(),
        // Linked vouchers are already represented by their source. Transfers stay inside the business.
        FinanceCashVoucherModel.find({ ...scope, occurredOn: dates, status: "posted", kind: { $in: ["receipt", "payment"] }, sourceKey: null, debtId: null }).lean(),
        FinanceCashAccountModel.find(scope).select("kind").lean(),
        RetailCashVoucherModel.find({ ...scope, businessDate: dates }).lean(),
        CashierShiftModel.find({ ...scope, businessDate: dates, "cashMovements.0": { $exists: true } }).select("businessDate cashMovements").lean(),
    ]);
    const rows: CashRow[] = [];
    for (const p of payments) {
        const paid = p.paidOn ?? parsePaymentDate(p.date);
        if (!paid) continue;
        const date = businessDay(paid);
        if (date >= range.from && date <= range.to)
            rows.push({ source: "tuition", category: "tuition", code: "Thu học phí", counterparty: p.studentName, date, kind: "receipt", amount: p.amount, method: p.method });
    }
    for (const p of repairs)
        rows.push({ source: "repair", category: "repair", code: p.ticketCode, date: businessDay(p.createdAt), kind: "receipt", amount: p.amount });
    for (const p of payouts)
        rows.push({ source: "labor-partner", category: "labor-partner", code: p.reversalOfPayoutId ? "Đảo khoản chi đối tác" : p.reference || "Thanh toán đối tác", date: businessDay(p.paidAt), kind: p.amount < 0 ? "receipt" : "payment", amount: Math.abs(p.amount), method: p.method, createdByName: p.createdBy?.name });
    const methods = new Map(accounts.map(a => [String(a._id), a.kind]));
    for (const v of vouchers)
        rows.push({ source: "treasury", category: "treasury", code: v.reference || v.description, date: v.occurredOn, kind: v.kind === "receipt" ? "receipt" : "payment", amount: v.amount, method: methods.get(v.accountId) });
    for (const v of retail)
        rows.push({ source: "retail-voucher", category: "retail-voucher", code: v.reference || v.reason, date: v.businessDate, kind: v.direction === "in" ? "receipt" : "payment", amount: v.amount, method: v.account });
    const keys = new Set(buybacks.map(b => "buyback:" + b._id));
    const reasons = new Set(buybacks.map(b => "Thu mua " + b.code));
    for (const shift of shifts) for (const m of shift.cashMovements) {
        if (keys.has(m.key || m.idempotencyKey || "") || (!m.key && m.type === "out" && reasons.has(m.reason.split(":")[0]))) continue;
        rows.push({ source: "pos", category: "pos", code: m.reason, date: shift.businessDate, kind: m.type === "in" ? "receipt" : "payment", amount: m.amount, method: "cash", createdByName: m.byName });
    }
    return rows;
}
