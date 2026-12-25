export const scaleFields = [
  { key: "employees", label: "Tổng nhân viên", min: 5, max: 300 },
  { key: "operators", label: "Người dùng vận hành", min: 1, max: 100 },
  { key: "sales", label: "Người dùng sales / CSKH", min: 0, max: 30 },
  { key: "branches", label: "Chi nhánh / cơ sở", min: 1, max: 10 },
] as const;

export type ScaleField = typeof scaleFields[number]["key"];
export type Scale = Record<ScaleField, string>;
export type Payment = "month" | "year" | "two-years" | "three-years";
export type PlanCode = "basic" | "advanced" | "complete";
export type IndustryPackage = "none" | "retail" | "education" | "labor" | "healthcare" | "gym";
export type LegacyIndustryPackage = IndustryPackage | "architecture" | "legal";
export type IndustryModuleCode =
  | "retail-pos" | "retail-shifts" | "retail-partner" | "inventory" | "repair"
  | "education-students" | "education-attendance" | "education-partner"
  | "labor-recruitment" | "labor-workforce" | "labor-partner"
  | "healthcare-clinic" | "healthcare-equipment" | "healthcare-supplies" | "healthcare-leads"
  | "gym-members" | "gym-inbody" | "gym-nutrition" | "gym-pt";

export type IndustryPricingSelection = {
  industryPackage: IndustryPackage;
  secondIndustryPackage: IndustryPackage;
  completeIndustryPackage: boolean;
  extraModules: IndustryModuleCode[];
};

export type PricingErrorField = ScaleField | "industryPackage" | "secondIndustryPackage" | "extraModules";

export const initialIndustryPricingSelection: IndustryPricingSelection = {
  industryPackage: "none",
  secondIndustryPackage: "none",
  completeIndustryPackage: true,
  extraModules: [],
};

export const microScale = { employees: 10, operators: 3, sales: 1, branches: 1 } as const;

export const industryModulePrices: Array<{
  code: IndustryModuleCode;
  name: string;
  industry: Exclude<IndustryPackage, "none">;
  monthlyPrice: number;
  moduleKey: string;
}> = [
  { code: "retail-pos", name: "Bán lẻ & POS", industry: "retail", monthlyPrice: 500000, moduleKey: "retail" },
  { code: "retail-shifts", name: "Ca POS", industry: "retail", monthlyPrice: 150000, moduleKey: "retail" },
  { code: "retail-partner", name: "Đối tác bán lẻ", industry: "retail", monthlyPrice: 250000, moduleKey: "retail-partner" },
  { code: "inventory", name: "Kho & Sản phẩm", industry: "retail", monthlyPrice: 200000, moduleKey: "inventory" },
  { code: "repair", name: "Sửa chữa & bảo hành", industry: "retail", monthlyPrice: 300000, moduleKey: "repair" },
  { code: "education-students", name: "Học viên & lớp học", industry: "education", monthlyPrice: 350000, moduleKey: "student" },
  { code: "education-attendance", name: "Điểm danh & học phí", industry: "education", monthlyPrice: 250000, moduleKey: "student" },
  { code: "education-partner", name: "Đối tác đào tạo", industry: "education", monthlyPrice: 250000, moduleKey: "student-partner" },
  { code: "labor-recruitment", name: "Tuyển dụng", industry: "labor", monthlyPrice: 300000, moduleKey: "worker" },
  { code: "labor-workforce", name: "Lao động", industry: "labor", monthlyPrice: 500000, moduleKey: "worker" },
  { code: "labor-partner", name: "Đối tác lao động", industry: "labor", monthlyPrice: 300000, moduleKey: "labor-partner" },
  { code: "healthcare-clinic", name: "Y tế – Phòng khám", industry: "healthcare", monthlyPrice: 300000, moduleKey: "healthcare" },
  { code: "healthcare-equipment", name: "Y tế – Thiết bị y tế", industry: "healthcare", monthlyPrice: 150000, moduleKey: "healthcare" },
  { code: "healthcare-supplies", name: "Y tế – Vật tư y tế", industry: "healthcare", monthlyPrice: 150000, moduleKey: "healthcare" },
  { code: "healthcare-leads", name: "Y tế – Tiếp nhận khách tiềm năng", industry: "healthcare", monthlyPrice: 100000, moduleKey: "healthcare" },
  { code: "gym-members", name: "Gym – Hội viên & chăm sóc", industry: "gym", monthlyPrice: 250000, moduleKey: "gym" },
  { code: "gym-inbody", name: "Gym – InBody, lộ trình & giáo án", industry: "gym", monthlyPrice: 250000, moduleKey: "gym" },
  { code: "gym-nutrition", name: "Gym – Dinh dưỡng", industry: "gym", monthlyPrice: 150000, moduleKey: "gym" },
  { code: "gym-pt", name: "Gym – PT & cổng hội viên", industry: "gym", monthlyPrice: 150000, moduleKey: "gym" },
];

