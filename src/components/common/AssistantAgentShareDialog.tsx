import { useEffect, useMemo, useState } from "react";
import { Building2, Check, LoaderCircle, Lock, Search, Users } from "lucide-react";
import {
  assistantAgentService,
  type AssistantAgentShareScope,
  type AssistantAgentShareTarget,
  type UserAssistantAgent,
} from "../../services/assistantAgentService";
import { cn } from "../../modules/student-management/lib/utils";
import { ErpModal } from "./ErpModal";
import { primaryCreateButtonClass } from "./primaryCreateButton";

const focusClass = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

export function AssistantAgentShareDialog({
  agent,
  onClose,
  onSaved,
}: {
  agent: UserAssistantAgent | null;
  onClose: () => void;
  onSaved: (updated: UserAssistantAgent) => void;
}) {
  const [scope, setScope] = useState<AssistantAgentShareScope>("private");
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [targets, setTargets] = useState<AssistantAgentShareTarget[]>([]);
  const [loadingTargets, setLoadingTargets] = useState(false);
  const [targetsLoaded, setTargetsLoaded] = useState(false);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!agent) return;
    setScope(agent.shareScope || "private");
    setSelectedUserIds(Array.isArray(agent.sharedWithUserIds) ? agent.sharedWithUserIds : []);
    setSearch("");
    setError("");
  }, [agent]);

  useEffect(() => {
    if (!agent || scope !== "users" || targetsLoaded) return;
    let active = true;
    setLoadingTargets(true);
    setError("");
    assistantAgentService
      .listShareTargets()
      .then((users) => {
        if (!active) return;
        setTargets(users);
        setTargetsLoaded(true);
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : "Không thể tải danh sách thành viên trong công ty.");
      })
      .finally(() => {
        if (active) setLoadingTargets(false);
      });
    return () => {
      active = false;
    };
  }, [agent, scope, targetsLoaded]);

  const filteredTargets = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("vi");
    if (!query) return targets;
    return targets.filter((item) =>
      `${item.displayName} ${item.email}`.toLocaleLowerCase("vi").includes(query),
    );
  }, [targets, search]);

  const toggleUser = (userId: string) => {
    setSelectedUserIds((current) =>
      current.includes(userId) ? current.filter((id) => id !== userId) : [...current, userId],
    );
    setError("");
  };

  const handleSave = async () => {
    if (!agent || saving) return;
    if (scope === "users" && selectedUserIds.length === 0) {
      setError("Vui lòng chọn ít nhất một thành viên trong công ty để chia sẻ.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const updated = await assistantAgentService.updateAgentSharing(agent.id, {
        shareScope: scope,
        sharedWithUserIds: scope === "users" ? selectedUserIds : [],
      });
      onSaved(updated);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể cập nhật cài đặt chia sẻ.");
    } finally {
      setSaving(false);
    }
  };

  const options: Array<{
    value: AssistantAgentShareScope;
    title: string;
    description: string;
    Icon: typeof Lock;
  }> = [
    {
      value: "private",
      title: "Chỉ mình tôi",
      description: "Tắt chia sẻ. Chỉ tài khoản của bạn nhìn thấy và dùng trợ lý này.",
      Icon: Lock,
    },
    {
      value: "company",
      title: "Toàn bộ công ty",
      description: "Mọi thành viên trong công ty đều thấy ở mục “Được chia sẻ với tôi” và có thể mở trò chuyện.",
      Icon: Building2,
    },
    {
      value: "users",
      title: "Chọn thành viên cụ thể",
      description: "Chỉ những đồng nghiệp được chọn bên dưới mới thấy và sử dụng trợ lý này.",
      Icon: Users,
    },
  ];

  return (
    <ErpModal
      native
      isOpen={Boolean(agent)}
      title={agent ? `Chia sẻ “${agent.name}”` : "Chia sẻ Trợ lý AI"}
      onClose={onClose}
      closeDisabled={saving}
      maxWidth="max-w-xl"
    >
      <div className="space-y-3">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-on-surface">Phạm vi chia sẻ trong công ty</legend>
          {options.map(({ value, title, description, Icon }) => {
            const selected = scope === value;
            return (
              <label
                key={value}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-lg border p-2.5 transition-colors",
                  selected
                    ? "border-primary bg-primary/5"
                    : "border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low",
                )}
              >
                <input
                  type="radio"
                  name="agent-share-scope"
                  value={value}
                  checked={selected}
                  disabled={saving}
                  onChange={() => {
                    setScope(value);
                    setError("");
                  }}
                  className="mt-1 accent-primary"
                />
                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-surface-container text-primary" aria-hidden="true">
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-on-surface">{title}</span>
                  <span className="mt-0.5 block text-pretty text-xs text-on-surface-variant">{description}</span>
                </span>
              </label>
            );
          })}
        </fieldset>

        {scope === "users" && (
          <div className="space-y-2 rounded-lg border border-outline-variant bg-surface p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-on-surface">Thành viên trong công ty</span>
              <span className="text-xs font-medium tabular-nums text-primary">
                Đã chọn {selectedUserIds.length} người
              </span>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-on-surface-variant" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label="Tìm thành viên trong công ty"
                placeholder="Tìm theo tên hoặc email..."
                className="h-9 w-full rounded-md border border-outline-variant bg-surface-container-lowest pl-9 pr-3 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
              />
            </div>

            <div className="max-h-44 overflow-y-auto overscroll-contain" aria-busy={loadingTargets}>
              {loadingTargets ? (
                <div role="status" className="flex items-center justify-center gap-2 py-6 text-xs text-on-surface-variant">
                  <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  <span>Đang tải danh sách thành viên...</span>
                </div>
              ) : filteredTargets.length === 0 ? (
                <p className="py-6 text-center text-xs text-on-surface-variant">
                  {search.trim() ? "Không tìm thấy thành viên phù hợp." : "Chưa có thành viên khác trong công ty."}
                </p>
              ) : (
                <ul className="space-y-1" aria-label="Danh sách thành viên có thể chia sẻ">
                  {filteredTargets.map((member) => {
                    const checked = selectedUserIds.includes(member.id);
                    return (
                      <li key={member.id}>
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          disabled={saving}
                          onClick={() => toggleUser(member.id)}
                          className={cn(
                            "flex w-full cursor-pointer items-center gap-2.5 rounded-md border px-2.5 py-2 text-left text-sm transition-colors disabled:opacity-60",
                            checked
                              ? "border-primary/40 bg-primary/5"
                              : "border-transparent hover:bg-surface-container-lowest",
                            focusClass,
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              "grid size-4 shrink-0 place-items-center rounded border transition-colors",
                              checked ? "border-primary bg-primary text-on-primary" : "border-outline bg-surface-container-lowest",
                            )}
                          >
                            {checked && <Check className="size-3" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium text-on-surface">{member.displayName}</span>
                            {member.email && <span className="block truncate text-xs text-on-surface-variant">{member.email}</span>}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-md border border-error/30 bg-error/10 px-3 py-2 text-xs text-error">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-outline-variant pt-3">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className={cn(
              "inline-flex min-h-9 cursor-pointer items-center justify-center rounded-md border border-outline-variant bg-surface-container-lowest px-3.5 text-sm font-medium text-on-surface hover:bg-surface-container-low disabled:opacity-50",
              focusClass,
            )}
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={saving || (scope === "users" && selectedUserIds.length === 0)}
            onClick={() => void handleSave()}
            className={cn(primaryCreateButtonClass, "min-h-9")}
          >
            {saving ? "Đang lưu..." : "Lưu chia sẻ"}
          </button>
        </div>
      </div>
    </ErpModal>
  );
}
