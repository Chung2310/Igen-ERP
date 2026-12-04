import React, { useId, useMemo, useRef, useState } from "react";
import { Check, Loader2, MessageSquare, Search, Users, X } from "lucide-react";
import type { UserProfile } from "../../types";
import { cn } from "../../modules/student-management/lib/utils";
import { ErpModal } from "../common/ErpModal";
import { primaryCreateButtonClass } from "../common/primaryCreateButton";
import { ChatEmptyIllustration } from "./ChatIllustrations";

export type NewConversationMode = "direct" | "group";

export interface NewConversationModalProps {
  isOpen: boolean;
  onClose: () => void;
  companyUsers: UserProfile[];
  currentUserId: string;
  existingDirectUserIds?: Set<string>;
  initialMode?: NewConversationMode;
  onStartDirectChat: (targetUser: UserProfile) => Promise<void>;
  onCreateGroup: (payload: { name: string; memberIds: string[] }) => Promise<void>;
}

/** Cửa sổ tạo cuộc trò chuyện mới: hỗ trợ nhắn tin trực tiếp 1-1 và tạo nhóm trò chuyện. */
export const NewConversationModal: React.FC<NewConversationModalProps> = ({
  isOpen,
  onClose,
  companyUsers,
  currentUserId,
  existingDirectUserIds,
  initialMode = "direct",
  onStartDirectChat,
  onCreateGroup,
}) => {
  const [mode, setMode] = useState<NewConversationMode>(initialMode);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDirectUserId, setSelectedDirectUserId] = useState<string | null>(null);
  const [groupName, setGroupName] = useState("");
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [groupNameError, setGroupNameError] = useState<string | null>(null);
  const [selectionError, setSelectionError] = useState<string | null>(null);

  const directTabRef = useRef<HTMLButtonElement>(null);
  const groupTabRef = useRef<HTMLButtonElement>(null);

  const baseId = useId();
  const directTabId = `${baseId}-tab-direct`;
  const groupTabId = `${baseId}-tab-group`;
  const panelId = `${baseId}-panel`;
  const searchInputId = `${baseId}-search`;
  const groupNameInputId = `${baseId}-group-name`;
  const groupNameErrorId = `${baseId}-group-name-error`;
  const selectionErrorId = `${baseId}-selection-error`;

  const selectableUsers = useMemo(
    () => companyUsers.filter((user) => user.uid !== currentUserId),
    [companyUsers, currentUserId],
  );

  const filteredUsers = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return selectableUsers;
    return selectableUsers.filter((user) => {
      const name = user.displayName.toLowerCase();
      const email = user.email.toLowerCase();
      const branch = (user.branchName || "").toLowerCase();
      return name.includes(query) || email.includes(query) || branch.includes(query);
    });
  }, [selectableUsers, searchQuery]);

  const selectedDirectUser = useMemo(
    () => selectableUsers.find((user) => user.uid === selectedDirectUserId) || null,
    [selectableUsers, selectedDirectUserId],
  );

  const selectedGroupUsers = useMemo(
    () => selectableUsers.filter((user) => selectedMembers.includes(user.uid)),
    [selectableUsers, selectedMembers],
  );

  const handleSwitchMode = (nextMode: NewConversationMode) => {
    if (submitting || nextMode === mode) return;
    setMode(nextMode);
    setGroupNameError(null);
    setSelectionError(null);
  };

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const nextMode: NewConversationMode = mode === "direct" ? "group" : "direct";
    handleSwitchMode(nextMode);
    if (nextMode === "direct") {
      directTabRef.current?.focus();
    } else {
      groupTabRef.current?.focus();
    }
  };

  const toggleGroupMember = (uid: string) => {
    setSelectionError(null);
    setSelectedMembers((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  };

  const submitDirectChat = async (targetUser: UserProfile) => {
    if (submitting) return;
    setSelectionError(null);
    try {
      setSubmitting(true);
      await onStartDirectChat(targetUser);
      onClose();
    } catch (error: any) {
      setSelectionError(error?.message || "Không thể mở cuộc trò chuyện trực tiếp. Vui lòng thử lại.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;

    if (mode === "direct") {
      if (!selectedDirectUser) {
        setSelectionError("Vui lòng chọn một nhân sự để bắt đầu nhắn tin.");
        return;
      }
      await submitDirectChat(selectedDirectUser);
      return;
    }

    const trimmedName = groupName.trim();
    let hasError = false;
    if (!trimmedName) {
      setGroupNameError("Vui lòng nhập tên nhóm trò chuyện.");
      hasError = true;
    } else {
      setGroupNameError(null);
    }

    if (selectedMembers.length < 1) {
      setSelectionError("Vui lòng chọn ít nhất 1 thành viên tham gia nhóm.");
      hasError = true;
    } else {
      setSelectionError(null);
    }

    if (hasError) return;

    try {
      setSubmitting(true);
      await onCreateGroup({
        name: trimmedName,
        memberIds: selectedMembers,
      });
      onClose();
    } catch (error: any) {
      setSelectionError(error?.message || "Không thể tạo nhóm trò chuyện. Vui lòng thử lại.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ErpModal
      isOpen={isOpen}
      onClose={onClose}
      native
      closeDisabled={submitting}
      title="Cuộc trò chuyện mới"
      maxWidth="max-w-md"
      className="rounded-2xl"
    >
      {/* Bộ chuyển chế độ: Nhắn tin trực tiếp / Tạo nhóm */}
      <div
        role="tablist"
        aria-label="Loại cuộc trò chuyện"
        className="grid grid-cols-2 gap-1 rounded-xl border border-outline-variant bg-surface p-1"
      >
        <button
          ref={directTabRef}
          id={directTabId}
          type="button"
          role="tab"
          aria-selected={mode === "direct"}
          aria-controls={panelId}
          tabIndex={mode === "direct" ? 0 : -1}
          disabled={submitting}
          onClick={() => handleSwitchMode("direct")}
          onKeyDown={handleTabKeyDown}
          className={cn(
            "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:text-sm",
            mode === "direct"
              ? "bg-surface-container-lowest text-primary shadow-xs"
              : "text-on-surface-variant hover:text-on-surface",
          )}
        >
          <MessageSquare className="size-4 shrink-0" aria-hidden="true" />
          <span>Nhắn tin trực tiếp</span>
        </button>

        <button
          ref={groupTabRef}
          id={groupTabId}
          type="button"
          role="tab"
          aria-selected={mode === "group"}
          aria-controls={panelId}
          tabIndex={mode === "group" ? 0 : -1}
          disabled={submitting}
          onClick={() => handleSwitchMode("group")}
          onKeyDown={handleTabKeyDown}
          className={cn(
            "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:text-sm",
            mode === "group"
              ? "bg-surface-container-lowest text-primary shadow-xs"
              : "text-on-surface-variant hover:text-on-surface",
          )}
        >
          <Users className="size-4 shrink-0" aria-hidden="true" />
          <span>Tạo nhóm</span>
        </button>
      </div>

      <form
        id={panelId}
        role="tabpanel"
        aria-labelledby={mode === "direct" ? directTabId : groupTabId}
        onSubmit={handleSubmit}
        noValidate
        className="space-y-3.5"
      >
        {mode === "group" && (
          <div>
            <label
              htmlFor={groupNameInputId}
              className="mb-1.5 block text-sm font-medium text-on-surface"
            >
              Tên nhóm <span className="text-rose-500" aria-hidden="true">*</span>
            </label>
            <input
              id={groupNameInputId}
              type="text"
              placeholder="Nhập tên nhóm..."
              value={groupName}
              onChange={(event) => {
                setGroupName(event.target.value);
                if (groupNameError) setGroupNameError(null);
              }}
              aria-required="true"
              aria-invalid={Boolean(groupNameError)}
              aria-describedby={groupNameError ? groupNameErrorId : undefined}
              disabled={submitting}
              className={cn(
                "w-full rounded-lg border bg-surface-container-lowest px-3 py-2 text-sm text-on-surface outline-none placeholder:text-on-surface-variant focus:border-primary",
                groupNameError ? "border-rose-500" : "border-outline-variant",
              )}
            />
            {groupNameError && (
              <p
                id={groupNameErrorId}
                role="alert"
                className="mt-1 text-pretty text-xs text-rose-600 dark:text-rose-400"
              >
                {groupNameError}
              </p>
            )}
          </div>
        )}

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label
              htmlFor={searchInputId}
              className="text-sm font-medium text-on-surface"
            >
              {mode === "direct" ? "Chọn nhân sự để nhắn tin" : "Chọn thành viên tham gia"}{" "}
              <span className="text-rose-500" aria-hidden="true">*</span>
            </label>
            {mode === "group" && selectedMembers.length > 0 && (
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium tabular-nums text-primary">
                Đã chọn {selectedMembers.length}
              </span>
            )}
          </div>

          {/* Ô tìm kiếm nhân sự trong danh sách */}
          <div className="relative mb-2">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-on-surface-variant"
              aria-hidden="true"
            />
            <input
              id={searchInputId}
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Tìm theo tên, email hoặc chi nhánh..."
              disabled={submitting}
              className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest py-2 pl-9 pr-8 text-sm text-on-surface outline-none placeholder:text-on-surface-variant focus:border-primary"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-2 top-1/2 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-on-surface-variant hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Chips thành viên đã chọn trong chế độ tạo nhóm */}
          {mode === "group" && selectedGroupUsers.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5" aria-label="Thành viên đã chọn">
              {selectedGroupUsers.map((member) => (
                <span
                  key={member.uid}
                  className="inline-flex max-w-full items-center gap-1 rounded-full border border-primary/25 bg-primary/10 py-0.5 pl-2.5 pr-1 text-xs font-medium text-on-surface"
                >
                  <span className="truncate">{member.displayName}</span>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => toggleGroupMember(member.uid)}
                    aria-label={`Bỏ chọn ${member.displayName}`}
                    className="flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-on-surface-variant hover:bg-primary/15 hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Danh sách nhân sự */}
          <div
            className={cn(
              "max-h-56 overflow-y-auto rounded-xl border bg-surface p-1.5",
              selectionError ? "border-rose-500" : "border-outline-variant",
            )}
            aria-describedby={selectionError ? selectionErrorId : undefined}
          >
            {filteredUsers.length === 0 ? (
              <div className="flex flex-col items-center px-3 py-5 text-center">
                <ChatEmptyIllustration
                  kind={searchQuery.trim() ? "search" : "people"}
                  className="h-18 w-28 max-w-full"
                />
                <p className="mt-1 text-pretty text-xs text-on-surface-variant">
                  {searchQuery.trim()
                    ? "Không tìm thấy nhân sự phù hợp."
                    : "Chưa có nhân sự nào khác trong công ty."}
                </p>
                {searchQuery.trim() && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="mt-2 cursor-pointer text-xs font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    Xóa từ khóa tìm kiếm
                  </button>
                )}
              </div>
            ) : (
              <ul className="space-y-1">
                {filteredUsers.map((user) => {
                  const isSelected =
                    mode === "direct"
                      ? selectedDirectUserId === user.uid
                      : selectedMembers.includes(user.uid);
                  const hasExistingDirect =
                    mode === "direct" && Boolean(existingDirectUserIds?.has(user.uid));

                  return (
                    <li key={user.uid}>
                      <button
                        type="button"
                        disabled={submitting}
                        aria-pressed={isSelected}
                        onClick={() => {
                          if (mode === "direct") {
                            setSelectionError(null);
                            setSelectedDirectUserId(user.uid);
                          } else {
                            toggleGroupMember(user.uid);
                          }
                        }}
                        onDoubleClick={() => {
                          if (mode === "direct") {
                            void submitDirectChat(user);
                          }
                        }}
                        className={cn(
                          "flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-lg border p-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary",
                          isSelected
                            ? "border-primary/35 bg-primary/10 text-on-surface"
                            : "border-transparent bg-transparent text-on-surface hover:bg-surface-container-lowest",
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="relative size-8 shrink-0">
                            <div className="size-8 overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest">
                              {user.photoURL ? (
                                <img
                                  src={user.photoURL}
                                  alt={user.displayName}
                                  className="size-full object-cover"
                                />
                              ) : (
                                <div className="flex size-full items-center justify-center text-xs font-semibold text-on-surface-variant">
                                  {user.displayName.charAt(0).toUpperCase()}
                                </div>
                              )}
                            </div>
                            {user.status === "online" && (
                              <span
                                className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-surface-container-lowest bg-emerald-500"
                                aria-hidden="true"
                              />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate text-sm font-medium text-on-surface">
                                {user.displayName}
                              </p>
                              {hasExistingDirect && (
                                <span className="shrink-0 rounded-full border border-outline-variant bg-surface-container-lowest px-2 py-0.5 text-xs font-medium text-on-surface-variant">
                                  Đã nhắn
                                </span>
                              )}
                            </div>
                            <p className="truncate text-xs text-on-surface-variant">
                              {user.email}
                            </p>
                            {user.branchName && (
                              <p className="truncate text-xs text-primary">
                                {user.branchName}
                              </p>
                            )}
                          </div>
                        </div>

                        <span
                          aria-hidden="true"
                          className={cn(
                            "flex size-5 shrink-0 items-center justify-center border transition-colors",
                            mode === "direct" ? "rounded-full" : "rounded-md",
                            isSelected
                              ? "border-primary bg-primary text-on-primary"
                              : "border-outline-variant bg-surface-container-lowest",
                          )}
                        >
                          {isSelected && <Check className="size-3" strokeWidth={2.5} />}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {selectionError && (
            <p
              id={selectionErrorId}
              role="alert"
              aria-live="polite"
              className="mt-1.5 text-pretty text-xs text-rose-600 dark:text-rose-400"
            >
              {selectionError}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-outline-variant pt-3">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="cursor-pointer rounded-xl border border-outline-variant bg-surface-container-lowest px-4 py-2 text-sm font-medium text-on-surface transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            Hủy bỏ
          </button>
          <button
            type="submit"
            disabled={submitting}
            aria-busy={submitting}
            className={cn(primaryCreateButtonClass, "px-4 py-2 text-sm")}
          >
            {submitting && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            <span>
              {mode === "direct"
                ? submitting
                  ? "Đang mở..."
                  : "Nhắn tin ngay"
                : submitting
                  ? "Đang tạo..."
                  : "Tạo nhóm"}
            </span>
          </button>
        </div>
      </form>
    </ErpModal>
  );
};