const industryNames: Record<IndustryPackage, string> = {
  none: "Không",
  retail: "Gói Bán lẻ",
  education: "Gói Giáo dục",
  labor: "Gói Tuyển dụng lao động",
  healthcare: "Gói Y tế",
  gym: "Gói Gym",
};

const packagePrice = (industry: IndustryPackage) => industryModulePrices
  .filter(module => module.industry === industry)
  .reduce((total, module) => total + module.monthlyPrice, 0);

export const industryPackages: Array<{ code: IndustryPackage; name: string; monthlyPrice: number }> = [
  { code: "none", name: "Không", monthlyPrice: 0 },
  ...(["retail", "education", "labor", "healthcare", "gym"] as const).map(code => ({
    code,
    name: industryNames[code],
    monthlyPrice: Math.round(packagePrice(code) * 0.8),
  })),
];

const plans = [
  { code: "basic", name: "Cơ bản", base: 390000, employee: 10000, operator: 60000, sales: 80000, branch: 150000,
    industry: "1 module ngành có giá cao nhất", storage: 5, support: "Hỗ trợ qua email", chat: 50, creative: 50, creativePerUser: 2 },
  { code: "advanced", name: "Nâng cao", base: 790000, employee: 14000, operator: 80000, sales: 110000, branch: 250000,
    industry: "2 module ngành có giá cao nhất", storage: 25, support: "Hỗ trợ qua chat giờ hành chính", chat: 100, creative: 200, creativePerUser: 5 },
  { code: "complete", name: "Toàn diện", base: 1290000, employee: 18000, operator: 90000, sales: 140000, branch: 350000,
    industry: "1 gói ngành chính trọn vẹn", storage: 50, support: "Hỗ trợ ưu tiên và hướng dẫn triển khai", chat: 200, creative: 600, creativePerUser: 10 },
] as const;

type SelectionInput = IndustryPackage | Partial<IndustryPricingSelection>;

export function normalizeIndustryPricingSelection(input?: SelectionInput): IndustryPricingSelection {
  if (typeof input === "string") return { ...initialIndustryPricingSelection, industryPackage: input };
  return {
    industryPackage: input?.industryPackage ?? "none",
    secondIndustryPackage: input?.secondIndustryPackage ?? "none",
    completeIndustryPackage: input?.completeIndustryPackage ?? true,
    extraModules: Array.isArray(input?.extraModules) ? [...input.extraModules] : [],
  };
}

export function includedIndustryModules(plan: PlanCode, industry: IndustryPackage, completePackage = true) {
  const modules = industryModulePrices.filter(module => module.industry === industry)
    .sort((a, b) => b.monthlyPrice - a.monthlyPrice || industryModulePrices.indexOf(a) - industryModulePrices.indexOf(b));
  if (!modules.length) return [];
  const count = plan === "basic" ? 1 : plan === "advanced" ? 2 : modules.length;
  if (plan === "complete" || completePackage) return modules;
  return modules.slice(0, count);
}

function modulePrice(module: IndustryModuleCode) {
  return industryModulePrices.find(item => item.code === module);
}

