import { isModuleEnabled } from "../config/modules";
import React, { useState, useEffect, lazy, Suspense } from "react";
import { Building2 } from "lucide-react";
import { HRSubTabType, EmployeeNode, TrainingCourse, UserProfile } from "../types";
import { useAuth } from "../context/AuthContext";
import { useBranch } from "../context/BranchContext";
import { authService, getAccessToken } from "../services/authService";
import { toast } from "./Toast";
import { getApiErrorMessage } from "../utils/errorMessage";
import { useSubTabRouter } from "../hooks/useSubTabRouter";
import { HR_SUB_TAB_ROUTES } from "../router/subTabRoutes";
import { ModuleNavigation, ModuleNavigationButton } from "../components/common/ModuleNavigation";
import { HrFilledSidebarIcon, type HrFilledIconName } from "../components/common/HrFilledSidebarIcon";
import "./hr-tab.css";

// Lazy-loaded subcomponents
const OrgChartTab = lazy(() => import("../components/hr/OrgChartTab"));
const KanbanTab = lazy(() => import("../components/hr/KanbanTab"));
const TrainingTab = lazy(() => import("../components/hr/TrainingTab"));
const WorkflowTab = lazy(() => import("../components/hr/WorkflowTab"));
const HrScheduleTab = lazy(() => import("../components/hr/HrScheduleTab"));
const PayrollTab = lazy(() => import("../components/hr/PayrollTab"));
const ContractsTab = lazy(() => import("../components/hr/ContractsTab"));
const CelebrationEmailTab = lazy(() => import("../components/hr/CelebrationEmailTab"));
const EmployeePayslips = lazy(() => import("../components/hr/EmployeePayslips"));
const RecruitmentTab = lazy(() => import("../components/hr/recruitment/RecruitmentTab"));
const HrDepartmentTab = lazy(() => import("../components/hr/HrDepartmentTab"));
const BranchManagementTab = lazy(() => import("../components/settings/BranchManagementTab"));
const CELEBRATION_TAB = "EMAIL CHÚC MỪNG" as HRSubTabType;
const RECRUITMENT_TAB = "TUYỂN DỤNG" as HRSubTabType;
const DEPARTMENT_TAB = "PHÒNG BAN" as HRSubTabType;
const BRANCH_TAB = "CHI NHÁNH" as HRSubTabType;

export function canAccessRecruitment(role: string | undefined, hasPermission: (code: string) => boolean) {
  return role === "superadmin" || role === "admin" || hasPermission("recruitment:read") || hasPermission("recruitment:manage");
}

