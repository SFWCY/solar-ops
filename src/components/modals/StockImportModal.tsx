import React, { useRef, useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import { today } from "@/data/seed";
import { useI18n } from "@/i18n";
import { useOps } from "@/store/ops-store";
import { downloadReceiptTemplate, readReceiptFile, type ReceiptImportRow } from "@/lib/warehouse-excel";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";

export function StockImportModal({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const { lang, t, fmt } = useI18n();
  const { db, apiMutate, showToast } = useOps();
  const [filename, setFilename] = useState("");
  const [rows, setRows] = useState<ReceiptImportRow[]>([]);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  async function selectFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setFilename(file.name);
    setError("");
    setRows([]);
    setReading(true);
    try {
      setRows(await readReceiptFile(file, db.skus, today, t));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("无法读取 Excel 文件。"));
    } finally {
      setReading(false);
    }
  }

  async function confirm() {
    if (!rows.length || submittingRef.current) return;
    submittingRef.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await apiMutate<{ count: number; duplicate?: boolean }>(
        "api/stock-moves/import-receipts", "POST", { rows }
      );
      showToast(result.duplicate ? "该批进货已入库，未重复记账。" : t("已导入 {0} 条进货记录。", fmt(result.count)));
      onImported();
      onClose();
    } catch (err) {
      setError(t((err as Error).message));
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !submittingRef.current) onClose(); }}
      title={t("批量导入进货")} maxWidthClass="max-w-2xl">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-100 bg-emerald-50/50 p-3">
          <p className="max-w-sm text-[13px] text-slate-700">
            {t("填写已有物料的进货日期和数量。确认后逐行生成入库流水，历史库存流水会保留。")}
          </p>
          <Button variant="secondary" size="sm" onClick={() => {
            void downloadReceiptTemplate(db.skus, lang, t).catch(() => setError(t("无法下载 Excel 文件。")));
          }}>
            <Download className="h-4 w-4" />
            {t("下载进货模板")}
          </Button>
        </div>

        <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-slate-300 px-3 py-3 hover:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500">
          <input className="sr-only" type="file" accept=".xlsx" aria-label={t("选择进货 Excel")} onChange={selectFile}
            disabled={reading || saving} />
          <FileSpreadsheet className="h-5 w-5 shrink-0 text-emerald-700" />
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-medium text-slate-900">{filename || t("选择进货 Excel")}</span>
            <span className="block text-xs text-slate-500">
              {reading ? t("正在读取 Excel…") : t("仅 .xlsx，最多 500 行，2 MB 以内。")}
            </span>
          </span>
        </label>

        {rows.length > 0 && (
          <div className="overflow-hidden rounded-lg border border-slate-200">
            <div className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900">
              {t("待入库 {0} 条", fmt(rows.length))}
            </div>
            <div className="max-h-52 overflow-auto">
              <table className="w-full whitespace-nowrap text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-600">
                  <tr>{["物料编码", "进货日期", "进货数量", "备注"].map((label) => (
                    <th key={label} scope="col" className="px-3 py-2 font-medium">{t(label)}</th>
                  ))}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((row, index) => (
                    <tr key={index}>
                      <td className="px-3 py-2 font-mono">{row.sku}</td>
                      <td className="px-3 py-2 tabular-nums">{row.date}</td>
                      <td className="px-3 py-2 tabular-nums">{fmt(row.qty)}</td>
                      <td className="max-w-56 truncate px-3 py-2" title={row.notes}>{row.notes || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {error && <p role="alert" className="text-[13px] font-medium text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <Button variant="secondary" onClick={onClose} disabled={saving}>{t("取消")}</Button>
          <Button variant="primary" onClick={confirm} disabled={reading || saving || rows.length === 0}>
            {t(saving ? "正在入库…" : "确认导入")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