export function quoteErp(scale: Scale, payment: Payment, selectionInput: SelectionInput = "none") {
  const selection = normalizeIndustryPricingSelection(selectionInput);
  const errors: Partial<Record<PricingErrorField, string>> = {};
  for (const { key, min, max } of scaleFields) {
    const value = Number(scale[key]);
    if (!String(scale[key]).trim() || !Number.isInteger(value) || value < min || value > max) {
      errors[key] = `Nhập số nguyên từ ${min} đến ${max}.`;
    }
  }
  const employees = Number(scale.employees);
  const operators = Number(scale.operators);
  const sales = Number(scale.sales);
  const branches = Number(scale.branches);
  if (!errors.employees && !errors.operators && !errors.sales && operators + sales > employees) {
    errors.employees = "Tổng nhân viên phải đủ bao gồm người dùng vận hành và sales.";
  }
  if (!industryPackages.some(pkg => pkg.code === selection.industryPackage)) {
    errors.industryPackage = "Gói ngành chính không hợp lệ.";
  }
  if (!industryPackages.some(pkg => pkg.code === selection.secondIndustryPackage)) {
    errors.secondIndustryPackage = "Gói ngành mua thêm không hợp lệ.";
  } else if (selection.secondIndustryPackage !== "none" && selection.secondIndustryPackage === selection.industryPackage) {
    errors.secondIndustryPackage = "Gói ngành mua thêm phải khác gói ngành chính.";
  }
  if (typeof selection.completeIndustryPackage !== "boolean") {
    errors.industryPackage = "Tùy chọn hoàn thiện gói ngành không hợp lệ.";
  }
  const selectedModules = selection.extraModules.map(modulePrice);
  if (selection.extraModules.length > 3 || selectedModules.some(module => !module) ||
      new Set(selection.extraModules).size !== selection.extraModules.length) {
    errors.extraModules = "Chọn tối đa ba module bổ sung khác nhau.";
  } else if (selectedModules.some(module => module && (module.industry === selection.industryPackage || module.industry === selection.secondIndustryPackage))) {
    errors.extraModules = "Module bổ sung phải thuộc ngành khác với các gói đã chọn.";
  }

  const months = payment === "month" ? 1 : payment === "year" ? 12 : payment === "two-years" ? 24 : 36;
  const quotes = Object.keys(errors).length ? [] : plans.map(plan => {
    const listMonthly = plan.base + employees * plan.employee + operators * plan.operator +
      sales * plan.sales + (branches - 1) * plan.branch;
    const discountRate = payment === "two-years" ? 0.08 : payment === "three-years" ? 0.15 : 0;
    const baseDue = Math.round(listMonthly * months * (1 - discountRate));
    const discountAmount = Math.round(listMonthly * months * discountRate);
    const primaryModules = industryModulePrices.filter(module => module.industry === selection.industryPackage);
    const primaryIncludedModules = includedIndustryModules(plan.code, selection.industryPackage, false);
    const primaryRemaining = primaryModules.reduce((total, module) => total + module.monthlyPrice, 0) -
      primaryIncludedModules.reduce((total, module) => total + module.monthlyPrice, 0);
    const primaryCompletionMonthly = selection.completeIndustryPackage && plan.code !== "complete"
      ? Math.round(primaryRemaining * 0.8) : 0;
    const secondIndustryMonthly = industryPackages.find(pkg => pkg.code === selection.secondIndustryPackage)?.monthlyPrice ?? 0;
    const extraModulesMonthly = selectedModules.reduce((total, module) => total + (module?.monthlyPrice ?? 0), 0);
    const industryPackageMonthly = primaryCompletionMonthly + secondIndustryMonthly + extraModulesMonthly;
    const industryPackageDue = industryPackageMonthly * months;
    const due = baseDue + industryPackageDue;
    const packageParts = [
      primaryCompletionMonthly ? `${industryNames[selection.industryPackage]} hoàn thiện` : "",
      secondIndustryMonthly ? `${industryNames[selection.secondIndustryPackage]} bổ sung` : "",
      ...selectedModules.map(module => module?.name ?? ""),
    ].filter(Boolean);
    return {
      ...plan,
      listMonthly,
      monthly: due / months,
      due,
      months,
      discountRate,
      discountAmount,
      baseDue,
      industryPackageName: packageParts.join(", ") || "Không mua thêm",
      industryPackageMonthly,
      industryPackageDue,
      primaryIncludedModuleCodes: includedIndustryModules(plan.code, selection.industryPackage, selection.completeIndustryPackage)
        .map(module => module.code),
      chatCredits: employees * plan.chat,
      creativeCredits: plan.creative + (operators + sales) * plan.creativePerUser,
    };
  });
  return { errors, quotes };
}

