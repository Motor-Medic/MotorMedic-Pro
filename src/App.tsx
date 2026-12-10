import React, { useState, useEffect, useRef, lazy, Suspense } from "react";
import { SavedReport, SystemHealth, DiagnosticResponse, TrendDataPoint, TargetContext } from "./types";
import Diagnose from "./components/Diagnose";
import Login, { UserSession } from "./components/Login";
import RouteGuard from "./components/auth/RouteGuard";
import { setEquipmentTenantId, clearCurrentTenantCache, purgeLegacyBareEquipmentKeys } from "./data/equipmentDb";
import ArtifactDisclaimer from "./components/ArtifactDisclaimer";
import AIChatbot from "./components/AIChatbot";
import ScrollToTop from "./components/ScrollToTop";
import AppLink from "./components/AppLink";
import RouteSkeleton from "./components/suspense/RouteSkeleton";
import { type AppTab, TAB_TO_PATH, tabFromPath, navigateToTab } from "./navigation";
import { isTabEntitled } from "./lib/moduleNav";
import { can, effectiveModuleKeys } from "./lib/roles";
import { 
  Activity, Wrench, Clock, Database, ShieldAlert, CheckCircle2, LineChart, Compass, Key, Eye, EyeOff, ShieldCheck, Bell, BellRing, Folder, LogOut, Menu, X, Settings,
  Sun, Moon, Sparkles, FileText, Target, Calendar, Layers, BarChart3, ClipboardList
} from "lucide-react";

/*
 * AR-28 route-level code splitting.
 *
 * Every route except the core diagnostic flow (Diagnose — /run-diagnostics
 * must render instantly) resolves through React.lazy, so the entry chunk only
 * carries the shell plus that core flow. Each loader const is shared by its
 * lazy component and ROUTE_LOADERS, so a route still maps to exactly one
 * chunk. ROUTE_LOADERS feeds the targeted hover/focus prefetch listener
 * below — rule 7: prefetch on deliberate intent, never at initial load.
 */
const loadDashboard = () => import("./components/Dashboard");
const Dashboard = lazy(loadDashboard);
const loadHistory = () => import("./components/History");
const History = lazy(loadHistory);
const loadReportDetails = () => import("./components/ReportDetails");
const ReportDetails = lazy(loadReportDetails);
const loadTrends = () => import("./components/Trends");
const Trends = lazy(loadTrends);
const loadMountingPlanner = () => import("./components/MountingPlanner");
const MountingPlanner = lazy(loadMountingPlanner);
const loadAssets = () => import("./components/Assets");
const Assets = lazy(loadAssets);
const loadOnboardingWizard = () => import("./components/OnboardingWizard");
const OnboardingWizard = lazy(loadOnboardingWizard);
const loadAdminPanel = () => import("./components/AdminPanel");
const AdminPanel = lazy(loadAdminPanel);
const loadTerms = () => import("./components/Terms");
const Terms = lazy(loadTerms);
const loadLegalDocuments = () => import("./components/LegalDocuments");
const LegalDocuments = lazy(loadLegalDocuments);
const loadPrivacy = () => import("./components/Privacy");
const Privacy = lazy(loadPrivacy);
const loadAlertsControl = () => import("./components/AlertsControl");
const AlertsControl = lazy(loadAlertsControl);
const loadAnomalyBoard = () => import("./components/AnomalyBoard");
const AnomalyBoard = lazy(loadAnomalyBoard);
const loadWorkQueue = () => import("./components/WorkQueue");
const WorkQueue = lazy(loadWorkQueue);
const loadAIDataMigration = () => import("./components/AIDataMigration");
const AIDataMigration = lazy(loadAIDataMigration);
const loadAnalysisReport = () => import("./components/AnalysisReport");
const AnalysisReport = lazy(loadAnalysisReport);
const loadMultiTechPage = () => import("./components/reports/MultiTechPage");
const MultiTechPage = lazy(loadMultiTechPage);
const loadRootCauseAnalysis = () => import("./components/RootCauseAnalysis");
const RootCauseAnalysis = lazy(loadRootCauseAnalysis);
const loadMaintenanceCalendar = () => import("./components/MaintenanceCalendar");
const MaintenanceCalendar = lazy(loadMaintenanceCalendar);
const loadFMEA = () => import("./components/FMEA");
const FMEA = lazy(loadFMEA);
const loadReliabilityScorecard = () => import("./components/scorecard/ReliabilityScorecard");
const ReliabilityScorecard = lazy(loadReliabilityScorecard);
const loadStorefront = () => import("./components/Storefront");
const Storefront = lazy(loadStorefront);
const loadInviteAccept = () => import("./components/InviteAccept");
const InviteAccept = lazy(loadInviteAccept);

/** Route chunks eligible for targeted prefetch — every route but the eager core flow. */
const ROUTE_LOADERS: Partial<Record<AppTab, () => Promise<unknown>>> = {
  dashboard: loadDashboard,
  assets: loadAssets,
  trends: loadTrends,
  sensors: loadMountingPlanner,
  migration: loadAIDataMigration,
  analysis: loadAnalysisReport,
  rca: loadRootCauseAnalysis,
  fmea: loadFMEA,
  calendar: loadMaintenanceCalendar,
  alerts: loadAlertsControl,
  "anomaly-board": loadAnomalyBoard,
  "work-queue": loadWorkQueue,
  history: loadHistory,
  admin: loadAdminPanel,
  "multi-tech": loadMultiTechPage,
  "reliability-scorecard": loadReliabilityScorecard
};

/**
 * Export libraries (PDF/Excel) are isolated chunks outside the entry bundle.
 * Controls opt in with data-prefetch="<key>"; the intent listener below fetches
 * the chunk on hover/focus so the deliberate export click feels instant.
 */
const CHUNK_PREFETCHERS: Record<string, () => Promise<unknown>> = {
  jspdf: () => import("jspdf"),
  exceljs: () => import("exceljs")
};

const TREND_STORAGE_KEY = "reliability_trends_v6";

export interface Notification {
  id: string;
  timestamp: string;
  title: string;
  message: string;
  severity: "Critical" | "High" | "Medium" | "Low";
  read: boolean;
  equipmentName: string;
}

/** NOTIFICATIONS-1 - server-backed in_app row for the session tenant/user. */
export interface ServerNotification {
  id: number;
  channel: string;
  kind: string;
  recipient_email: string | null;
  subject: string;
  body_text: string;
  status: string;
  error: string | null;
  read_at: string | null;
  created_at: string;
  sent_at: string | null;
}

