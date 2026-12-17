import React, { useState, lazy, Suspense } from "react";
import { useAuth } from "../context/AuthContext";
import { getRoleDisplayName } from "../utils/permissionUtils";
import {
  User,
  Users,
  ShieldCheck,
  Calendar,
  Image as ImageIcon,
  Sliders
} from "lucide-react";
import { toast } from "./Toast";
import { ModuleNavigation, ModuleNavigationButton } from "../components/common/ModuleNavigation";
import { useSubTabRouter } from "../hooks/useSubTabRouter";
import { SETTINGS_SUB_TAB_ROUTES, type SettingsSubTabType } from "../router/subTabRoutes";
import "./settings-tab.css";

// Lazy-loaded subcomponents
const ProfileTab = lazy(() => import("../components/settings/ProfileTab"));
const SecurityTab = lazy(() => import("../components/settings/SecurityTab"));
const ErpConfigTab = lazy(() => import("../components/settings/ErpConfigTab"));
const UserAdminTab = lazy(() => import("./UserAdminTab"));

// Keep existing account-management links opening the corresponding settings section.
export function LegacyAccountSettings() {
  return <SettingsTab defaultSubTab="users" />;
}

export default function SettingsTab({ defaultSubTab = "profile" }: { defaultSubTab?: SettingsSubTabType } = {}) {
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const { userProfile, uploadAvatar } = useAuth();
  
  const [photoURL, setPhotoURL] = useState(userProfile?.photoURL || "");
  const [displayName, setDisplayName] = useState(userProfile?.displayName || "");
  const [uploading, setUploading] = useState(false);

  // Sub-tabs in Settings
  const [activeSubTab, setActiveSubTab] = useSubTabRouter<SettingsSubTabType>(SETTINGS_SUB_TAB_ROUTES, defaultSubTab);
  const canManageAccounts = userProfile?.role === "admin" || userProfile?.role === "superadmin";
  const isAccountSection = activeSubTab === "users" || activeSubTab === "roles";


  // Synchronize display name and photo url from context if it updates
  React.useEffect(() => {
    if (userProfile?.displayName) {
      setDisplayName(userProfile.displayName);
    }
    if (userProfile?.photoURL) {
      setPhotoURL(userProfile.photoURL);
    }
  }, [userProfile]);

  const handleAvatarClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error("Vui lòng chọn tệp tin hình ảnh hợp lệ!");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast.error("Kích thước hình ảnh không được vượt quá 5MB!");
      return;
    }

    setUploading(true);
    try {
      const downloadURL = await uploadAvatar(file);
      setPhotoURL(downloadURL);
    } catch (error) {
      console.error(error);
    } finally {
      setUploading(false);
    }
  };

  const getFormattedDate = () => {
    if (!userProfile?.createdAt) return "Chưa cập nhật";

    let date: Date;
    if (typeof userProfile.createdAt.toDate === "function") {
      date = userProfile.createdAt.toDate();
    } else if (userProfile.createdAt.seconds) {
      date = new Date(userProfile.createdAt.seconds * 1000);
    } else {
      date = new Date(userProfile.createdAt);
    }

    if (isNaN(date.getTime())) {
      return "Chưa cập nhật";
    }

    return date.toLocaleDateString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric"
    });
  };

  const formattedDate = getFormattedDate();

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface font-sans" id="settings_tab_container">
      <h1 className="sr-only text-balance">Cài đặt chung</h1>
      <ModuleNavigation label="Mục Cài đặt chung" activeValue={activeSubTab} className="mb-2 lg:mb-0">
        {[
          { id: "profile", label: "Hồ sơ cá nhân", icon: User },
          ...(canManageAccounts ? [
            { id: "users", label: "Danh sách tài khoản", icon: Users },
            { id: "roles", label: "Vai trò và phân quyền", icon: ShieldCheck },
          ] : []),
          { id: "erp", label: "Cấu hình ERP", icon: Sliders },
        ].map(tab => <ModuleNavigationButton key={tab.id} active={activeSubTab === tab.id} icon={<tab.icon />} onClick={() => setActiveSubTab(tab.id as SettingsSubTabType)}>{tab.label}</ModuleNavigationButton>)}
      </ModuleNavigation>

      {isAccountSection ? (
        <div className="settings-workspace flex min-h-0 flex-1 flex-col overflow-hidden">
          {canManageAccounts ? (
            <Suspense fallback={<TabLoader label="Đang tải quản trị tài khoản..." />}>
              <UserAdminTab section={activeSubTab} />
            </Suspense>
          ) : (
            <p role="alert" className="p-4 text-pretty text-sm text-on-surface">Bạn không có quyền quản trị tài khoản và phân quyền.</p>
          )}
        </div>
      ) : (
      <div className="settings-workspace min-h-0 flex-1 overflow-y-auto">
        <section className="settings-content-card min-h-full rounded-md border border-outline-variant bg-surface-container-lowest p-4 sm:p-5">
          {activeSubTab === "profile" ? (
            <div className="space-y-4">
              {/* Top Horizontal Profile Summary Card */}
              <div className="flex flex-col gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                <div className="flex items-center gap-4">
                  <input
                    type="file"
                    ref={fileInputRef}
                    className="sr-only"
                    tabIndex={-1}
                    aria-label="Chọn ảnh đại diện"
                    accept="image/*"
                    onChange={handleFileChange}
                  />
                  <button type="button" className="group relative shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" onClick={handleAvatarClick} aria-label="Thay ảnh đại diện" disabled={uploading}>
                    {uploading ? (
                      <div className="flex size-16 items-center justify-center rounded-full border-2 border-outline-variant bg-surface">
                        <div className="size-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                      </div>
                    ) : photoURL ? (
                      <img
                        src={photoURL}
                        alt={displayName}
                        className="size-16 rounded-full border-2 border-outline-variant object-cover transition-opacity group-hover:opacity-85"
                      />
                    ) : (
                      <div className="flex size-16 select-none items-center justify-center rounded-full bg-primary text-xl font-semibold text-on-primary">
                        {displayName.slice(0, 2).toUpperCase() || "AD"}
                      </div>
                    )}
                    <div className="absolute -bottom-0.5 -right-0.5 flex size-6 items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest shadow-xs">
                      <ImageIcon className="size-3 text-on-surface-variant" />
                    </div>
                  </button>

                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-on-surface">{displayName}</h2>
                      {userProfile?.role && (
                        <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
                          {getRoleDisplayName(userProfile.role)}
                        </span>
                      )}
                    </div>
                    <p className="break-all text-xs text-on-surface-variant">{userProfile?.email}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 border-t border-outline-variant pt-3 text-xs text-on-surface-variant sm:border-t-0 sm:pt-0">
                  <Calendar className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>Ngày tham gia:</span>
                  <span className="font-medium tabular-nums text-on-surface">{formattedDate}</span>
                </div>
              </div>

              {/* Balanced 50/50 Forms Grid */}
              <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-2">
                <Suspense fallback={<TabLoader label="Đang tải cấu hình..." />}>
                  <ProfileTab />
                  <SecurityTab />
                </Suspense>
              </div>
            </div>
          ) : (
            <div className="min-w-0 space-y-3">
              <Suspense fallback={<TabLoader label="Đang tải cấu hình..." />}>
                {activeSubTab === "erp" && <ErpConfigTab />}
              </Suspense>
            </div>
          )}
        </section>
      </div>
      )}
    </div>
  );
}

function TabLoader({ label }: { label: string }) {
  return (
    <div role="status" className="flex min-h-[250px] flex-col items-center justify-center gap-3 rounded-md border border-outline-variant bg-surface-container-lowest p-6 text-center">
      <div className="size-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      <span className="text-xs font-medium text-on-surface-variant">{label}</span>
    </div>
  );
}
