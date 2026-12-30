import { ConnectionStatus, FacebookReconnectNotice } from "./ConnectionStatus";
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars, react-hooks/exhaustive-deps */
import React, { useState, useEffect, useRef } from "react";
import {
  Plus, Save, Terminal, Key, Eye, EyeOff, Lock,
  Trash2, FileEdit, CheckCircle, Copy, Globe, RefreshCw, X, Search, Music2
} from "lucide-react";
import { toast } from "../../../../../pages/Toast";
import { ConfirmDialog } from "../../../../../components/common/ConfirmDialog";
import { socialIntegrationService, SocialIntegration } from "../../services/socialIntegrationService";
import { getAccessToken } from "../../services/authService";
import OrderSheetConfigCard from "./OrderSheetConfigCard";
import LeadSheetConfigCard from "./LeadSheetConfigCard";
import TelegramOrderConfigCard from "./TelegramOrderConfigCard";
import SepayConfigCard from "./SepayConfigCard";
import IntegrationSection from "./IntegrationSection";
import ZaloAppConnection from "./ZaloAppConnection";

interface CompanyIntegrationsTabProps {
  userProfile: any;
}

const zaloOAuthMessages = new Map([
  ["quota", "Doanh nghiệp đã hết hạn mức kết nối. Hãy kiểm tra các tài khoản đang kết nối hoặc nâng gói."],
  ["connected", "Đã kết nối Zalo OA với doanh nghiệp."],
  ["denied", "Phiên cấp quyền Zalo OA đã bị hủy. Bạn có thể thử lại."],
  ["expired", "Phiên kết nối Zalo OA đã hết hạn hoặc không khớp. Vui lòng kết nối lại."],
  ["forbidden", "Bạn cần quyền quản lý tích hợp của doanh nghiệp để kết nối Zalo OA."],
  ["conflict", "Kết nối OA đã thay đổi, không khớp OA được chọn hoặc thuộc doanh nghiệp khác. Hãy tải lại và cấp quyền đúng OA."],
  ["failed", "Chưa thể kết nối Zalo OA. Hãy kiểm tra quyền quản trị OA và thử lại."],
]);

const SHOW_ADVANCED_INTEGRATION_SETTINGS = false;

function facebookNotice(item: SocialIntegration) {
  if (item.platform !== "Facebook" || item.isConnected === false) return "";
  if (item.facebookReconnectRequired || item.facebookPublishHealth === "reconnect") return "";
  if (!item.facebookUserExpiresAt) return "";
  const days = Math.ceil((Date.parse(item.facebookUserExpiresAt) - Date.now()) / 86400000);
  if (days <= 0) return "Quyền tự khôi phục đã hết hạn. Hãy kết nối lại.";
  const threshold = [1, 3, 7].find(limit => days <= limit);
  return threshold ? "Quyền tự khôi phục sẽ hết hạn trong vòng " + threshold + " ngày." : "";
}