export default function App() {
  const [user, setUser] = useState<UserSession | null>(() => {
    const stored = localStorage.getItem("motormedic_user_session");
    if (stored) {
      try { return JSON.parse(stored); } catch (e) { console.error("[App] localStorage session parse failed:", e); return null; }
    }
    return null;
  });
  // AR-29 — localStorage is only an instant-paint cache; the server session
  // (httpOnly cookie) is validated via GET /api/auth/session before the app
  // is trusted to render as authenticated.
  const [authChecked, setAuthChecked] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/session", { credentials: "same-origin" });
        if (cancelled) return;
        if (res.ok) {
          const payload = await res.json();
          if (payload && payload.id) setUser(payload as UserSession);
          else setUser(null);
        } else {
          setUser(null);
        }
      } catch {
        // Network failure: keep cached session; API calls will 401 if dead.
      } finally {
        if (!cancelled) setAuthChecked(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // SEC-13 — one-time migration: purge the pre-SEC-11 bare equipment cache keys
  // exactly once on first run after upgrade. Namespaced keys (mm:<tenantId>:...)
  // are never touched, and no legacy contents are copied into a tenant namespace.
  useEffect(() => {
    purgeLegacyBareEquipmentKeys();
  }, []);

  const [selectedCompanyId, setSelectedCompanyId] = useState<number>(() => {
    // Derive the active company from the cached session/user payload only —
    // no hardcoded default company id.
    try {
      const cached = localStorage.getItem("motormedic_user_session");
      const session = cached ? JSON.parse(cached) : null;
      const companyId = Number(session?.company_id);
      return Number.isFinite(companyId) && companyId > 0 ? companyId : 0;
    } catch {
      return 0;
    }
  });

  useEffect(() => {
    if (user) {
      setSelectedCompanyId(user.company_id);
      setEquipmentTenantId(user.company_id);
      localStorage.setItem("motormedic_user_session", JSON.stringify(user));
    } else {
      setEquipmentTenantId(null);
      localStorage.removeItem("motormedic_user_session");
    }
  }, [user]);

  useEffect(() => {
    localStorage.setItem("reliability_selected_company_id", String(selectedCompanyId));
  }, [selectedCompanyId]);

  // STOREFRONT (E5) — nav/router entries come from the session company's
  // active modules. Until the read lands, gated entries stay hidden rather
  // than flashing a module the tenant has not paid for.
  const [activeModules, setActiveModules] = useState<string[] | null>(null);
  useEffect(() => {
    if (!user) {
      setActiveModules(null);
      return;
    }
    let cancelled = false;
    fetch("/api/entitlements", { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) return { active_modules: [] };
        return res.json();
      })
      .then((payload) => {
        if (cancelled) return;
        setActiveModules(
          Array.isArray(payload?.active_modules)
            ? payload.active_modules.map((key: unknown) => String(key))
            : []
        );
      })
      .catch(() => {
        if (!cancelled) setActiveModules([]);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const [activeTab, setActiveTab] = useState<AppTab>(() => tabFromPath(window.location.pathname) ?? "dashboard");

  // ROLES-1 - effective module access is entitlement INTERSECT role view
  // permission. Entitlements alone are not enough to show a module the role
  // cannot view, and a role permission cannot add an unpaid module.
  const roleModules = effectiveModuleKeys(activeModules ?? [], user);

  useEffect(() => {
    if (!user || activeModules === null) return;
    if (!isTabEntitled(activeTab, roleModules)) {
      navigateToTab("dashboard");
    }
  }, [user, activeModules, activeTab, roleModules]);

  const canSeeTab = (tab: AppTab): boolean =>
    isTabEntitled(tab, roleModules);

  const [theme, setTheme] = useState(() => {
    return localStorage.getItem("motormedic_theme") || "dark";
  });

  const toggleTheme = () => {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    localStorage.setItem("motormedic_theme", nextTheme);
  };

  useEffect(() => {
    if (theme === "dark") {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  }, [theme]);

  const [showLegalDoc, setShowLegalDoc] = useState<"terms" | "privacy" | null>(null);

  // LEGAL-WRAPPER-A (E6) — first-login assent interstitial state.
  const [assentSubmitting, setAssentSubmitting] = useState(false);
  const [assentError, setAssentError] = useState<string | null>(null);

  const acceptLegalDocuments = async () => {
    setAssentSubmitting(true);
    setAssentError(null);
    try {
      const res = await fetch("/api/auth/terms-accepted", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin"
      });
      if (!res.ok) throw new Error("Could not record your acceptance.");
      const payload = await res.json();
      setUser(prev => (prev ? { ...prev, ...payload } : prev));
    } catch (err) {
      setAssentError(
        err instanceof Error && err.message ? err.message : "Could not record your acceptance."
      );
    } finally {
      setAssentSubmitting(false);
    }
  };

  // Custom router state for /terms and /privacy URLs
  const [currentPath, setCurrentPath] = useState(() => window.location.pathname);

  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname;
      setCurrentPath(path);
      const tab = tabFromPath(path);
      if (tab) {
        setActiveTab(tab);
        setSelectedReport(null);
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  // Pre-launch bookmarks to the retired tier page land on the Storefront.
  useEffect(() => {
    if (currentPath === "/pricing") {
      window.history.replaceState(null, "", "/storefront");
      setCurrentPath("/storefront");
    }
  }, [currentPath]);

  // AR-28 rule 7 — targeted prefetch only. A dynamic chunk is fetched when the
  // engineer hovers or keyboard-focuses the control that would load it: nav
  // links resolve to their route chunk from the link href, export controls opt
  // in via data-prefetch. Nothing is prefetched at initial load, never blanket.
  const prefetchedIntentsRef = useRef<Set<string>>(new Set());

  const prefetchIntent = React.useCallback((key: string, load?: () => Promise<unknown>) => {
    if (!load || prefetchedIntentsRef.current.has(key)) return;
    prefetchedIntentsRef.current.add(key);
    void load().catch(() => {
      prefetchedIntentsRef.current.delete(key);
    });
  }, []);

  useEffect(() => {
    const resolveIntent = (
      target: EventTarget | null
    ): [string, (() => Promise<unknown>) | undefined] | null => {
      if (!(target instanceof Element)) return null;
      const chunkEl = target.closest("[data-prefetch]");
      const chunkKey = chunkEl ? chunkEl.getAttribute("data-prefetch") : null;
      if (chunkKey) return [chunkKey, CHUNK_PREFETCHERS[chunkKey]];
      const anchor = target.closest("a[href]");
      const href = anchor ? anchor.getAttribute("href") : null;
      if (!href) return null;
      const tab = tabFromPath(href);
      return tab ? [`route:${tab}`, ROUTE_LOADERS[tab]] : null;
    };
    const handleIntent = (event: Event) => {
      const intent = resolveIntent(event.target);
      if (intent) prefetchIntent(intent[0], intent[1]);
    };
    document.addEventListener("pointerover", handleIntent, { passive: true });
    document.addEventListener("focusin", handleIntent);
    return () => {
      document.removeEventListener("pointerover", handleIntent);
      document.removeEventListener("focusin", handleIntent);
    };
  }, [prefetchIntent]);
  const [companies, setCompanies] = useState<any[]>([]);

  const fetchCompanies = () => {
    fetch("/api/companies")
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data)) {
          setCompanies(data);
        }
      })
      .catch(err => console.error("Failed to load companies:", err));
  };

  useEffect(() => {
    fetchCompanies();
  }, [selectedCompanyId]);
  const [reports, setReports] = useState<SavedReport[]>([]);
  const [selectedReport, setSelectedReport] = useState<SavedReport | null>(null);
  const [trendData, setTrendData] = useState<TrendDataPoint[]>([]);
  const [isHamburgerOpen, setIsHamburgerOpen] = useState<boolean>(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [inAppNotifications, setInAppNotifications] = useState<ServerNotification[]>([]);
  const [showNotificationsDropdown, setShowNotificationsDropdown] = useState<boolean>(false);
  const [targetContext, setTargetContext] = useState<TargetContext | null>(null);
  const [trendsAssetId, setTrendsAssetId] = useState<string | undefined>(undefined);

  const handleStartDiagnosis = (
    plantId: number | null, 
    routeId: number | null, 
    assetId: number | null, 
    componentId: number | null, 
    technologyType: string,
    collectionPointId?: number | string | null
  ) => {
    setTargetContext({ plantId, routeId, assetId, componentId, technologyType, collectionPointId });
    navigateToTab("diagnose");
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const prefillId = params.get("prefillId");
    if (prefillId) {
      handleStartDiagnosis(null, null, null, null, "Vibration", prefillId);
    }
  }, []);

  const handleSecureLogout = () => {
    // AR-29 — invalidate the server session (row delete + cookie clear) first.
    fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => {});

    // Completely clear user session tokens & preferences from storage
    localStorage.removeItem("motormedic_user_session");
    sessionStorage.clear();

    // Clear this tenant's equipment cache keys only (never other tenants').
    clearCurrentTenantCache();

    // Clear states
    setUser(null);
    setSelectedReport(null);
    setActiveTab("dashboard");

    // Replace history entries and reload to guarantee "Back" button blocks access
    window.history.pushState(null, "", window.location.origin);
    window.location.replace(window.location.origin);
  };

  const [customApiKey, setCustomApiKey] = useState<string>(() => localStorage.getItem("reliability_custom_gemini_key") || "");
  const [showCredsModal, setShowCredsModal] = useState<boolean>(false);
  const [tempApiKey, setTempApiKey] = useState<string>("");
  const [showKeyPassword, setShowKeyPassword] = useState<boolean>(false);

  // Onboarding Wizard states
  const [showOnboarding, setShowOnboarding] = useState<boolean>(false);
  const [hasCheckedOnboarding, setHasCheckedOnboarding] = useState<boolean>(false);
  const [hasSkippedOnboarding] = useState<boolean>(() => {
    return localStorage.getItem("motor_medic_onboarding_skipped") === "true";
  });

  const checkOnboardingCount = async () => {
    if (hasCheckedOnboarding || hasSkippedOnboarding) return;
    try {
      const res = await fetch(`/api/plants/count?company_id=${selectedCompanyId}`);
      if (res.ok) {
        const data = await res.json();
        if (data.count === 0) {
          setShowOnboarding(true);
        }
        setHasCheckedOnboarding(true);
      }
    } catch (err) {
      console.error("Failed to fetch plants count for onboarding:", err);
    }
  };

  useEffect(() => {
    if (activeTab === "dashboard" || activeTab === "assets") {
      checkOnboardingCount();
    }
  }, [activeTab, selectedCompanyId]);

  const handleOnboardingComplete = () => {
    localStorage.setItem("motor_medic_onboarding_skipped", "false");
    setShowOnboarding(false);
    navigateToTab("dashboard");
    // Trigger any reload or custom events needed to refresh components
    window.location.reload();
  };

  // Initialize/Load Notifications — no mock injection; clean start shows 0
  useEffect(() => {
    try {
      const stored = localStorage.getItem("reliability_notifications_v6");
      if (stored) {
        setNotifications(JSON.parse(stored));
      } else {
        setNotifications([]);
      }
    } catch (e) {
      console.error("Failed to load notifications", e);
    }
  }, []);

  const saveNotifications = (updated: Notification[]) => {
    setNotifications(updated);
    localStorage.setItem("reliability_notifications_v6", JSON.stringify(updated));
  };

  // NOTIFICATIONS-1 - the bell reads the server ledger for the session tenant.
  // The server scopes rows by the verified session; no tenant id is sent.
  const fetchInAppNotifications = async () => {
    try {
      const res = await fetch("/api/notifications", {
        credentials: "same-origin"
      });
      if (!res.ok) return;
      const payload = await res.json();
      setInAppNotifications(
        Array.isArray(payload?.notifications) ? payload.notifications : []
      );
    } catch (err) {
      console.error("Failed to load in-app notifications:", err);
    }
  };

  useEffect(() => {
    if (user) {
      fetchInAppNotifications();
    } else {
      setInAppNotifications([]);
    }
  }, [user]);

  const markInAppNotificationRead = async (id: number) => {
    setInAppNotifications((prev) =>
      prev.map((row) =>
        row.id === id && !row.read_at
          ? { ...row, read_at: new Date().toISOString() }
          : row
      )
    );
    try {
      await fetch(`/api/notifications/${id}/read`, {
        method: "POST",
        credentials: "same-origin"
      });
    } catch (err) {
      console.error("Failed to mark notification read:", err);
    }
  };

  const markAllInAppNotificationsRead = async () => {
    const unread = inAppNotifications.filter((row) => !row.read_at);
    setInAppNotifications((prev) =>
      prev.map((row) =>
        row.read_at ? row : { ...row, read_at: new Date().toISOString() }
      )
    );
    await Promise.all(
      unread.map((row) =>
        fetch(`/api/notifications/${row.id}/read`, {
          method: "POST",
          credentials: "same-origin"
        }).catch(() => undefined)
      )
    );
  };

  const unreadNotificationCount =
    notifications.filter((n) => !n.read).length +
    inAppNotifications.filter((n) => !n.read_at).length;

  useEffect(() => {
    localStorage.setItem("reliability_custom_gemini_key", customApiKey);
  }, [customApiKey]);

  const fetchRealDiagnosisLogs = async (plantId: number) => {
    try {
      const res = await fetch(`/api/diagnosis-logs?plant_id=${plantId}`);
      if (res.ok) {
        const data = await res.json();
        const mapped: SavedReport[] = data.map((row: any) => {
          let aiResp: any = {};
          try {
            aiResp = typeof row.ai_response === 'string' ? JSON.parse(row.ai_response) : row.ai_response;
          } catch (e) {
            aiResp = row.ai_response || {};
          }

          let inputData: any = {};
          try {
            inputData = typeof row.input_data === 'string' ? JSON.parse(row.input_data) : row.input_data;
          } catch (e) {
            inputData = row.input_data || {};
          }

          return {
            id: String(row.id),
            date: row.timestamp ? new Date(row.timestamp).toLocaleString() : new Date().toLocaleString(),
            category: row.equipment_type || "Mechanical",
            symptoms: inputData.symptoms || "Diagnostic File Asset Assessment",
            specs: inputData.specs || {},
            fileName: inputData.fileName || undefined,
            fileType: "text",
            data: {
              equipment_status: aiResp.equipment_status || "FAULT_DETECTED",
              confidence_score: aiResp.confidence_score || 85,
              overall_vibration_level: aiResp.overall_vibration_level || "0.32 in/s RMS",
              iso_severity_zone: aiResp.iso_severity_zone || "C",
              probable_faults: aiResp.probable_faults || [
                {
                  fault_name: aiResp.probable_fault || "Unknown Anomaly",
                  confidence: aiResp.confidence_score ? `${aiResp.confidence_score}%` : "High",
                  probability: aiResp.confidence_score || 85,
                  supporting_evidence: aiResp.fault_explanation || "",
                  calculated_frequencies: "N/A",
                  physical_explanation: aiResp.recommended_actions || "",
                  fault: aiResp.probable_fault || "Unknown Anomaly",
                  description: aiResp.fault_explanation || ""
                }
              ],
              failure_stage: aiResp.failure_stage || "Moderate",
              manager_summary: aiResp.manager_summary || {
                severity: aiResp.overall_severity || aiResp.severity || "Medium",
                actions_required: aiResp.recommended_actions || "Inspect machinery component."
              },
              maintenance_actions: aiResp.maintenance_actions || []
            }
          };
        });
        setReports(mapped);
      }
    } catch (err) {
      console.error("Failed to fetch real diagnosis logs:", err);
    }
  };

  useEffect(() => {
    if (user && user.plant_id) {
      fetchRealDiagnosisLogs(user.plant_id);
    }
  }, [user]);

  // Reports come from PostgreSQL only. The old localStorage cache had no
  // writer left, so reading it could only ever surface stale rows.
  useEffect(() => {
    // Load trends
    try {
      const storedTrends = localStorage.getItem(TREND_STORAGE_KEY);
      setTrendData(storedTrends ? JSON.parse(storedTrends) : []);
    } catch (e) {
      console.error("Failed to load trend database:", e);
      setTrendData([]);
    }
  }, []);

  // We no longer inject mock reports/trends into localStorage.
  // Reports and trends are persisted to PostgreSQL via /api/save-analysis-result
  // and fetched via /api/diagnosis-logs and /api/trends endpoints.

  // Save diagnostic report handler
  const handleSaveReport = (
    category: "Mechanical" | "Electrical" | "Hydraulic",
    symptoms: string,
    specs: Record<string, string>,
    data: DiagnosticResponse,
    fileName?: string,
    fileType?: string
  ) => {
    const newReport: SavedReport = {
      id: "report-" + Date.now(),
      date: new Date().toLocaleString(),
      category,
      symptoms,
      specs,
      fileName,
      fileType,
      data,
    };

const updated = [newReport, ...reports];
    setReports(updated);
    setSelectedReport(newReport);
    // Diagnostic report saved to state; persistence is now via /api/save-analysis-result

    if (user && user.plant_id) {
      setTimeout(() => fetchRealDiagnosisLogs(user.plant_id), 1200);
    }

    // Also automatically log a trend data point based on this report's values if present!
    // Try to parse dynamic values from the symptom description or preset them realistically
    const equipmentName = specs.equipmentName || `${category} Unit ${reports.length + 1}`;
    
    // Attempt to extract vibration, temperature from symptoms text or preset them realistically
    let vibe = 1.5;
    let temp = 55.0;
    if (data.manager_summary.severity === "Critical") { vibe = 5.2; temp = 88.0; }
    else if (data.manager_summary.severity === "High") { vibe = 3.6; temp = 74.5; }
    else if (data.manager_summary.severity === "Medium") { vibe = 2.4; temp = 62.0; }

    const newTrend: TrendDataPoint = {
      id: "t-" + Date.now(),
      timestamp: new Date().toISOString(),
      equipmentName,
      vibrationVelocity: vibe,
      bearingTemperature: temp,
      hydraulicPressure: category === "Hydraulic" ? 160 : 0,
      electricalAmperage: category === "Electrical" ? 45.0 : 0
    };

    const updatedTrends = [...trendData, newTrend];
    setTrendData(updatedTrends);

    // Append custom in-app notification if high-severity/critical
    const isCritical = data.manager_summary?.severity === "Critical" || 
                       data.manager_summary?.severity === "High" || 
                       data.failure_stage === "Advanced" || 
                       data.failure_stage === "Catastrophic";
    if (isCritical) {
      const newNotification: Notification = {
        id: "notif-" + Date.now(),
        timestamp: new Date().toLocaleString(),
        title: `⚠️ CRITICAL FAULT: ${equipmentName}`,
        message: `${data.probable_faults?.[0]?.fault_name || "Mechanical Anomaly"} identified in ${data.failure_stage || "Advanced"} stage.`,
        severity: data.manager_summary?.severity || "High",
        read: false,
        equipmentName
      };
      saveNotifications([newNotification, ...notifications]);
    }
  };

  // Add custom manual trend point
  const handleAddTrendPoint = (point: Omit<TrendDataPoint, "id" | "timestamp">) => {
    const newPoint: TrendDataPoint = {
      ...point,
      id: "t-" + Date.now(),
      timestamp: new Date().toLocaleString()
    };
    const updated = [...trendData, newPoint];
    setTrendData(updated);
  };

  // Delete report handler
  const handleDeleteReport = async (id: string) => {
    const isDbId = !isNaN(Number(id));
    if (isDbId) {
      try {
        const res = await fetch(`/api/diagnosis-logs/${id}`, { method: "DELETE" });
        if (res.ok) {
          if (user && user.plant_id) {
            fetchRealDiagnosisLogs(user.plant_id);
          }
        }
      } catch (err) {
        console.error("Failed to delete diagnosis log on backend:", err);
      }
    } else {
      const updated = reports.filter((r) => r.id !== id);
      setReports(updated);
    }
    if (selectedReport?.id === id) {
      setSelectedReport(null);
    }
  };

  // Clear all history handler
  const handleClearHistory = () => {
    setReports([]);
    setSelectedReport(null);
  };

  // Calculate health dynamically based on reports
  const calculateSystemHealth = (): SystemHealth => {
    let mechanical = 100;
    let electrical = 100;
    let hydraulic = 100;

    reports.forEach((r) => {
      const sev = r.data?.manager_summary?.severity;
      let penalty = 0;
      if (sev === "Critical") penalty = 35;
      else if (sev === "High") penalty = 20;
      else if (sev === "Medium") penalty = 8;
      else if (sev === "Low") penalty = 3;

      if (r.category === "Mechanical") mechanical = Math.max(10, mechanical - penalty);
      else if (r.category === "Electrical") electrical = Math.max(10, electrical - penalty);
      else if (r.category === "Hydraulic") hydraulic = Math.max(10, hydraulic - penalty);
    });

    return { mechanical, electrical, hydraulic };
  };

  const systemHealth = calculateSystemHealth();

  // Navigation identity for scroll-to-top (SPA uses tab state, not Next.js routes)
  const scrollRouteKey = [
    currentPath,
    showLegalDoc ?? "",
    user ? activeTab : "logged-out",
    selectedReport?.id ?? ""
  ].join("|");

  if (currentPath === "/terms") {
    return (
      <>
        <ScrollToTop routeKey={scrollRouteKey} />
        <Suspense fallback={<RouteSkeleton route="terms" />}>
          <Terms
            onBack={() => {
              window.history.pushState(null, "", "/");
              setCurrentPath("/");
            }}
          />
        </Suspense>
      </>
    );
  }

  if (currentPath === "/privacy") {
    return (
      <>
        <ScrollToTop routeKey={scrollRouteKey} />
        <Suspense fallback={<RouteSkeleton route="privacy" />}>
          <Privacy
            onBack={() => {
              window.history.pushState(null, "", "/");
              setCurrentPath("/");
            }}
          />
        </Suspense>
      </>
    );
  }

  if (showLegalDoc) {
    // LEGAL-WRAPPER-A (E10) — the strongest disclaimer block in the repo
    // (LegalDocuments) was imported but never rendered. It is now the surface
    // behind the login/register Terms & Privacy links.
    return (
      <>
        <ScrollToTop routeKey={scrollRouteKey} />
        <Suspense fallback={<RouteSkeleton route="terms" />}>
          <LegalDocuments
            initialTab={showLegalDoc}
            onClose={() => setShowLegalDoc(null)}
          />
        </Suspense>
      </>
    );
  }

  if (!authChecked) {
    return (
      <div
        className="min-h-screen w-full flex items-center justify-center bg-slate-950"
        id="auth-boot-splash"
      >
        <div className="h-9 w-9 rounded-full border-2 border-emerald-500/30 border-t-emerald-400 animate-spin" />
      </div>
    );
  }

  if (currentPath.startsWith("/invite/")) {
    const inviteToken = decodeURIComponent(
      currentPath.slice("/invite/".length).split("?")[0]
    );
    return (
      <>
        <ScrollToTop routeKey={scrollRouteKey} />
        <Suspense fallback={<RouteSkeleton route="dashboard" />}>
          <InviteAccept
            token={inviteToken}
            onAccepted={(acceptedUser) => {
              localStorage.setItem(
                "motormedic_user_session",
                JSON.stringify(acceptedUser)
              );
              setUser(acceptedUser);
              window.history.pushState(null, "", "/");
              setCurrentPath("/");
            }}
          />
        </Suspense>
      </>
    );
  }

  if (!user && (currentPath === "/storefront" || currentPath === "/pricing")) {
    return (
      <>
        <ScrollToTop routeKey={scrollRouteKey} />
        <Suspense
          fallback={
            <div className="min-h-screen w-full flex items-center justify-center bg-slate-950">
              <div className="h-9 w-9 rounded-full border-2 border-emerald-500/30 border-t-emerald-400 animate-spin" />
            </div>
          }
        >
          <Storefront
            onLoginSuccess={(u) => setUser(u)}
            onShowLegal={(tab) => setShowLegalDoc(tab)}
          />
        </Suspense>
      </>
    );
  }

  if (!user) {
    return (
      <>
        <ScrollToTop routeKey={scrollRouteKey} />
        <Login onLoginSuccess={(u) => setUser(u)} onShowLegal={(tab) => setShowLegalDoc(tab)} />
      </>
    );
  }

  // LEGAL-WRAPPER-A (E6) — first-login assent interstitial. Registered users
  // already consented at sign-up (E5); this covers everyone else whose
  // terms_accepted_at is still NULL (bootstrap admin, invited technicians,
  // pre-migration rows). It renders the existing LegalDocuments content and
  // clears only once the server has stamped the acceptance.
  if (user.terms_accepted_at === null) {
    return (
      <div
        className="fixed inset-0 z-50 flex flex-col bg-[#080c14]"
        role="dialog"
        aria-modal="true"
        aria-label="Terms of Service and Privacy Policy"
        id="first-login-assent"
      >
        <div className="shrink-0 flex items-center justify-between gap-4 px-4 sm:px-6 py-3 border-b border-slate-800 bg-[#0d1527]">
          <p className="text-sm font-semibold text-slate-100">
            Terms of Service and Privacy Policy
          </p>
          <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
            Required to continue
          </span>
        </div>

        <div className="flex-1 overflow-y-auto">
          <Suspense fallback={<div className="min-h-[60vh]" />}>
            <LegalDocuments />
          </Suspense>
        </div>

        <div className="shrink-0 flex flex-wrap items-center justify-end gap-3 px-4 sm:px-6 py-3 border-t border-slate-800 bg-[#0d1527]">
          {assentError && (
            <p className="text-xs text-red-400" id="first-login-assent-error">
              {assentError}
            </p>
          )}
          <button
            type="button"
            onClick={() => void acceptLegalDocuments()}
            disabled={assentSubmitting}
            id="first-login-assent-agree"
            className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 disabled:cursor-not-allowed text-slate-950 text-sm font-semibold cursor-pointer transition-colors"
          >
            {assentSubmitting ? "Recording..." : "Agree"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`min-h-screen w-full flex flex-col transition-colors duration-200 ${
      theme === "dark" ? "bg-[#080c14] text-slate-100" : "bg-slate-50 text-slate-900"
    }`}
    >
      <ScrollToTop routeKey={scrollRouteKey} />
      {/* LEGAL-WRAPPER-A (E9) — print-only footer: every printed page carries
          the same reused disclaimer text as the file exports. */}
      <ArtifactDisclaimer variant="print" />
      {/* Dynamic Background Noise/Glow effect */}
      <div className="absolute top-0 left-1/4 w-[500px] h-[500px] bg-yellow-500/5 rounded-full filter blur-[120px] pointer-events-none"></div>
      <div className="absolute bottom-0 right-1/4 w-[500px] h-[500px] bg-cyan-500/5 rounded-full filter blur-[120px] pointer-events-none"></div>

      {/* Top Header — sticky chrome; page body scrolls beneath */}
      <header className={`sticky top-0 shrink-0 z-40 backdrop-blur-md border-b px-4 sm:px-6 lg:px-8 py-4 transition-colors duration-200 ${
        theme === "dark" ? "bg-[#0c1220]/95 border-slate-800/80" : "bg-white/95 border-slate-200"
      }`}>
        <div className="w-full max-w-full flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {/* Hamburger Menu Button */}
            <button
              onClick={() => setIsHamburgerOpen(!isHamburgerOpen)}
              className={`lg:hidden p-2 rounded-xl border transition-colors cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center shrink-0 ${
                theme === "dark" ? "bg-slate-900 border-slate-800 text-slate-400 hover:text-white" : "bg-white border-slate-200 text-slate-600 hover:text-slate-900"
              }`}
              aria-label="Toggle navigation menu"
            >
              {isHamburgerOpen ? <X className="w-5 h-5 text-yellow-400" /> : <Menu className="w-5 h-5" />}
            </button>

            {/* Navy Blue & Gold Placeholder Logo (Height exactly 40px) */}
            <div className="flex items-center gap-2.5 px-3.5 bg-[#0a192f] border border-[#d4af37]/30 rounded-xl shadow-lg" style={{ height: '40px' }} id="app-brand-logo">
              <Activity className="w-4.5 h-4.5 text-[#d4af37] animate-pulse" />
              <div className="flex flex-col justify-center">
                <span className="text-xs font-black tracking-tight text-[#d4af37] font-display uppercase">
                  Spectra <span className={theme === "dark" ? "text-slate-100 font-bold" : "text-white font-bold"}>CM</span>
                </span>
                <span className="text-[7px] font-mono font-semibold tracking-widest text-[#d4af37]/75 uppercase leading-none">Reliability SaaS</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4 sm:gap-6">
            {/* Theme Toggle Button */}
            <button
              onClick={toggleTheme}
              className={`p-2.5 rounded-xl border transition-all duration-200 cursor-pointer shrink-0 ${
                theme === "dark" 
                  ? "bg-slate-900 border-slate-800 text-yellow-400 hover:bg-slate-800" 
                  : "bg-white border-slate-200 text-indigo-600 hover:bg-slate-100"
              }`}
              title={theme === "dark" ? "Activate Light Mode" : "Activate Dark Mode"}
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4 text-indigo-600" />}
            </button>

            {/* Notification Bell Dropdown */}
            <div className="relative">
              <button
                onClick={() => setShowNotificationsDropdown(!showNotificationsDropdown)}
                className={`relative p-2.5 rounded-xl border transition-all duration-200 ${
                  theme === "dark" ? "bg-slate-900 border-slate-800/80 hover:bg-slate-800 text-slate-300 hover:text-white" : "bg-white border-slate-200 hover:bg-slate-100 text-slate-600 hover:text-slate-900"
                }`}
                id="notificationBell"
              >
                {unreadNotificationCount > 0 ? (
                  <>
                    <BellRing className="w-4 h-4 text-yellow-400 animate-bounce" />
                    <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[9px] font-bold text-white ring-2 ring-slate-950 animate-pulse">
                      {unreadNotificationCount}
                    </span>
                  </>
                ) : (
                  <Bell className="w-4 h-4 text-slate-400" />
                )}
              </button>

              {showNotificationsDropdown && (
                <div className="absolute right-0 mt-3 w-80 sm:w-96 rounded-2xl bg-[#0d1527] border border-slate-800/90 shadow-2xl z-50 p-4 space-y-3 animate-fade-in text-xs">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                    <span className="font-bold text-white text-sm flex items-center gap-1.5">
                      <Bell className="w-4 h-4 text-yellow-400" />
                      Condition Alerts
                    </span>
                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          const marked = notifications.map(n => ({ ...n, read: true }));
                          saveNotifications(marked);
                          void markAllInAppNotificationsRead();
                        }}
                        className="text-[10px] text-yellow-400 hover:underline font-semibold"
                      >
                        Mark read
                      </button>
                      <span className="text-slate-600">|</span>
                      <button
                        onClick={() => saveNotifications([])}
                        className="text-[10px] text-slate-400 hover:underline font-semibold"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div className="max-h-60 overflow-y-auto space-y-2 pr-1 custom-scrollbar">
                    {inAppNotifications.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-[9px] font-mono font-bold uppercase tracking-wider text-cyan-400/80">In-app notifications</p>
                        {inAppNotifications.map((notif) => (
                          <div
                            key={`server-${notif.id}`}
                            className={`p-2.5 rounded-lg border text-[11px] leading-relaxed transition-all ${
                              notif.read_at
                                ? "bg-slate-950/40 border-slate-900/60 text-slate-400"
                                : "bg-cyan-500/5 border-cyan-500/20 text-slate-200"
                            }`}
                            id={`in-app-notification-${notif.id}`}
                          >
                            <div className="flex justify-between items-start gap-1">
                              <span className="font-bold text-white block">{notif.subject}</span>
                              <span className="text-[9px] text-slate-500 shrink-0 font-mono">
                                {new Date(notif.created_at).toLocaleString()}
                              </span>
                            </div>
                            <p className="mt-1 text-slate-300 text-[10px] whitespace-pre-line">{notif.body_text}</p>
                            <div className="mt-1.5 flex items-center justify-between text-[9px]">
                              <span className="px-1.5 py-0.5 rounded font-mono font-bold bg-cyan-500/20 text-cyan-400">
                                {String(notif.kind).toUpperCase()}
                              </span>
                              {!notif.read_at && (
                                <button
                                  onClick={() => void markInAppNotificationRead(notif.id)}
                                  className="text-yellow-400 hover:text-yellow-500 font-bold"
                                >
                                  Mark Read
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {notifications.length === 0 && inAppNotifications.length === 0 ? (
                      <p className="text-center py-6 text-slate-500 font-mono text-[11px]">No active critical notifications.</p>
                    ) : (
                      notifications.map(notif => (
                        <div
                          key={notif.id}
                          className={`p-2.5 rounded-lg border text-[11px] leading-relaxed transition-all ${
                            notif.read 
                              ? "bg-slate-950/40 border-slate-900/60 text-slate-400" 
                              : "bg-red-500/5 border-red-500/20 text-slate-200"
                          }`}
                        >
                          <div className="flex justify-between items-start gap-1">
                            <span className="font-bold text-white block">{notif.title}</span>
                            <span className="text-[9px] text-slate-500 shrink-0 font-mono">{notif.timestamp.split(',')[1] || notif.timestamp}</span>
                          </div>
                          <p className="mt-1 text-slate-300 text-[10px]">{notif.message}</p>
                          <div className="mt-1.5 flex items-center justify-between text-[9px]">
                            <span className={`px-1.5 py-0.5 rounded font-mono font-bold ${
                              notif.severity === "Critical" || notif.severity === "High" ? "bg-red-500/20 text-red-400" : "bg-amber-500/20 text-amber-400"
                            }`}>
                              SEVERITY: {notif.severity.toUpperCase()}
                            </span>
                            {!notif.read && (
                              <button
                                onClick={() => {
                                  const updated = notifications.map(n => n.id === notif.id ? { ...n, read: true } : n);
                                  saveNotifications(updated);
                                }}
                                className="text-yellow-400 hover:text-yellow-500 font-bold"
                              >
                                Mark Read
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="hidden sm:block text-right text-[10px] text-slate-400">
              <p className="font-semibold text-slate-300">User: <span className="text-emerald-400 font-bold font-mono">{user?.username}</span></p>
              <p className="font-mono text-slate-500 uppercase">{user?.role} Access</p>
            </div>

            <button
              onClick={handleSecureLogout}
              className="p-2.5 rounded-xl bg-red-950/20 hover:bg-red-950/40 border border-red-500/20 hover:border-red-500/40 text-red-400 hover:text-red-300 transition-all duration-200 flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
              title="Sign Out"
              id="signOutButton"
            >
              <LogOut className="w-4.5 h-4.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Container — sidebar + content scroll together with the page */}
      <div className="flex w-full max-w-full flex-1 flex-col lg:flex-row relative z-10">
        {/* Desktop Sidebar Navigation — static flex child (no sticky/overflow trap) */}
        <nav className={`hidden lg:flex lg:flex-col w-60 xl:w-64 shrink-0 p-4 xl:p-5 border-r ${
          theme === "dark" ? "bg-[#0a101c]/80 border-slate-800" : "bg-white/80 border-slate-200"
        }`}>
          {/* OVERVIEW */}
          <p className="text-[10px] font-bold text-amber-400/70 uppercase tracking-wider mb-2 mt-4 px-3">Overview</p>
          <div className="space-y-1">
            <AppLink
              href={TAB_TO_PATH.dashboard}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-semibold tracking-wide transition-all ${
                activeTab === "dashboard" && !selectedReport
                  ? "bg-yellow-400 text-slate-950 shadow font-bold"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
              }`}
            >
              <Database className="w-4.5 h-4.5" />
              <span>Health Dashboard</span>
            </AppLink>

            <AppLink
              href={TAB_TO_PATH.assets}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-semibold tracking-wide transition-all ${
                activeTab === "assets" && !selectedReport
                  ? "bg-yellow-400 text-slate-950 shadow font-bold"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
              }`}
            >
              <Folder className="w-4.5 h-4.5" />
              <span>Equipment DB</span>
            </AppLink>
          </div>

          {/* MONITORING & ANALYTICS */}
          <p className="text-[10px] font-bold text-amber-400/70 uppercase tracking-wider mb-2 mt-6 px-3">Monitoring & Analytics</p>
          <div className="space-y-1">
            {user?.role !== 'mechanic' && canSeeTab("diagnose") && (
              <AppLink
                href={TAB_TO_PATH.diagnose}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-semibold tracking-wide transition-all ${
                  activeTab === "diagnose" && !selectedReport
                    ? "bg-yellow-400 text-slate-950 shadow font-bold"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
                }`}
              >
                <Wrench className="w-4.5 h-4.5" />
                <span>Run Diagnostics</span>
              </AppLink>
            )}

            {user?.role !== 'mechanic' && canSeeTab("trends") && (
              <AppLink
                href={TAB_TO_PATH.trends}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-semibold tracking-wide transition-all ${
                  activeTab === "trends" && !selectedReport
                    ? "bg-yellow-400 text-slate-950 shadow font-bold"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
                }`}
              >
                <LineChart className="w-4.5 h-4.5" />
                <span>Trend Analyzer</span>
              </AppLink>
            )}

            {user?.role !== 'mechanic' && canSeeTab("sensors") && (
              <AppLink
                href={TAB_TO_PATH.sensors}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-semibold tracking-wide transition-all ${
                  activeTab === "sensors" && !selectedReport
                    ? "bg-yellow-400 text-slate-950 shadow font-bold"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
                }`}
              >
                <Compass className="w-4.5 h-4.5" />
                <span>Mounting Planner</span>
              </AppLink>
            )}

            <AppLink
              href={TAB_TO_PATH.migration}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-semibold tracking-wide transition-all ${
                activeTab === "migration" && !selectedReport
                  ? "bg-yellow-400 text-slate-950 shadow font-bold"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
              }`}
            >
              <Sparkles className="w-4.5 h-4.5 text-yellow-400" />
              <span>Automated Data Migration</span>
            </AppLink>

            {canSeeTab("multi-tech") && (
              <AppLink
                href={TAB_TO_PATH["multi-tech"]}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-semibold tracking-wide transition-all ${
                  activeTab === "multi-tech" && !selectedReport
                    ? "bg-yellow-400 text-slate-950 shadow font-bold"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
                }`}
                id="sidebar-multi-tech-btn"
              >
                <Layers className="w-4.5 h-4.5" />
                <span>Multi-Tech Fusion</span>
              </AppLink>
            )}
          </div>

          {/* RELIABILITY ENGINEERING */}
          <p className="text-[10px] font-bold text-amber-400/70 uppercase tracking-wider mb-2 mt-6 px-3">Reliability Engineering</p>
          <div className="space-y-1">
            {canSeeTab("analysis") && (
              <AppLink
                href={TAB_TO_PATH.analysis}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-semibold tracking-wide transition-all ${
                  activeTab === "analysis" && !selectedReport
                    ? "bg-yellow-400 text-slate-950 shadow font-bold"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
                }`}
                id="sidebar-analysis-btn"
              >
                <FileText className="w-4.5 h-4.5" />
                <span>Analysis Reports</span>
              </AppLink>
            )}

            {canSeeTab("rca") && (
              <AppLink
                href={TAB_TO_PATH.rca}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-semibold tracking-wide transition-all ${
                  activeTab === "rca" && !selectedReport
                    ? "bg-yellow-400 text-slate-950 shadow font-bold"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
                }`}
                id="sidebar-rca-btn"
              >
                <Target className="w-4.5 h-4.5" />
                <span>Root Cause Analysis</span>
              </AppLink>
            )}

            <AppLink
              href={TAB_TO_PATH.fmea}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-semibold tracking-wide transition-all ${
                activeTab === "fmea" && !selectedReport
                  ? "bg-yellow-400 text-slate-950 shadow font-bold"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
              }`}
              id="sidebar-fmea-btn"
            >
              <ShieldAlert className="w-4.5 h-4.5" />
              <span>FMEA Analysis</span>
            </AppLink>

            <AppLink
              href={TAB_TO_PATH["reliability-scorecard"]}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-semibold tracking-wide transition-all ${
                activeTab === "reliability-scorecard" && !selectedReport
                  ? "bg-yellow-400 text-slate-950 shadow font-bold"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
              }`}
              id="sidebar-reliability-scorecard-btn"
            >
              <BarChart3 className="w-4.5 h-4.5" />
              <span>Reliability Scorecard</span>
            </AppLink>
          </div>

          {/* OPERATIONS & ALERTS */}
          <p className="text-[10px] font-bold text-amber-400/70 uppercase tracking-wider mb-2 mt-6 px-3">Operations & Alerts</p>
          <div className="space-y-1">
            <AppLink
              href={TAB_TO_PATH.calendar}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-semibold tracking-wide transition-all ${
                activeTab === "calendar" && !selectedReport
                  ? "bg-yellow-400 text-slate-950 shadow font-bold"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
              }`}
              id="sidebar-calendar-btn"
            >
              <Calendar className="w-4.5 h-4.5" />
              <span>Maintenance Calendar</span>
            </AppLink>

            {user?.role !== 'mechanic' && (
              <AppLink
                href={TAB_TO_PATH.alerts}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-semibold tracking-wide transition-all ${
                  activeTab === "alerts" && !selectedReport
                    ? "bg-yellow-400 text-slate-950 shadow font-bold"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
                }`}
                id="sidebar-alerts-btn"
              >
                <Bell className="w-4.5 h-4.5" />
                <span>Alerts Control</span>
              </AppLink>
            )}

            <AppLink
              href={TAB_TO_PATH["anomaly-board"]}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-semibold tracking-wide transition-all ${
                activeTab === "anomaly-board" && !selectedReport
                  ? "bg-yellow-400 text-slate-950 shadow font-bold"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
              }`}
              id="sidebar-anomaly-board-btn"
            >
              <BellRing className="w-4.5 h-4.5" />
              <span>Anomaly Board</span>
            </AppLink>

            <AppLink
              href={TAB_TO_PATH["work-queue"]}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-semibold tracking-wide transition-all ${
                activeTab === "work-queue" && !selectedReport
                  ? "bg-yellow-400 text-slate-950 shadow font-bold"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
              }`}
              id="sidebar-work-queue-btn"
            >
              <ClipboardList className="w-4.5 h-4.5" />
              <span>Work Queue</span>
            </AppLink>

            <AppLink
              href={TAB_TO_PATH.history}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-semibold tracking-wide transition-all ${
                activeTab === "history" && !selectedReport
                  ? "bg-yellow-400 text-slate-950 shadow font-bold"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
              }`}
            >
              <Clock className="w-4.5 h-4.5" />
              <span>Diagnosis Logs</span>
            </AppLink>
          </div>

          {/* ADMINISTRATION - ROLES-1: only roles with users.manage */}
          {can(user, "users.manage") && (
            <>
              <p className="text-[10px] font-bold text-amber-400/70 uppercase tracking-wider mb-2 mt-6 px-3">Administration</p>
              <div className="space-y-1">
                <AppLink
                  href={TAB_TO_PATH.admin}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-semibold tracking-wide transition-all ${
                    activeTab === "admin" && !selectedReport
                      ? "bg-yellow-400 text-slate-950 shadow font-bold"
                      : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
                  }`}
                  id="sidebar-admin-btn"
                >
                  <Settings className="w-4.5 h-4.5" />
                  <span>Tenant Settings</span>
                </AppLink>
              </div>
            </>
          )}

          <div className="pt-4 border-t border-slate-900 mt-6 space-y-2">
            <p className="text-[9px] font-bold text-slate-500 uppercase tracking-widest pl-3">Legal & Policy</p>
            <div className="flex flex-col gap-1.5 pl-3 text-[11px] text-slate-400">
              <button
                onClick={() => setShowLegalDoc("terms")}
                className="hover:text-yellow-400 text-left transition-colors cursor-pointer bg-transparent border-none p-0 outline-none"
              >
                Terms of Service
              </button>
              <button
                onClick={() => setShowLegalDoc("privacy")}
                className="hover:text-yellow-400 text-left transition-colors cursor-pointer bg-transparent border-none p-0 outline-none"
              >
                Privacy Policy
              </button>
            </div>
          </div>

          <div className="pt-6 border-t border-slate-900 mt-4">
            <div className="bg-slate-900/40 border border-slate-850 rounded-xl p-4 text-xs space-y-2">
              <span className="font-bold text-slate-300">Data source:</span>
              <p className="text-[10px] text-slate-400 leading-normal">
                Postgres connected · Sample dataset — demo seed, not live plant telemetry
              </p>
            </div>
          </div>
        </nav>

        {/* Content Panel — no independent scrollbar; page body scrolls */}
        <main
          id="main-scroll-area"
          className="flex-1 min-w-0 w-full p-4 sm:p-6 lg:p-8 pb-24 lg:pb-8 relative"
        >
          <div className="w-full max-w-full min-w-0 bg-[#0c1220]/55 border border-slate-900/80 rounded-2xl p-4 sm:p-6 shadow-xl relative backdrop-blur-sm">
          {/* AR-28 CLS guard: one boundary for the whole panel; the fallback is
              keyed to the incoming view so it reserves that route's exact box. */}
          <Suspense fallback={<RouteSkeleton route={selectedReport ? "report-details" : activeTab} />}>
          {selectedReport ? (
            <ReportDetails
              report={selectedReport}
              onBack={() => setSelectedReport(null)}
              onDelete={handleDeleteReport}
            />
          ) : !isTabEntitled(activeTab, activeModules ?? []) ? (
            <div
              className="flex flex-col items-center justify-center py-20 text-center gap-3"
              id="module-not-entitled"
            >
              <ShieldAlert className="h-10 w-10 text-amber-400" />
              <h2 className="text-lg font-semibold text-slate-200">
                Module not enabled
              </h2>
              <p className="text-sm text-slate-400 max-w-sm">
                This module is not part of your current subscription. The
                server also enforces this entitlement on the matching APIs.
              </p>
              <button
                type="button"
                onClick={() => navigateToTab("dashboard")}
                className="mt-2 px-4 py-2 rounded-xl bg-yellow-400 text-slate-950 text-xs font-bold hover:bg-yellow-500 transition-colors"
              >
                Back to dashboard
              </button>
            </div>
          ) : activeTab === "dashboard" ? (
            <Dashboard
              companyId={selectedCompanyId}
              onNavigate={(tab) => {
                navigateToTab(tab as AppTab);
              }}
              onSelectReport={(report) => setSelectedReport(report)}
              onStartQuickAnalysis={() => {
                setTargetContext({
                  plantId: null,
                  routeId: null,
                  assetId: null,
                  componentId: null,
                  technologyType: null,
                  quickAnalysisMode: true
                });
                navigateToTab("diagnose");
              }}
              onAddAsset={() => setShowOnboarding(true)}
            />
          ) : activeTab === "assets" ? (
            <Assets 
              user={user}
              reports={reports} 
              onSelectReport={(report) => setSelectedReport(report)} 
              onStartDiagnosis={handleStartDiagnosis}
              selectedCompanyId={selectedCompanyId}
              setSelectedCompanyId={setSelectedCompanyId}
              subscriptionPlan={companies.find(c => c.id === selectedCompanyId)?.subscription_plan || "vibration_only"}
              onNavigateToMigration={() => {
                navigateToTab("migration");
              }}
              onNavigateToTrends={(assetId) => {
                setTrendsAssetId(assetId);
                navigateToTab("trends");
              }}
            />
          ) : activeTab === "migration" ? (
            <AIDataMigration 
              selectedCompanyId={selectedCompanyId} 
              onNavigateToAssets={() => {
                navigateToTab("assets");
              }}
            />
          ) : activeTab === "analysis" ? (
            <AnalysisReport
              selectedCompanyId={selectedCompanyId}
              onNavigateToCalendar={(asset) =>
                navigateToTab("calendar", {
                  asset: asset || "Boiler Feed Pump A - P-101A"
                })
              }
              onNavigateToRca={() => navigateToTab("rca")}
            />
          ) : activeTab === "rca" ? (
            <RootCauseAnalysis selectedCompanyId={selectedCompanyId} />
          ) : activeTab === "calendar" ? (
            <MaintenanceCalendar
              selectedCompanyId={selectedCompanyId}
              onNavigateToTrends={(assetId) => {
                if (assetId) setTrendsAssetId(assetId);
                navigateToTab("trends");
              }}
            />
          ) : activeTab === "fmea" ? (
            <FMEA selectedCompanyId={selectedCompanyId} />
          ) : activeTab === "diagnose" ? (
            <Diagnose 
              user={user}
              onSaveReport={handleSaveReport} 
              targetContext={targetContext}
              onClearTargetContext={() => setTargetContext(null)}
              selectedCompanyId={selectedCompanyId}
              subscriptionPlan={companies.find(c => c.id === selectedCompanyId)?.subscription_plan || "vibration_only"}
              onNavigateToCalendar={(asset) =>
                navigateToTab("calendar", asset ? { asset } : undefined)
              }
            />
          ) : activeTab === "trends" ? (
            <Trends 
              selectedCompanyId={selectedCompanyId} 
              subscriptionPlan={companies.find(c => c.id === selectedCompanyId)?.subscription_plan || "vibration_only"}
              selectedAssetId={trendsAssetId}
            />
          ) : activeTab === "admin" ? (
            <RouteGuard user={user} permission="users.manage">
              <AdminPanel
                companies={companies}
                onSubscriptionChange={fetchCompanies}
                selectedCompanyId={selectedCompanyId}
                user={user}
              />
            </RouteGuard>
          ) : activeTab === "alerts" ? (
            <AlertsControl userId={user?.id || 3} />
          ) : activeTab === "anomaly-board" ? (
            <AnomalyBoard />
          ) : activeTab === "work-queue" ? (
            <WorkQueue user={user} />
          ) : activeTab === "sensors" ? (
            <MountingPlanner />
          ) : activeTab === "multi-tech" ? (
            <MultiTechPage selectedCompanyId={selectedCompanyId} />
          ) : activeTab === "reliability-scorecard" ? (
            <ReliabilityScorecard
              selectedCompanyId={selectedCompanyId}
              user={user}
            />
          ) : (
            <History
              reports={reports}
              onSelectReport={(report) => setSelectedReport(report)}
              onDeleteReport={handleDeleteReport}
              onClearHistory={handleClearHistory}
            />
          )}
          </Suspense>
          </div>

          {/* Legal Footer — scrolls with main content */}
          <footer className="w-full py-6 mt-8 border-t border-slate-900 text-center text-slate-500 text-[11px] relative z-20" id="app-legal-footer">
            <div className="w-full max-w-full flex flex-col sm:flex-row items-center justify-between gap-4">
              <span className="font-sans">© 2026 Spectra CM. All rights reserved.</span>
              <div className="flex items-center gap-6">
                <button
                  onClick={() => setShowLegalDoc("terms")}
                  className="hover:text-yellow-400 hover:underline transition-colors cursor-pointer bg-transparent border-none p-0 outline-none font-sans"
                  id="footer-terms-btn"
                >
                  Terms of Service
                </button>
                <button
                  onClick={() => setShowLegalDoc("privacy")}
                  className="hover:text-yellow-400 hover:underline transition-colors cursor-pointer bg-transparent border-none p-0 outline-none font-sans"
                  id="footer-privacy-btn"
                >
                  Privacy Policy
                </button>
              </div>
            </div>
          </footer>
        </main>
      </div>

      {/* Floating Bottom Navigation for Mobile screens */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-50 bg-[#0c1220]/95 backdrop-blur-md border-t border-slate-800/80 px-2 py-2.5 flex justify-around items-center">
        <button
          onClick={() => {
            navigateToTab("dashboard");
          }}
          className={`flex flex-col items-center gap-1 py-1 px-2.5 rounded-lg text-xs font-semibold ${
            activeTab === "dashboard" && !selectedReport ? "text-yellow-400" : "text-slate-400"
          }`}
        >
          <Database className="w-5 h-5" />
          <span className="text-[9px]">Dashboard</span>
        </button>

        <button
          onClick={() => {
            navigateToTab("assets");
          }}
          className={`flex flex-col items-center gap-1 py-1 px-2.5 rounded-lg text-xs font-semibold ${
            activeTab === "assets" && !selectedReport ? "text-yellow-400" : "text-slate-400"
          }`}
        >
          <Folder className="w-5 h-5" />
          <span className="text-[9px]">Assets</span>
        </button>

        {canSeeTab("diagnose") && (
          <button
            onClick={() => {
              navigateToTab("diagnose");
            }}
            className={`flex flex-col items-center gap-1 py-1 px-2.5 rounded-lg text-xs font-semibold ${
              activeTab === "diagnose" && !selectedReport ? "text-yellow-400" : "text-slate-400"
            }`}
          >
            <Wrench className="w-5 h-5" />
            <span className="text-[9px]">Diagnose</span>
          </button>
        )}

        {canSeeTab("sensors") && (
          <button
            onClick={() => {
              navigateToTab("sensors");
            }}
            className={`flex flex-col items-center gap-1 py-1 px-2.5 rounded-lg text-xs font-semibold ${
              activeTab === "sensors" && !selectedReport ? "text-yellow-400" : "text-slate-400"
            }`}
          >
            <Compass className="w-5 h-5" />
            <span className="text-[9px]">Mounting</span>
          </button>
        )}

        {canSeeTab("trends") && (
          <button
            onClick={() => {
              navigateToTab("trends");
            }}
            className={`flex flex-col items-center gap-1 py-1 px-2.5 rounded-lg text-xs font-semibold ${
              activeTab === "trends" && !selectedReport ? "text-yellow-400" : "text-slate-400"
            }`}
          >
            <LineChart className="w-5 h-5" />
            <span className="text-[9px]">Trends</span>
          </button>
        )}

        <button
          onClick={() => {
            navigateToTab("history");
          }}
          className={`flex flex-col items-center gap-1 py-1 px-2.5 rounded-lg text-xs font-semibold ${
            activeTab === "history" && !selectedReport ? "text-yellow-400" : "text-slate-400"
          }`}
        >
          <Clock className="w-5 h-5" />
          <span className="text-[9px]">History</span>
        </button>
      </nav>

      {/* Responsive Slide-out Drawer Menu (Hamburger) */}
      {isHamburgerOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          {/* Backdrop Overlay */}
          <div 
            className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm transition-opacity"
            onClick={() => setIsHamburgerOpen(false)}
          />
          
          {/* Drawer Panel */}
          <div className="relative flex flex-col w-72 max-w-[80vw] h-full bg-[#0d1323] border-r border-slate-800/85 p-6 space-y-6 shadow-2xl overflow-y-auto z-10 transition-transform">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Activity className="w-5 h-5 text-yellow-400" />
                <span className="font-bold text-white tracking-tight">Spectra CM</span>
              </div>
              <button 
                onClick={() => setIsHamburgerOpen(false)}
                className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1">
              <p className="text-[10px] font-bold text-amber-400/70 uppercase tracking-wider mb-2 mt-0 px-2">Overview</p>
              <div className="space-y-1.5">
                <AppLink
                  href={TAB_TO_PATH.dashboard}
                  onClick={() => setIsHamburgerOpen(false)}
                  className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-xl text-sm font-semibold transition-all ${
                    activeTab === "dashboard" && !selectedReport
                      ? "bg-yellow-400 text-slate-950 shadow font-bold"
                      : "text-slate-300 hover:text-white active:bg-slate-900"
                  }`}
                >
                  <Database className="w-5 h-5 shrink-0" />
                  <span>Health Dashboard</span>
                </AppLink>

                <AppLink
                  href={TAB_TO_PATH.assets}
                  onClick={() => setIsHamburgerOpen(false)}
                  className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-xl text-sm font-semibold transition-all ${
                    activeTab === "assets" && !selectedReport
                      ? "bg-yellow-400 text-slate-950 shadow font-bold"
                      : "text-slate-300 hover:text-white active:bg-slate-900"
                  }`}
                >
                  <Folder className="w-5 h-5 shrink-0" />
                  <span>Equipment DB</span>
                </AppLink>
              </div>

              <p className="text-[10px] font-bold text-amber-400/70 uppercase tracking-wider mb-2 mt-6 px-2">Monitoring & Analytics</p>
              <div className="space-y-1.5">
                {user?.role !== 'mechanic' && canSeeTab("diagnose") && (
                  <AppLink
                    href={TAB_TO_PATH.diagnose}
                    onClick={() => setIsHamburgerOpen(false)}
                    className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-xl text-sm font-semibold transition-all ${
                      activeTab === "diagnose" && !selectedReport
                        ? "bg-yellow-400 text-slate-950 shadow font-bold"
                        : "text-slate-300 hover:text-white active:bg-slate-900"
                    }`}
                  >
                    <Wrench className="w-5 h-5 shrink-0" />
                    <span>Run Diagnostics</span>
                  </AppLink>
                )}

                {user?.role !== 'mechanic' && canSeeTab("trends") && (
                  <AppLink
                    href={TAB_TO_PATH.trends}
                    onClick={() => setIsHamburgerOpen(false)}
                    className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-xl text-sm font-semibold transition-all ${
                      activeTab === "trends" && !selectedReport
                        ? "bg-yellow-400 text-slate-950 shadow font-bold"
                        : "text-slate-300 hover:text-white active:bg-slate-900"
                    }`}
                  >
                    <LineChart className="w-5 h-5 shrink-0" />
                    <span>Trend Analyzer</span>
                  </AppLink>
                )}

                {user?.role !== 'mechanic' && canSeeTab("sensors") && (
                  <AppLink
                    href={TAB_TO_PATH.sensors}
                    onClick={() => setIsHamburgerOpen(false)}
                    className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-xl text-sm font-semibold transition-all ${
                      activeTab === "sensors" && !selectedReport
                        ? "bg-yellow-400 text-slate-950 shadow font-bold"
                        : "text-slate-300 hover:text-white active:bg-slate-900"
                    }`}
                  >
                    <Compass className="w-5 h-5 shrink-0" />
                    <span>Mounting Planner</span>
                  </AppLink>
                )}

                <AppLink
                  href={TAB_TO_PATH.migration}
                  onClick={() => setIsHamburgerOpen(false)}
                  className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-xl text-sm font-semibold transition-all ${
                    activeTab === "migration" && !selectedReport
                      ? "bg-yellow-400 text-slate-950 shadow font-bold"
                      : "text-slate-300 hover:text-white active:bg-slate-900"
                  }`}
                >
                  <Sparkles className="w-5 h-5 shrink-0 text-yellow-400" />
                  <span>Automated Data Migration</span>
                </AppLink>

                {canSeeTab("multi-tech") && (
                  <AppLink
                    href={TAB_TO_PATH["multi-tech"]}
                    onClick={() => setIsHamburgerOpen(false)}
                    className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-xl text-sm font-semibold transition-all ${
                      activeTab === "multi-tech" && !selectedReport
                        ? "bg-yellow-400 text-slate-950 shadow font-bold"
                        : "text-slate-300 hover:text-white active:bg-slate-900"
                    }`}
                    id="drawer-multi-tech-btn"
                  >
                    <Layers className="w-5 h-5 shrink-0" />
                    <span>Multi-Tech Fusion</span>
                  </AppLink>
                )}
              </div>

              <p className="text-[10px] font-bold text-amber-400/70 uppercase tracking-wider mb-2 mt-6 px-2">Reliability Engineering</p>
              <div className="space-y-1.5">
                {canSeeTab("analysis") && (
                  <AppLink
                    href={TAB_TO_PATH.analysis}
                    onClick={() => setIsHamburgerOpen(false)}
                    className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-xl text-sm font-semibold transition-all ${
                      activeTab === "analysis" && !selectedReport
                        ? "bg-yellow-400 text-slate-950 shadow font-bold"
                        : "text-slate-300 hover:text-white active:bg-slate-900"
                    }`}
                    id="drawer-analysis-btn"
                  >
                    <FileText className="w-5 h-5 shrink-0" />
                    <span>Analysis Reports</span>
                  </AppLink>
                )}

                {canSeeTab("rca") && (
                  <AppLink
                    href={TAB_TO_PATH.rca}
                    onClick={() => setIsHamburgerOpen(false)}
                    className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-xl text-sm font-semibold transition-all ${
                      activeTab === "rca" && !selectedReport
                        ? "bg-yellow-400 text-slate-950 shadow font-bold"
                        : "text-slate-300 hover:text-white active:bg-slate-900"
                    }`}
                    id="drawer-rca-btn"
                  >
                    <Target className="w-5 h-5 shrink-0" />
                    <span>Root Cause Analysis</span>
                  </AppLink>
                )}

                <AppLink
                  href={TAB_TO_PATH.fmea}
                  onClick={() => setIsHamburgerOpen(false)}
                  className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-xl text-sm font-semibold transition-all ${
                    activeTab === "fmea" && !selectedReport
                      ? "bg-yellow-400 text-slate-950 shadow font-bold"
                      : "text-slate-300 hover:text-white active:bg-slate-900"
                  }`}
                  id="drawer-fmea-btn"
                >
                  <ShieldAlert className="w-5 h-5 shrink-0" />
                  <span>FMEA Analysis</span>
                </AppLink>

                <AppLink
                  href={TAB_TO_PATH["reliability-scorecard"]}
                  onClick={() => setIsHamburgerOpen(false)}
                  className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-xl text-sm font-semibold transition-all ${
                    activeTab === "reliability-scorecard" && !selectedReport
                      ? "bg-yellow-400 text-slate-950 shadow font-bold"
                      : "text-slate-300 hover:text-white active:bg-slate-900"
                  }`}
                  id="drawer-reliability-scorecard-btn"
                >
                  <BarChart3 className="w-5 h-5 shrink-0" />
                  <span>Reliability Scorecard</span>
                </AppLink>
              </div>

              <p className="text-[10px] font-bold text-amber-400/70 uppercase tracking-wider mb-2 mt-6 px-2">Operations & Alerts</p>
              <div className="space-y-1.5">
                <AppLink
                  href={TAB_TO_PATH.calendar}
                  onClick={() => setIsHamburgerOpen(false)}
                  className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-xl text-sm font-semibold transition-all ${
                    activeTab === "calendar" && !selectedReport
                      ? "bg-yellow-400 text-slate-950 shadow font-bold"
                      : "text-slate-300 hover:text-white active:bg-slate-900"
                  }`}
                  id="drawer-calendar-btn"
                >
                  <Calendar className="w-5 h-5 shrink-0" />
                  <span>Maintenance Calendar</span>
                </AppLink>

                {user?.role !== 'mechanic' && (
                  <AppLink
                    href={TAB_TO_PATH.alerts}
                    onClick={() => setIsHamburgerOpen(false)}
                    className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-xl text-sm font-semibold transition-all ${
                      activeTab === "alerts" && !selectedReport
                        ? "bg-yellow-400 text-slate-950 shadow font-bold"
                        : "text-slate-300 hover:text-white active:bg-slate-900"
                    }`}
                    id="drawer-alerts-btn"
                  >
                    <Bell className="w-5 h-5 shrink-0 animate-pulse" />
                    <span>Alerts Control</span>
                  </AppLink>
                )}

                <AppLink
                  href={TAB_TO_PATH["anomaly-board"]}
                  onClick={() => setIsHamburgerOpen(false)}
                  className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-xl text-sm font-semibold transition-all ${
                    activeTab === "anomaly-board" && !selectedReport
                      ? "bg-yellow-400 text-slate-950 shadow font-bold"
                      : "text-slate-300 hover:text-white active:bg-slate-900"
                  }`}
                  id="drawer-anomaly-board-btn"
                >
                  <BellRing className="w-5 h-5 shrink-0" />
                  <span>Anomaly Board</span>
                </AppLink>

                <AppLink
                  href={TAB_TO_PATH["work-queue"]}
                  onClick={() => setIsHamburgerOpen(false)}
                  className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-xl text-sm font-semibold transition-all ${
                    activeTab === "work-queue" && !selectedReport
                      ? "bg-yellow-400 text-slate-950 shadow font-bold"
                      : "text-slate-300 hover:text-white active:bg-slate-900"
                  }`}
                  id="drawer-work-queue-btn"
                >
                  <ClipboardList className="w-5 h-5 shrink-0" />
                  <span>Work Queue</span>
                </AppLink>

                <AppLink
                  href={TAB_TO_PATH.history}
                  onClick={() => setIsHamburgerOpen(false)}
                  className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-xl text-sm font-semibold transition-all ${
                    activeTab === "history" && !selectedReport
                      ? "bg-yellow-400 text-slate-950 shadow font-bold"
                      : "text-slate-300 hover:text-white active:bg-slate-900"
                  }`}
                >
                  <Clock className="w-5 h-5 shrink-0" />
                  <span>Diagnosis Logs</span>
                </AppLink>
              </div>

              {can(user, "users.manage") && (
                <>
                  <p className="text-[10px] font-bold text-amber-400/70 uppercase tracking-wider mb-2 mt-6 px-2">Administration</p>
                  <div className="space-y-1.5">
                    <AppLink
                      href={TAB_TO_PATH.admin}
                      onClick={() => setIsHamburgerOpen(false)}
                      className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-xl text-sm font-semibold transition-all ${
                        activeTab === "admin" && !selectedReport
                          ? "bg-yellow-400 text-slate-950 shadow font-bold"
                          : "text-slate-300 hover:text-white active:bg-slate-900"
                      }`}
                      id="drawer-admin-btn"
                    >
                      <Settings className="w-5 h-5 shrink-0" />
                      <span>Tenant Settings</span>
                    </AppLink>
                  </div>
                </>
              )}
            </div>

            <div className="pt-4 border-t border-slate-800 space-y-2">
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest pl-2">Legal & Policy</p>
              <div className="flex flex-col gap-2 pl-2 text-xs text-slate-300">
                <button
                  onClick={() => {
                    setShowLegalDoc("terms");
                    setIsHamburgerOpen(false);
                  }}
                  className="hover:text-yellow-400 text-left transition-colors cursor-pointer bg-transparent border-none p-0 outline-none font-sans"
                >
                  Terms of Service
                </button>
                <button
                  onClick={() => {
                    setShowLegalDoc("privacy");
                    setIsHamburgerOpen(false);
                  }}
                  className="hover:text-yellow-400 text-left transition-colors cursor-pointer bg-transparent border-none p-0 outline-none font-sans"
                >
                  Privacy Policy
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-800 text-[10px] text-slate-500 font-mono space-y-1">
              <p>User: <span className="text-emerald-400 font-bold">{user?.username}</span></p>
              <p>Role: {user?.role.toUpperCase()}</p>
            </div>
          </div>
        </div>
      )}

      {showOnboarding && (
        <Suspense fallback={<RouteSkeleton route="onboarding" />}>
          <OnboardingWizard 
            onClose={() => setShowOnboarding(false)} 
            companyId={selectedCompanyId} 
            onSetupComplete={handleOnboardingComplete} 
          />
        </Suspense>
      )}

      {/* Support Chatbot */}
      <AIChatbot />

    </div>
  );
}
