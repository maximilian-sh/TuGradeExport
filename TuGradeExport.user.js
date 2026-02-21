// ==UserScript==
// @name         TuGradeExport
// @namespace    https://tuwel.tuwien.ac.at/
// @version      1.0.0
// @description  Export your TUWEL grade report as JSON — download or copy to clipboard.
// @author       maximilian
// @copyright    2025 maximilian
// @match        https://tuwel.tuwien.ac.at/grade/report/user/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=tuwel.tuwien.ac.at
// @homepageURL  https://github.com/maximilian-sh/TuGradeExport
// @downloadURL  https://raw.githubusercontent.com/maximilian-sh/TuGradeExport/main/TuGradeExport.user.js
// @updateURL    https://raw.githubusercontent.com/maximilian-sh/TuGradeExport/main/TuGradeExport.user.js
// @grant        none
// ==/UserScript==

(function () {
  "use strict";

  // ── Helpers ────────────────────────────────────────────────────────────────

  function parseNumber(text) {
    const cleaned = (text || "")
      .trim()
      .replace(/\u00a0/g, "")
      .replace(",", ".");
    if (!cleaned || cleaned === "-") return null;
    const n = parseFloat(cleaned);
    return isNaN(n) ? cleaned : n;
  }

  function cellText(row, cssClass) {
    return (row.querySelector(`td.${cssClass}`)?.textContent || "")
      .trim()
      .replace(/\u00a0/g, "")
      .trim();
  }

  function cellInnerText(row, cssClass) {
    const el = row.querySelector(`td.${cssClass}`);
    if (!el) return null;
    // innerText respects block-level newlines from <p> tags
    const text = el.innerText
      .trim()
      .replace(/\u00a0/g, "")
      .trim();
    return text || null;
  }

  // ── Core extraction ────────────────────────────────────────────────────────

  function extractGrades() {
    const table = document.querySelector("table.user-grade");
    if (!table) {
      alert("Keine Bewertungstabelle gefunden!\nBitte öffne die Bewertungsübersicht eines Kurses.");
      return null;
    }

    // Course title from page title: "Übersicht für Teilnehmer/in | COURSE | TUWEL"
    const titleParts = document.title.split("|").map((s) => s.trim());
    const course = titleParts.length >= 2 ? titleParts[1] : document.title;

    // Build catClass → name map from category header cells
    // Header th ids look like:  cat_101781_201617  →  catClass = "cat_101781"
    // Row classes use:          cat_101781          (no user-id suffix)
    const categoryNames = {};
    table.querySelectorAll('th[id^="cat_"].category').forEach((th) => {
      const parts = th.id.split("_"); // ["cat", "101781", "201617"]
      const catClass = `cat_${parts[1]}`; // "cat_101781"
      const nameEl = th.querySelector(".category-content > span");
      if (nameEl) categoryNames[catClass] = nameEl.textContent.trim();
    });

    const items = [];

    table.querySelectorAll("tbody tr").forEach((row) => {
      // Skip spacer rows and empty rows
      if (row.classList.contains("spacer") || !row.children.length) return;

      const itemTh = row.querySelector("th.item.column-itemname");
      if (!itemTh) return; // Category headers / totals → skip

      // ── Name & URL ──
      const nameLink = itemTh.querySelector("a.gradeitemheader");
      const nameEl = itemTh.querySelector(".gradeitemheader");
      const name = (nameLink ?? nameEl)?.textContent.trim() ?? "";
      const url = nameLink?.href ?? null;

      // ── Type (Aufgabe / Manueller Aspekt / …) ──
      const typeEl = itemTh.querySelector("span.small[title]");
      const type = typeEl?.getAttribute("title") ?? typeEl?.textContent.trim() ?? "";

      // ── Category path derived from row CSS classes ──
      const catClasses = [...row.classList].filter((c) => c.startsWith("cat_"));
      const categoryPath = catClasses.map((c) => categoryNames[c]).filter(Boolean);

      // ── Grade ──
      const gradeTd = row.querySelector("td.column-grade");
      // Grade value is in the first <div> child of the flex container; falls back to raw text
      const gradeFirstEl = gradeTd?.querySelector(".d-flex > div:first-child");
      const gradeText = (gradeFirstEl ?? gradeTd)?.textContent.trim() ?? "";
      const grade = parseNumber(gradeText);

      // ── Range ──
      const rangeText = cellText(row, "column-range");
      let gradeMin = null,
        gradeMax = null;
      if (rangeText && rangeText !== "-") {
        // "0–100"  (en-dash U+2013)
        const parts = rangeText.split(/[–-]/);
        if (parts.length === 2) {
          gradeMin = parseFloat(parts[0]) ?? null;
          gradeMax = parseFloat(parts[1]) ?? null;
        }
      }

      // ── Other columns ──
      const percentText = cellText(row, "column-percentage").replace("%", "").trim();
      const percentage = parseNumber(percentText);

      const weightText = cellText(row, "column-weight").replace("%", "").trim();
      const weight = parseNumber(weightText);

      const feedback = cellInnerText(row, "column-feedback");

      const contribText = cellText(row, "column-contributiontocoursetotal").replace("%", "").trim();
      const contribution = parseNumber(contribText);

      items.push({
        name,
        type,
        categoryPath,
        category: categoryPath.at(-1) ?? null,
        grade,
        gradeMin,
        gradeMax,
        percentage,
        weight,
        feedback,
        contributionToCourseTotal: contribution,
        url,
      });
    });

    return {
      course,
      exportedAt: new Date().toISOString(),
      sourceUrl: window.location.href,
      items,
    };
  }

  // ── Download ───────────────────────────────────────────────────────────────

  function downloadJSON(data) {
    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const objectUrl = URL.createObjectURL(blob);

    const safeName = data.course
      .replace(/[/\\?%*:|"<>]/g, "") // strip illegal filename chars
      .replace(/\s+/g, "_")
      .slice(0, 80);
    const filename = `TUWEL_Bewertung_${safeName}.json`;

    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);

    setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
  }

  // ── Button ─────────────────────────────────────────────────────────────────

  function addExportButton() {
    if (document.getElementById("tuwel-export-wrap")) return;

    // Inject styles
    const style = document.createElement("style");
    style.textContent = `
      #tuwel-export-wrap {
        display: flex;
        align-items: center;
        align-self: center;
        margin-left: auto;
        margin-top: auto;
        margin-bottom: auto;
        border-radius: 6px;
        overflow: hidden;
        font-family: system-ui, sans-serif;
      }
      #tuwel-export-wrap button {
        display: flex;
        align-items: center;
        padding: 6px 14px;
        background: #006699;
        color: #fff;
        border: none;
        cursor: pointer;
        font-size: 13px;
        font-weight: 600;
        white-space: nowrap;
        transition: background 0.15s;
        line-height: 1;
      }
      #tuwel-export-wrap button:hover { background: #004d73; }
      #tuwel-btn-download { border-radius: 6px 0 0 6px; }
      #tuwel-copy-wrap {
        max-width: 0;
        overflow: hidden;
        transition: max-width 0.25s ease;
      }
      #tuwel-export-wrap:hover #tuwel-copy-wrap { max-width: 160px; }
      #tuwel-btn-copy {
        border-left: 1px solid rgba(255,255,255,0.3);
        border-radius: 0 6px 6px 0;
      }
    `;
    document.head.appendChild(style);

    const wrap = document.createElement("div");
    wrap.id = "tuwel-export-wrap";

    // Download button
    const btnDl = document.createElement("button");
    btnDl.id = "tuwel-btn-download";
    btnDl.textContent = "⬇ Bewertung als JSON";
    btnDl.addEventListener("click", () => {
      const data = extractGrades();
      if (!data) return;
      downloadJSON(data);
      btnDl.textContent = "✓ Gespeichert!";
      setTimeout(() => {
        btnDl.textContent = "⬇ Bewertung als JSON";
      }, 2500);
    });

    // Copy button (hidden in a collapsible wrapper)
    const copyWrap = document.createElement("div");
    copyWrap.id = "tuwel-copy-wrap";

    const btnCopy = document.createElement("button");
    btnCopy.id = "tuwel-btn-copy";
    btnCopy.textContent = "⎘ Kopieren";
    btnCopy.addEventListener("click", () => {
      const data = extractGrades();
      if (!data) return;
      navigator.clipboard.writeText(JSON.stringify(data, null, 2)).then(() => {
        btnCopy.textContent = "✓ Kopiert!";
        setTimeout(() => {
          btnCopy.textContent = "⎘ Kopieren";
        }, 2500);
      });
    });

    copyWrap.appendChild(btnCopy);
    wrap.appendChild(btnDl);
    wrap.appendChild(copyWrap);

    // Insert into the tertiary nav bar ("Übersicht für Teilnehmer/in" row), right-aligned
    const navBar = document.querySelector(".tertiary-navigation .d-flex");
    (navBar ?? document.body).appendChild(wrap);
  }

  // ── Init ───────────────────────────────────────────────────────────────────

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", addExportButton);
  } else {
    addExportButton();
  }
})();
