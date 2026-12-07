import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { Language } from "@/types/ops";
import { rawDictionary } from "@/i18n/raw-dictionary";
import { thailand } from "@/data/seed";

export const locales: Record<Language, { label: string; document: string; title: string }> = {
  "zh-CN": { label: "简体中文", document: "prd.md", title: "日巡 · 光伏运维管理系统" },
  en: { label: "English", document: "prd.en.md", title: "Rixun · Solar Field Operations" },
  th: { label: "ไทย", document: "prd.th.md", title: "Rixun · ระบบปฏิบัติการโซลาร์" },
};

const extraDictionary = `
# Modern SaaS UI additions
总装机 {0} kWp|Total {0} kWp|รวม {0} kWp
其中 {0} 项逾期|{0} overdue|เกินกำหนด {0} รายการ
按期完成率 {0}%|{0}% completion|อัตราสำเร็จ {0}%
打开完整详情页|Open full details|เปิดหน้ารายละเอียดเต็ม
全部工单|All work orders|ใบงานทั้งหมด
工单状态分布|Work order status breakdown|สัดส่วนสถานะใบงาน
每日登记与完工趋势|Daily logged vs. completed|แนวโน้มงานเข้าและเสร็จรายวัน
按类型分布|By task type|แยกตามประเภทงาน
按阶段筛选|Filter by stage|กรองตามขั้นตอน
占比 {0}%|{0}% share|สัดส่วน {0}%
快速操作|Quick actions|การดำเนินการด่วน
新建或查看全部工单|Create or view all work orders|สร้างหรือดูใบงานทั้งหมด
今日仅此 1 项待办，已在上方聚焦展示。|Only 1 open task today, highlighted above.|มีงานค้างวันนี้ 1 รายการ ซึ่งแสดงเด่นไว้ด้านบนแล้ว
当前筛选条件：{0} 项|Filtered: {0}|{0} รายการตามตัวกรอง
已选 {0} 张工单|{0} selected|เลือก {0} รายการ
批量派工|Batch assign|มอบหมายหลายงาน
取消选择|Clear selection|ยกเลิกการเลือก
输入关键字搜索...|Search keyword...|พิมพ์คำค้นหา...
暂无匹配站点|No matching sites|ไม่พบไซต์ที่ตรงกัน
预览|Preview|ดูตัวอย่าง
详情|Details|รายละเอียด
关闭抽屉|Close panel|ปิดแผง
站点状态|Site state|สถานะไซต์
服务期进度|Service term progress|ความคืบหน้าระยะบริการ
已运行 {0}%|{0}% elapsed|ผ่านไปแล้ว {0}%
负荷率|Workload|ภาระงาน
近 7 天完工趋势|7-day completion trend|แนวโน้มงานเสร็จ 7 วัน
当日完工 {0} 项|{0} completed|เสร็จ {0} รายการ
电话报修，逆变器屏幕提示故障，需到现场排查。|Phone report: inverter screen shows a fault alert; on-site inspection required.|แจ้งซ่อมทางโทรศัพท์ หน้าจออินเวอร์เตอร์แสดงข้อผิดพลาด ต้องเข้าตรวจหน้างาน
检查组件、逆变器和接地，完成检查清单。|Inspect modules, inverter and grounding; complete the checklist.|ตรวจแผง อินเวอร์เตอร์ และการต่อลงดิน พร้อมทำรายการตรวจให้ครบ
客户反馈树荫旁组件积灰较明显。|Customer reported noticeable dust accumulation near shade trees.|ลูกค้าแจ้งว่ามีฝุ่นสะสมที่แผงใกล้ร่มไม้
已紧固端子，等待负责人验收。|Terminals tightened; awaiting supervisor acceptance.|ขันขั้วต่อแน่นแล้ว รอผู้รับผิดชอบตรวจรับ
重点检查支架和接地。|Focus on inspecting mounting brackets and grounding.|เน้นตรวจโครงยึดและการต่อลงดิน
电话反馈傍晚偶尔停机，现场确认告警记录。|Reported occasional evening shutdowns; check alert logs on site.|แจ้งทางโทรศัพท์ว่าเครื่องหยุดช่วงเย็นเป็นบางครั้ง ตรวจบันทึกแจ้งเตือนที่หน้างาน
雨季后检查地面支架。|Post-rainy-season inspection of ground mounting structures.|ตรวจโครงยึดภาคพื้นดินหลังฤดูฝน
检查组件外观及配电箱。|Inspect panel appearance and distribution box.|ตรวจสภาพแผงและตู้จ่ายไฟ
等待替换件到货后继续。|Waiting for replacement parts delivery before resuming.|รออะไหล่มาถึงแล้วดำเนินการต่อ
上午到场。|Arrive on site in the morning.|เข้าหน้างานช่วงเช้า
请完成所有检查项的确认。|Please confirm all inspection checklist items.|โปรดยืนยันรายการตรวจสอบให้ครบทุกรายการ
完工比例 {0}%|{0}% completed|สัดส่วนเสร็จสิ้น {0}%
`;