export default function CompanyIntegrationsTab({ userProfile }: CompanyIntegrationsTabProps) {
  // Company integrations state
  const [quota, setQuota] = useState<{ used: number; limit: number | null }>();
  const [companyIntegrations, setCompanyIntegrations] = useState<SocialIntegration[]>([]);
  const [loadingIntegrations, setLoadingIntegrations] = useState(false);
  const [submittingIntegration, setSubmittingIntegration] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SocialIntegration | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [editingIntegrationId, setEditingIntegrationId] = useState<string | null>(null);
  const [showAccounts, setShowAccounts] = useState(false);
  const [accountSearch, setAccountSearch] = useState("");
  const accountsDialogRef = useRef<HTMLDialogElement>(null);
  const integrationFormRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dialog = accountsDialogRef.current;
    if (!showAccounts || !dialog) return;
    dialog.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [showAccounts]);

  const matchesAccount = (...values: (string | undefined)[]) => values.some(value =>
    (value || "").toLocaleLowerCase("vi").includes(accountSearch.trim().toLocaleLowerCase("vi")));
  const [loadingFacebookDiagnostics, setLoadingFacebookDiagnostics] = useState(false);
  const [facebookDiagnostics, setFacebookDiagnostics] = useState<any | null>(null);
  const [loadingZaloDiagnostics, setLoadingZaloDiagnostics] = useState(false);
  const [zaloDiagnostics, setZaloDiagnostics] = useState<any | null>(null);
  const [connectingTikTokOAuth, setConnectingTikTokOAuth] = useState(false);
  const [showAdvancedTikTok, setShowAdvancedTikTok] = useState(false);

  // Company members integrations state
  const [companyUsers, setCompanyUsers] = useState<any[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);

  // Form states for Facebook credentials login
  const [fbConnectMode, setFbConnectMode] = useState<"oauth" | "token" | "credentials">("oauth");
  const [fbEmail, setFbEmail] = useState("");
  const [fbPassword, setFbPassword] = useState("");
  const [fbPagesList, setFbPagesList] = useState<any[]>([]);

  // Form states for company integration
  const [compPlatform, setCompPlatform] = useState<"TikTok" | "Facebook" | "Zalo">(() => {
    const status = new URLSearchParams(window.location.search).get("zalo_oauth");
    return status ? "Zalo" : "TikTok";
  });
  const [zaloManual, setZaloManual] = useState(false);
  const [connectingZalo, setConnectingZalo] = useState(false);
  const [zaloNotice, setZaloNotice] = useState<{ message: string; success?: boolean } | null>(() => {
    const status = new URLSearchParams(window.location.search).get("zalo_oauth");
    if (!status) return null;
    return { message: zaloOAuthMessages.get(status) || zaloOAuthMessages.get("failed")!, success: status === "connected" };
  });
  const [compDisplayName, setCompDisplayName] = useState("");
  const [compUsername, setCompUsername] = useState("");
  const [compBlotatoAccountId, setCompBlotatoAccountId] = useState("");
  const [compAccessToken, setCompAccessToken] = useState("");
  const [compRefreshToken, setCompRefreshToken] = useState("");
  const [compTokenExpiredAt, setCompTokenExpiredAt] = useState("");
  const [showCompToken, setShowCompToken] = useState(false);
  const [compAppSecret, setCompAppSecret] = useState("");
  const [compVerifyToken, setCompVerifyToken] = useState("");
  const editingIntegration = companyIntegrations.find((item) => item._id === editingIntegrationId);
  const keepsStoredCredentials = editingIntegration?.platform === compPlatform &&
    (editingIntegration.username || "").trim() === compUsername.trim();
  const hasStoredAccessToken = keepsStoredCredentials && Boolean(editingIntegration?.hasAccessToken);
  const platformMeta = {
    TikTok: {
      displayPlaceholder: "Vi du: TikTok Cong ty",
      usernameLabel: "Ten tai khoan (Username)",
      usernamePlaceholder: "igen_business",
      tokenLabel: "TikTok Access Token *",
      tokenPlaceholder: "Nhap TikTok Access Token",
      tokenHelp: "OAuth TikTok dùng để đọc thông tin hồ sơ cơ bản.",
      activeClass: "border-black bg-black text-white shadow-sm",
    },
    Facebook: {
      displayPlaceholder: "Vi du: Fanpage Chinh thuc",
      usernameLabel: "Page ID / Username",
      usernamePlaceholder: "Vi du: 123456789012345 hoac igen.erp.fanpage",
      tokenLabel: "Page Access Token *",
      tokenPlaceholder: "Nhap Page Access Token",
      tokenHelp: "Nen luu Page ID that cua fanpage de dung on dinh cho cac luong Facebook.",
      activeClass: "border-[#1877F2] bg-[#1877F2] text-white shadow-sm",
    },
    Zalo: {
      displayPlaceholder: "Vi du: Zalo OA Shop",
      usernameLabel: "OA ID hoac Username",
      usernamePlaceholder: "OA ID hoac Username",
      tokenLabel: "Zalo Access Token *",
      tokenPlaceholder: "Nhap Zalo Access Token",
      tokenHelp: "Access Token cua Official Account.",
      activeClass: "border-[#0068ff] bg-[#0068ff] text-white shadow-sm",
    },
  } as const;
  const currentPlatformMeta = platformMeta[compPlatform];
  const canStartCompanyTikTokOAuth = compPlatform === "TikTok";
  const isNewZalo = compPlatform === "Zalo" && !editingIntegrationId;
  const isZaloOAuth = isNewZalo && !zaloManual;

  const handleZaloOAuth = async () => {
    setConnectingZalo(true);
    setZaloNotice(null);
    try {
      const url = await socialIntegrationService.startZaloOAuth({ appMode: "default" });
      window.location.assign(url);
    } catch (failure) {
      setZaloNotice({
        message: failure instanceof Error ? failure.message : "Không thể mở trang cấp quyền Zalo OA.",
        success: false,
      });
    } finally {
      setConnectingZalo(false);
    }
  };

  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("zalo_oauth")) return;
    url.searchParams.delete("zalo_oauth");
    window.history.replaceState(window.history.state, "", url);
  }, []);

  // Fetch company integrations
  const fetchCompanyIntegrations = async (fallbackFacebookPages: any[] = [], showLoading = true) => {
    if (showLoading) {
      setLoadingIntegrations(true);
    }
    try {
      const data = await socialIntegrationService.getIntegrations(undefined, setQuota);
      setCompanyIntegrations((currentIntegrations) => {
        if (fallbackFacebookPages.length === 0) {
          return data;
        }

        const integrationsWithFallback = [...data];
        fallbackFacebookPages.forEach((page) => {
          const pageId = String(page?.id || "").trim();
          if (!pageId || integrationsWithFallback.some((item) => (
            item.platform === "Facebook" && item.username === pageId
          ))) {
            return;
          }

          const optimisticIntegration = currentIntegrations.find((item) => (
            item.platform === "Facebook" && item.username === pageId
          ));
          integrationsWithFallback.push(optimisticIntegration || {
            _id: `facebook-oauth-${pageId}`,
            platform: "Facebook",
            displayName: page.name || `Fanpage ${pageId}`,
            username: pageId,
            isConnected: true,
            createdBy: userProfile?.email || "system",
          });
        });

        return integrationsWithFallback;
      });
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || "Lỗi khi tải danh sách liên kết mạng xã hội");
    } finally {
      if (showLoading) {
        setLoadingIntegrations(false);
      }
    }
  };

  const fetchCompanyUsers = async () => {
    setLoadingUsers(true);
    try {
      const res = await fetch("/api/v1/auth/users", {
        headers: {
          "Authorization": `Bearer ${getAccessToken()}`,
        },
      });
      if (!res.ok) {
        throw new Error("Không thể tải danh sách nhân sự");
      }
      const result = await res.json();
      setCompanyUsers(result.data || []);
    } catch (err: any) {
      console.error("Lỗi khi tải danh sách nhân sự:", err);
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Retain the loading/reset sequence of the existing settings request on mount.
    fetchCompanyIntegrations();
    fetchCompanyUsers();
  }, []);

  useEffect(() => {
    const handleTikTokOAuthPayload = async (payload: any) => {
      if (!payload) return;
      if (!payload.ok) {
        toast.error(payload.error || "Kết nối TikTok thất bại.");
        return;
      }
      if (payload.target !== "company") {
        return;
      }

      await fetchCompanyIntegrations();
      toast.success(`Đã kết nối TikTok doanh nghiệp: ${payload.profile?.displayName || payload.profile?.username || "TikTok"}`);
    };

    const handleTikTokOAuthMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === "TIKTOK_OAUTH_RESULT") {
        void handleTikTokOAuthPayload(event.data.payload);
      }
    };

    window.addEventListener("message", handleTikTokOAuthMessage);
    return () => window.removeEventListener("message", handleTikTokOAuthMessage);
  }, []);

  const memberIntegrations = React.useMemo(() => {
    const list: Array<{
      userId: string;
      userName: string;
      email: string;
      platform: "Facebook" | "TikTok" | "Zalo";
      displayName: string;
      username: string;
    }> = [];

    companyUsers.forEach((u) => {
      const name = u.displayName || u.email || "Thành viên";

      if (u.facebookIntegration?.isConnected) {
        list.push({
          userId: u._id || u.uid,
          userName: name,
          email: u.email,
          platform: "Facebook",
          displayName: u.facebookIntegration.pageName || "Facebook Page",
          username: u.facebookIntegration.pageId || "",
        });
      }
      if (u.zaloIntegration?.isConnected) {
        list.push({
          userId: u._id || u.uid,
          userName: name,
          email: u.email,
          platform: "Zalo",
          displayName: u.zaloIntegration.oaName || "Zalo OA",
          username: u.zaloIntegration.oaId || "",
        });
      }
      if (u.tiktokIntegration?.isConnected) {
        list.push({
          userId: u._id || u.uid,
          userName: name,
          email: u.email,
          platform: "TikTok",
          displayName: u.tiktokIntegration.displayName || "TikTok Account",
          username: u.tiktokIntegration.username || "",
        });
      }
    });

    return list;
  }, [companyUsers]);

  const handleTikTokOAuth = async () => {
    setConnectingTikTokOAuth(true);
    try {
      localStorage.removeItem("tt_oauth_result");
      const authUrl = await socialIntegrationService.getTikTokOAuthUrl(
        "company",
        compPlatform === "TikTok" && editingIntegrationId ? editingIntegrationId : undefined
      );
      if (!authUrl) {
        throw new Error("Không tạo được link đăng nhập TikTok.");
      }

      const width = 620;
      const height = 760;
      const left = window.screen.width / 2 - width / 2;
      const top = window.screen.height / 2 - height / 2;
      const oauthWindow = window.open(
        authUrl,
        "TikTokOAuthPopupCompany",
        `width=${width},height=${height},left=${left},top=${top},status=no,resizable=yes,scrollbars=yes`
      );

      if (!oauthWindow) {
        throw new Error("Trình duyệt đang chặn popup TikTok.");
      }

      const checkInterval = setInterval(() => {
        const rawResult = localStorage.getItem("tt_oauth_result");
        if (rawResult) {
          clearInterval(checkInterval);
          localStorage.removeItem("tt_oauth_result");
          try {
            const payload = JSON.parse(rawResult);
            if (payload?.target === "company" && payload?.ok) {
              void fetchCompanyIntegrations();
              toast.success(`Đã kết nối TikTok doanh nghiệp: ${payload.profile?.displayName || payload.profile?.username || "TikTok"}`);
            } else if (payload?.ok === false) {
              toast.error(payload.error || "Kết nối TikTok thất bại.");
            }
          } catch (error) {
            console.error("Lỗi đọc kết quả TikTok OAuth company:", error);
          } finally {
            setConnectingTikTokOAuth(false);
          }
        }

        if (oauthWindow.closed) {
          clearInterval(checkInterval);
          setConnectingTikTokOAuth(false);
        }
      }, 800);
    } catch (error: any) {
      console.error("Loi khoi tao TikTok OAuth company:", error);
      toast.error(error.message || "Không thể mở cửa sổ kết nối TikTok.");
      setConnectingTikTokOAuth(false);
    }
  };

  // Backend đã lưu trực tiếp vào DB khi OAuth callback — chỉ cần refresh UI
  const handleFacebookPagesSelected = async (pages: any[], warning?: string) => {
    console.log("[Facebook OAuth] Backend đã lưu DB, refresh UI với", pages?.length, "pages.");
    const count = pages?.length || 0;
    if (count > 0) {
      setCompanyIntegrations((currentIntegrations) => {
        const nextIntegrations = [...currentIntegrations];

        pages.forEach((page) => {
          const pageId = String(page?.id || "").trim();
          if (!pageId) return;

          const existingIndex = nextIntegrations.findIndex((integration) => (
            integration.platform === "Facebook" && integration.username === pageId
          ));
          const pageIntegration: SocialIntegration = {
            _id: `facebook-oauth-${pageId}`,
            platform: "Facebook",
            displayName: page.name || `Fanpage ${pageId}`,
            username: pageId,
            isConnected: true,
            createdBy: userProfile?.email || "system",
          };

          if (existingIndex >= 0) {
            nextIntegrations[existingIndex] = {
              ...nextIntegrations[existingIndex],
              ...pageIntegration,
              _id: nextIntegrations[existingIndex]._id,
            };
          } else {
            nextIntegrations.push(pageIntegration);
          }
        });

        return nextIntegrations;
      });
      if (warning) toast.warning(warning, 10000);
      else toast.success(`Đã kết nối thành công ${count} Fanpage! Đang cập nhật danh sách...`);
    }
    // Backend đã upsert tất cả pages vào DB trong oauthCallback
    // Chỉ cần gọi lại API để lấy danh sách mới nhất và cập nhật UI
    await fetchCompanyIntegrations(pages, false);
  };

  // Lưu Fanpage Facebook sau khi lấy được token từ OAuth (Fallback đơn lẻ)
  const handleFacebookPageSelected = async (page: any) => {
    if (!page || !page.id || !page.access_token) {
      toast.error("Dữ liệu Fanpage trả về không hợp lệ.");
      return;
    }

    toast.success(`Đang lưu Fanpage "${page.name}"...`);
    try {
      await socialIntegrationService.createIntegration({
        platform: "Facebook",
        displayName: page.name || `Fanpage ${page.id}`,
        username: page.id,
        accessToken: page.access_token,
        isConnected: true,
        createdBy: userProfile?.email || "system",
      });
      toast.success(`Đã kết nối Fanpage "${page.name}" thành công!`);
      fetchCompanyIntegrations();
    } catch (err: any) {
      console.error("Lỗi lưu Fanpage Facebook:", err);
      toast.error(`Lỗi khi lưu Fanpage: ${err.message || "Không xác định"}`);
    }
  };

  // Mở popup OAuth để đăng nhập Facebook
  const handleFacebookOAuth = async () => {
    try {
      // Xóa kết quả cũ trong localStorage
      localStorage.removeItem("fb_oauth_result");

      // Lấy App ID và thông tin tổ chức từ server
      const configRes = await fetch("/api/v1/facebook/config", {
        headers: { "Authorization": `Bearer ${getAccessToken()}` }
      });
      const configData = await configRes.json().catch(() => ({}));
      const appId = configData.appId;

      if (!appId) {
        toast.error("Hệ thống chưa cấu hình Facebook App ID. Liên hệ quản trị viên.");
        return;
      }

      // Tạo phiên OAuth ràng buộc với người dùng và doanh nghiệp tại máy chủ ERP.
      const stateRes = await fetch("/api/v1/facebook/oauth-session", { method: "POST", headers: { Authorization: `Bearer ${getAccessToken()}` } });
      const stateData = await stateRes.json();
      if (!stateRes.ok || !stateData.state) throw new Error(stateData.message || "Không thể khởi tạo phiên Facebook.");
      const stateStr = encodeURIComponent(stateData.state);

      const redirectUri = `${window.location.origin}/api/v1/facebook/oauth-callback`;
      const oauthUrl = `https://www.facebook.com/v25.0/dialog/oauth?client_id=${stateData.appId}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=pages_show_list,pages_read_engagement,pages_manage_posts,pages_read_user_content,pages_manage_engagement,pages_messaging,pages_manage_metadata&state=${stateStr}`;

      const width = 600;
      const height = 800;
      const left = window.screen.width / 2 - width / 2;
      const top = window.screen.height / 2 - height / 2;

      console.log("[Facebook OAuth] Đang mở popup với redirectUri:", redirectUri);
      const oauthWindow = window.open(
        oauthUrl,
        "FacebookOAuthPopup",
        `width=${width},height=${height},left=${left},top=${top},status=no,resizable=yes,scrollbars=yes`
      );

      if (!oauthWindow) {
        toast.error("Trình duyệt đang chặn cửa sổ đăng nhập Facebook.");
        return;
      }

      // Theo dõi popup: khi đóng thì refresh UI
      // Backend đã lưu DB trong callback, không cần frontend tạo lại
      let alreadyRefreshed = false;
      const checkInterval = setInterval(() => {
        // Dọn localStorage nếu có (dữ liệu đã được lưu bởi backend)
        const rawResult = localStorage.getItem("fb_oauth_result");
        if (rawResult && !alreadyRefreshed) {
          console.log("[Facebook OAuth] Phát hiện tín hiệu hoàn thành trong localStorage.");
          localStorage.removeItem("fb_oauth_result");
          try {
            const result = JSON.parse(rawResult);
            if (result.type === "FACEBOOK_OAUTH_FAILED") {
              toast.error(`Kết nối Facebook thất bại: ${result.error || "Lỗi không xác định"}`);
              clearInterval(checkInterval);
              alreadyRefreshed = true;
            } else if (result.type === "FACEBOOK_PAGES_SELECTED") {
              alreadyRefreshed = true;
              clearInterval(checkInterval);
              void handleFacebookPagesSelected(result.pages || [], result.warning);
            }
          } catch (_) { /* bỏ qua lỗi parse */ }
        }

        if (oauthWindow && oauthWindow.closed) {
          clearInterval(checkInterval);
          if (!alreadyRefreshed) {
            alreadyRefreshed = true;
            console.log("[Facebook OAuth] Popup đóng → refresh danh sách tích hợp.");
            // Delay nhỏ để đảm bảo DB write trên server đã hoàn tất
            setTimeout(() => {
              void fetchCompanyIntegrations();
            }, 500);
          }
        }
      }, 300);
    } catch (err: any) {
      console.error("Lỗi mở Facebook OAuth:", err);
      toast.error("Không thể mở cửa sổ đăng nhập Facebook.");
    }
  };

  // Lắng nghe sự kiện callback từ cửa sổ popup gửi về
  useEffect(() => {
    const handleOAuthMessage = async (event: MessageEvent) => {
      console.log("[Facebook OAuth] Nhận event.data từ message listener:", event.data);
      if (event.origin !== window.location.origin) {
        console.warn("[Facebook OAuth] Bỏ qua message do sai origin:", event.origin, "vs", window.location.origin);
        return;
      }

      if (event.data && event.data.type === "FACEBOOK_PAGES_SELECTED") {
        console.log("[Facebook OAuth] Nhận postMessage PAGES_SELECTED, đồng bộ giao diện.");
        void handleFacebookPagesSelected(event.data.pages || [], event.data.warning);
      } else if (event.data && event.data.type === "FACEBOOK_PAGE_SELECTED") {
        const page = event.data.page;
        handleFacebookPageSelected(page);
      } else if (event.data && event.data.type === "FACEBOOK_OAUTH_FAILED") {
        toast.error(`Kết nối Facebook thất bại: ${event.data.error || "Lỗi không xác định"}`);
      }
    };

    window.addEventListener("message", handleOAuthMessage);
    return () => window.removeEventListener("message", handleOAuthMessage);
  }, [userProfile]);

  const handleSaveCompanyIntegration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isZaloOAuth) return;
    if (!compDisplayName.trim()) {
      toast.error("Vui lòng nhập Tên hiển thị!");
      return;
    }

    let finalAccessToken = compAccessToken.trim();
    let finalUsername = compUsername.trim();
    let finalDisplayName = compDisplayName.trim();
    const hasTikTokClientCredentials = Boolean(compVerifyToken.trim() || (keepsStoredCredentials && editingIntegration?.hasVerifyToken)) &&
      Boolean(compAppSecret.trim() || (keepsStoredCredentials && editingIntegration?.hasAppSecret));

    // Nếu chọn kết nối Facebook bằng tài khoản/mật khẩu, gọi backend lấy token trước
    if (compPlatform === "Facebook" && fbConnectMode === "credentials") {
      if (!fbEmail.trim() || !fbPassword.trim()) {
        toast.error("Vui lòng nhập đầy đủ tài khoản và mật khẩu Facebook!");
        return;
      }
      setSubmittingIntegration(true);
      try {
        const response = await fetch("/api/v1/facebook/login-credentials", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${getAccessToken()}`
          },
          body: JSON.stringify({
            email: fbEmail.trim(),
            password: fbPassword.trim(),
            pageId: compUsername.trim() || undefined
          })
        });

        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          throw new Error(errData.message || "Đăng nhập Facebook thất bại.");
        }

        const result = await response.json();
        toast.success(result.message || "Tự động kết nối lấy token thành công!");
        finalAccessToken = result.accessToken;
        finalUsername = result.pageId;
        finalDisplayName = result.pageName || finalDisplayName;
      } catch (err: any) {
        toast.error(err.message || "Không thể kết nối. Vui lòng kiểm tra lại tài khoản.");
        setSubmittingIntegration(false);
        return;
      }
    } else {
      if (compPlatform === "TikTok" ? (!finalAccessToken && !hasStoredAccessToken && !hasTikTokClientCredentials) : (!finalAccessToken && !hasStoredAccessToken)) {
        toast.error("Vui lòng nhập Access Token hoặc API Key!");
        return;
      }
      if (compPlatform === "Facebook" && finalUsername && !/^\d+$/.test(finalUsername)) {
        toast.error("Facebook cần nhập Page ID dạng số thật, không dùng username/vanity URL.");
        return;
      }
    }

    setSubmittingIntegration(true);
    try {
      if (compPlatform === "TikTok" && finalAccessToken) {
        toast.info("Dang xac thuc TikTok voi ben thu 3...");
        const result = await socialIntegrationService.validateTikTokIntegration({
          username: compUsername.trim() || undefined,
          accessToken: finalAccessToken,
        });

        finalDisplayName = result.displayName || finalDisplayName;
      }

      if (compPlatform === "Facebook" && finalAccessToken) {
        toast.info("Dang xac thuc Facebook Page voi ben thu 3...");
        await socialIntegrationService.validateFacebookIntegration({
          pageId: finalUsername,
          accessToken: finalAccessToken,
        });
      }

      if (compPlatform === "Zalo" && finalAccessToken) {
        toast.info("Dang xac thuc Zalo OA voi ben thu 3...");
        await socialIntegrationService.validateZaloIntegration({
          oaId: compUsername.trim(),
          oaName: compDisplayName.trim(),
          accessToken: finalAccessToken,
        });
      }

      const payload: Partial<SocialIntegration> = {
        platform: compPlatform,
        displayName: finalDisplayName,
        username: finalUsername || undefined,
        blotatoAccountId: undefined,
        accessToken: finalAccessToken || undefined,
        refreshToken: (compPlatform === "Zalo" || compPlatform === "TikTok") ? compRefreshToken.trim() || undefined : undefined,
        tokenExpiredAt: (compPlatform === "Zalo" || compPlatform === "TikTok") && compTokenExpiredAt ? new Date(compTokenExpiredAt).toISOString() : undefined,
        appSecret: (compPlatform === "Facebook" || compPlatform === "TikTok") ? compAppSecret.trim() || undefined : undefined,
        verifyToken: (compPlatform === "Facebook" || compPlatform === "TikTok") ? compVerifyToken.trim() : undefined,
        isConnected: true,
        createdBy: userProfile?.email || "system",
      };

      if (editingIntegrationId) {
        await socialIntegrationService.updateIntegration(editingIntegrationId, payload);
        toast.success("Cập nhật liên kết mạng xã hội thành công!");
      } else {
        await socialIntegrationService.createIntegration(payload);
        toast.success("Thêm liên kết mạng xã hội thành công!");
      }

      // Reset form and reload
      resetCompForm();
      fetchCompanyIntegrations();
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || "Lỗi khi lưu thông tin liên kết");
    } finally {
      setSubmittingIntegration(false);
    }
  };

  const handleEditCompanyIntegration = (integration: SocialIntegration) => {
    if (!integration._id) return;
    setEditingIntegrationId(integration._id);
    if (integration.platform === "Facebook") setFbConnectMode("token");
    setCompPlatform(integration.platform);
    setCompDisplayName(integration.displayName);
    setCompUsername(integration.username || "");
    setCompBlotatoAccountId(integration.blotatoAccountId || "");
    setCompAccessToken(integration.accessToken || "");
    setCompRefreshToken(integration.refreshToken || "");
    setCompTokenExpiredAt(
      integration.tokenExpiredAt
        ? new Date(integration.tokenExpiredAt).toISOString().slice(0, 16)
        : ""
    );
    setShowCompToken(false);
    setCompAppSecret(integration.appSecret || "");
    setCompVerifyToken(integration.verifyToken || "");
  };

  const handleDeleteCompanyIntegration = async (id: string) => {
    if (deletingId) return;
    setDeleteError("");
    setDeletingId(id);
    try {
      await socialIntegrationService.deleteIntegration(id);
      toast.success("Xóa liên kết thành công!");
      setDeleteTarget(null);
      fetchCompanyIntegrations();
      if (editingIntegrationId === id) {
        resetCompForm();
      }
    } catch (err: any) {
      console.error(err);
      setDeleteError(err.message || "Lỗi khi xóa liên kết");
    } finally {
      setDeletingId(null);
    }
  };

  const resetCompForm = () => {
    setEditingIntegrationId(null);
    setFbConnectMode("oauth");
    setCompPlatform("TikTok");
    setZaloManual(false);
    setZaloNotice(null);
    setCompDisplayName("");
    setCompUsername("");
    setCompBlotatoAccountId("");
    setCompAccessToken("");
    setCompRefreshToken("");
    setCompTokenExpiredAt("");
    setShowCompToken(false);
    setCompAppSecret("");
    setCompVerifyToken("");
  };

  const handleRunFacebookDiagnostics = async () => {
    setLoadingFacebookDiagnostics(true);
    try {
      const res = await fetch("/api/v1/facebook/messenger/diagnostics/page", {
        headers: {
          Authorization: `Bearer ${getAccessToken()}`,
        },
      });

      const result = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(result.message || "Không thể lấy chẩn đoán Facebook.");
      }

      setFacebookDiagnostics(result.data || null);
      toast.success("Đã tải chẩn đoán Facebook.");
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || "Lỗi khi chẩn đoán Facebook.");
    } finally {
      setLoadingFacebookDiagnostics(false);
    }
  };

  const handleRunZaloDiagnostics = async () => {
    setLoadingZaloDiagnostics(true);
    try {
      const res = await fetch("/api/v1/zalo/diagnostics/oa", {
        headers: {
          Authorization: `Bearer ${getAccessToken()}`,
        },
      });

      const result = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(result.message || "Không thể lấy chẩn đoán Zalo.");
      }

      setZaloDiagnostics(result.data || null);
      toast.success("Đã tải chẩn đoán Zalo.");
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || "Lỗi khi chẩn đoán Zalo.");
    } finally {
      setLoadingZaloDiagnostics(false);
    }
  };

  const full = quota?.limit != null && quota.used >= quota.limit;
  const currentPlatformChannels = companyIntegrations.filter((item) => item.platform === compPlatform);
  const connectedCountByPlatform = {
    TikTok: companyIntegrations.filter((item) => item.platform === "TikTok").length,
    Facebook: companyIntegrations.filter((item) => item.platform === "Facebook").length,
    Zalo: companyIntegrations.filter((item) => item.platform === "Zalo").length,
  };

  return (
    <div className="py-4 sm:py-6">
      <ConfirmDialog
        native
        appearance="erp"
        tone="danger"
        isOpen={Boolean(deleteTarget)}
        isSubmitting={Boolean(deletingId)}
        title="Xóa liên kết mạng xã hội?"
        description={`Bạn có chắc chắn muốn xóa liên kết tài khoản ${deleteTarget?.displayName || ""}? Hành động này không thể hoàn tác.`}
        confirmLabel="Xóa liên kết"
        cancelLabel="Hủy"
        error={deleteError}
        onClose={() => {
          if (deletingId) return;
          setDeleteTarget(null);
          setDeleteError("");
        }}
        onConfirm={() => deleteTarget?._id ? handleDeleteCompanyIntegration(deleteTarget._id) : undefined}
      />
      <div className="mx-auto w-full max-w-4xl">
        <div
          ref={integrationFormRef}
          tabIndex={-1}
          className="space-y-6 rounded-2xl border border-outline-variant bg-surface-container-lowest p-6 shadow-xs outline-none sm:p-8"
        >
          {editingIntegrationId ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant pb-4">
              <h4 className="text-balance text-lg font-semibold text-on-surface">
                Chỉnh sửa tài khoản liên kết
              </h4>
              <button
                type="button"
                onClick={resetCompForm}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-outline-variant bg-surface px-3.5 py-2 text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
              >
                <Plus className="size-4" aria-hidden="true" /> Hủy sửa &amp; Thêm mới
              </button>
            </div>
          ) : (
            <div className="text-center">
              <h2 className="text-balance !text-2xl !leading-8 font-semibold text-on-surface">
                Kết nối mạng xã hội
              </h2>
              <p className="mt-2 text-pretty text-base text-on-surface-variant">
                Chọn nền tảng để kết nối hoặc quản lý các kênh đang hoạt động.
              </p>
            </div>
          )}

          {!editingIntegrationId && <FacebookReconnectNotice items={companyIntegrations} onLogin={handleFacebookOAuth} />}

          {quota && quota.limit !== null && (
            <div role="status" className="mb-4 space-y-1 text-pretty text-sm text-on-surface">
              <p className="font-medium tabular-nums">Tài khoản đã kết nối của doanh nghiệp {quota.used}/{quota.limit}</p>
              <p className="text-on-surface-variant">Hạn mức dùng chung cho Facebook, TikTok và Zalo OA.</p>
              {full && <p>{quota.limit === 0
                ? "Gói hiện tại không hỗ trợ kết nối mới. Các kết nối cũ vẫn hoạt động."
                : "Đã hết hạn mức. Các kết nối cũ vẫn hoạt động. Hãy ngắt bớt tài khoản hoặc nâng gói để thêm mới."}</p>}
            </div>
          )}
          <form onSubmit={handleSaveCompanyIntegration} className="space-y-6 text-left">
            {/* Centered Platform Select */}
            <div className="space-y-2.5">
              <span id="comp-platform-label" className="block text-center text-sm font-medium text-on-surface-variant">
                Nền tảng *
              </span>
              <div
                role="radiogroup"
                aria-labelledby="comp-platform-label"
                className="grid grid-cols-3 gap-2.5 rounded-xl border border-outline-variant bg-surface p-1.5"
              >
                {[
                  { value: "TikTok" as const, label: "TikTok" },
                  { value: "Facebook" as const, label: "Facebook" },
                  { value: "Zalo" as const, label: "Zalo" },
                ].map((p) => {
                  const isActive = compPlatform === p.value;
                  const count = connectedCountByPlatform[p.value];
                  return (
                    <label key={p.value} className="cursor-pointer">
                      <input
                        type="radio"
                        name="compPlatform"
                        value={p.value}
                        aria-label={p.label}
                        checked={isActive}
                        onChange={() => {
                          if (!editingIntegrationId) {
                            setCompPlatform(p.value);
                          }
                        }}
                        disabled={!!editingIntegrationId}
                        className="sr-only peer"
                      />
                      <div
                        className={`flex min-h-11 items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary ${
                          isActive
                            ? platformMeta[p.value].activeClass
                            : "border-transparent bg-transparent text-on-surface-variant hover:bg-surface-container-lowest hover:text-on-surface"
                        } ${editingIntegrationId ? "opacity-60 cursor-not-allowed" : ""}`}
                      >
                        <span>{p.label}</span>
                        {count > 0 && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] leading-none tabular-nums ${
                              isActive
                                ? "bg-white/20 text-white"
                                : "bg-primary/10 text-primary"
                            }`}
                          >
                            {count}
                          </span>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Connected Channels for Active Platform */}
            {!editingIntegrationId && currentPlatformChannels.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-on-surface-variant tabular-nums">
                    Kênh {compPlatform} đã kết nối ({currentPlatformChannels.length})
                  </p>
                  {compPlatform === "Facebook" && fbConnectMode === "oauth" && (
                    <button
                      type="button"
                      onClick={handleFacebookOAuth}
                      className="text-xs font-medium text-primary no-underline transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
                    >
                      Thêm Fanpage
                    </button>
                  )}
                  {isZaloOAuth && !full && (
                    <button
                      type="button"
                      disabled={connectingZalo}
                      onClick={() => void handleZaloOAuth()}
                      className="text-xs font-medium text-primary no-underline transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
                    >
                      {connectingZalo ? "Đang mở trang cấp quyền…" : "Thêm tài khoản Zalo OA"}
                    </button>
                  )}
                </div>
                <ul className="space-y-2.5" aria-label={`Danh sách kênh ${compPlatform} đã kết nối`}>
                  {currentPlatformChannels.map((item) => (
                    <li
                      key={item._id}
                      className="flex flex-wrap items-center gap-3 rounded-xl border border-outline-variant bg-surface p-3.5 sm:p-4"
                    >
                      <div
                        aria-hidden="true"
                        className={`flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ${
                          item.platform === "Facebook"
                            ? "bg-[#1877F2]"
                            : item.platform === "Zalo"
                              ? "bg-[#0068FF]"
                              : "bg-black"
                        }`}
                      >
                        {item.platform === "TikTok" ? (
                          <Music2 className="size-4" aria-hidden="true" />
                        ) : item.platform === "Facebook" ? (
                          "f"
                        ) : (
                          "Z"
                        )}
                      </div>
                      <div className="min-w-0 flex-1 basis-40 text-left">
                        <p className="truncate text-sm font-medium text-on-surface" title={item.displayName}>
                          {item.displayName}
                        </p>
                        <p className="mt-0.5 truncate font-mono text-xs tabular-nums text-on-surface-variant">
                          ID: {item.username || "—"}
                        </p>
                        {facebookNotice(item) && (
                          <p role="status" className="mt-1 text-pretty text-xs font-medium tabular-nums text-on-surface">
                            {facebookNotice(item)}
                          </p>
                        )}
                      </div>
                      <ConnectionStatus item={item} />
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(event) => { event.currentTarget.focus(); setDeleteError(""); setDeleteTarget(item); }}
                          disabled={deletingId === item._id}
                          title="Xóa"
                          aria-label={`Xóa ${item.displayName}`}
                          className="flex size-9 items-center justify-center rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface-variant transition-colors hover:border-error/40 hover:text-error focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50 cursor-pointer"
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {editingIntegrationId && compPlatform === "Zalo" && editingIntegration && (
              <ZaloAppConnection integration={editingIntegration} />
            )}
            {isNewZalo && (zaloNotice || (isZaloOAuth && !full && currentPlatformChannels.length === 0) || SHOW_ADVANCED_INTEGRATION_SETTINGS) && (
              <div className="space-y-3">
                {zaloNotice && (
                  <p role={zaloNotice.success ? "status" : "alert"} className={zaloNotice.success ? "text-sm text-on-surface" : "text-sm text-error"}>
                    {zaloNotice.message}
                  </p>
                )}
                {isZaloOAuth && !full && currentPlatformChannels.length === 0 && (
                  <ZaloAppConnection onBusyChange={setConnectingZalo} />
                )}
                {SHOW_ADVANCED_INTEGRATION_SETTINGS && (
                  <button
                    type="button"
                    disabled={connectingZalo}
                    aria-expanded={zaloManual}
                    onClick={() => setZaloManual(!zaloManual)}
                    className="min-h-10 text-sm font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60"
                  >
                    {zaloManual ? "Quay lại kết nối bằng Zalo" : "Nhập token thủ công"}
                  </button>
                )}
              </div>
            )}

            {/* Display Name */}
            {!isZaloOAuth &&
              !(compPlatform === "TikTok" && !editingIntegrationId) &&
              !(compPlatform === "Facebook" && fbConnectMode === "oauth" && !editingIntegrationId) && (
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Tên hiển thị kênh *</label>
                <input
                  type="text"
                  required
                  value={compDisplayName}
                  onChange={(e) => setCompDisplayName(e.target.value)}
                  placeholder={currentPlatformMeta.displayPlaceholder}
                  className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl text-xs text-gray-800 placeholder-gray-400 focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 outline-none transition-all"
                />
              </div>
            )}

            {/* Conditional Facebook OAuth CTA when no Facebook pages connected yet */}
            {!full && compPlatform === "Facebook" && fbConnectMode === "oauth" && !editingIntegrationId && currentPlatformChannels.length === 0 && (
              <div className="rounded-xl border border-outline-variant bg-surface p-4 text-left text-on-surface sm:p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3">
                    <div aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#1877F2] text-sm font-bold text-white">
                      f
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-balance !text-base font-semibold text-on-surface">Facebook OAuth</h4>
                      <p className="mt-0.5 text-pretty text-xs text-on-surface-variant">
                        Đăng nhập Facebook để liên kết Fanpage và quản lý bình luận, tin nhắn.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleFacebookOAuth}
                    className="inline-flex min-h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#1877F2] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#166FE5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    <Globe className="size-4 shrink-0" aria-hidden="true" />
                    <span>Đăng nhập bằng Facebook</span>
                  </button>
                </div>
              </div>
            )}

              {compPlatform === "Facebook" && fbConnectMode === "credentials" && (
                <>
                  {/* FB Account */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Tài khoản Facebook (Email/SĐT) *</label>
                    <input
                      type="text"
                      required
                      value={fbEmail}
                      onChange={(e) => setFbEmail(e.target.value)}
                      placeholder="Nhập email hoặc số điện thoại đăng nhập"
                      className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl text-xs text-gray-800 placeholder-gray-400 focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 outline-none transition-all"
                    />
                  </div>

                  {/* FB Password */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Mật khẩu Facebook *</label>
                    <input
                      type="password"
                      required
                      value={fbPassword}
                      onChange={(e) => setFbPassword(e.target.value)}
                      placeholder="Nhập mật khẩu Facebook"
                      className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl text-xs text-gray-800 placeholder-gray-400 focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 outline-none transition-all"
                    />
                    <p className="text-[9px] text-gray-450 leading-normal">
                      Mẹo: Nhập email chứa từ "demo" hoặc "mock" (ví dụ: `demo@gmail.com`) để liên kết Fanpage giả lập lập tức.
                    </p>
                  </div>

                  {/* FB Target Page ID (Optional) */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Mục tiêu Page ID (Tùy chọn)</label>
                    <input
                      type="text"
                      value={compUsername}
                      onChange={(e) => setCompUsername(e.target.value)}
                      placeholder="Để trống để tự động lấy Page đầu tiên"
                      className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl text-xs text-gray-800 placeholder-gray-400 focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 outline-none transition-all"
                    />
                  </div>
                </>
              )}

              {/* Standard Platform Fields (Visible when NOT in Facebook OAuth/Credentials mode) */}
              {!isZaloOAuth && !(compPlatform === "Facebook" && (fbConnectMode === "oauth" || fbConnectMode === "credentials")) && (
                <>
                  {compPlatform === "TikTok" && !editingIntegrationId && (
                    <div className="space-y-4 pt-1">
                      {/* TikTok connection follows the same surface and type scale as other settings. */}
                      <div className="rounded-xl border border-outline-variant bg-surface p-4 text-left text-on-surface sm:p-5">
                        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                          <div className="flex items-center gap-3">
                            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                              <svg className="size-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                <path d="M12.53.02C13.84 0 15.14.01 16.44 0c.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.17-2.89-.6-4.09-1.51-.71-.53-1.3-1.22-1.77-1.97v7.08c0 1.28-.21 2.6-.9 3.67-.84 1.37-2.28 2.37-3.86 2.66-1.49.27-3.11.14-4.5-.48-1.57-.71-2.77-2.15-3.23-3.78-.54-1.87-.22-3.99.88-5.6 1.11-1.64 2.99-2.58 4.96-2.55.07 1.34.02 2.69.04 4.04-1.21-.05-2.5.47-3.14 1.5-.47.74-.52 1.69-.32 2.53.25.96.99 1.76 1.91 2.1 1 .37 2.16.21 3-.38.77-.54 1.16-1.45 1.15-2.39V.02z" />
                              </svg>
                            </div>
                            <div className="min-w-0">
                              <h4 className="text-balance !text-base font-semibold text-on-surface">TikTok OAuth</h4>
                              <p className="mt-0.5 text-pretty text-xs text-on-surface-variant">
                                Kết nối tài khoản TikTok để đăng tải và quản lý nội dung.
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleTikTokOAuth()}
                            disabled={connectingTikTokOAuth || !canStartCompanyTikTokOAuth || (full && !currentPlatformChannels.length)}
                            className="inline-flex min-h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary shadow-xs transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <svg className="size-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                              <path d="M12.53.02C13.84 0 15.14.01 16.44 0c.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.17-2.89-.6-4.09-1.51-.71-.53-1.3-1.22-1.77-1.97v7.08c0 1.28-.21 2.6-.9 3.67-.84 1.37-2.28 2.37-3.86 2.66-1.49.27-3.11.14-4.5-.48-1.57-.71-2.77-2.15-3.23-3.78-.54-1.87-.22-3.99.88-5.6 1.11-1.64 2.99-2.58 4.96-2.55.07 1.34.02 2.69.04 4.04-1.21-.05-2.5.47-3.14 1.5-.47.74-.52 1.69-.32 2.53.25.96.99 1.76 1.91 2.1 1 .37 2.16.21 3-.38.77-.54 1.16-1.45 1.15-2.39V.02z" />
                            </svg>
                            <span>
                              {connectingTikTokOAuth
                                ? "Đang kết nối..."
                                : currentPlatformChannels.length > 0
                                  ? "Thêm tài khoản TikTok"
                                  : "Kết nối TikTok"}
                            </span>
                          </button>
                        </div>
                      </div>

                      {/* Toggle button for custom client application credentials */}
                      {SHOW_ADVANCED_INTEGRATION_SETTINGS && (<div className="text-right">
                        <button
                          type="button"
                          onClick={() => setShowAdvancedTikTok(!showAdvancedTikTok)}
                          className="text-[10px] font-bold text-gray-500 hover:text-indigo-650 transition-colors inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Key className="h-3 w-3" />
                          <span>{showAdvancedTikTok ? "Ẩn cấu hình Client App nâng cao" : "Cấu hình Client App riêng (Tùy chọn)"}</span>
                        </button>
                      </div>)}

                      {SHOW_ADVANCED_INTEGRATION_SETTINGS && showAdvancedTikTok && (
                        <div className="space-y-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-xs">
                          <div>
                            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Cấu hình Custom App (Tùy chọn)</p>
                            <p className="mt-1 text-[9px] leading-relaxed text-gray-400">
                              Nếu doanh nghiệp muốn sử dụng Client Key và Client Secret của ứng dụng riêng đã đăng ký trên TikTok Developer Portal. Bỏ trống để dùng mặc định của hệ thống.
                            </p>
                          </div>
                          <div className="space-y-1">
                            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">TikTok Client Key</label>
                            <input
                              type="text"
                              value={compVerifyToken}
                              onChange={(e) => setCompVerifyToken(e.target.value)}
                              placeholder="Nhập TikTok Client Key (Bỏ trống để dùng mặc định)"
                              className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs text-gray-800 placeholder-gray-400 focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 outline-none transition-all"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">TikTok Client Secret</label>
                            <input
                              type={showCompToken ? "text" : "password"}
                              value={compAppSecret}
                              onChange={(e) => setCompAppSecret(e.target.value)}
                              placeholder="Nhập TikTok Client Secret (Bỏ trống để dùng mặc định)"
                              className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs text-gray-800 placeholder-gray-400 focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 outline-none transition-all"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {compPlatform === "TikTok" && editingIntegrationId && (
                    <div className="space-y-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-xs text-left">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Chỉnh sửa cấu hình TikTok</p>
                        <p className="mt-1 text-[9px] leading-relaxed text-gray-400">
                          Cập nhật các mã khóa ứng dụng hoặc Access Token/Refresh Token thủ công.
                        </p>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Tên hiển thị kênh *</label>
                        <input
                          type="text"
                          required
                          value={compDisplayName}
                          onChange={(e) => setCompDisplayName(e.target.value)}
                          placeholder="Ví dụ: TikTok Công ty"
                          className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs text-gray-800 placeholder-gray-400 focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 outline-none transition-all"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">TikTok Client Key (Verify Token)</label>
                        <input
                          type="text"
                          value={compVerifyToken}
                          onChange={(e) => setCompVerifyToken(e.target.value)}
                          placeholder="Nhập TikTok Client Key"
                          className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs text-gray-800 placeholder-gray-400 focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 outline-none transition-all"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">TikTok Client Secret (App Secret)</label>
                        <input
                          type={showCompToken ? "text" : "password"}
                          value={compAppSecret}
                          onChange={(e) => setCompAppSecret(e.target.value)}
                          placeholder="Nhập TikTok Client Secret"
                          className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs text-gray-800 placeholder-gray-400 focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 outline-none transition-all"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Access Token</label>
                        <input
                          type={showCompToken ? "text" : "password"}
                          value={compAccessToken}
                          onChange={(e) => setCompAccessToken(e.target.value)}
                          placeholder="Nhập Access Token"
                          className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs text-gray-800 placeholder-gray-400 focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 outline-none transition-all"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Refresh Token</label>
                        <input
                          type={showCompToken ? "text" : "password"}
                          value={compRefreshToken}
                          onChange={(e) => setCompRefreshToken(e.target.value)}
                          placeholder="Nhập Refresh Token"
                          className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs text-gray-800 placeholder-gray-400 focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 outline-none transition-all"
                        />
                      </div>
                    </div>
                  )}

                  {/* Username (Page ID / Account Username) */}
                  {compPlatform !== "TikTok" && (
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">{currentPlatformMeta.usernameLabel}</label>
                      <div className="relative">
                        <input
                          type="text"
                          value={compUsername}
                          onChange={(e) => setCompUsername(e.target.value)}
                          placeholder={currentPlatformMeta.usernamePlaceholder}
                          className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl text-xs text-gray-800 placeholder-gray-400 focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 outline-none transition-all"
                        />
                      </div>
                      {compPlatform === "Facebook" && (
                        <p className="text-[9px] text-gray-400 leading-normal">
                          Ưu tiên nhập Page ID thật của fanpage. Đây là trường backend đang dùng để gọi lại các luồng Facebook.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Access Token / API Key / Zalo Configs */}
                  {compPlatform !== "TikTok" && (
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">{currentPlatformMeta.tokenLabel}</label>
                      <div className="relative flex items-center">
                        <input
                          type={showCompToken ? "text" : "password"}
                          required={!hasStoredAccessToken && (fbConnectMode === "token" || compPlatform !== "Facebook")}
                          value={compAccessToken}
                          onChange={(e) => setCompAccessToken(e.target.value)}
                          placeholder={currentPlatformMeta.tokenPlaceholder}
                          className="w-full pl-3.5 pr-10 py-2.5 bg-white border border-gray-200 rounded-xl text-xs font-mono text-gray-800 placeholder-gray-400 focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 outline-none transition-all"
                        />
                        <button
                          type="button"
                          aria-label={showCompToken ? "Ẩn Access Token" : "Hiện Access Token"}
                          onClick={() => setShowCompToken(!showCompToken)}
                          className="absolute right-3 top-2.5 text-gray-400 hover:text-gray-600 cursor-pointer"
                        >
                          {showCompToken ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                        </button>
                      </div>
                      <p className="text-[9px] text-gray-400 leading-normal">{currentPlatformMeta.tokenHelp}</p>
                      {compPlatform === "Zalo" && (
                        <div className="mt-3 space-y-1">
                          <label className="text-[11px] font-semibold text-gray-700">Refresh Token (tùy chọn)</label>
                          <input
                            type={showCompToken ? "text" : "password"}
                            value={compRefreshToken}
                            onChange={(e) => setCompRefreshToken(e.target.value)}
                            placeholder="Dán Refresh Token nếu có"
                            className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-[11px] text-gray-800 shadow-sm focus:border-[#0068ff] focus:outline-none focus:ring-1 focus:ring-[#0068ff]"
                          />
                          <p className="text-[9px] text-gray-400 leading-normal">Nếu Zalo OA của bạn có Refresh Token, hãy nhập để hệ thống tự làm mới token khi sắp hết hạn.</p>
                          <div className="pt-2 space-y-1">
                            <label className="text-[11px] font-semibold text-gray-700">Token hết hạn lúc (tùy chọn)</label>
                            <input
                              type="datetime-local"
                              value={compTokenExpiredAt}
                              onChange={(e) => setCompTokenExpiredAt(e.target.value)}
                              className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-[11px] text-gray-800 shadow-sm focus:border-[#0068ff] focus:outline-none focus:ring-1 focus:ring-[#0068ff]"
                            />
                            <p className="text-[9px] text-gray-400 leading-normal">Nếu bạn biết thời điểm hết hạn của access token hiện tại, hãy lưu để backend chủ động refresh sớm hơn.</p>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* Facebook Message configurations: App Secret and Verify Token */}
              {SHOW_ADVANCED_INTEGRATION_SETTINGS && compPlatform === "Facebook" && (
                <>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">App Secret</label>
                    <input
                      type="text"
                      value={compAppSecret}
                      onChange={(e) => setCompAppSecret(e.target.value)}
                      placeholder="Nhập Facebook App Secret (nếu dùng cho Message)"
                      className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl text-xs font-mono text-gray-800 placeholder-gray-400 focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 outline-none transition-all"
                    />
                    <p className="text-[9px] text-gray-400 leading-normal">
                      App Secret của ứng dụng Facebook dùng để xác thực chữ ký tin nhắn.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Verify Token</label>
                    <input
                      type="text"
                      value={compVerifyToken}
                      onChange={(e) => setCompVerifyToken(e.target.value)}
                      placeholder="Nhập Webhook Verify Token (nếu dùng cho Message)"
                      className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl text-xs font-mono text-gray-800 placeholder-gray-400 focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 outline-none transition-all"
                    />
                    <p className="text-[9px] text-gray-400 leading-normal">
                      Mã xác minh cấu hình trên Facebook Webhook dashboard.
                    </p>
                  </div>

                  <div className="mt-3 p-3.5 bg-indigo-50/50 border border-indigo-100 rounded-xl text-left">
                    <p className="text-[10px] font-bold text-indigo-750 uppercase tracking-wider mb-1 flex items-center gap-1">
                      <Terminal className="h-3.5 w-3.5 text-indigo-650" />
                      Hướng dẫn Webhook Facebook
                    </p>
                    <ul className="text-[9px] text-gray-500 list-disc pl-3.5 space-y-1 leading-normal">
                      <li><strong>Tin nhắn (Chat):</strong> Đăng ký sự kiện <code>messages</code> và <code>messaging_postbacks</code>.</li>
                      <li><strong>Bình luận (Auto Comment):</strong> Đăng ký sự kiện <code>feed</code> (bắt buộc để nhận bình luận bài viết).</li>
                      <li><strong>Verify Token:</strong> Điền mã xác minh trùng khớp với Verify Token cấu hình trên Meta Developer.</li>
                    </ul>
                  </div>
                </>
              )}

              {/* Action Buttons */}
              {!(
                isZaloOAuth ||
                (compPlatform === "Facebook" && fbConnectMode === "oauth" && !editingIntegrationId) ||
                (compPlatform === "TikTok" && !editingIntegrationId)
              ) && (
                  <div className="pt-2 flex gap-2">
                    <button
                      type="submit"
                      disabled={submittingIntegration || (full && !editingIntegrationId)}
                      className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white rounded-xl text-xs font-bold transition-all shadow-md cursor-pointer"
                    >
                      <Save className="h-4 w-4" />
                      <span>{submittingIntegration ? "Đang lưu..." : editingIntegrationId ? "Cập nhật" : "Lưu liên kết"}</span>
                    </button>
                    {editingIntegrationId && (
                      <button
                        type="button"
                        onClick={resetCompForm}
                        className="px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold transition-all border border-gray-200 cursor-pointer"
                      >
                        Hủy
                      </button>
                    )}
                  </div>
                )}
            </form>
          </div>

          <div className="mt-4 space-y-4">
            {SHOW_ADVANCED_INTEGRATION_SETTINGS && (<div className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4 text-left">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-sky-900">Zalo Debug</h4>
                  <p className="mt-1 text-[11px] leading-relaxed text-sky-800/80">
                    Kiểm tra OA ID đang resolve, token đang lấy từ user hay company, và refresh token có sẵn hay không.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRunZaloDiagnostics}
                  disabled={loadingZaloDiagnostics}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-300 bg-white px-3 py-2 text-[11px] font-bold text-sky-700 transition-all hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Terminal className="h-3.5 w-3.5" />
                  <span>{loadingZaloDiagnostics ? "Đang chẩn đoán..." : "Chạy chẩn đoán Zalo"}</span>
                </button>
              </div>

              {zaloDiagnostics && (
                <div className="mt-3 space-y-3">
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
                    <div className="rounded-xl border border-sky-200 bg-white px-3 py-2">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-sky-400">Resolved OA ID</p>
                      <p className="mt-1 break-all font-mono text-[11px] text-slate-700">{zaloDiagnostics.resolvedOaId || "none"}</p>
                    </div>
                    <div className="rounded-xl border border-sky-200 bg-white px-3 py-2">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-sky-400">Source</p>
                      <p className="mt-1 font-mono text-[11px] text-slate-700">{zaloDiagnostics.resolvedSource || "none"}</p>
                    </div>
                    <div className="rounded-xl border border-sky-200 bg-white px-3 py-2">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-sky-400">Token</p>
                      <p className="mt-1 font-mono text-[11px] text-slate-700">
                        {zaloDiagnostics.hasResolvedToken ? `FOUND (...${zaloDiagnostics.resolvedTokenTail || ""})` : "NOT_FOUND"}
                      </p>
                    </div>
                    <div className="rounded-xl border border-sky-200 bg-white px-3 py-2">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-sky-400">Refresh</p>
                      <p className="mt-1 font-mono text-[11px] text-slate-700">
                        {zaloDiagnostics.companyIntegrations?.some((item: any) => item.hasRefreshToken) || zaloDiagnostics.personalIntegration?.hasRefreshToken ? "YES" : "NO"}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-sky-200 bg-slate-950 p-3">
                    <pre className="max-h-[260px] overflow-auto whitespace-pre-wrap break-words text-[10px] leading-relaxed text-green-200">
                      {JSON.stringify(zaloDiagnostics, null, 2)}
                    </pre>
                  </div>
                </div>
              )}
            </div>)}

            {SHOW_ADVANCED_INTEGRATION_SETTINGS && (<div className="rounded-2xl border border-blue-200 bg-blue-50/60 p-4 text-left">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-blue-900">Facebook Debug</h4>
                  <p className="mt-1 text-[11px] leading-relaxed text-blue-800/80">
                    Dùng mục này để kiểm tra pageId đang resolve, token có tìm thấy không, và các conversation pageId gần đây.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRunFacebookDiagnostics}
                  disabled={loadingFacebookDiagnostics}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-300 bg-white px-3 py-2 text-[11px] font-bold text-blue-700 transition-all hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Terminal className="h-3.5 w-3.5" />
                  <span>{loadingFacebookDiagnostics ? "Đang chẩn đoán..." : "Chạy chẩn đoán Facebook"}</span>
                </button>
              </div>

              {facebookDiagnostics && (
                <div className="mt-3 space-y-3">
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                    <div className="rounded-xl border border-blue-200 bg-white px-3 py-2">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-blue-400">Resolved Page ID</p>
                      <p className="mt-1 break-all font-mono text-[11px] text-slate-700">{facebookDiagnostics.resolvedPageId || "none"}</p>
                    </div>
                    <div className="rounded-xl border border-blue-200 bg-white px-3 py-2">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-blue-400">Token</p>
                      <p className="mt-1 font-mono text-[11px] text-slate-700">
                        {facebookDiagnostics.hasResolvedToken ? `FOUND (...${facebookDiagnostics.resolvedTokenTail || ""})` : "NOT_FOUND"}
                      </p>
                    </div>
                    <div className="rounded-xl border border-blue-200 bg-white px-3 py-2">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-blue-400">Conversations</p>
                      <p className="mt-1 font-mono text-[11px] text-slate-700">{facebookDiagnostics.conversationsForResolvedPage ?? 0}</p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-blue-200 bg-slate-950 p-3">
                    <pre className="max-h-[260px] overflow-auto whitespace-pre-wrap break-words text-[10px] leading-relaxed text-green-200">
                      {JSON.stringify(facebookDiagnostics, null, 2)}
                    </pre>
                  </div>
                </div>
              )}
            </div>)}

            <dialog ref={accountsDialogRef} aria-labelledby="company-accounts-title"
              onCancel={() => setShowAccounts(false)}
              className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-6xl overflow-hidden rounded-2xl border border-gray-200 bg-white p-0 shadow-2xl backdrop:bg-slate-950/50 open:flex open:flex-col">
              <div className="flex shrink-0 items-center justify-between gap-4 border-b border-gray-200 px-4 py-4 sm:px-6">
                <div>
                  <h3 id="company-accounts-title" className="text-lg font-bold text-gray-900">Danh sách tài khoản mạng xã hội</h3>
                  <p className="mt-1 text-sm text-gray-500">Quản lý tài khoản doanh nghiệp và xem tài khoản của thành viên.</p>
                </div>
                <button type="button" aria-label="Đóng danh sách tài khoản" onClick={() => setShowAccounts(false)}
                  className="shrink-0 rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-800" data-erp-modal-close>
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="min-h-0 space-y-4 overflow-y-auto p-4 sm:p-6">
                <label className="flex items-center gap-2 rounded-xl border border-gray-300 px-3 py-2.5 focus-within:border-indigo-500">
                  <Search className="h-4 w-4 shrink-0 text-gray-400" />
                  <input type="search" value={accountSearch} onChange={event => setAccountSearch(event.target.value)}
                    aria-label="Tìm tài khoản" placeholder="Tìm theo tên, nền tảng, ID hoặc thành viên..."
                    className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
                </label>
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-gray-700 uppercase tracking-wider">
                Danh sách tài khoản ({companyIntegrations.length})
              </h4>
              <button hidden
                onClick={() => {
                  fetchCompanyIntegrations();
                  fetchCompanyUsers();
                }}
                disabled={loadingIntegrations || loadingUsers}
                className="p-1.5 hover:bg-gray-100 text-gray-500 hover:text-gray-700 rounded-lg transition-all cursor-pointer border border-transparent hover:border-gray-200"
                title="Tải lại danh sách"
              >
                <RefreshCw className={`h-4 w-4 ${loadingIntegrations ? "animate-spin" : ""}`} />
              </button>
            </div>

            {loadingIntegrations ? (
              <div className="py-12 flex flex-col items-center justify-center gap-3 bg-gray-50/30 border border-gray-150 rounded-2xl">
                <div className="w-6 h-6 border-2 border-indigo-650 border-t-transparent rounded-full animate-spin" />
                <p className="text-xs text-gray-500">Đang tải danh sách tài khoản doanh nghiệp...</p>
              </div>
            ) : companyIntegrations.length === 0 ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 bg-gray-50/30 border border-gray-150 rounded-2xl text-center px-4">
                <Globe className="h-8 w-8 text-gray-300 mb-1" />
                <p className="text-xs font-bold text-gray-600">Chưa có liên kết doanh nghiệp nào</p>
                <p className="text-[10px] text-pretty text-gray-400 max-w-xs">
                  Liên kết tài khoản đầu tiên để quản lý hội thoại và thiết lập trả lời tự động.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {!companyIntegrations.some(item => matchesAccount(item.displayName, item.username, item.platform, item.createdBy)) && (
                  <p className="col-span-full py-6 text-center text-sm text-gray-500">Không có tài khoản doanh nghiệp phù hợp.</p>
                )}
                {companyIntegrations.map((item) => (
                  <div
                    key={item._id}
                    style={matchesAccount(item.displayName, item.username, item.platform, item.createdBy) ? undefined : { display: "none" }}
                    className={`border rounded-2xl p-4 bg-white shadow-2xs flex flex-col justify-between gap-4 transition-all hover:shadow-xs ${editingIntegrationId === item._id ? "border-indigo-500 ring-2 ring-indigo-500/10" : "border-gray-200"}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        {/* Platform Icon */}
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-white shrink-0 font-bold text-sm ${item.platform === "TikTok" ? "bg-black" : item.platform === "Facebook" ? "bg-[#1877f2]" : "bg-[#0068ff]"
                          }`}>
                          {item.platform === "TikTok" ? <Music2 size={19} /> : item.platform === "Facebook" ? "F" : "Z"}
                        </div>
                        <div className="text-left min-w-0 flex-1">
                          <h5 className="text-sm font-bold text-gray-800 break-words" title={item.displayName}>
                            {item.displayName}
                          </h5>
                          <p className="text-xs text-pretty text-gray-500 break-all mt-0.5" title={item.username || "n/a"}>
                            {item.username || "n/a"}
                          </p>
                        </div>
                      </div>

                      <span className="flex items-center gap-1 px-2 py-1 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-full text-[10px] font-bold shrink-0">
                        <CheckCircle className="h-3 w-3" /> Đang chạy
                      </span>
                    </div>

                    {/* Details details */}
                    <div className="bg-gray-50/70 border border-gray-150/60 rounded-xl p-3 text-left text-xs space-y-2 font-mono text-gray-600">
                      {item.platform === "TikTok" && (
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-gray-400 shrink-0">Chế độ:</span>
                          <span className="font-semibold truncate">TikTok Login Kit</span>
                        </div>
                      )}
                      <div className="flex justify-between items-center gap-2">
                        <span className="text-gray-400 shrink-0">Token/Key:</span>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="font-semibold">••••••••</span>
                          <button
                            onClick={async () => {
                              try {
                                const response = await fetch(`/api/v1/social-integrations/${item._id}/reveal-secret`, { method: "POST", headers: { Authorization: `Bearer ${localStorage.getItem("accessToken")}` } });
                                const result = await response.json();
                                if (!response.ok) throw new Error(result.message || "Không thể lấy token.");
                                await navigator.clipboard.writeText(result.data.accessToken);
                                toast.success("Đã sao chép token!");
                              } catch (error) { toast.error(error instanceof Error ? error.message : "Không thể lấy token."); }
                            }}
                            className="p-0.5 hover:bg-gray-200 rounded text-gray-400 hover:text-gray-600 cursor-pointer"
                            title="Copy Token"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                      {item.platform === "Zalo" && (
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-gray-400 shrink-0">Refresh:</span>
                          <span className="font-semibold truncate">
                            {item.hasRefreshToken || item.refreshToken ? "Đã lưu" : "Chưa có"}
                          </span>
                        </div>
                      )}
                      {item.platform === "Zalo" && item.tokenExpiredAt && (
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-gray-400 shrink-0">Hết hạn:</span>
                          <span className="font-semibold truncate">
                            {new Date(item.tokenExpiredAt).toLocaleString("vi-VN")}
                          </span>
                        </div>
                      )}
                      {item.platform === "Facebook" && item.appSecret && (
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-gray-400 shrink-0">App Secret:</span>
                          <span className="font-semibold truncate" title={item.appSecret}>{item.appSecret}</span>
                        </div>
                      )}
                      {item.platform === "Facebook" && item.verifyToken && (
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-gray-400 shrink-0">Verify Token:</span>
                          <span className="font-semibold truncate" title={item.verifyToken}>{item.verifyToken}</span>
                        </div>
                      )}
                      <div className="flex justify-between items-center gap-2 pt-1.5 border-t border-gray-150">
                        <span className="text-gray-400 shrink-0">Tạo bởi:</span>
                        <span className="truncate font-sans font-medium text-gray-700" title={item.createdBy}>{item.createdBy}</span>
                      </div>
                    </div>

                    {item.platform === "Zalo" && <ZaloAppConnection integration={item} />}
                    {userProfile?.canUseConversationSales && <LeadSheetConfigCard integration={item} />}
                    {userProfile?.canUseConversationSales && item.platform === "Facebook" && (
                      <OrderSheetConfigCard
                        integration={item}
                        onSaved={() => fetchCompanyIntegrations([], false)}
                      />
                    )}

                    {/* Actions */}
                    <div className="flex gap-2 pt-2 border-t border-gray-100 mt-1">
                      <button
                        onClick={() => {
                          handleEditCompanyIntegration(item);
                          setShowAccounts(false);
                          requestAnimationFrame(() => {
                            integrationFormRef.current?.focus({ preventScroll: true });
                            integrationFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                          });
                        }}
                        className="flex-1 flex items-center justify-center gap-1 py-1.5 bg-gray-50 hover:bg-gray-100 border border-gray-200 text-gray-700 rounded-xl text-[10px] font-bold transition-all cursor-pointer"
                      >
                        <FileEdit className="h-3.5 w-3.5" /> Sửa
                      </button>
                      <button
                        onClick={(event) => { event.currentTarget.focus(); setDeleteError(""); setDeleteTarget(item); }}
                        disabled={deletingId === item._id}
                        className="flex-1 flex items-center justify-center gap-1 py-1.5 bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 rounded-xl text-[10px] font-bold transition-all cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> {deletingId === item._id ? "Đang xóa..." : "Xóa"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Personal Integrations of Members */}
            <div className="mt-8 pt-6 border-t border-gray-200 text-left">
              <div className="flex items-center justify-between mb-4">
                <h4 className="text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
                  Tài khoản cá nhân của các thành viên ({memberIntegrations.length})
                </h4>
                <button hidden
                  onClick={fetchCompanyUsers}
                  disabled={loadingUsers}
                  className="p-1.5 hover:bg-gray-100 text-gray-500 hover:text-gray-700 rounded-lg transition-all cursor-pointer border border-transparent hover:border-gray-200"
                  title="Tải lại danh sách thành viên"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingUsers ? "animate-spin" : ""}`} />
                </button>
              </div>

              {loadingUsers ? (
                <div className="py-6 flex flex-col items-center justify-center gap-2 bg-gray-50/20 border border-gray-150 rounded-2xl">
                  <div className="w-5 h-5 border-2 border-indigo-650 border-t-transparent rounded-full animate-spin" />
                  <p className="text-xs text-gray-500">Đang tải danh sách tài khoản thành viên...</p>
                </div>
              ) : memberIntegrations.length === 0 ? (
                <div className="py-8 flex flex-col items-center justify-center gap-2 bg-gray-50/20 border border-gray-150 rounded-2xl text-center px-4">
                  <Globe className="h-6 w-6 text-gray-300 mb-1" />
                  <p className="text-xs font-bold text-gray-500">Chưa có liên kết cá nhân nào</p>
                  <p className="text-[10px] text-gray-400 max-w-xs">
                    Thành viên công ty chưa thêm liên kết cá nhân ở tab MXH Cá Nhân.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {!memberIntegrations.some(item => matchesAccount(item.displayName, item.username, item.platform, item.userName, item.email)) && (
                    <p className="col-span-full py-6 text-center text-sm text-gray-500">Không có tài khoản thành viên phù hợp.</p>
                  )}
                  {memberIntegrations.map((item, idx) => (
                    <div
                      key={`${item.userId}-${item.platform}-${idx}`}
                      style={matchesAccount(item.displayName, item.username, item.platform, item.userName, item.email) ? undefined : { display: "none" }}
                      className="border border-gray-200 rounded-2xl p-4 bg-white shadow-2xs hover:shadow-xs transition-all flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-start justify-between gap-2 min-w-0">
                        <div className="flex gap-2.5 min-w-0">
                          <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0 font-bold text-xs ${item.platform === "TikTok" ? "bg-black" : item.platform === "Facebook" ? "bg-[#1877f2]" : "bg-[#0068ff]"
                            }`}>
                            {item.platform === "TikTok" ? <Music2 size={16} /> : item.platform === "Facebook" ? "F" : "Z"}
                          </div>
                          <div className="text-left min-w-0">
                            <h5 className="text-sm font-bold text-gray-800 break-words" title={item.displayName}>
                              {item.displayName}
                            </h5>
                            <p className="text-xs text-gray-500 break-all">
                              {item.username || "n/a"}
                            </p>
                          </div>
                        </div>
                        <span className="px-2 py-0.5 bg-gray-100 border border-gray-200 text-gray-600 rounded-full text-[9px] font-bold shrink-0">
                          Cá nhân
                        </span>
                      </div>

                      <div className="bg-slate-50/50 border border-gray-150 rounded-xl p-3 text-left text-xs space-y-2 font-mono text-gray-500">
                        <div className="flex justify-between gap-2">
                          <span className="text-gray-400">Thành viên:</span>
                          <span className="min-w-0 break-words text-right font-bold text-slate-700">{item.userName}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-gray-400">Email:</span>
                          <span className="min-w-0 break-all text-right text-slate-600" title={item.email}>{item.email}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
              </div>
            </dialog>
          </div>
      </div>
    </div>
  );
}
