import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import { 
  Settings, CreditCard, Building, CheckCircle2, XCircle, 
  Save, Info, Sliders, Activity, ShieldCheck, Check, Sparkles,
  Users, UserPlus, Ban, Power, RotateCw, Mail, Bell
} from "lucide-react";
import { useToast } from "./Toast";
import CustomerPortal from "./CustomerPortal";
import { assignableRoles, can } from "../lib/roles";
import { useTenantDisplayUnits } from "../lib/tenantSettings";
import {
  ACCELERATION_DISPLAY_OPTIONS,
  FREQUENCY_DISPLAY_OPTIONS,
  VELOCITY_DISPLAY_OPTIONS
} from "../lib/vibration/units";
import { MissingRow, RecordedChip, ValueCard } from "./reports/fusionPrimitives";

interface Company {
  id: number;
  name: string;
  subscription_plan: string;
  created_at?: string;
}

interface AdminPanelProps {
  companies: Company[];
  onSubscriptionChange: () => void;
  selectedCompanyId: number;
  user?: { role?: unknown } | null;
}

export default function AdminPanel({
  companies,
  onSubscriptionChange,
  selectedCompanyId,
  user
}: AdminPanelProps) {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<"settings" | "billing" | "notifications">("settings");
  const [selectedCompId, setSelectedCompId] = useState<number>(selectedCompanyId);
  const [selectedPlan, setSelectedPlan] = useState<string>("vibration_only");
  const [isSaving, setIsSaving] = useState(false);

  // SLICE-H2 - display-only units, scoped to the signed-in tenant by the API.
  const {
    units: displayUnits,
    setUnits: setDisplayUnits,
    saveUnits: saveDisplayUnits,
    loading: displayUnitsLoading,
    error: displayUnitsError
  } = useTenantDisplayUnits();
  const [isSavingUnits, setIsSavingUnits] = useState(false);

  const handleSaveDisplayUnits = async () => {
    setIsSavingUnits(true);
    try {
      await saveDisplayUnits(displayUnits);
      showToast("Display units saved for this tenant.", "success");
    } catch (error: any) {
      showToast(error.message || "Failed to save display units.", "error");
    } finally {
      setIsSavingUnits(false);
    }
  };

  // NOTIFICATIONS-1 - tenant alert recipients + visible send audit trail.
  const [alertRecipients, setAlertRecipients] = useState<
    Array<{ id: number; email: string; created_at?: string }>
  >([]);
  const [newRecipientEmail, setNewRecipientEmail] = useState("");
  const [notificationRows, setNotificationRows] = useState<any[]>([]);
  const [isLoadingNotifications, setIsLoadingNotifications] = useState(false);
  const [isAddingRecipient, setIsAddingRecipient] = useState(false);

  // USERS-1 - users + pending invites for the SESSION tenant only.
  const [users, setUsers] = useState<any[]>([]);
  const [pendingInvites, setPendingInvites] = useState<any[]>([]);
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [isInviting, setIsInviting] = useState(false);
  const [isLoadingUsers, setIsLoadingUsers] = useState(false);
  const [roleUpdatingId, setRoleUpdatingId] = useState<number | null>(null);
  const mayManageUsers = can(user, "users.manage");
  const roleOptions = assignableRoles(user?.role);

  const fetchUsers = async () => {
    setIsLoadingUsers(true);
    try {
      const res = await fetch("/api/tenant-users", {
        credentials: "same-origin"
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load users");
      setUsers(Array.isArray(data.users) ? data.users : []);
    } catch (error) {
      console.error("Failed to fetch tenant users:", error);
      setUsers([]);
    } finally {
      setIsLoadingUsers(false);
    }
  };

  const fetchPendingInvites = async () => {
    try {
      const res = await fetch("/api/tenant-invites", {
        credentials: "same-origin"
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load invites");
      setPendingInvites(Array.isArray(data.invites) ? data.invites : []);
    } catch (error) {
      console.error("Failed to fetch pending invites:", error);
      setPendingInvites([]);
    }
  };

  useEffect(() => {
    void fetchUsers();
    void fetchPendingInvites();
  }, [selectedCompId]);

  const fetchAlertRecipients = async () => {
    try {
      const res = await fetch("/api/alert-recipients", {
        credentials: "same-origin"
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load recipients");
      setAlertRecipients(Array.isArray(data.recipients) ? data.recipients : []);
    } catch (err: any) {
      console.error("Failed to fetch alert recipients:", err);
    }
  };

  const fetchNotificationAudit = async () => {
    setIsLoadingNotifications(true);
    try {
      const res = await fetch("/api/admin/notifications", {
        credentials: "same-origin"
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load notifications");
      setNotificationRows(
        Array.isArray(data.notifications) ? data.notifications : []
      );
    } catch (err: any) {
      console.error("Failed to fetch notification audit:", err);
    } finally {
      setIsLoadingNotifications(false);
    }
  };

  useEffect(() => {
    if (activeTab !== "notifications") return;
    void fetchAlertRecipients();
    void fetchNotificationAudit();
  }, [activeTab, selectedCompId]);

  const handleAddAlertRecipient = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = newRecipientEmail.trim();
    if (!email) {
      showToast("Email is required", "error");
      return;
    }
    setIsAddingRecipient(true);
    try {
      const res = await fetch("/api/alert-recipients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ email })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to add recipient");
      showToast("Alert recipient added.", "success");
      setNewRecipientEmail("");
      await fetchAlertRecipients();
    } catch (err: any) {
      showToast(err.message || "Failed to add recipient", "error");
    } finally {
      setIsAddingRecipient(false);
    }
  };

  const handleRemoveAlertRecipient = async (id: number) => {
    try {
      const res = await fetch(`/api/alert-recipients/${id}`, {
        method: "DELETE",
        credentials: "same-origin"
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to remove recipient");
      showToast("Alert recipient removed.", "success");
      await fetchAlertRecipients();
    } catch (err: any) {
      showToast(err.message || "Failed to remove recipient", "error");
    }
  };

  const handleInviteUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) {
      showToast("Email is required", "error");
      return;
    }
    setIsInviting(true);
    try {
      const res = await fetch("/api/tenant-invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ email: inviteEmail.trim() })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to send invite");
      }
      const failed = data.invite?.status === "failed";
      showToast(
        failed
          ? "Invite saved, but the email could not be sent. Use Resend."
          : "Invite sent. The worker sets their own password from the email.",
        failed ? "error" : "success"
      );
      setIsInviteModalOpen(false);
      setInviteEmail("");
      await Promise.all([fetchUsers(), fetchPendingInvites()]);
    } catch (err: any) {
      showToast(err.message || "Failed to send invite", "error");
    } finally {
      setIsInviting(false);
    }
  };

  const handleResendInvite = async (invite: any) => {
    if (
      !window.confirm(
        `Resend the invite to ${invite.email}? This rotates the link and the previous link stops working.`
      )
    ) {
      return;
    }
    try {
      const res = await fetch(`/api/tenant-invites/${invite.id}/resend`, {
        method: "POST",
        credentials: "same-origin"
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to resend invite");
      showToast(
        data.invite?.status === "failed"
          ? "New invite link created, but the email could not be sent."
          : "Invite resent with a new link.",
        data.invite?.status === "failed" ? "error" : "success"
      );
      await fetchPendingInvites();
    } catch (err: any) {
      showToast(err.message || "Failed to resend invite", "error");
    }
  };

  const handleRevokeInvite = async (invite: any) => {
    if (
      !window.confirm(
        `Revoke the invite for ${invite.email}? The link will stop working immediately.`
      )
    ) {
      return;
    }
    try {
      const res = await fetch(`/api/tenant-invites/${invite.id}/revoke`, {
        method: "POST",
        credentials: "same-origin"
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to revoke invite");
      showToast("Invite revoked.", "success");
      await fetchPendingInvites();
    } catch (err: any) {
      showToast(err.message || "Failed to revoke invite", "error");
    }
  };

  const handleToggleUser = async (user: any) => {
    const disabling = !user.is_disabled;
    const action = disabling ? "Disable" : "Enable";
    if (
      !window.confirm(
        `${action} ${user.email || user.username}? ${
          disabling
            ? "They will be signed out and cannot log in until re-enabled."
            : "They will be able to log in again."
        }`
      )
    ) {
      return;
    }
    try {
      const res = await fetch(
        `/api/tenant-users/${user.id}/${disabling ? "disable" : "enable"}`,
        { method: "POST", credentials: "same-origin" }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed to ${action.toLowerCase()} user`);
      showToast(`User ${disabling ? "disabled" : "enabled"}.`, "success");
      await fetchUsers();
    } catch (err: any) {
      showToast(err.message || `Failed to ${action.toLowerCase()} user`, "error");
    }
  };

  const handleRoleChange = async (targetUser: any, newRole: string) => {
    if (!mayManageUsers || String(targetUser.role) === newRole) return;
    setRoleUpdatingId(Number(targetUser.id));
    try {
      const res = await fetch(`/api/tenant-users/${targetUser.id}/role`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ role: newRole })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update role");
      showToast("Role updated. The new permissions apply on their next request.", "success");
      await fetchUsers();
    } catch (err: any) {
      showToast(err.message || "Failed to update role", "error");
    } finally {
      setRoleUpdatingId(null);
    }
  };

  const [companyBillingData, setCompanyBillingData] = useState<{
    id: number;
    name: string;
    subscription_plan: string;
    square_customer_id?: string | null;
    square_subscription_id?: string | null;
    subscription_status?: string | null;
    next_billing_date?: string | null;
  } | null>(null);

  const fetchCompanyBilling = async () => {
    try {
      const res = await fetch(`/api/companies/${selectedCompId}`);
      if (res.ok) {
        const data = await res.json();
        setCompanyBillingData(data);
        if (data.subscription_plan) {
          setSelectedPlan(data.subscription_plan);
        }
      }
    } catch (error) {
      console.error("Failed to fetch billing data:", error);
    }
  };

  useEffect(() => {
    fetchCompanyBilling();
  }, [selectedCompId]);

  // Sync selected company when prop or companies change
  useEffect(() => {
    setSelectedCompId(selectedCompanyId);
  }, [selectedCompanyId]);

  useEffect(() => {
    const comp = companies.find(c => c.id === selectedCompId);
    if (comp) {
      setSelectedPlan(comp.subscription_plan || "vibration_only");
    }
  }, [selectedCompId, companies]);

  const handleSaveSubscription = async () => {
    setIsSaving(true);
    try {
      const response = await fetch(`/api/companies/${selectedCompId}/subscription`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription_plan: selectedPlan }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to update subscription");
      }

      showToast(`Subscription plan updated to ${selectedPlan.replace("_", " ").toUpperCase()}`, "success");
      onSubscriptionChange();
      await fetchCompanyBilling();
    } catch (error: any) {
      console.error(error);
      showToast(error.message || "An error occurred while updating the subscription.", "error");
    } finally {
      setIsSaving(false);
    }
  };

  const planFeatures = {
    vibration_only: {
      vibration: true,
      infrared: false,
      ultrasound: false,
      mca: false,
      oil_analysis: false,
      title: "Vibration-Only Tier",
      desc: "Ideal for basic machinery health tracking using ISO 10816 standards."
    },
    ir_only: {
      vibration: false,
      infrared: true,
      ultrasound: false,
      mca: false,
      oil_analysis: false,
      title: "IR-Only Tier",
      desc: "Perfect for thermal imaging specialists monitoring hot-spots and insulation."
    },
    vibration_ir: {
      vibration: true,
      infrared: true,
      ultrasound: false,
      mca: false,
      oil_analysis: false,
      title: "Vibration + IR Dual Tier",
      desc: "Combines fundamental mechanical and thermal analysis profiles."
    },
    full_suite: {
      vibration: true,
      infrared: true,
      ultrasound: true,
      mca: true,
      oil_analysis: true,
      title: "Full Suite Enterprise",
      desc: "Unrestricted access to the absolute highest state of multi-technology analytics."
    },
    custom: {
      vibration: true,
      infrared: true,
      ultrasound: true,
      mca: true,
      oil_analysis: true,
      title: "Custom Integrated",
      desc: "Tailored engineering configurations for complex enterprise integrations."
    }
  };

  const currentPlanMeta = planFeatures[selectedPlan as keyof typeof planFeatures] || planFeatures.vibration_only;

  return (
    <div className="space-y-6" id="admin-panel-container">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <Settings className="w-5 h-5 text-yellow-400" />
            Tenant Administration Center
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Configure tenant organizations, manage technology permissions, and manage subscription billing.
          </p>
        </div>
      </div>

      {/* Tabs Menu */}
      <div className="flex gap-2 border-b border-slate-900 pb-px">
        <button
          onClick={() => setActiveTab("settings")}
          className={`px-4 py-2 text-xs font-bold transition-all relative ${
            activeTab === "settings"
              ? "text-yellow-400 border-b-2 border-yellow-400 font-extrabold"
              : "text-slate-400 hover:text-slate-200"
          }`}
          id="admin-tab-settings"
        >
          <span className="flex items-center gap-2">
            <Sliders className="w-4 h-4" />
            Company Settings
          </span>
        </button>
        <button
          onClick={() => setActiveTab("billing")}
          className={`px-4 py-2 text-xs font-bold transition-all relative ${
            activeTab === "billing"
              ? "text-yellow-400 border-b-2 border-yellow-400 font-extrabold"
              : "text-slate-400 hover:text-slate-200"
          }`}
          id="admin-tab-billing"
        >
          <span className="flex items-center gap-2">
            <CreditCard className="w-4 h-4" />
            Billing & Tiers
          </span>
        </button>
        <button
          onClick={() => setActiveTab("notifications")}
          className={`px-4 py-2 text-xs font-bold transition-all relative ${
            activeTab === "notifications"
              ? "text-yellow-400 border-b-2 border-yellow-400 font-extrabold"
              : "text-slate-400 hover:text-slate-200"
          }`}
          id="admin-tab-notifications"
        >
          <span className="flex items-center gap-2">
            <Bell className="w-4 h-4" />
            Email & Notifications
          </span>
        </button>
      </div>

      <AnimatePresence mode="wait">
        {activeTab === "settings" ? (
          <motion.div
            key="settings"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.15 }}
            className="grid grid-cols-1 lg:grid-cols-3 gap-6"
            id="admin-settings-section"
          >
            {/* Left Column: Form */}
            <div className="lg:col-span-2 space-y-6">
              <div className="bg-slate-900/40 border border-slate-900 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-200 uppercase tracking-widest flex items-center gap-2">
                    <Building className="w-4.5 h-4.5 text-yellow-400" />
                    Subscription Allocation
                  </h3>
                  <RecordedChip n={companies.length > 0 ? 2 : 0} m={2} />
                </div>
                <p className="text-[10px] text-slate-500 font-mono">
                  scope: tenant · last changed: not recorded
                </p>

                {/* Select Company */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    Select Target Company
                  </label>
                  <select
                    value={selectedCompId}
                    onChange={(e) => setSelectedCompId(parseInt(e.target.value, 10))}
                    className="w-full bg-slate-950 border border-slate-800 hover:border-slate-700 text-slate-100 text-xs font-semibold rounded-xl px-3.5 py-2.5 focus:outline-none focus:ring-1 focus:ring-yellow-400/30 cursor-pointer"
                    id="admin-company-select"
                  >
                    {companies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.id === selectedCompanyId ? "(Active Session)" : ""}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Select Subscription Plan */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    Assigned Subscription Tier
                  </label>
                  <select
                    value={selectedPlan}
                    onChange={(e) => setSelectedPlan(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 hover:border-slate-700 text-slate-100 text-xs font-semibold rounded-xl px-3.5 py-2.5 focus:outline-none focus:ring-1 focus:ring-yellow-400/30 cursor-pointer"
                    id="admin-plan-select"
                  >
                    <option value="vibration_only">Vibration-Only Plan</option>
                    <option value="ir_only">IR-Only Plan</option>
                    <option value="vibration_ir">Vibration + IR Dual Plan</option>
                    <option value="full_suite">Full Suite Enterprise Plan</option>
                    <option value="custom">Custom Plan (All Features Enabled)</option>
                  </select>
                </div>

                {/* Plan Note */}
                <div className="p-3 bg-yellow-400/5 border border-yellow-400/10 rounded-xl flex items-start gap-2.5 text-yellow-100 text-xs">
                  <Info className="w-4 h-4 text-yellow-400 mt-0.5 shrink-0" />
                  <div className="space-y-1">
                    <span className="font-bold flex flex-wrap items-center gap-2">
                      {currentPlanMeta.title} active
                      {!companyBillingData?.subscription_plan && (
                        <span className="rounded border border-amber-400/40 bg-amber-400/10 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-amber-300">
                          default score · plan not recorded
                        </span>
                      )}
                    </span>
                    <p className="text-[11px] text-slate-400 leading-normal">{currentPlanMeta.desc}</p>
                  </div>
                </div>

                {/* Submit button */}
                <div className="pt-2">
                  <button
                    onClick={handleSaveSubscription}
                    disabled={isSaving}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-yellow-400 text-slate-950 text-xs font-bold hover:bg-yellow-300 transition-all duration-200 cursor-pointer shadow-lg shadow-yellow-400/5 disabled:opacity-50"
                    id="admin-save-btn"
                  >
                    <Save className="w-4 h-4" />
                    {isSaving ? "Allocating licenses..." : "Update Subscription Plan"}
                  </button>
                </div>
              </div>

              {/* SLICE-H2 - Display units (presentation only) */}
              <div
                className="bg-slate-900/40 border border-slate-900 rounded-2xl p-5 space-y-4"
                id="admin-display-units-section"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-200 uppercase tracking-widest flex items-center gap-2">
                      <Sliders className="w-4.5 h-4.5 text-yellow-400" />
                      Display Units
                    </h3>
                    <p className="text-[10px] text-slate-500 font-mono mt-1">
                      scope: tenant · last changed: not recorded
                    </p>
                  </div>
                  <RecordedChip n={displayUnitsLoading ? 0 : 3} m={3} />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 space-y-1.5">
                    <label className="flex items-center justify-between text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      Velocity
                      <span className="text-[9px] text-slate-600 font-mono normal-case">tenant</span>
                    </label>
                    <select
                      value={displayUnits.velocity}
                      onChange={(e) =>
                        setDisplayUnits({
                          ...displayUnits,
                          velocity: e.target.value as typeof displayUnits.velocity
                        })
                      }
                      disabled={displayUnitsLoading}
                      className="w-full bg-slate-950 border border-slate-800 hover:border-slate-700 text-slate-100 text-xs font-semibold rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-yellow-400/30 cursor-pointer disabled:opacity-50"
                      id="admin-units-velocity"
                    >
                      {VELOCITY_DISPLAY_OPTIONS.map((unit) => (
                        <option key={unit} value={unit}>
                          {unit}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 space-y-1.5">
                    <label className="flex items-center justify-between text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      Acceleration
                      <span className="text-[9px] text-slate-600 font-mono normal-case">tenant</span>
                    </label>
                    <select
                      value={displayUnits.acceleration}
                      onChange={(e) =>
                        setDisplayUnits({
                          ...displayUnits,
                          acceleration: e.target.value as typeof displayUnits.acceleration
                        })
                      }
                      disabled={displayUnitsLoading}
                      className="w-full bg-slate-950 border border-slate-800 hover:border-slate-700 text-slate-100 text-xs font-semibold rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-yellow-400/30 cursor-pointer disabled:opacity-50"
                      id="admin-units-acceleration"
                    >
                      {ACCELERATION_DISPLAY_OPTIONS.map((unit) => (
                        <option key={unit} value={unit}>
                          {unit}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 space-y-1.5">
                    <label className="flex items-center justify-between text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      Frequency
                      <span className="text-[9px] text-slate-600 font-mono normal-case">tenant</span>
                    </label>
                    <select
                      value={displayUnits.frequency}
                      onChange={(e) =>
                        setDisplayUnits({
                          ...displayUnits,
                          frequency: e.target.value as typeof displayUnits.frequency
                        })
                      }
                      disabled={displayUnitsLoading}
                      className="w-full bg-slate-950 border border-slate-800 hover:border-slate-700 text-slate-100 text-xs font-semibold rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-yellow-400/30 cursor-pointer disabled:opacity-50"
                      id="admin-units-frequency"
                    >
                      {FREQUENCY_DISPLAY_OPTIONS.map((unit) => (
                        <option key={unit} value={unit}>
                          {unit}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <p className="text-[10px] text-slate-500 leading-snug">
                  Frequency orders need a recorded running speed. Without RPM the
                  Trend Analyzer falls back to Hz and shows a hint instead of guessing.
                </p>

                {displayUnitsError && (
                  <p className="text-xs text-amber-400">{displayUnitsError}</p>
                )}

                <div className="pt-1">
                  <button
                    onClick={() => void handleSaveDisplayUnits()}
                    disabled={isSavingUnits || displayUnitsLoading}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-yellow-400 text-slate-950 text-xs font-bold hover:bg-yellow-300 transition-all duration-200 cursor-pointer shadow-lg shadow-yellow-400/5 disabled:opacity-50"
                    id="admin-save-units-btn"
                  >
                    <Save className="w-4 h-4" />
                    {isSavingUnits ? "Saving units..." : "Save Display Units"}
                  </button>
                </div>
              </div>

              {/* USERS-1 - Users & Invites */}
              <div
                className="bg-slate-900/40 border border-slate-900 rounded-2xl p-5 space-y-4"
                id="admin-users-invites-section"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-200 uppercase tracking-widest flex flex-wrap items-center gap-2">
                      <Users className="w-4.5 h-4.5 text-yellow-400" />
                      Users &amp; Invites
                      <RecordedChip
                        n={(users.length > 0 ? 1 : 0) + (pendingInvites.length > 0 ? 1 : 0)}
                        m={2}
                      />
                    </h3>
                    <p className="text-[10px] text-slate-500 font-mono mt-1">
                      scope: tenant · last changed: not recorded
                    </p>
                  </div>
                  <button
                    onClick={() => setIsInviteModalOpen(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFC700] hover:bg-yellow-300 text-slate-950 text-xs font-bold transition-all duration-200 cursor-pointer shadow-lg shadow-yellow-400/10"
                    id="admin-invite-user-btn"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Invite User</span>
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400 font-bold font-mono text-[10px] uppercase tracking-wider">
                        <th className="pb-2 pt-1 pl-2">Email</th>
                        <th className="pb-2 pt-1">Role</th>
                        <th className="pb-2 pt-1">Status</th>
                        <th className="pb-2 pt-1 pr-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-850/40">
                      {isLoadingUsers ? (
                        <tr>
                          <td colSpan={4} className="py-4 text-center text-slate-500 font-mono text-[11px]">
                            Loading users...
                          </td>
                        </tr>
                      ) : users.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-2">
                            <MissingRow
                              label="Tenant users"
                              missing={["accepted invite"]}
                              honestStatement="not recorded — no worker has accepted an invite yet"
                            />
                          </td>
                        </tr>
                      ) : (
                        users.map((u) => (
                          <tr key={u.id} className="text-slate-300 hover:bg-slate-900/10">
                            <td className="py-2 pl-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[11px] text-slate-200">
                                  {u.email || "No email on file"}
                                </span>
                                <span className="rounded border border-slate-700 bg-slate-800/60 px-1 py-px font-mono text-[8px] font-bold uppercase tracking-wider text-slate-400">
                                  user
                                </span>
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {u.username}
                                <span className="font-mono text-slate-600">
                                  {" · last changed: "}
                                  {u.created_at
                                    ? new Date(u.created_at).toLocaleString()
                                    : "not recorded"}
                                </span>
                              </div>
                            </td>
                            <td className="py-2">
                              {mayManageUsers ? (
                                <select
                                  value={String(u.role || "plant-engineer")}
                                  disabled={roleUpdatingId === Number(u.id)}
                                  onChange={(e) =>
                                    void handleRoleChange(u, e.target.value)
                                  }
                                  className="bg-slate-950 border border-slate-800 hover:border-slate-700 text-slate-200 text-[11px] font-semibold rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-yellow-400/30 cursor-pointer disabled:opacity-50"
                                  id={`tenant-user-role-${u.id}`}
                                >
                                  {roleOptions.map((role) => (
                                    <option key={role} value={role}>
                                      {role.replace(/-/g, " ")}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span className="text-[11px] font-semibold text-slate-200 capitalize">
                                  {String(u.role || "").replace(/-/g, " ")}
                                </span>
                              )}
                            </td>
                            <td className="py-2">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[9px] font-bold border uppercase tracking-wider ${
                                  u.is_disabled
                                    ? "bg-red-500/10 text-red-400 border-red-500/20"
                                    : "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                                }`}
                              >
                                {u.status || (u.is_disabled ? "Disabled" : "Active")}
                              </span>
                            </td>
                            <td className="py-2 pr-2 text-right">
                              <button
                                onClick={() => void handleToggleUser(u)}
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                                  u.is_disabled
                                    ? "text-emerald-300 bg-emerald-500/10 border-emerald-500/20 hover:bg-emerald-500/20"
                                    : "text-red-300 bg-red-500/10 border-red-500/20 hover:bg-red-500/20"
                                }`}
                                title={u.is_disabled ? "Enable user" : "Disable user"}
                                id={`tenant-user-toggle-${u.id}`}
                              >
                                {u.is_disabled ? (
                                  <Power className="w-3.5 h-3.5" />
                                ) : (
                                  <Ban className="w-3.5 h-3.5" />
                                )}
                                {u.is_disabled ? "Enable" : "Disable"}
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="pt-2 border-t border-slate-900 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-2">
                      <Mail className="w-3.5 h-3.5 text-yellow-400" />
                      Pending Invites
                    </h4>
                    <button
                      onClick={() => void fetchPendingInvites()}
                      className="px-2.5 py-1 bg-slate-950 border border-slate-800 hover:bg-slate-800 text-slate-300 rounded-lg text-[10px] font-semibold"
                    >
                      Refresh
                    </button>
                  </div>
                  {pendingInvites.length === 0 ? (
                    <div id="admin-pending-invites-empty">
                      <MissingRow
                        label="Pending invites"
                        missing={["invite email"]}
                        honestStatement="not recorded — no pending invites for this tenant"
                      />
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[11px] border-collapse">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-500 font-bold font-mono text-[9px] uppercase tracking-wider">
                            <th className="pb-2 pl-2">Email</th>
                            <th className="pb-2">Sent</th>
                            <th className="pb-2">Expires</th>
                            <th className="pb-2">Status</th>
                            <th className="pb-2 pr-2 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-900">
                          {pendingInvites.map((invite) => (
                            <tr key={invite.id} className="text-slate-300">
                              <td className="py-2 pl-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono text-slate-200">
                                    {invite.email}
                                  </span>
                                  <span className="rounded border border-slate-700 bg-slate-800/60 px-1 py-px font-mono text-[8px] font-bold uppercase tracking-wider text-slate-400">
                                    invite
                                  </span>
                                </div>
                              </td>
                              <td className="py-2 text-slate-400 font-mono whitespace-nowrap">
                                {invite.sent_at
                                  ? new Date(invite.sent_at).toLocaleString()
                                  : "not recorded"}
                              </td>
                              <td className="py-2 text-slate-400 font-mono whitespace-nowrap">
                                {invite.expires_at
                                  ? new Date(invite.expires_at).toLocaleString()
                                  : "not recorded"}
                              </td>
                              <td className="py-2">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[9px] font-bold border uppercase tracking-wider ${
                                    invite.status === "failed"
                                      ? "bg-red-500/10 text-red-400 border-red-500/20"
                                      : "bg-yellow-400/10 text-yellow-300 border-yellow-400/20"
                                  }`}
                                >
                                  {invite.status || "pending"}
                                </span>
                              </td>
                              <td className="py-2 pr-2 text-right whitespace-nowrap">
                                <button
                                  onClick={() => void handleResendInvite(invite)}
                                  className="inline-flex items-center gap-1 px-2 py-1 mr-1 rounded-lg text-[10px] font-bold text-yellow-300 bg-yellow-400/10 border border-yellow-400/20 hover:bg-yellow-400/20"
                                  id={`tenant-invite-resend-${invite.id}`}
                                >
                                  <RotateCw className="w-3 h-3" />
                                  Resend
                                </button>
                                <button
                                  onClick={() => void handleRevokeInvite(invite)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold text-red-300 bg-red-500/10 border border-red-500/20 hover:bg-red-500/20"
                                  id={`tenant-invite-revoke-${invite.id}`}
                                >
                                  Revoke
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Right Column: Interactive Permissions Visualizer */}
            <div className="bg-slate-900/20 border border-slate-900 rounded-2xl p-6 space-y-5" id="admin-permissions-visualizer">
              <h3 className="text-xs font-bold text-slate-300 uppercase tracking-widest flex items-center gap-2">
                <ShieldCheck className="w-4.5 h-4.5 text-emerald-400" />
                Live Features Grid
              </h3>
              <p className="text-[11px] text-slate-500 font-sans leading-relaxed">
                Changes applied will instantly lock or unlock corresponding tabs, widgets, and diagnostic capabilities for the selected organization.
              </p>

              <div className="space-y-3 pt-2">
                {[
                  { key: "vibration", label: "Vibration Analysis (ISO 10816)", enabled: currentPlanMeta.vibration },
                  { key: "infrared", label: "Infrared Thermography", enabled: currentPlanMeta.infrared },
                  { key: "ultrasound", label: "Ultrasonic / AE Testing", enabled: currentPlanMeta.ultrasound },
                  { key: "mca", label: "Motor Circuit Analysis (MCA)", enabled: currentPlanMeta.mca },
                  { key: "oil_analysis", label: "Oil Tribology & Fluid Analysis", enabled: currentPlanMeta.oil_analysis }
                ].map((tech) => (
                  <div 
                    key={tech.key} 
                    className={`flex items-center justify-between p-3 rounded-xl border transition-all ${
                      tech.enabled 
                        ? "bg-emerald-950/15 border-emerald-500/20 text-emerald-200" 
                        : "bg-slate-950/30 border-slate-900 text-slate-500"
                    }`}
                  >
                    <span className="text-xs font-semibold">{tech.label}</span>
                    {tech.enabled ? (
                      <CheckCircle2 className="w-4.5 h-4.5 text-emerald-400 shrink-0" />
                    ) : (
                      <XCircle className="w-4.5 h-4.5 text-slate-700 shrink-0" />
                    )}
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        ) : activeTab === "notifications" ? (
          <motion.div
            key="notifications"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.15 }}
            className="space-y-6"
            id="admin-notifications-section"
          >
            <div className="bg-slate-900/40 border border-slate-900 rounded-2xl p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-200 uppercase tracking-widest flex flex-wrap items-center gap-2">
                    <Mail className="w-4.5 h-4.5 text-yellow-400" />
                    Alert Recipients
                    <RecordedChip n={alertRecipients.length > 0 ? 1 : 0} m={1} />
                  </h3>
                  <p className="text-[10px] text-slate-500 font-mono mt-1">
                    scope: tenant · last changed: not recorded
                  </p>
                </div>
              </div>

              <form
                onSubmit={handleAddAlertRecipient}
                className="flex flex-col sm:flex-row gap-2"
              >
                <input
                  type="email"
                  value={newRecipientEmail}
                  onChange={(e) => setNewRecipientEmail(e.target.value)}
                  placeholder="reliability-lead@example.com"
                  className="flex-1 bg-slate-950 border border-slate-800 text-slate-100 text-xs rounded-xl px-3.5 py-2 focus:outline-none focus:ring-1 focus:ring-yellow-400/30"
                  id="alert-recipient-email-input"
                />
                <button
                  type="submit"
                  disabled={isAddingRecipient}
                  className="px-4 py-2 bg-yellow-400 hover:bg-yellow-300 text-slate-950 rounded-xl text-xs font-bold disabled:opacity-50"
                  id="alert-recipient-add-btn"
                >
                  {isAddingRecipient ? "Adding..." : "Add Recipient"}
                </button>
              </form>

              {alertRecipients.length === 0 ? (
                <MissingRow
                  label="Alert recipients"
                  missing={["recipient email"]}
                  honestStatement="not configured — no alert recipients for this tenant"
                />
              ) : (
                <ul className="divide-y divide-white/10 rounded-lg border border-white/10 bg-slate-950/40 overflow-hidden">
                  {alertRecipients.map((recipient) => (
                    <li
                      key={recipient.id}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-slate-200 truncate">
                            {recipient.email}
                          </span>
                          <span className="rounded border border-slate-700 bg-slate-800/60 px-1 py-px font-mono text-[8px] font-bold uppercase tracking-wider text-slate-400">
                            tenant
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-slate-500">
                          last changed:{" "}
                          {recipient.created_at
                            ? new Date(recipient.created_at).toLocaleString()
                            : "not recorded"}
                        </span>
                      </div>
                      <button
                        onClick={() =>
                          void handleRemoveAlertRecipient(recipient.id)
                        }
                        className="text-red-400 hover:text-red-300 font-semibold text-[11px] shrink-0"
                        id={`alert-recipient-remove-${recipient.id}`}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="bg-slate-900/40 border border-slate-900 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-200 uppercase tracking-widest flex flex-wrap items-center gap-2">
                    <Bell className="w-4.5 h-4.5 text-yellow-400" />
                    Notification Audit Trail
                    <RecordedChip n={notificationRows.length > 0 ? 1 : 0} m={1} />
                  </h3>
                  <p className="text-[10px] text-slate-500 font-mono mt-1">
                    scope: tenant · failed and skipped sends are never silent
                  </p>
                </div>
                <button
                  onClick={() => void fetchNotificationAudit()}
                  className="px-3 py-1.5 bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-300 rounded-lg text-[10px] font-semibold"
                >
                  Refresh
                </button>
              </div>

              {isLoadingNotifications ? (
                <p className="text-[11px] text-slate-500 font-mono">Loading...</p>
              ) : notificationRows.length === 0 ? (
                <MissingRow
                  label="Notification audit"
                  missing={["send record"]}
                  honestStatement="not recorded — no notification rows yet"
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[11px]" id="notification-audit-table">
                    <thead className="text-[9px] uppercase tracking-wider text-slate-500 font-mono">
                      <tr>
                        <th className="py-2 pr-3">Created</th>
                        <th className="py-2 pr-3">Channel</th>
                        <th className="py-2 pr-3">Kind</th>
                        <th className="py-2 pr-3">Recipient</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2">Error</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-900">
                      {notificationRows.map((row) => (
                        <tr key={row.id} className="align-top">
                          <td className="py-2 pr-3 text-slate-400 font-mono whitespace-nowrap">
                            {row.created_at
                              ? new Date(row.created_at).toLocaleString()
                              : "not recorded"}
                          </td>
                          <td className="py-2 pr-3 text-slate-300 font-mono">
                            {row.channel}
                          </td>
                          <td className="py-2 pr-3 text-slate-300 font-mono">
                            {row.kind}
                          </td>
                          <td className="py-2 pr-3 text-slate-400 font-mono">
                            {row.recipient_email || "not recorded"}
                          </td>
                          <td className="py-2 pr-3">
                            <span
                              className={`px-1.5 py-0.5 rounded font-mono font-bold ${
                                row.status === "sent"
                                  ? "bg-emerald-500/20 text-emerald-400"
                                  : row.status === "failed"
                                    ? "bg-red-500/20 text-red-400"
                                    : "bg-amber-500/20 text-amber-400"
                              }`}
                            >
                              {String(row.status).toUpperCase()}
                            </span>
                          </td>
                          <td className="py-2 text-red-400/90">
                            {row.error || ""}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="billing"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.15 }}
            className="space-y-6"
            id="admin-billing-section"
          >
            {/* Subscription Status Display Card */}
            <div className="bg-slate-900/40 border border-slate-900 rounded-2xl p-5 space-y-4" id="square-billing-summary-widget">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-900/60 pb-3">
                <div className="space-y-0.5">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest font-mono">
                    Current Status · scope: tenant
                  </span>
                  <h3 className="text-sm font-bold text-slate-200">Organization Plan Details</h3>
                </div>
                {companyBillingData?.square_customer_id && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-yellow-400/10 border border-yellow-400/20 text-yellow-400 rounded-full text-[10px] font-bold uppercase tracking-wider">
                    <Sparkles className="w-3.5 h-3.5" /> Square Managed
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <ValueCard
                  technology="Plan"
                  label="Plan Name"
                  readings={[
                    {
                      label: "plan",
                      value:
                        companyBillingData?.subscription_plan === "vibration_only"
                          ? "Starter (Vibration Only)"
                          : companyBillingData?.subscription_plan === "vibration_ir"
                            ? "Professional (Vibration + IR)"
                            : companyBillingData?.subscription_plan === "full_suite"
                              ? "Enterprise (Full Suite)"
                              : companyBillingData?.subscription_plan === "ir_only"
                                ? "IR Only"
                                : companyBillingData?.subscription_plan === "custom"
                                  ? "Custom Plan"
                                  : "not recorded"
                    }
                  ]}
                  recordedAt={null}
                  assetId="tenant"
                  severity={companyBillingData?.subscription_plan ? null : "default score"}
                />

                <ValueCard
                  technology="Payment"
                  label="Payment Status"
                  readings={[
                    {
                      label: "status",
                      value: companyBillingData?.subscription_status
                        ? companyBillingData.subscription_status.toUpperCase()
                        : "not recorded"
                    }
                  ]}
                  recordedAt={null}
                  assetId="tenant"
                  severity={companyBillingData?.subscription_status || null}
                />

                <ValueCard
                  technology="Renewal"
                  label="Next Renewal Date"
                  readings={[
                    {
                      label: "renewal",
                      value: companyBillingData?.next_billing_date
                        ? new Date(companyBillingData.next_billing_date).toLocaleDateString("en-US", {
                            year: "numeric",
                            month: "short",
                            day: "numeric"
                          })
                        : "not recorded"
                    }
                  ]}
                  recordedAt={companyBillingData?.next_billing_date ?? null}
                  assetId="tenant"
                />
              </div>

              <p className="text-[10px] text-slate-500 font-mono">
                Mapped key: {companyBillingData?.subscription_plan || "vibration_only (default score)"}
              </p>

              {/* Customer Portal (Manage Subscription) component */}
              <CustomerPortal 
                companyId={selectedCompId} 
                squareCustomerId={companyBillingData?.square_customer_id} 
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Invite User Modal */}
      {isInviteModalOpen && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-[#0b1220] border border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-850">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-yellow-400" />
                Invite a Worker
              </h3>
              <button
                onClick={() => setIsInviteModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleInviteUser} className="space-y-4">
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Worker Email Address
                </label>
                <input
                  type="email"
                  required
                  placeholder="worker@company.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 focus:border-[#FFC700] focus:outline-none rounded-xl px-3.5 py-2.5 text-xs text-slate-200 font-mono"
                  id="tenant-invite-email-input"
                />
                <p className="text-[10px] text-slate-500 leading-relaxed">
                  The worker receives a one-time link, sets their own password,
                  and lands in the existing default engineer role.
                </p>
              </div>

              <div className="pt-3 flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setIsInviteModalOpen(false)}
                  className="px-4 py-2 bg-transparent border border-slate-700 hover:border-slate-500 text-slate-300 rounded-lg text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isInviting}
                  className="px-4 py-2 bg-[#FFC700] hover:bg-yellow-300 text-slate-950 rounded-lg text-xs font-bold disabled:opacity-50"
                  id="tenant-invite-send-btn"
                >
                  {isInviting ? "Sending..." : "Send Invite"}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </div>
  );
}