export default function HRTab() {
  const { userProfile, hasPermission } = useAuth();
  const { activeBranchId } = useBranch();
  const isManager =
    userProfile?.role === "superadmin" ||
    userProfile?.role === "admin" ||
    userProfile?.role === "manager";
  // Custom roles (e.g. "hr") granted the timekeeping permissions via RolePermission
  // must also be able to view/manage everyone's attendance, not just their own -
  // scoped to CalendarTab only, so it doesn't leak "manager" rights into other HR tabs.
  const hasContractPermissions = false;
  const canViewAllAttendance = (isManager || hasPermission("timekeeping:read") || hasPermission("timekeeping:manage") || hasPermission("payroll-period:manage")) && !hasContractPermissions;
  const canManageAttendance = (isManager || hasPermission("timekeeping:manage")) && !hasContractPermissions;
  const canManageTimekeeping = userProfile?.role === "superadmin" || userProfile?.role === "admin" || hasPermission("timekeeping:manage");
  const canManageCalendar = userProfile?.role === "superadmin" || userProfile?.role === "admin";
  const canEditAttendance = (canManageAttendance || hasPermission("payroll-period:manage")) && !hasContractPermissions;
  const canManageOrgChart = isManager || hasPermission("access:manage");
  const advanced = userProfile?.canUseAdvancedFeatures === true;
  const complete = userProfile?.canUseCompleteFeatures === true;
  const canUseWork = userProfile?.canUseWorkManagement === true;
  const canManageKanban = isManager || hasPermission("work:manage");
  const isPayrollManager = userProfile?.role === "superadmin" || userProfile?.role === "admin";
  const canReconcile = userProfile?.canReconcilePayroll === true;
  const canUsePayroll = userProfile?.canManagePayroll === true;
  const canViewPayroll = (isPayrollManager || hasPermission("payroll-period:read") || hasPermission("payroll-period:manage"));
  const canManageCelebration = complete && userProfile?.canUseCompanyCommunications && (userProfile.role === "admin" || hasPermission("settings:manage"));
  const canManageDepartments = userProfile?.role === "superadmin" || hasPermission("access:manage") || hasPermission("hr:manage");
  const canViewDepartments = canManageDepartments || hasPermission("access:read") || hasPermission("hr:read");
  const canManageBranches = userProfile?.role === "admin";
  const hasRecruitmentAccess = canAccessRecruitment(userProfile?.role, hasPermission);
  const canManageRecruitment =
    userProfile?.role === "admin" || userProfile?.role === "superadmin" || hasPermission("recruitment:manage");

  const [subTab, setSubTab] = useSubTabRouter<HRSubTabType>(HR_SUB_TAB_ROUTES, "SƠ ĐỒ TỔ CHỨC");
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (subTab === "PAYROLL" && !canUsePayroll) setSubTab("SƠ ĐỒ TỔ CHỨC");
    if ((!advanced && (subTab === "ĐÀO TẠO" || subTab === "HỢP ĐỒNG")) ||
      (!complete && subTab === "QUY TRÌNH") || (!canManageCelebration && subTab === CELEBRATION_TAB)) setSubTab("SƠ ĐỒ TỔ CHỨC");
    if (subTab === "Giao Việc" && !canUseWork) setSubTab("SƠ ĐỒ TỔ CHỨC");
    if (subTab === RECRUITMENT_TAB && !hasRecruitmentAccess) setSubTab("SƠ ĐỒ TỔ CHỨC");
    if (subTab === DEPARTMENT_TAB && !canViewDepartments) setSubTab("SƠ ĐỒ TỔ CHỨC");
    if (subTab === BRANCH_TAB && !canManageBranches) setSubTab("SƠ ĐỒ TỔ CHỨC");
  }, [subTab, advanced, complete, canManageCelebration, canUseWork, canUsePayroll, hasRecruitmentAccess, canViewDepartments, canManageBranches, setSubTab]);

  // SaaS States
  const [companies, setCompanies] = useState<any[]>([]);
  const [selectedCompanyCode, setSelectedCompanyCode] = useState<string>("");
  const [courses, setCourses] = useState<TrainingCourse[]>([]);
  const [targetTrainingCourseId, setTargetTrainingCourseId] = useState<string | null>(null);

  // Load companies for superadmin, or set selected company code for admin/manager/user
  useEffect(() => {
    const loadCompanies = async () => {
      if (!userProfile) return;

      if (userProfile.role === "superadmin") {
        try {
          const comps = await authService.getAllCompanies();
          setCompanies(comps);
          if (comps.length > 0) {
            setSelectedCompanyCode(comps[0].code);
          } else {
            setSelectedCompanyCode("SYSTEM");
          }
        } catch (err) {
          console.error("Lỗi khi tải danh sách công ty:", err);
          setSelectedCompanyCode("SYSTEM");
        }
      } else if (userProfile.companyCode) {
        setSelectedCompanyCode(userProfile.companyCode);
      } else {
        setSelectedCompanyCode("SYSTEM");
      }
    };
    loadCompanies();
  }, [userProfile?.uid, userProfile?.role, userProfile?.companyCode]);

  // Fetch users list from Firestore based on company filter
  const fetchUsers = async () => {
    if (!selectedCompanyCode) return;
    setLoading(true);
    try {
      let data: UserProfile[] = [];
      if (selectedCompanyCode === "SYSTEM") {
        if (userProfile?.role === "superadmin") {
          const allUsers = await authService.getAllUsers();
          data = allUsers.filter((u) => !u.companyCode || u.companyCode === "SYSTEM");
        } else {
          data = userProfile ? [userProfile] : [];
        }
      } else {
        const branchId = selectedCompanyCode === userProfile?.companyCode ? activeBranchId || undefined : undefined;
        data = await authService.getUsersByCompany(selectedCompanyCode, branchId);
      }
      setUsersList(data);
    } catch (error) {
      console.error("Lỗi khi tải danh sách nhân sự:", error);
      toast.error(getApiErrorMessage(error, "Không thể tải sơ đồ nhân sự."));
    } finally {
      setLoading(false);
    }
  };

  const fetchCourses = async (companyCode: string) => {
    if (!advanced || !companyCode) return;
    try {
      const res = await fetch("/api/v1/crud/training-courses", {
        headers: {
          "Authorization": `Bearer ${getAccessToken()}`,
        },
      });
      if (!res.ok) throw new Error("Không thể tải danh sách khóa học");
      const json = await res.json();
      const list: TrainingCourse[] = (json.data || []).map((item: any) => ({
        ...item,
        id: item._id,
      }));
      setCourses(list);
    } catch (err) {
      console.error("Lỗi tải khóa học:", err);
    }
  };

  useEffect(() => {
    const refreshUsersAfterMutation = () => {
      if (selectedCompanyCode) void fetchUsers();
    };
    window.addEventListener("user-mutation", refreshUsersAfterMutation);
    if (selectedCompanyCode) {
      fetchUsers();
      if (advanced) void fetchCourses(selectedCompanyCode);
      else setCourses([]);
    }
    return () => window.removeEventListener("user-mutation", refreshUsersAfterMutation);
  }, [selectedCompanyCode, userProfile?.uid, activeBranchId, advanced]);

  // Map user profile from Firestore to EmployeeNode tree model
  const employees: EmployeeNode[] = usersList.map((usr) => ({
    id: usr.uid,
    name: usr.displayName,
    role: usr.jobTitle || (
      usr.role === "superadmin" ? "CEO" :
      usr.role === "admin" ? "Quản trị viên" :
      usr.role === "branch_owner" ? "Chủ chi nhánh" :
      usr.role === "manager" ? "Quản lý" : "Nhân viên"
    ),
    department: usr.department || "Ban Giám đốc",
    email: usr.email,
    phone: usr.phone || "Chưa cập nhật",
    avatar:
      usr.photoURL && (usr.photoURL.startsWith("http") || usr.photoURL.startsWith("/"))
        ? usr.photoURL
        : `https://ui-avatars.com/api/?name=${encodeURIComponent(usr.displayName)}&background=random&color=fff`,
    level: usr.level || (
      usr.role === "superadmin" ? 0 :
      usr.role === "admin" ? 1 :
      usr.role === "branch_owner" ? 2 :
      usr.role === "manager" ? 3 : 4
    ),
    parentId: usr.parentId,
    status: usr.status || "offline",
    division: usr.division || "Khối Vận Hành",
    isLeader: usr.isLeader,
    jobDescriptionLink: usr.jobDescriptionLink || "",
    monthlySalary: usr.monthlySalary,
  }));

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-surface" id="hr_tab_wrapper" data-flush-card="true">
      <h1 className="sr-only text-balance">Quản lý Nhân sự - {subTab}</h1>

      {/* Sub Tabs switcher navigation bar */}
      <ModuleNavigation label="Mục Nhân sự" activeValue={subTab} className="mb-2 lg:mb-0" id="hr_sub_tabs_bar" actions={userProfile?.role === "superadmin" && <div className="flex items-center gap-2">
        <Building2 className="size-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
        <select aria-label="Chọn doanh nghiệp Nhân sự" value={selectedCompanyCode} onChange={(e) => setSelectedCompanyCode(e.target.value)} className="max-w-[60vw] cursor-pointer rounded-xl border border-outline-variant bg-surface-container-lowest p-1.5 text-xs font-medium text-on-surface outline-none focus-visible:outline-2 focus-visible:outline-primary sm:max-w-none">
          <option value="SYSTEM">Hệ thống (SYSTEM)</option>
          {companies.map((c) => <option key={c.id || c._id || c.code} value={c.code}>{c.name} ({c.code})</option>)}
        </select>
      </div>}>
            {[
              { id: "SƠ ĐỒ TỔ CHỨC", label: "Sơ đồ tổ chức", icon: "organization" },
              ...(canViewDepartments ? [{ id: DEPARTMENT_TAB, label: "Phòng ban", icon: "department" }] : []),
              ...(canManageBranches ? [{ id: BRANCH_TAB, label: "Chi nhánh", icon: "branch" }] : []),
              ...(advanced ? [{ id: "ĐÀO TẠO", label: "Đào tạo", icon: "training" }] : []),
              ...(complete ? [{ id: "QUY TRÌNH", label: "Quy trình", icon: "workflow" }] : []),
              ...(canUseWork ? [{ id: "Giao Việc", label: "Giao việc", icon: "tasks" }] : []),
              { id: "LỊCH", label: "Lịch & Ca làm việc", icon: "calendar" },
              ...(advanced ? [{ id: "HỢP ĐỒNG", label: "Hợp đồng", icon: "contract" }] : []),
              ...(canUsePayroll ? [{ id: "PAYROLL", label: "Bảng lương", icon: "payroll" }] : []),
              ...(canManageCelebration ? [{ id: CELEBRATION_TAB, label: "Email chúc mừng", icon: "celebration" }] : []),
              ...(hasRecruitmentAccess ? [{ id: RECRUITMENT_TAB, label: "Tuyển dụng", icon: "recruitment" }] : []),
            ].map((tab) => {
              const isActive = subTab === tab.id;
              return (
                <ModuleNavigationButton
                  key={tab.id}
                  active={isActive}
                  icon={<HrFilledSidebarIcon name={tab.icon as HrFilledIconName} twoTone palette="kpi-blue" className="hr-nav-icon size-5" />}
                  preferProvidedIcon
                  title={tab.label}
                  onClick={() => setSubTab(tab.id as HRSubTabType)}
                >
                  {tab.label}
                </ModuleNavigationButton>
              );
            })}
      </ModuleNavigation>

      {/* Conditional Rendering of Modular Tab Components */}
      <Suspense fallback={<TabLoader label="Đang tải dữ liệu nhân sự..." />}>
        {subTab === DEPARTMENT_TAB && canViewDepartments && (
          <HrDepartmentTab companyCode={selectedCompanyCode} fetchUsers={fetchUsers} canManage={canManageDepartments} />
        )}

        {subTab === BRANCH_TAB && canManageBranches && (
          <div className="min-h-0 flex-1 overflow-y-auto bg-surface">
            <BranchManagementTab presentation="table" />
          </div>
        )}

        {subTab === "SƠ ĐỒ TỔ CHỨC" && (
          <OrgChartTab
            userProfile={userProfile}
            selectedCompanyCode={selectedCompanyCode}
            usersList={usersList}
            employees={employees}
            fetchUsers={fetchUsers}
            isManager={canManageOrgChart}
            companies={companies}
            courses={courses}
            fetchCourses={fetchCourses}
            loading={loading}
            activeBranchId={activeBranchId || undefined}
          />
        )}

        {canUseWork && subTab === "Giao Việc" && (
          <KanbanTab
            userProfile={userProfile}
            selectedCompanyCode={selectedCompanyCode}
            employees={employees}
            isManager={canManageKanban}
            usersList={usersList}
            activeBranchId={activeBranchId || undefined}
            onOpenTraining={(courseId) => { if (!advanced) return; setTargetTrainingCourseId(courseId); setSubTab("ĐÀO TẠO"); }}
          />
        )}

        {advanced && subTab === "ĐÀO TẠO" && (
          <TrainingTab
            userProfile={userProfile}
            selectedCompanyCode={selectedCompanyCode}
            isManager={isManager}
            courses={courses}
            setCourses={setCourses}
            fetchCourses={fetchCourses}
            employees={employees}
            targetCourseId={targetTrainingCourseId}
            onTargetCourseOpened={() => setTargetTrainingCourseId(null)}
          />
        )}

        {complete && subTab === "QUY TRÌNH" && (
          <WorkflowTab
            userProfile={userProfile}
            selectedCompanyCode={selectedCompanyCode}
            isManager={isManager}
            activeBranchId={activeBranchId || undefined}
          />
        )}

        {canUsePayroll && subTab === "PAYROLL" && (
          canViewPayroll ? (
            <PayrollTab canReconcile={canReconcile} canManage={isPayrollManager || hasPermission("payroll-period:manage")} canPublishPayslips={isPayrollManager || hasPermission("payroll-payment:manage")} canExportPayslips={isPayrollManager || hasPermission("payroll-payment:read") || hasPermission("payroll-payment:manage")} />
          ) : (
            <EmployeePayslips canReconcile={canReconcile} />
          )
        )}
        {subTab === CELEBRATION_TAB && canManageCelebration && <CelebrationEmailTab staffLogOnly={
          !userProfile.canUseAdvancedMarketing || !isModuleEnabled(userProfile.enabledModules, "marketing") ||
          !(userProfile.role === "admin" || userProfile.role === "superadmin" || hasPermission("marketing:read") || hasPermission("marketing:manage"))
        } />}
        {subTab === RECRUITMENT_TAB && hasRecruitmentAccess && <RecruitmentTab key={activeBranchId} canManage={canManageRecruitment} />}
        {advanced && subTab === "HỢP ĐỒNG" && <ContractsTab canManage={canManageOrgChart} companyCode={selectedCompanyCode} branchId={activeBranchId || undefined} />}
        {subTab === "LỊCH" && (
          <HrScheduleTab
            userProfile={userProfile}
            selectedCompanyCode={selectedCompanyCode}
            isManager={canViewAllAttendance}
            canManageAttendance={canManageAttendance}
            canEditAttendance={advanced && canEditAttendance}
            usersList={usersList}
            employees={employees}
            canManageTimekeeping={canManageTimekeeping}
            canManageCalendar={canManageCalendar}
          />
        )}
      </Suspense>
    </div>
  );
}

function TabLoader({ label }: { label: string }) {
  return (
    <div className="flex h-full min-h-[300px] flex-col items-center justify-center gap-3 rounded-2xl border border-outline-variant bg-surface-container-lowest p-6 text-center">
      <div className="size-8 animate-spin rounded-full border-4 border-primary border-t-transparent" aria-hidden="true" />
      <span role="status" className="text-pretty text-xs font-semibold text-on-surface-variant">{label}</span>
    </div>
  );
}