// Temporary public checkout test. Keep the standard contract basis for renewals.
const publicBasicTestTotal: number | null = 10_000;

export function quotePublicErp(scale: Scale, payment: Payment, selection: IndustryPricingSelection) {
  const result = quoteErp(scale, payment, selection);
  const testTotal = publicBasicTestTotal;
  const defaultAnnual = payment === "year" && scale.employees === "10" && scale.operators === "3" &&
    scale.sales === "1" && scale.branches === "1" && selection.industryPackage === "none" &&
    selection.secondIndustryPackage === "none" && selection.extraModules.length === 0;
  return { ...result, quotes: result.quotes.map(plan => {
    const testPrice = testTotal !== null && defaultAnnual && plan.code === "basic";
    const due = testPrice ? testTotal : plan.due;
    return { ...plan, contractDue: plan.due, testPrice, due, monthly: due / plan.months,
      baseDue: due - plan.industryPackageDue, listMonthly: testPrice ? due / plan.months : plan.listMonthly };
  }) };
}

/** Retains the original v5 calculation for existing contracts and renewal checks. */
export function quoteErpV5(scale: Scale, payment: Payment, industryPackage: LegacyIndustryPackage = "none") {
  const errors: Partial<Record<ScaleField, string>> = {};
  for (const { key, min, max } of scaleFields) {
    const value = Number(scale[key]);
    if (!String(scale[key]).trim() || !Number.isInteger(value) || value < min || value > max) errors[key] = `Nhập số nguyên từ ${min} đến ${max}.`;
  }
  const employees = Number(scale.employees);
  const operators = Number(scale.operators);
  const sales = Number(scale.sales);
  const branches = Number(scale.branches);
  if (!errors.employees && !errors.operators && !errors.sales && operators + sales > employees)
    errors.employees = "Tổng nhân viên phải đủ bao gồm người dùng vận hành và sales.";
  const isMicro = employees <= microScale.employees && operators <= microScale.operators && sales <= microScale.sales && branches === microScale.branches;
  const months = payment === "month" ? 1 : payment === "year" ? 12 : payment === "two-years" ? 24 : 36;
  const legacyPrices: Record<LegacyIndustryPackage, number> = {
    none: 0, retail: 1120000, education: 680000, labor: 880000, healthcare: 560000,
    architecture: 320000, gym: 640000, legal: 320000,
  };
  const legacyNames: Record<LegacyIndustryPackage, string> = {
    none: "Không mua thêm", retail: "Bán lẻ", education: "Giáo dục", labor: "Tuyển dụng lao động",
    healthcare: "Y tế", architecture: "Kiến trúc", gym: "Gym", legal: "Pháp luật",
  };
  const quotes = Object.keys(errors).length ? [] : plans.map(plan => {
    const listMonthly = plan.base + employees * plan.employee + operators * plan.operator + sales * plan.sales + (branches - 1) * plan.branch;
    const discountRate = payment === "two-years" ? (plan.code === "basic" && isMicro ? 0.05 : 0.08)
      : payment === "three-years" ? (plan.code === "basic" && isMicro ? 0.1 : 0.15) : 0;
    const baseDue = payment === "month" ? Math.round(listMonthly * 1.2) : Math.round(listMonthly * months * (1 - discountRate));
    const discountAmount = Math.round(listMonthly * months * discountRate);
    const industryPackageDue = legacyPrices[industryPackage] * months;
    const due = baseDue + industryPackageDue;
    return {
      ...plan, listMonthly, monthly: due / months, due, months, discountRate, discountAmount, baseDue,
      industryPackageName: legacyNames[industryPackage], industryPackageMonthly: legacyPrices[industryPackage], industryPackageDue,
      primaryIncludedModuleCodes: [], chatCredits: employees * plan.chat,
      creativeCredits: plan.creative + (operators + sales) * plan.creativePerUser,
    };
  });
  return { errors, quotes };
}
