import React, { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { marked } from "marked";
import { locales, useI18n } from "@/i18n";
import { Card, CardHeader, PageHeader } from "@/components/ui/Card";

export const PrdPage: React.FC = () => {
  const { lang, t } = useI18n();
  const [html, setHtml] = useState("");
  const [headings, setHeadings] = useState<{ id: string; text: string }[]>([]);
  const [failed, setFailed] = useState(false);

  const docUrl = locales[lang].document;

  useEffect(() => {
    let active = true;
    setFailed(false);
    fetch(docUrl)
      .then((res) => {
        if (!res.ok) throw new Error("Failed");
        return res.text();
      })
      .then(async (md) => {
        if (!active) return;
        const rendered = await marked.parse(md);
        const container = document.createElement("div");
        container.innerHTML = rendered;
        const toc: { id: string; text: string }[] = [];
        container.querySelectorAll("h2").forEach((el, idx) => {
          const id = `prd-sec-${idx}`;
          el.id = id;
          toc.push({ id, text: el.textContent || "" });
        });
        container.querySelectorAll("table").forEach((tbl) => {
          const wrap = document.createElement("div");
          wrap.className = "overflow-x-auto";
          tbl.replaceWith(wrap);
          wrap.append(tbl);
        });
        setHtml(container.innerHTML);
        setHeadings(toc);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
    };
  }, [docUrl]);

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("产品需求文档")}
        subtitle={t("分布式光伏建设与运维管理系统 · V2.0 评审稿")}
        actions={
          <a
            href={docUrl}
            download={`Solar-Ops-PRD-${lang}.md`}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 text-[13px] font-medium text-white shadow-hairline hover:bg-emerald-700"
          >
            <Download className="h-4 w-4" />
            {t("下载 Markdown")}
          </a>
        }
      />

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_220px]">
        <Card className="p-6 lg:p-8">
          {failed ? (
            <p className="text-sm text-slate-600">
              {t("文档加载失败。")}{" "}
              <a href={docUrl} download className="text-emerald-700 underline">
                {t("下载 Markdown")}
              </a>
            </p>
          ) : !html ? (
            <p className="text-sm text-slate-500">{t("正在加载产品需求文档…")}</p>
          ) : (
            <article className="prd-prose" dangerouslySetInnerHTML={{ __html: html }} />
          )}
        </Card>

        {headings.length > 0 && (
          <Card className="sticky top-20 hidden lg:block">
            <CardHeader title={t("文档目录")} />
            <nav className="thin-scroll max-h-[70vh] space-y-1 overflow-y-auto p-3">
              {headings.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() =>
                    document.getElementById(h.id)?.scrollIntoView({ behavior: "smooth", block: "start" })
                  }
                  className="block w-full rounded-md px-2 py-1.5 text-left text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-emerald-700"
                >
                  {h.text}
                </button>
              ))}
            </nav>
          </Card>
        )}
      </div>
    </div>
  );
};
