import { guardWrites } from "../service/erp-usage";
import { Schema, model } from "mongoose";
import { IUser } from "../interface/user.interface";

const FacebookIntegrationSchema = new Schema(
  {
    isConnected: { type: Boolean, default: false },
    pageId: { type: String, default: "" },
    pageName: { type: String, default: "" },
    pageAccessToken: { type: String, default: "" },
    appSecret: { type: String, default: "" },
    verifyToken: { type: String, default: "" },
    connectedAt: { type: Date },
    isMock: { type: Boolean, default: false },
  },
  { _id: false }
);

const TikTokIntegrationSchema = new Schema(
  {
    isConnected: { type: Boolean, default: false },
    tiktokOpenId: { type: String, index: true },
    username: { type: String, default: "" },
    displayName: { type: String, default: "" },
    avatarUrl: { type: String },
    accessToken: { type: String },
    refreshToken: { type: String },
    tokenExpiredAt: { type: Date },
    clientKey: { type: String },
    clientSecret: { type: String },
    scopes: { type: [String], default: [] },
    connectedAt: { type: Date },
    privacyLevel: { type: String, default: "SELF_ONLY" },
    isMock: { type: Boolean, default: false },
  },
  { _id: false }
);

const ZaloIntegrationSchema = new Schema(
  {
    isConnected: { type: Boolean, default: false },
    oaId: { type: String, default: "" },
    oaName: { type: String, default: "" },
    accessToken: { type: String, default: "" },
    refreshToken: { type: String, default: "" },
    tokenExpiredAt: { type: Date },
    connectedAt: { type: Date },
    isMock: { type: Boolean, default: false },
  },
  { _id: false }
);

const GoogleDriveIntegrationSchema = new Schema(
  {
    isConnected: { type: Boolean, default: false },
    driveEmail: { type: String, default: "" },
    accessToken: { type: String, default: "" },
    refreshToken: { type: String, default: "" },
    tokenExpiredAt: { type: Date },
    rootFolderId: { type: String, default: "" },
    connectedAt: { type: Date },
  },
  { _id: false }
);


export const AiAutoReplyConfigSchema = new Schema(
  {
    imageReplyEnabled: { type: Boolean, default: true },
    chatReplyEnabled: { type: Boolean, default: true },
    humanReplyPauseMinutes: { type: Number, min: 5, max: 240, default: 30 },
    customerAddressStyle: { type: String, default: "" },
    customerServiceScript: { type: String, default: "" },
    customerServiceScriptFileName: { type: String, default: "" },
    autoFollowUpEnabled: { type: Boolean, default: false },
    followUpDelayHours: { type: Number, min: 0.5, max: 2016, default: 2 },
    followUpPrompt: { type: String, default: "" },
    businessIndustry: { type: String, enum: ["general", "retail", "food_beverage", "beauty", "education", "real_estate", "services"], default: "general" },
    scenarioDocumentId: { type: String, default: "" },
    enabled: { type: Boolean, default: false },
    commentReplyEnabled: { type: Boolean, default: false },
    autoClassify: { type: Boolean, default: true },
    autoCloseDeal: { type: Boolean, default: false },
    autoFeedback: { type: Boolean, default: false },
    replyDelay: { type: Number, default: 15 },
    advancedInstructions: { type: String, default: "" },
    trainingKnowledge: { type: String, default: "" },
    model: { type: String, default: "gemini-3.5-flash" },
    disabledAt: { type: Date, default: null },
  },
  { _id: false }
);


const WorkHoursConfigSchema = new Schema(
  {
    useCustom: { type: Boolean, default: false },
    checkInLimit: { type: String, default: "08:30" },
    checkOutLimit: { type: String, default: "17:30" },
    lunchBreakStart: { type: String, default: "12:00" },
    lunchBreakEnd: { type: String, default: "13:00" },
    workingDays: { type: [Number], default: [1, 2, 3, 4, 5] },
    annualLeaveDays: { type: Number, min: 0 },
    employmentStatus: { type: String, enum: ["official", "probation", "internship"], default: "official" },
    officialDate: { type: Date },
  },
  { _id: false }
);

const SuperAdminSecuritySchema = new Schema({
  totpEnabled: { type: Boolean, default: false },
  totpSecretEncrypted: { type: String, select: false },
  recoveryCodeHashes: { type: [String], default: [], select: false },
  enrolledAt: { type: Date }, failedTotpAttempts: { type: Number, default: 0 }, lockedUntil: { type: Date },
}, { _id: false });

