import React, { useState, useEffect } from "react";
import { Sliders, MapPin, Mail } from "lucide-react";
import { ModuleNavigationButton } from "../common/ModuleNavigation";
import { toast } from "../../pages/Toast";
import { getApiErrorMessage } from "../../utils/errorMessage";
import { useAuth } from "../../context/AuthContext";
import CompanySmtpSettingsTab from "./CompanySmtpSettingsTab";

const inputClass = "mt-1.5 h-10 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-sm font-normal text-on-surface outline-none placeholder:text-on-surface-variant focus:border-primary focus:ring-2 focus:ring-primary/20";

export default function ErpConfigTab() {
  const { userProfile, hasPermission } = useAuth();
  const [activeTab, setActiveTab] = useState<"general" | "companyModules" >("general");

  // States for timekeeping location setup
  const [addressName, setAddressName] = useState("");
  const [latitude, setLatitude] = useState<number | "">("");
  const [longitude, setLongitude] = useState<number | "">("");
  const [allowedRadius, setAllowedRadius] = useState<number | "">("");
  const [checkInLimit, setCheckInLimit] = useState("08:30");
  const [checkOutLimit, setCheckOutLimit] = useState("17:30");
  const [lunchBreakStart, setLunchBreakStart] = useState("12:00");
  const [lunchBreakEnd, setLunchBreakEnd] = useState("13:00");
  const [workingDays, setWorkingDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [annualLeaveDays, setAnnualLeaveDays] = useState<number | "">(12);
  const canEditPolicy = userProfile?.canUseAdvancedErpConfig === true;
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [retry, setRetry] = useState(0);
  const [isLocating, setIsLocating] = useState(false);
  const [savingLocation, setSavingLocation] = useState(false);

  // Cấu hình vị trí chấm công (GPS) dành cho admin/superadmin hoặc role được cấp quyền timekeeping:manage
  const canManageLocation =
    userProfile?.role === "superadmin" ||
    userProfile?.role === "admin" ||
    hasPermission("timekeeping:manage");
  const canManageSmtp = userProfile?.canUseCompanyCommunications && hasPermission("settings:manage");
  const canManageCompanyModules = canManageSmtp;

  useEffect(() => {
    if (canManageLocation) {
      const controller = new AbortController();
      setLoadState("loading");
      const fetchCompanyLocation = async () => {
        try {
          const res = await fetch("/api/v1/timekeeping/company-location", {
            signal: controller.signal,
            headers: {
              Authorization: `Bearer ${localStorage.getItem("accessToken")}`,
            },
          });
          if (!res.ok) throw new Error();
          const result = await res.json();
          if (!result.data) throw new Error();
          if (controller.signal.aborted) return;
          setAddressName(result.data.addressName || "");
          setLatitude(result.data.latitude ?? "");
          setLongitude(result.data.longitude ?? "");
          setAllowedRadius(result.data.allowedRadius ?? "");
          setCheckInLimit((result.data.checkInLimit || "08:30").padStart(5, "0"));
          setCheckOutLimit((result.data.checkOutLimit || "17:30").padStart(5, "0"));
          setLunchBreakStart((result.data.lunchBreakStart || "12:00").padStart(5, "0"));
          setLunchBreakEnd((result.data.lunchBreakEnd || "13:00").padStart(5, "0"));
          setWorkingDays(Array.isArray(result.data.workingDays) && result.data.workingDays.length ? result.data.workingDays : [1, 2, 3, 4, 5]);
          setAnnualLeaveDays(Number(result.data.annualLeaveDays ?? 12));
          setLoadState("ready");
        } catch {
          if (!controller.signal.aborted) setLoadState("error");
        }
      };
      void fetchCompanyLocation();
      return () => controller.abort();
    }
  }, [canManageLocation, retry, userProfile?.companyCode, canEditPolicy]);

  const handleGetCurrentLocation = () => {
    if (!navigator.geolocation) {
      toast.error("Trình duyệt của bạn không hỗ trợ định vị GPS.");
      return;
    }

    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLatitude(position.coords.latitude);
        setLongitude(position.coords.longitude);
        setIsLocating(false);
        toast.success("Đã lấy tọa độ định vị GPS hiện tại!");
      },
      () => {
        setIsLocating(false);
        toast.error("Không thể tự động lấy vị trí hiện tại. Vui lòng nhập tọa độ thủ công.");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (latitude === "" || longitude === "" || allowedRadius === "") {
      toast.error("Vui lòng điền đầy đủ thông tin tọa độ và bán kính.");
      return;
    }

    if (canEditPolicy && workingDays.length === 0) { toast.error("Vui lòng chọn ít nhất một ngày làm việc."); return; }

    setSavingLocation(true);
    try {
      const res = await fetch("/api/v1/timekeeping/company-location", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("accessToken")}`,
        },
        body: JSON.stringify({
          latitude: Number(latitude),
          longitude: Number(longitude),
          allowedRadius: Number(allowedRadius),
          addressName,
          ...(canEditPolicy ? { checkInLimit, checkOutLimit, lunchBreakStart, lunchBreakEnd, workingDays, annualLeaveDays } : {}),
        }),
      });
      const result = await res.json();
      if (res.ok) {
        toast.success("Đã lưu cấu hình ERP.");
      } else {
        toast.error(result.message || "Lưu cấu hình thất bại.");
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Lỗi kết nối khi gửi dữ liệu cấu hình."));
    } finally {
      setSavingLocation(false);
    }
  };

  return (
    <section className="settings-erp-card space-y-3 rounded-md border border-outline-variant bg-surface-container-lowest p-4 shadow-sm sm:p-5">
      {/* Tab bar nội bộ của Cấu hình ERP */}
      {(canManageLocation || canManageCompanyModules) && (
        <div className="flex gap-1.5 overflow-x-auto border-b border-outline-variant pb-3 no-scrollbar" aria-label="Mục cấu hình ERP">
          <ModuleNavigationButton
            active={activeTab === "general"}
            icon={<Sliders className="size-4" />}
            onClick={() => setActiveTab("general")}
          >
            Cấu hình chung
          </ModuleNavigationButton>
          {canManageCompanyModules && (
            <ModuleNavigationButton
              active={activeTab === "companyModules"}
              icon={<Mail className="size-4" />}
              onClick={() => setActiveTab("companyModules")}
            >
              Cấu hình email
            </ModuleNavigationButton>
          )}
        </div>
      )}

      {/* Preferences Section */}
      {activeTab === "companyModules" && canManageCompanyModules && (
        <div className="space-y-3">
          {canManageSmtp && <CompanySmtpSettingsTab />}
        </div>
      )}
      {(activeTab === "general" || !canManageCompanyModules) && (
      <>
      {/* Cấu hình Vị trí Chấm công (GPS) — chỉ admin/superadmin */}
      {canManageLocation && (
        <div>
          <h2 className="mb-3 flex items-center gap-2 border-b border-outline-variant pb-3 text-balance text-sm font-semibold text-on-surface">
            <MapPin aria-hidden="true" className="size-4 text-primary" />
            Cấu hình Vị trí Chấm công (GPS)
          </h2>

          {loadState === "loading" ? <p role="status">Đang tải cấu hình…</p> : loadState === "error" ? (
            <div role="alert" className="flex items-center gap-3 text-sm text-error">
              Không tải được cấu hình.
              <button type="button" className="font-medium text-primary underline" onClick={() => setRetry(value => value + 1)}>Thử lại</button>
            </div>
          ) : <form onSubmit={handleSaveLocation} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-1.5 text-left md:col-span-2">
                <label htmlFor="settings-location-name" className="block text-xs font-medium text-on-surface-variant">Tên địa điểm / Văn phòng</label>
                <input
                  id="settings-location-name"
                  type="text"
                  value={addressName}
                  onChange={(e) => setAddressName(e.target.value)}
                  placeholder="Ví dụ: Văn phòng đại diện TP.HCM"
                  className={inputClass}
                />
              </div>

              <div className="space-y-1.5 text-left">
                <label htmlFor="settings-latitude" className="block text-xs font-medium text-on-surface-variant">Vĩ độ (Latitude)</label>
                <input
                  id="settings-latitude"
                  type="number"
                  step="any"
                  value={latitude}
                  onChange={(e) => setLatitude(e.target.value === "" ? "" : Number(e.target.value))}
                  placeholder="10.7769"
                  className={inputClass}
                  required
                />
              </div>

              <div className="space-y-1.5 text-left">
                <label htmlFor="settings-longitude" className="block text-xs font-medium text-on-surface-variant">Kinh độ (Longitude)</label>
                <input
                  id="settings-longitude"
                  type="number"
                  step="any"
                  value={longitude}
                  onChange={(e) => setLongitude(e.target.value === "" ? "" : Number(e.target.value))}
                  placeholder="106.7009"
                  className={inputClass}
                  required
                />
              </div>

              <div className="space-y-1.5 text-left">
                <label htmlFor="settings-radius" className="block text-xs font-medium text-on-surface-variant">Bán kính cho phép (mét)</label>
                <input
                  id="settings-radius"
                  min={1}
                  step="any"
                  type="number"
                  value={allowedRadius}
                  onChange={(e) => setAllowedRadius(e.target.value === "" ? "" : Number(e.target.value))}
                  placeholder="150"
                  className={inputClass}
                  required
                />
              </div>

              <div className="flex items-end justify-start">
                <button
                  type="button"
                  onClick={handleGetCurrentLocation}
                  disabled={isLocating}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-sm font-medium text-primary transition hover:bg-surface-container-low disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <MapPin aria-hidden="true" className="size-4" />
                  {isLocating ? "Đang xác định..." : "Lấy vị trí hiện tại"}
                </button>
              </div>
            </div>

            {canEditPolicy ? (
              <fieldset className="border-t border-outline-variant pt-3">
                <legend className="text-sm font-semibold text-on-surface">Cấu hình ERP nâng cao</legend>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-1.5 text-left">
                    <label htmlFor="settings-checkin" className="block text-xs font-medium text-on-surface-variant">Giờ giới hạn Check-in (Vào)</label>
                    <input
                      id="settings-checkin"
                      type="time"
                      value={checkInLimit}
                      onChange={(e) => setCheckInLimit(e.target.value)}
                      className={inputClass}
                      required
                    />
                  </div>

                  <div className="space-y-1.5 text-left">
                    <label htmlFor="settings-checkout" className="block text-xs font-medium text-on-surface-variant">Giờ giới hạn Check-out (Ra)</label>
                    <input
                      id="settings-checkout"
                      type="time"
                      value={checkOutLimit}
                      onChange={(e) => setCheckOutLimit(e.target.value)}
                      className={inputClass}
                      required
                    />
                  </div>

                  <div className="space-y-1.5 text-left">
                    <label htmlFor="settings-lunch-start" className="block text-xs font-medium text-on-surface-variant">Bắt đầu nghỉ trưa</label>
                    <input
                      id="settings-lunch-start"
                      type="time"
                      value={lunchBreakStart}
                      onChange={(e) => setLunchBreakStart(e.target.value)}
                      className={inputClass}
                      required
                    />
                  </div>

                  <div className="space-y-1.5 text-left">
                    <label htmlFor="settings-lunch-end" className="block text-xs font-medium text-on-surface-variant">Kết thúc nghỉ trưa</label>
                    <input
                      id="settings-lunch-end"
                      type="time"
                      value={lunchBreakEnd}
                      onChange={(e) => setLunchBreakEnd(e.target.value)}
                      className={inputClass}
                      required
                    />
                  </div>

                  <fieldset className="space-y-2 text-left md:col-span-2">
                    <legend className="text-xs font-medium text-on-surface-variant">Ngày làm việc</legend>
                    <div className="flex flex-wrap gap-2">
                      {[{ day: 1, label: "T2" }, { day: 2, label: "T3" }, { day: 3, label: "T4" }, { day: 4, label: "T5" }, { day: 5, label: "T6" }, { day: 6, label: "T7" }, { day: 0, label: "CN" }].map(({ day, label }) => (
                        <label key={day} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest px-2.5 py-1.5 text-xs text-on-surface hover:bg-surface-container-low">
                          <input type="checkbox" className="accent-primary" checked={workingDays.includes(day)} onChange={() => setWorkingDays((current) => current.includes(day) ? current.filter((value) => value !== day) : [...current, day])} />
                          {label}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div>
                    <label htmlFor="settings-annual-leave" className="block text-xs font-medium text-on-surface-variant">Số ngày phép năm</label>
                    <input id="settings-annual-leave" type="number" min={0} step={1} required
                      value={annualLeaveDays} onChange={e => setAnnualLeaveDays(e.target.value === "" ? "" : Number(e.target.value))}
                      className={inputClass} />
                  </div>
                </div>
              </fieldset>
            ) : (
              <p className="text-pretty text-sm text-on-surface-variant">Gói Toàn diện cho phép chỉnh giờ vào, giờ ra, giờ nghỉ trưa, ngày làm việc và số ngày phép năm.</p>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={savingLocation}
                className="h-9 cursor-pointer rounded-xl bg-primary px-4 text-sm font-medium text-on-primary hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {savingLocation ? "Đang lưu cấu hình..." : "Lưu cấu hình"}
              </button>
            </div>
          </form>}
        </div>
      )}
      </>
      )}
    </section>
  );
}
