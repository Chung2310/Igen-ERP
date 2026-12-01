import React, { useEffect, useMemo, useState } from "react";
import { Building2, Edit3, LocateFixed, MapPin, Phone, Plus, Power, Search, X } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { branchService, type BranchInput, type BranchRecord } from "../../services/branchService";
import { toast } from "../../pages/Toast";
import { toAttendanceNetwork } from "../../utils/attendanceNetwork";
import { RoadmapPicker } from "../../modules/student-management/components/ui/RoadmapPicker";
import { UserFormModal } from "../user-admin/UserFormModal";
import { primaryCreateButtonClass } from "../common/primaryCreateButton";
import { HrEmptyIllustration } from "../hr/HrEmptyIllustration";
import { BranchCardIllustration, getBranchIllustrationKind } from "./BranchCardIllustration";
import "./BranchManagementTab.css";
import { HrStatusBadge } from "../hr/HrStatusBadge";

type FormState = Required<Pick<BranchInput, "code" | "name">> & Pick<BranchInput, "address" | "phone"> & { latitude: string; longitude: string; allowedRadius: string; allowedPublicIps: string };
const emptyForm: FormState = { code: "", name: "", address: "", phone: "", latitude: "", longitude: "", allowedRadius: "100", allowedPublicIps: "" };

function getBranchIllustrationTone(code: string): number {
  let hash = 0;
  for (const character of code) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return hash % 6;
}

function geolocationErrorMessage(reason: unknown) {
  const code = typeof reason === "object" && reason !== null && "code" in reason
    ? Number((reason as { code: unknown }).code)
    : 0;
  if (code === 1) return "Trình duyệt đang chặn quyền truy cập vị trí. Hãy cho phép Vị trí cho trang này rồi thử lại.";
  if (code === 2) return "Thiết bị chưa xác định được vị trí. Hãy bật Dịch vụ vị trí rồi thử lại.";
  if (code === 3) return "Lấy vị trí quá lâu. Hãy đến nơi thoáng hơn rồi thử lại.";
  if (reason instanceof Error) return reason.message;
  return "Không thể lấy vị trí hiện tại. Hãy kiểm tra quyền Vị trí của trình duyệt rồi thử lại.";
}

