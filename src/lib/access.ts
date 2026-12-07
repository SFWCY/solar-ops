import type { PageName } from "@/router/hash-router";
import type { PlatformUser } from "@/types/ops";

export const roleLabels: Record<PlatformUser["role"], string> = {
  admin: "高级管理员",
  dispatcher: "普通管理员（只读）",
  field: "安装队员",
  surveyor: "外勤勘查员",
};

export const roleDescriptions: Record<PlatformUser["role"], string> = {
  admin: "查看和编辑全部业务数据，管理账号与权限。",
  dispatcher: "查看全部业务数据和报表，可导出，不可修改业务数据。",
  field: "查看并更新本安装队的施工记录，处理本人负责的运维工单。",
  surveyor: "录入和查看本人负责的勘查，可编辑尚未开工的勘查，其中包括证件和房屋照片。",
};

const fieldPages = new Set<PageName>(["field", "build", "buildjob", "tickets", "ticket", "sites", "site", "map", "users"]);
const surveyPages = new Set<PageName>(["build", "buildjob", "users"]);

export function canViewPage(role: PlatformUser["role"] | undefined, page: PageName): boolean {
  if (role === "surveyor") return surveyPages.has(page);
  if (role === "field") return fieldPages.has(page);
  return true;
}

export function homePage(role: PlatformUser["role"] | undefined, phone: boolean): PageName {
  if (role === "surveyor") return "build";
  if (phone) return "field";
  return role === "field" ? "build" : "overview";
}