function removeSuperAdminSecrets(_doc: unknown, ret: Record<string, any>) {
  if (ret.superAdminSecurity) { delete ret.superAdminSecurity.totpSecretEncrypted; delete ret.superAdminSecurity.recoveryCodeHashes; }
  if (ret.elevenlabsAccess) delete ret.elevenlabsAccess.apiKey;
  if (ret.heygenAccess) delete ret.heygenAccess.apiKey;
  if (ret.canvaIntegration) {
    for (const field of ["accessToken", "refreshToken", "oauthState", "oauthStateExpiresAt", "oauthCodeVerifier"]) delete ret.canvaIntegration[field];
  }
  return ret;
}

const UserSchema = new Schema<IUser>({
  elevenlabsAccess: { type: new Schema({ apiKey: { type: String, default: "", select: false } }, { _id: false }), default: () => ({}) },
  heygenAccess: { type: new Schema({
    avatarId: { type: String, default: "" },
    avatarIds: { type: [String], default: [] },
    voiceId: { type: String, default: "" },
    apiKey: { type: String, default: "", select: false },
  }, { _id: false }), default: () => ({}) },
  canvaIntegration: { type: new Schema({ connected: { type: Boolean, default: false }, accessToken: { type: String, select: false }, refreshToken: { type: String, select: false }, tokenExpiresAt: Date, connectedAt: Date, oauthState: { type: String, select: false }, oauthStateExpiresAt: { type: Date, select: false }, oauthCodeVerifier: { type: String, select: false } }, { _id: false }), default: null },
  email: { type: String, required: true, unique: true, index: true, lowercase: true },
  password: { type: String },
  accountSetupTokenHash: { type: String, index: true, select: false },
  accountSetupTokenExpiresAt: { type: Date, select: false },
  displayName: { type: String, required: true },
  gymProfile: { type: new Schema({
    gender: { type: String, enum: ["MALE", "FEMALE", "OTHER"], default: "OTHER" },
    address: { type: String, default: "" }, specialization: { type: String, default: "" },
    yearsOfExperience: { type: Number, default: 0, min: 0 },
    certificates: { type: [String], default: [] }, bio: { type: String, default: "" },
    avatarUrl: { type: String, default: "" },
  }, { _id: false }), default: () => ({}) },
  gymProfileRevision: { type: Number, default: 1 },
  photoURL: { type: String },
  role: { type: String, default: "user" },
  createdAt: { type: Date, default: Date.now },
  birthDate: { type: Date },
  facebookIntegration: { type: FacebookIntegrationSchema, default: null },
  tiktokIntegration: { type: TikTokIntegrationSchema, default: null },
  zaloIntegration: { type: ZaloIntegrationSchema, default: null },
  googleDriveIntegration: { type: GoogleDriveIntegrationSchema, default: null },
  aiAutoReplyConfig: { type: AiAutoReplyConfigSchema, default: () => ({}) },
  jobTitle: { type: String },
  qualification: { type: String, default: "", trim: true },
  department: { type: String },
  jobDescriptionLink: { type: String },
  phone: { type: String },
  level: { type: Number },
  parentId: { type: String },
  status: { type: String, enum: ["online", "offline"], default: "offline" },
  lockedAt: { type: Date, default: null },
  disabledAt: { type: Date, default: null },
  isLeader: { type: Boolean, default: false },
  division: { type: String },
  companyCode: { type: String, index: true },
  companyName: { type: String },
  branchId: { type: String, index: true },
  activeSessionId: { type: String, default: "" },
  activeSessionIssuedAt: { type: Date },
  activeSessionLastSeenAt: { type: Date },
  activeSessionUserAgent: { type: String },
  activeSessionIp: { type: String },
  employmentStatus: { type: String, enum: ["official", "probation", "internship"], default: "official" },
  officialDate: { type: Date },
  permissions: { type: [String], default: [] },
  superAdminSecurity: { type: SuperAdminSecuritySchema },
  workHoursConfig: { type: WorkHoursConfigSchema, default: undefined },
  monthlySalary: { type: Number, min: 0 },
  
  // SMTP Configuration
  smtpHost: { type: String },
  smtpPort: { type: Number },
  smtpSecure: { type: Boolean },
  smtpUser: { type: String },
  smtpPass: { type: String },
  smtpFrom: { type: String },
  smtpSandboxEmail: { type: String },

  // SaaS / Business limits
  businessType: { type: String, enum: ["driving", "language", "general"], default: "general" },
  isActive: { type: Boolean, default: true },
  maxUsersLimit: { type: Number },
}, { toJSON: { transform: removeSuperAdminSecrets }, toObject: { transform: removeSuperAdminSecrets } });

export const UserModel = model<IUser>("User", UserSchema);
guardWrites(UserModel.collection, "User");