interface PatternEntry {
  pattern: RegExp;
  slots: number[];
  en: string;
  th: string;
  specificity: number;
}

const localeEntries = new Map<string, { en: string; th: string }>();
const localePatterns: PatternEntry[] = [];

for (const line of (rawDictionary + "\n" + extraDictionary).trim().split("\n")) {
  if (!line.trim() || line.startsWith("#")) continue;
  const parts = line.split("|");
  if (parts.length < 3) continue;
  const [key, en, th] = parts;
  if (key.includes("{") && /\{\d\}/.test(key)) {
    const safe = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp("^" + safe.replace(/\\\{(\d)\\\}/g, "(.+?)") + "$");
    const slots = [...key.matchAll(/\{(\d)\}/g)].map((m) => Number(m[1]));
    const specificity = key.replace(/\{\d\}/g, "").length;
    localePatterns.push({ pattern, slots, en, th, specificity });
  } else {
    localeEntries.set(key, { en, th });
  }
}
localePatterns.sort((a, b) => b.specificity - a.specificity);

export function translate(value: string, lang: Language): string {
  if (lang === "zh-CN" || typeof value !== "string" || !/[\u3400-\u9fff]/u.test(value)) {
    return value;
  }
  const key = value.trim();
  let translation = localeEntries.get(key)?.[lang];
  if (!translation) {
    for (const entry of localePatterns) {
      const template = entry[lang];
      const match = key.match(entry.pattern);
      if (match && template) {
        const args: string[] = [];
        entry.slots.forEach((slot, index) => {
          args[slot] = translate(match[index + 1], lang);
        });
        translation = template.replace(/\{(\d)\}/g, (token, slot) => args[Number(slot)] ?? token);
        break;
      }
    }
  }
  if (!translation && key.includes(" · ")) {
    translation = key
      .split(" · ")
      .map((part) => translate(part, lang))
      .join(" · ");
  }
  return translation ? value.replace(key, () => translation) : value;
}

const languageKey = "rixun-language";

function readInitialLanguage(): Language {
  try {
    const saved =
      localStorage.getItem(languageKey) ||
      document.querySelector('meta[name="solar-language"]')?.getAttribute("content");
    if (saved && Object.hasOwn(locales, saved)) return saved as Language;
  } catch {
    // ignore storage failures
  }
  return "zh-CN";
}

interface I18nContextValue {
  lang: Language;
  setLang: (next: Language) => void;
  t: (text: string, ...args: (string | number)[]) => string;
  fmt: (value: number) => string;
  visitDate: () => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ phonePage: boolean; children: React.ReactNode }> = ({
  phonePage,
  children,
}) => {
  const [lang, setLangState] = useState<Language>(readInitialLanguage);

  const setLang = (next: Language) => {
    if (!Object.hasOwn(locales, next) || next === lang) return;
    setLangState(next);
    try {
      localStorage.setItem(languageKey, next);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = phonePage
      ? `${translate("移动工作台", lang)} · ${translate("日巡", lang)}`
      : locales[lang].title;
  }, [lang, phonePage]);

  const value = useMemo<I18nContextValue>(() => {
    const t = (text: string, ...args: (string | number)[]) => {
      const filled = args.length
        ? text.replace(/\{(\d+)\}/g, (token, idx) =>
            args[Number(idx)] !== undefined ? String(args[Number(idx)]) : token
          )
        : text;
      return translate(filled, lang);
    };
    const fmt = (num: number) => new Intl.NumberFormat(lang).format(num);
    const visitDate = () =>
      new Intl.DateTimeFormat(lang, {
        timeZone: thailand,
        month: "long",
        day: "numeric",
        weekday: "long",
      }).format(new Date());
    return { lang, setLang, t, fmt, visitDate };
  }, [lang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within I18nProvider");
  return ctx;
}