export default function BranchManagementTab({ presentation = "cards" }: { presentation?: "cards" | "table" }) {
  const { userProfile } = useAuth();
  const [branches, setBranches] = useState<BranchRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "inactive">("all");
  const [editing, setEditing] = useState<BranchRecord | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [locating, setLocating] = useState(false);
  const [pendingBranch, setPendingBranch] = useState<BranchRecord | null>(null);
  const [ownerName, setOwnerName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [ownerPassword, setOwnerPassword] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [ownerBirthDate, setOwnerBirthDate] = useState("");
  const [ownerQualification, setOwnerQualification] = useState("");
  const [ownerDepartment, setOwnerDepartment] = useState("");
  const [ownerJobDescriptionLink, setOwnerJobDescriptionLink] = useState("");
  const [ownerJobDescriptionUploadToken, setOwnerJobDescriptionUploadToken] = useState("");
  const [ownerMonthlySalary, setOwnerMonthlySalary] = useState("");
  const [savingOwner, setSavingOwner] = useState(false);

  const load = async () => {
    setLoading(true);
    try { setBranches(await branchService.list()); }
    catch (error: any) { toast.error(error.message || "Không thể tải danh sách chi nhánh."); }
    finally { setLoading(false); }
  };
  useEffect(() => { if (userProfile?.role === "admin") void load(); else setLoading(false); }, [userProfile?.role, userProfile?.companyCode]);

  const filtered = useMemo(() => branches.filter((branch) => {
    const needle = query.trim().toLowerCase();
    const matchesQuery = !needle || branch.code.toLowerCase().includes(needle) || branch.name.toLowerCase().includes(needle);
    const matchesStatus = status === "all" || (status === "active" ? branch.isActive : !branch.isActive);
    return matchesQuery && matchesStatus;
  }), [branches, query, status]);

  const openCreate = () => { setEditing(null); setForm(emptyForm); setFormOpen(true); };
  const openEdit = (branch: BranchRecord) => { const config = branch.locationConfig; setEditing(branch); setForm({ code: branch.code, name: branch.name, address: branch.address || "", phone: branch.phone || "", latitude: config?.latitude?.toString() || "", longitude: config?.longitude?.toString() || "", allowedRadius: config?.allowedRadius?.toString() || "100", allowedPublicIps: config?.allowedPublicIps?.join("\n") || "" }); setFormOpen(true); };
  const closeForm = () => { setEditing(null); setForm(emptyForm); setFormOpen(false); };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const ips = form.allowedPublicIps.split(/[\n,]/).map((value) => value.trim()).filter(Boolean);
      const locationConfig = form.latitude && form.longitude && form.allowedRadius && ips.length ? { latitude: Number(form.latitude), longitude: Number(form.longitude), allowedRadius: Number(form.allowedRadius), allowedPublicIps: [...new Set(ips)] } : undefined;
      const payload = { code: form.code, name: form.name, address: form.address, phone: form.phone, locationConfig };
      const data = editing ? await branchService.update(editing._id, payload) : await branchService.create(payload);
      setBranches((current) => editing ? current.map((branch) => branch._id === data._id ? data : branch) : [data, ...current]);
      closeForm();
      if (!editing) {
        setPendingBranch(data);
        setOwnerName(""); setOwnerEmail(""); setOwnerPassword(""); setOwnerPhone(""); setOwnerBirthDate(""); setOwnerQualification("");
        return;
      }
      window.dispatchEvent(new CustomEvent("branch-change", { detail: { branchId: data.isActive ? data._id : "" } }));
      toast.success(editing ? "Đã cập nhật chi nhánh." : "Đã tạo chi nhánh.");
    } catch (error: any) { toast.error(error.message || "Không thể lưu chi nhánh."); }
    finally { setSaving(false); }
  };
  const cancelOwner = async () => {
    if (!pendingBranch) return;
    setSavingOwner(true);
    try {
      await branchService.removePending(pendingBranch._id);
      setBranches((current) => current.filter((branch) => branch._id !== pendingBranch._id));
      setPendingBranch(null);
      toast.success("Đã hủy tạo chi nhánh.");
    } catch (error: any) { toast.error(error.message || "Không thể hủy chi nhánh mới."); }
    finally { setSavingOwner(false); }
  };
  const saveOwner = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!pendingBranch) return;
    setSavingOwner(true);
    try {
      const result = await branchService.createOwner(pendingBranch._id, { displayName: ownerName, email: ownerEmail, password: ownerPassword, phone: ownerPhone || undefined, birthDate: ownerBirthDate || undefined, qualification: ownerQualification || undefined });
      setBranches((current) => current.map((branch) => branch._id === result.branch._id ? result.branch : branch));
      setPendingBranch(null);
      window.dispatchEvent(new CustomEvent("branch-change", { detail: { branchId: result.branch._id } }));
      toast.success("Đã tạo chi nhánh và Chủ chi nhánh.");
    } catch (error: any) { toast.error(error.message || "Không thể tạo Chủ chi nhánh."); }
    finally { setSavingOwner(false); }
  };
  const captureLocation = async () => {
    setLocating(true);
    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        if (!navigator.geolocation) {
          reject(new Error("Trình duyệt không hỗ trợ định vị."));
          return;
        }
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 15000,
          maximumAge: 0,
        });
      });
      setForm(current => ({ ...current, latitude: String(position.coords.latitude), longitude: String(position.coords.longitude) }));
    } catch (reason) { toast.error(geolocationErrorMessage(reason)); }
    finally { setLocating(false); }
  };
  const [addingWifi, setAddingWifi] = useState(false);
  const addCurrentWifi = async () => {
    setAddingWifi(true);
    try {
      const result = await branchService.currentIp();
      setForm(current => ({ ...current, allowedPublicIps: [...new Set([...current.allowedPublicIps.split(/[\n,]/).map(item => item.trim()).filter(Boolean), toAttendanceNetwork(result.ip)])].join("\n") }));
      toast.success("Đã thêm địa chỉ WiFi hiện tại.");
    } catch { toast.error("Không thể lấy địa chỉ WiFi hiện tại. Hãy kiểm tra kết nối rồi thử lại."); }
    finally { setAddingWifi(false); }
  };
  const toggle = async (branch: BranchRecord) => {
    try {
      const data = await branchService.update(branch._id, { isActive: !branch.isActive });
      setBranches((current) => current.map((item) => item._id === data._id ? data : item));
      window.dispatchEvent(new CustomEvent("branch-change", { detail: { branchId: data.isActive ? data._id : "" } }));
      toast.success(data.isActive ? "Đã bật lại chi nhánh." : "Đã vô hiệu hóa chi nhánh.");
    } catch (error: any) { toast.error(error.message || "Không thể cập nhật trạng thái chi nhánh."); }
  };

  if (userProfile?.role !== "admin") return null;
  return <section className="min-h-full rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 shadow-sm sm:p-6">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <label className="relative min-w-0 flex-1 sm:max-w-3xl">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input aria-label="Tìm kiếm chi nhánh" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm theo mã hoặc tên" className="h-10 w-full rounded-xl border border-sky-100 bg-white pl-9 pr-3 text-sm font-normal text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/10" />
      </label>
      <div className="ml-auto flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
        <div className="w-full sm:w-48">
          <RoadmapPicker ariaLabel="Lọc trạng thái" value={status} onChange={(value) => setStatus(value as typeof status)} placeholder="Tất cả trạng thái" allowClear={false} portal options={[{ value: "all", label: "Tất cả trạng thái" }, { value: "active", label: "Đang hoạt động" }, { value: "inactive", label: "Đã vô hiệu hóa" }]} />
        </div>
        <button type="button" onClick={openCreate} className={`w-full justify-center sm:w-auto ${primaryCreateButtonClass}`}><Plus className="size-4 stroke-[2.5]" aria-hidden="true" />Thêm chi nhánh</button>
      </div>
    </div>
    {loading ? <p className="py-10 text-center text-sm text-slate-500">Đang tải chi nhánh...</p> : filtered.length === 0 ? <div className="flex flex-col items-center py-10 text-center text-sm text-slate-500"><HrEmptyIllustration kind={query || status !== "all" ? "search" : "branch"} /><p className="mt-1">Chưa có chi nhánh phù hợp.</p></div> : presentation === "table" ? (
      <div className="mt-4 overflow-x-auto rounded-md border border-outline-variant">
        <table className="w-full min-w-[720px] border-collapse text-left text-sm">
          <thead className="bg-surface text-xs text-on-surface-variant">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Tên chi nhánh</th>
              <th scope="col" className="px-4 py-3 font-medium">Mã</th>
              <th scope="col" className="px-4 py-3 font-medium">Địa chỉ</th>
              <th scope="col" className="px-4 py-3 font-medium">Số điện thoại</th>
              <th scope="col" className="px-4 py-3 font-medium">Trạng thái</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-variant">
            {filtered.map((branch) => (
              <tr key={branch._id} className="hover:bg-surface/60">
                <td className="px-4 py-3 font-medium text-on-surface"><span className="block max-w-64 truncate" title={branch.name}>{branch.name}</span></td>
                <td className="px-4 py-3 font-mono text-xs text-primary"><span className="block max-w-32 truncate" title={branch.code}>{branch.code}</span></td>
                <td className="px-4 py-3 text-on-surface-variant"><span className="block max-w-80 truncate" title={branch.address || undefined}>{branch.address || "Chưa có địa chỉ"}</span></td>
                <td className="px-4 py-3 tabular-nums text-on-surface-variant"><span className="block max-w-36 truncate" title={branch.phone || undefined}>{branch.phone || "—"}</span></td>
                <td className="px-4 py-3"><HrStatusBadge variant={presentation === "table" ? "hr" : "default"} tone={branch.isActive ? "success" : "neutral"}>{branch.isActive ? "Đang hoạt động" : "Đã vô hiệu hóa"}</HrStatusBadge></td>
                <td className="px-4 py-2"><div className="flex items-center justify-end gap-1">
                  <button type="button" title="Sửa chi nhánh" aria-label={`Sửa chi nhánh ${branch.name}`} onClick={() => openEdit(branch)} className="flex size-8 items-center justify-center rounded-md text-on-surface-variant hover:bg-surface hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"><Edit3 className="size-4" aria-hidden="true" /></button>
                  <button type="button" title={branch.isActive ? "Vô hiệu hóa" : "Bật lại"} aria-label={`${branch.isActive ? "Vô hiệu hóa" : "Bật lại"} chi nhánh ${branch.name}`} onClick={() => void toggle(branch)} className="flex size-8 items-center justify-center rounded-md text-on-surface-variant hover:bg-surface hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"><Power className="size-4" aria-hidden="true" /></button>
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : (
      <ul className="mt-4 grid grid-cols-1 items-start gap-3 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {filtered.map((branch) => (
          <li key={branch._id} className="flex min-w-0 overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest">
            <div className={`hr-branch-illustration-panel hr-branch-illustration-panel--${getBranchIllustrationTone(branch.code || branch._id)} flex w-20 shrink-0 items-center justify-center p-1.5`}>
              <BranchCardIllustration kind={getBranchIllustrationKind(userProfile.enabledModules)} />
            </div>
            <div className="flex min-w-0 flex-1 flex-col p-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold text-on-surface" title={branch.name}>{branch.name}</h3>
                  <p className="mt-0.5 truncate font-mono text-xs text-primary" title={branch.code}>{branch.code}</p>
                </div>
                <span role="img" aria-label={branch.isActive ? "Đang hoạt động" : "Đã vô hiệu hóa"} title={branch.isActive ? "Đang hoạt động" : "Đã vô hiệu hóa"} className={`mt-1 size-2.5 shrink-0 rounded-full ${branch.isActive ? "bg-primary" : "bg-outline"}`} />
              </div>
              <div className="mt-1.5 flex min-w-0 items-end justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex min-w-0 items-start gap-1.5 text-pretty text-xs text-on-surface-variant" title={branch.address || undefined}>
                    <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{branch.address || "Chưa có địa chỉ"}</span>
                  </p>
                  {branch.phone && <p className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-on-surface-variant"><Phone className="size-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{branch.phone}</span></p>}
                  {!branch.isActive && <span className="mt-1 inline-block rounded-full border border-outline-variant px-2 py-0.5 text-xs text-on-surface-variant">Đã vô hiệu hóa</span>}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button type="button" title="Sửa chi nhánh" aria-label={`Sửa chi nhánh ${branch.name}`} onClick={() => openEdit(branch)} className="flex size-8 items-center justify-center rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:bg-primary/5 hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"><Edit3 className="size-4" aria-hidden="true" /></button>
                  <button type="button" title={branch.isActive ? "Vô hiệu hóa" : "Bật lại"} aria-label={branch.isActive ? "Vô hiệu hóa" : "Bật lại"} onClick={() => void toggle(branch)} className={`flex size-8 items-center justify-center rounded-lg border bg-surface-container-lowest focus-visible:outline-2 focus-visible:outline-primary ${branch.isActive ? "border-error/30 text-error hover:bg-error/5" : "border-outline-variant text-on-surface-variant hover:bg-primary/5 hover:text-primary"}`}><Power className="size-4" aria-hidden="true" /></button>
                </div>
              </div>
            </div>
          </li>
        ))}
      </ul>
    )}
    {formOpen && <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 grid place-items-center bg-slate-950/55 p-4"><form onSubmit={save} className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-sky-100 bg-white p-5 shadow-2xl">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3"><div className="flex items-center gap-3"><span className="h-6 w-1 rounded-full bg-brand-primary" aria-hidden="true" /><h3 className="text-base font-medium text-slate-800">{editing ? "Sửa chi nhánh" : "Thêm chi nhánh"}</h3></div><button type="button" aria-label="Đóng" onClick={closeForm} className="flex h-8 w-8 items-center justify-center rounded-full bg-rose-500 text-white transition hover:bg-rose-600" data-erp-modal-close><X className="h-4 w-4" /></button></div>
      <div className="mt-4 space-y-3">
        <label className="block text-xs font-medium text-slate-600">Mã chi nhánh<input required value={form.code} disabled={!!editing} onChange={(event) => setForm({ ...form, code: event.target.value.toUpperCase() })} className="mt-1.5 h-9 w-full rounded-xl border border-sky-100 px-3 text-sm font-normal text-slate-800 outline-none transition focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/10 disabled:bg-slate-50 disabled:text-slate-500" /></label>
        <label className="block text-xs font-medium text-slate-600">Tên chi nhánh<input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className="mt-1.5 h-9 w-full rounded-xl border border-sky-100 px-3 text-sm font-normal text-slate-800 outline-none transition focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/10" /></label>
        <div className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-medium text-slate-600">Địa chỉ<input value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} className="mt-1.5 h-9 w-full rounded-xl border border-sky-100 px-3 text-sm font-normal text-slate-800 outline-none transition focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/10" /></label><label className="block text-xs font-medium text-slate-600">Số điện thoại<input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} className="mt-1.5 h-9 w-full rounded-xl border border-sky-100 px-3 text-sm font-normal text-slate-800 outline-none transition focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/10" /></label></div>
        <div className="rounded-xl border border-sky-100 bg-sky-50/50 p-3.5"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h4 className="text-sm font-medium text-slate-700">Cấu hình chấm công</h4><p className="text-xs text-slate-500">Thêm vị trí và mạng WiFi để nhân viên chấm công tại chi nhánh.</p></div><button type="button" onClick={() => void captureLocation()} disabled={locating} className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-primary px-3 text-xs font-medium text-white transition hover:bg-sky-600 disabled:opacity-50"><LocateFixed className="h-3.5 w-3.5" />{locating ? "Đang lấy vị trí..." : "Lấy vị trí"}</button></div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3"><label className="text-xs font-medium text-slate-600">Vĩ độ<input aria-label="Vĩ độ" type="number" step="any" value={form.latitude} onChange={(e) => setForm({ ...form, latitude: e.target.value })} className="no-number-spinner mt-1.5 h-9 w-full rounded-xl border border-sky-100 bg-white px-2.5 text-sm font-normal text-slate-800 outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/10" /></label><label className="text-xs font-medium text-slate-600">Kinh độ<input aria-label="Kinh độ" type="number" step="any" value={form.longitude} onChange={(e) => setForm({ ...form, longitude: e.target.value })} className="no-number-spinner mt-1.5 h-9 w-full rounded-xl border border-sky-100 bg-white px-2.5 text-sm font-normal text-slate-800 outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/10" /></label><label className="text-xs font-medium text-slate-600">Bán kính (m)<input aria-label="Bán kính" type="number" min="1" value={form.allowedRadius} onChange={(e) => setForm({ ...form, allowedRadius: e.target.value })} className="no-number-spinner mt-1.5 h-9 w-full rounded-xl border border-sky-100 bg-white px-2.5 text-sm font-normal text-slate-800 outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/10" /></label></div>
          <label className="mt-3 block text-xs font-medium text-slate-600">Địa chỉ WiFi được phép<textarea aria-label="Địa chỉ WiFi được phép" rows={3} value={form.allowedPublicIps} onChange={(e) => setForm({ ...form, allowedPublicIps: e.target.value })} placeholder="Mỗi địa chỉ một dòng" className="mt-1.5 w-full rounded-xl border border-sky-100 bg-white p-2.5 font-mono text-xs font-normal text-slate-700 outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/10" /><span className="mt-1 block text-xs font-normal leading-5 text-slate-500">Nhân viên cần kết nối với mạng WiFi đã thêm để chấm công tại chi nhánh.</span></label>
          <button type="button" onClick={() => void addCurrentWifi()} disabled={addingWifi} className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-sky-200 bg-white px-3 text-xs font-medium text-brand-primary hover:bg-sky-50 disabled:opacity-50">{addingWifi ? "Đang thêm..." : "Thêm địa chỉ WiFi"}</button>
        </div>
      </div>
      <div className="mt-4 flex justify-end gap-2 border-t border-slate-100 pt-3"><button type="button" onClick={closeForm} className="h-9 rounded-lg px-3 text-sm font-normal text-slate-600 transition hover:bg-slate-50">Hủy</button><button type="submit" disabled={saving} className="inline-flex h-9 items-center gap-2 rounded-xl bg-brand-primary px-4 text-sm font-medium text-white transition hover:bg-sky-600 disabled:opacity-50">{saving ? "Đang lưu..." : editing ? "Lưu cập nhật" : "Thêm chi nhánh"}</button></div>
    </form></div>}
    <UserFormModal
      open={!!pendingBranch} onClose={() => void cancelOwner()} editingUser={null}
      userDisplayName={ownerName} setUserDisplayName={setOwnerName} userEmail={ownerEmail} setUserEmail={setOwnerEmail}
      userPhone={ownerPhone} setUserPhone={setOwnerPhone} userBirthDate={ownerBirthDate} setUserBirthDate={setOwnerBirthDate}
      userPassword={ownerPassword} setUserPassword={setOwnerPassword} userRole="branch_owner" setUserRole={() => undefined}
      userCompanyCode={userProfile?.companyCode || ""} setUserCompanyCode={() => undefined}
      userBranchId={pendingBranch?._id || ""} setUserBranchId={() => undefined}
      userParentId={userProfile?.uid || ""} setUserParentId={() => undefined}
      userDepartment={ownerDepartment} setUserDepartment={setOwnerDepartment}
      userQualification={ownerQualification} setUserQualification={setOwnerQualification}
      userJobDescriptionLink={ownerJobDescriptionLink} setUserJobDescriptionLink={setOwnerJobDescriptionLink}
      setUserJobDescriptionUploadToken={setOwnerJobDescriptionUploadToken}
      userMonthlySalary={ownerMonthlySalary} setUserMonthlySalary={setOwnerMonthlySalary}
      getAvailableRoles={() => [{ role: "branch_owner", displayName: "Chủ chi nhánh", level: 2 }]}
      userProfile={userProfile} companies={[]} branches={pendingBranch ? [pendingBranch] : []} usersList={userProfile ? [userProfile] : []}
      onSubmit={saveOwner} submittingUser={savingOwner} lockRole lockCompany lockBranch lockParent
    />
  </section>;
}
