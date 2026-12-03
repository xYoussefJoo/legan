"use client";

import { useEffect } from "react";

/**
 * Load order matters and mirrors backend/Legan.Api/wwwroot/index.html.
 * The scripts share one classic global scope, so they must be appended
 * sequentially (async = false) and never twice.
 */
const FILES = [
  "scheduler.js",
  "importer.js",
  "schedimport.js",
  "app.js",
  "admin.js",
  "wizard.js",
  "fairness.js",
  "subjects.js",
  "ttengine.js",
  "timetable.js",
  "excuses.js",
  "substitutes.js",
  "build2.js",
  "roomdays.js",
  "xlsx.js",
  "flow.js",
  "nav-groups.js",
  "selectx.js",
];

let loadPromise: Promise<void> | null = null;

function loadScript(file: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = `/legacy/${file}`;
    el.async = false;
    el.onload = () => resolve();
    el.onerror = () => reject(new Error(`Failed to load /legacy/${file}`));
    document.body.appendChild(el);
  });
}

function loadAll(): Promise<void> {
  if (!loadPromise) {
    loadPromise = FILES.reduce(
      (chain, file) => chain.then(() => loadScript(file)),
      Promise.resolve(),
    );
  }
  return loadPromise;
}

export default function LegacyScripts() {
  useEffect(() => {
    let cancelled = false;
    loadAll().catch((error) => {
      if (!cancelled) console.error("[legan] legacy scripts failed", error);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return null;
}
