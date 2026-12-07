"use strict";

const locales = {
  "zh-CN": { label: "简体中文", document: "prd.md", title: "日巡 · 光伏运维管理系统" },
  en: { label: "English", document: "prd.en.md", title: "Rixun · Solar Field Operations" },
  th: { label: "ไทย", document: "prd.th.md", title: "Rixun · ระบบปฏิบัติการโซลาร์" },
};
const languageKey = "rixun-language";
let language = "zh-CN";
try {
  const savedLanguage = localStorage.getItem(languageKey) || document.querySelector('meta[name="solar-language"]')?.content;
  if (Object.hasOwn(locales, savedLanguage)) language = savedLanguage;
} catch {}

const localeEntries = new Map();
const localePatterns = [];
for (const line of localeDictionary.trim().split("\n")) {
  if (!line.trim() || line.startsWith("#")) continue;
  const [key, en, th] = line.split("|");
  if (key.includes("{") && /\{\d\}/.test(key)) {
    const safe = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp("^" + safe.replace(/\\\{(\d)\\\}/g, "(.+?)") + "$");
    const slots = [...key.matchAll(/\{(\d)\}/g)].map((match) => Number(match[1]));
    const specificity = key.replace(/\{\d\}/g, "").length;
    localePatterns.push({ pattern, slots, en, th, specificity });
  } else {
    localeEntries.set(key, { en, th });
  }
}
localePatterns.sort((a, b) => b.specificity - a.specificity);

function tr(value) {
  if (language === "zh-CN" || typeof value !== "string" || !/[\u3400-\u9fff]/u.test(value)) return value;
  const key = value.trim();
  let translation = localeEntries.get(key)?.[language];
  if (!translation) {
    for (const { pattern, slots, [language]: template } of localePatterns) {
      const match = key.match(pattern);
      if (match && template) {
        const args = [];
        slots.forEach((slot, index) => { args[slot] = tr(match[index + 1]); });
        translation = template.replace(/\{(\d)\}/g, (token, slot) => args[Number(slot)] ?? token);
        break;
      }
    }
  }
  if (!translation && key.includes(" · ")) {
    translation = key.split(" · ").map(tr).join(" · ");
  }
  return translation ? value.replace(key, () => translation) : value;
}

function languagePicker() {
  const entries = Object.entries(locales).map(([code, locale]) =>
    '<option value="' + code + '" lang="' + code + '"' + (code === language ? " selected" : "") + '>' + locale.label + '</option>'
  ).join("");
  return '<label class="language-picker" title="' + tr("界面语言") + '" data-native>' + icon("globe") +
    '<select name="uiLanguage" aria-label="' + tr("界面语言") + '">' + entries + '</select></label>';
}

const localeSkip = "textarea, code, pre, script, style, template, [data-native], [data-record]";
const localeAttributes = ["aria-label", "alt", "placeholder", "title"];
const translatedText = new WeakMap();

function localizeElement(element) {
  if (language === "zh-CN" || element.closest(localeSkip) || element.namespaceURI !== "http://www.w3.org/1999/xhtml") return;
  const consider = (node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.data || /^[\s\d.,%+-]+$/u.test(node.data) || node.parentElement?.closest(localeSkip)) return;
      if (translatedText.get(node) === node.data) return;
      const translated = tr(node.data);
      if (translated !== node.data) { translatedText.set(node, translated); node.data = translated; }
      return;
    }
    if (node.namespaceURI !== "http://www.w3.org/1999/xhtml" || node.closest(localeSkip)) return;
    for (const attribute of localeAttributes) {
      const content = node.getAttribute(attribute);
      if (content) {
        const translated = tr(content);
        if (translated !== content) node.setAttribute(attribute, translated);
      }
    }
  };
  consider(element);
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return node.nodeType === Node.ELEMENT_NODE &&
        (node.namespaceURI !== "http://www.w3.org/1999/xhtml" || node.matches(localeSkip)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });
  while (walker.nextNode()) consider(walker.currentNode);
}

function applyLanguage() {
  document.documentElement.lang = language;
  document.title = phonePage ? tr("移动工作台") + " · " + tr("日巡") : locales[language].title;
  const skip = document.querySelector(".skip");
  skip.textContent = tr("跳到主内容");
  document.getElementById("sidebar")?.setAttribute("aria-label", tr("导航"));
  document.getElementById("bottom-nav")?.setAttribute("aria-label", tr("移动导航"));
}

function changeLanguage(value, inMenu) {
  if (!Object.hasOwn(locales, value) || value === language) return;
  language = value;
  try { localStorage.setItem(languageKey, value); } catch {}
  applyLanguage();
  render(false);
  if (inMenu) actions.menu();
  document.querySelector((inMenu ? "#dialog" : "#topbar") + ' [name="uiLanguage"]')?.focus();
}

const localeObserver = new MutationObserver((records) => {
  if (language === "zh-CN") return;
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (!node.isConnected) continue;
      if (node.nodeType === Node.ELEMENT_NODE) localizeElement(node);
      else if (node.nodeType === Node.TEXT_NODE && node.parentElement) {
        if (!node.parentElement.closest(localeSkip) && translatedText.get(node) !== node.data) {
          const translated = tr(node.data);
          if (translated !== node.data) { translatedText.set(node, translated); node.data = translated; }
        }
      }
    }
  }
});
localeObserver.observe(document.body, { childList: true, subtree: true });
