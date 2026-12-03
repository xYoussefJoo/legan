import LegacyScripts from "@/components/LegacyScripts";

export default function Page() {
  return (
    <>
      <a className="skip-link" href="#main">
        تخطي إلى المحتوى
      </a>
      <div id="app" />
      <div id="dialog-root" />
      <div id="print-root" />
      <div id="toasts" role="status" aria-live="polite" />
      <noscript>
        <p style={{ padding: 40, textAlign: "center" }}>
          يلزم تفعيل JavaScript لتشغيل النظام.
        </p>
      </noscript>
      <LegacyScripts />
    </>
  );
}
