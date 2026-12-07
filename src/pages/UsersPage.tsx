import React, { useCallback, useEffect, useMemo, useState } from "react";
import { KeyRound, Plus, RefreshCw, Shield, Trash2, UserCheck, UserCog, Users } from "lucide-react";
import { thailand } from "@/data/seed";
import { roleDescriptions, roleLabels } from "@/lib/access";
import { useI18n } from "@/i18n";
import { apiFetch, useOps } from "@/store/ops-store";
import type { BadgeTone, PlatformUser } from "@/types/ops";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, PageHeader } from "@/components/ui/Card";
import { Checkbox } from "@/components/ui/Checkbox";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/Feedback";
import { FieldLabel, Input, SearchInput } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";

const roleTones: Record<PlatformUser["role"], BadgeTone> = {
  admin: "emerald",
  dispatcher: "sky",
  surveyor: "teal",
  field: "amber",
};

export const UsersPage: React.FC = () => {
  const { lang, t, fmt } = useI18n();
  const { currentUser, availableTeams, reloadStaff, refreshFromServer, setModal, showToast } = useOps();

  const roleOptions = (Object.keys(roleLabels) as PlatformUser["role"][]).map((value) => ({ value, label: t(roleLabels[value]) }));
  const isAdmin = currentUser?.role === "admin";
  const [users, setUsers] = useState<PlatformUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [roleFilter, setRoleFilter] = useState("");

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newRole, setNewRole] = useState<PlatformUser["role"]>("field");
  const [newTeam, setNewTeam] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Edit modal
  const [editing, setEditing] = useState<PlatformUser | null>(null);
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editRole, setEditRole] = useState<PlatformUser["role"]>("field");
  const [editTeam, setEditTeam] = useState("");
  const [editActive, setEditActive] = useState(true);
  const [editPassword, setEditPassword] = useState("");
  const [editError, setEditError] = useState("");

  // Delete confirmation modal
  const [deletingUser, setDeletingUser] = useState<PlatformUser | null>(null);
  const [deleteError, setDeleteError] = useState("");

  const loadUsers = useCallback(async () => {
    if (!isAdmin) {
      setUsers(currentUser ? [currentUser] : []);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch("api/users");
      if (res.ok) {
        const data = (await res.json()) as { users: PlatformUser[] };
        setUsers(data.users || []);
      }
    } finally {
      setLoading(false);
    }
  }, [currentUser, isAdmin]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return users.filter(
      (u) =>
        (!roleFilter || u.role === roleFilter) &&
        (!query ||
          u.username.toLowerCase().includes(query) ||
          u.displayName.toLowerCase().includes(query) ||
          u.team.toLowerCase().includes(query))
    );
  }, [users, q, roleFilter]);

  const formatTime = (ts: number) => {
    if (!ts) return "—";
    return new Intl.DateTimeFormat(lang, {
      timeZone: thailand,
      dateStyle: "short",
    }).format(new Date(ts * 1000));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    if (newPassword.length < 8) {
      setFormError(t("新密码长度需为 8 至 256 位。"));
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch("api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: newUsername.trim().toLowerCase(),
          displayName: newDisplayName.trim(),
          role: newRole,
          team: newTeam,
          password: newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(t(data.message || "创建账号失败"));
        return;
      }
      setCreateOpen(false);
      setNewUsername("");
      setNewDisplayName("");
      setNewRole("field");
      setNewTeam("");
      setNewPassword("");
      showToast("平台账号已创建");
      await Promise.all([loadUsers(), reloadStaff()]);
    } finally {
      setSubmitting(false);
    }
  };

  const openEdit = (u: PlatformUser) => {
    setEditing(u);
    setEditDisplayName(u.displayName);
    setEditRole(u.role);
    setEditTeam(u.team);
    setEditActive(u.active);
    setEditPassword("");
    setEditError("");
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setEditError("");
    if (editPassword && editPassword.length < 8) {
      setEditError(t("新密码长度需为 8 至 256 位。"));
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch(`api/users/${encodeURIComponent(editing.username)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: editDisplayName.trim(),
          role: editRole,
          team: editTeam,
          active: editActive,
          ...(editPassword ? { password: editPassword } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEditError(t(data.message || "更新账号失败"));
        return;
      }
      setEditing(null);
      if (data.ambiguousLegacyName) {
        showToast("账号已更新；存在同名账号，历史按姓名记录的派工已保留待人工核对。");
      } else {
        showToast("账号信息已更新");
      }
      await Promise.all([loadUsers(), reloadStaff(), refreshFromServer(true)]);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (u: PlatformUser) => {
    const res = await apiFetch(`api/users/${encodeURIComponent(u.username)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active: !u.active }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.message || "操作失败");
      return;
    }
    showToast(u.active ? "账号已停用" : "账号已启用");
    await Promise.all([loadUsers(), reloadStaff()]);
  };

  const handleDelete = async () => {
    if (!deletingUser) return;
    setDeleteError("");
    setSubmitting(true);
    try {
      const res = await apiFetch(`api/users/${encodeURIComponent(deletingUser.username)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDeleteError(t(data.message || "删除失败"));
        return;
      }
      setDeletingUser(null);
      showToast("账号已删除");
      await Promise.all([loadUsers(), reloadStaff()]);
    } finally {
      setSubmitting(false);
    }
  };

  const kpis = [
    { label: "平台账号总数", value: fmt(users.length), icon: Users },
    { label: "启用中", value: fmt(users.filter((u) => u.active).length), icon: UserCheck },
    { label: "高级管理员", value: fmt(users.filter((u) => u.role === "admin").length), icon: Shield },
    { label: "现场账号", value: fmt(users.filter((u) => u.role === "field" || u.role === "surveyor").length), icon: UserCog },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title={t(isAdmin ? "账号管理" : "我的账号")}
        subtitle={isAdmin ? t("管理平台登录账号、角色权限与安装大队归属。") : undefined}
        actions={
          <>
            <Button variant="secondary" onClick={() => setModal({ type: "change-password" })}>
              <KeyRound className="h-4 w-4" />
              {t("修改我的密码")}
            </Button>
            {isAdmin && (
              <Button
                variant="primary"
                onClick={() => {
                  setFormError("");
                  setCreateOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                {t("新建账号")}
              </Button>
            )}
          </>
        }
      />

      {!isAdmin && currentUser && (
        <Card className="space-y-2 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <strong>{currentUser.displayName}</strong>
            <Badge tone={roleTones[currentUser.role]}>{t(roleLabels[currentUser.role])}</Badge>
            {currentUser.team && <span className="text-sm text-slate-500">{currentUser.team}</span>}
          </div>
          <p className="text-sm text-slate-600">{t(roleDescriptions[currentUser.role])}</p>
        </Card>
      )}

      {isAdmin && (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {kpis.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="flex items-center justify-between rounded-lg border border-slate-200/90 bg-white p-3.5 shadow-hairline"
                >
                  <div>
                    <div className="text-xs font-medium text-slate-500">{t(item.label)}</div>
                    <div className="tabular-nums mt-1 text-2xl font-semibold text-slate-900">{item.value}</div>
                  </div>
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                    <Icon className="h-4 w-4" />
                  </span>
                </div>
              );
            })}
          </div>
        </>
      )}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3.5">
          <SearchInput
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("搜索账号、姓名或安装大队")}
            className="min-w-[200px] flex-1"
          />
          <Select
            value={roleFilter}
            onValueChange={setRoleFilter}
            ariaLabel={t("角色筛选")}
            options={[
              { value: "", label: t("全部角色") },

              ...roleOptions,
            ]}
          />
          <Button variant="ghost" size="sm" onClick={() => void loadUsers()}>
            <RefreshCw className="h-3.5 w-3.5" />
            {t("刷新")}
          </Button>
        </div>

        {loading && users.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">{t("正在加载账号列表...")}</div>
        ) : filtered.length === 0 ? (
          <EmptyState message={t("没有匹配的平台账号")} className="py-10" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-left text-[13px]">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">{t("登录账号")}</th>
                  <th className="px-4 py-2.5">{t("姓名")}</th>
                  <th className="px-4 py-2.5">{t("角色")}</th>
                  <th className="px-4 py-2.5">{t("所属大队")}</th>
                  <th className="px-4 py-2.5">{t("状态")}</th>
                  <th className="px-4 py-2.5">{t("创建时间")}</th>
                  {isAdmin && <th className="px-4 py-2.5 text-right">{t("操作")}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((u) => {
                  const isSelf = u.username === currentUser?.username;
                  return (
                    <tr key={u.username} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900">
                        {u.username}
                        {isSelf && (
                          <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 font-sans text-[10px] text-slate-600">
                            {t("当前")}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">{u.displayName}</td>
                      <td className="px-4 py-3">
                        <Badge tone={roleTones[u.role]}>{t(roleLabels[u.role])}</Badge>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{u.team ? t(u.team) : "—"}</td>
                      <td className="px-4 py-3">
                        <Badge tone={u.active ? "emerald" : "rose"}>
                          {t(u.active ? "启用中" : "已停用")}
                        </Badge>
                      </td>
                      <td className="tabular-nums px-4 py-3 text-xs text-slate-500">
                        {formatTime(u.createdAt)}
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex gap-1.5">
                            <Button variant="secondary" size="sm" onClick={() => openEdit(u)}>
                              {t("编辑 / 重置密码")}
                            </Button>
                            {!isSelf && (
                              <>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => void handleToggleActive(u)}
                                >
                                  {t(u.active ? "停用" : "启用")}
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  aria-label={t("删除账号")}
                                  onClick={() => {
                                    setDeleteError("");
                                    setDeletingUser(u);
                                  }}
                                  className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Create User Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen} title={t("新建平台账号")} maxWidthClass="max-w-md">
        <form onSubmit={handleCreate} className="space-y-4">
          <FieldLabel label={t("登录账号")} required>
            <Input
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              placeholder="anan"
              minLength={2}
              maxLength={32}
              required
            />
          </FieldLabel>
          <FieldLabel label={t("姓名 / 显示名称")} required>
            <Input
              value={newDisplayName}
              onChange={(e) => setNewDisplayName(e.target.value)}
              placeholder={t("阿南")}
              maxLength={40}
              required
            />
          </FieldLabel>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldLabel label={t("角色")}>
              <Select
                value={newRole}
                onValueChange={(v) => setNewRole(v as PlatformUser["role"])}
                triggerClassName="w-full"
                ariaLabel={t("角色")}
                options={roleOptions}
              />
              <p className="mt-1 text-xs text-slate-500">{t(roleDescriptions[newRole])}</p>
            </FieldLabel>
            <FieldLabel label={t("所属安装大队")}>
              <Input
                list="solar-user-teams"
                value={newTeam}
                onChange={(e) => setNewTeam(e.target.value)}
                placeholder={t("选择或输入大队名称（可留空）")}
                maxLength={40}
              />
            </FieldLabel>
          </div>
          <FieldLabel label={t("初始密码（至少 8 位）")} required>
            <Input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              minLength={8}
              maxLength={256}
              required
            />
          </FieldLabel>
          {formError && <p className="text-[13px] font-medium text-rose-600">{formError}</p>}
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              {t("取消")}
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {t("创建账号")}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Edit User Dialog */}
      <Dialog
        open={Boolean(editing)}
        onOpenChange={(v) => !v && setEditing(null)}
        title={t("编辑账号 · {0}", editing?.username || "")}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleEdit} className="space-y-4">
          <FieldLabel label={t("姓名 / 显示名称")} required>
            <Input
              value={editDisplayName}
              onChange={(e) => setEditDisplayName(e.target.value)}
              maxLength={40}
              required
            />
          </FieldLabel>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldLabel label={t("角色")}>
              <Select
                value={editRole}
                onValueChange={(v) => setEditRole(v as PlatformUser["role"])}
                triggerClassName="w-full"
                ariaLabel={t("角色")}
                options={roleOptions}
              />
              <p className="mt-1 text-xs text-slate-500">{t(roleDescriptions[editRole])}</p>
            </FieldLabel>
            <FieldLabel label={t("所属安装大队")}>
              <Input
                list="solar-user-teams"
                value={editTeam}
                onChange={(e) => setEditTeam(e.target.value)}
                placeholder={t("选择或输入大队名称（可留空）")}
                maxLength={40}
              />
            </FieldLabel>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-[13px] text-slate-700">
            <Checkbox checked={editActive} onCheckedChange={setEditActive} />
            <span>{t("启用该账号")}</span>
          </label>
          <FieldLabel label={t("重置密码（留空则保持原密码）")}>
            <Input
              type="password"
              value={editPassword}
              onChange={(e) => setEditPassword(e.target.value)}
              minLength={8}
              maxLength={256}
              placeholder={t("如需重置请输入 8 位以上新密码")}
            />
          </FieldLabel>
          {editError && <p className="text-[13px] font-medium text-rose-600">{editError}</p>}
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <Button variant="secondary" onClick={() => setEditing(null)}>
              {t("取消")}
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {t("保存")}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Delete Confirm Dialog */}
      <datalist id="solar-user-teams">
        {availableTeams.map((tm) => (
          <option key={tm} value={tm} />
        ))}
      </datalist>
      <Dialog
        open={Boolean(deletingUser)}
        onOpenChange={(v) => !v && setDeletingUser(null)}
        title={t("删除账号")}
        maxWidthClass="max-w-sm"
      >
        <div className="space-y-4">
          <p className="text-[13px] text-slate-700">
            {t("确认删除平台账号「{0}」？删除后该账号将无法登录。", deletingUser?.username || "")}
          </p>
          {deleteError && <p className="text-[13px] font-medium text-rose-600">{deleteError}</p>}
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <Button variant="secondary" onClick={() => setDeletingUser(null)}>
              {t("取消")}
            </Button>
            <Button variant="danger" disabled={submitting} onClick={() => void handleDelete()}>
              {t("确认删除")}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
};
