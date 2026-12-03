"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Icon from "@/components/Icon";
import styles from "./SignupScreen.module.css";

type Phase = "checking" | "form" | "configured";

type Values = {
  name: string;
  username: string;
  password: string;
  confirm: string;
  token: string;
};

type Errors = Partial<Record<keyof Values, string>>;

const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;

const MESSAGES: Record<string, string> = {
  username: "اسم المستخدم: 3 إلى 32 حرفًا إنجليزيًا (a-z، 0-9، . _ -).",
  weak: "كلمة المرور يجب أن تكون 10 أحرف على الأقل.",
  configured: "يوجد حساب عميد بالفعل على هذا النظام.",
  forbidden: "إنشاء الحساب متاح من جهاز الخادم أو من داخل الشبكة فقط.",
};

function strengthOf(password: string) {
  let score = 0;
  if (password.length >= 10) score += 1;
  if (password.length >= 14) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  return Math.min(score, 4);
}

const STRENGTH_LABELS = ["", "ضعيفة", "مقبولة", "جيدة", "قوية"];

export default function SignupScreen() {
  const [phase, setPhase] = useState<Phase>("checking");
  const [requiresToken, setRequiresToken] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);
  const [values, setValues] = useState<Values>({
    name: "",
    username: "",
    password: "",
    confirm: "",
    token: "",
  });
  const [errors, setErrors] = useState<Errors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const strength = useMemo(() => strengthOf(values.password), [values.password]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/admin/needs-setup", { cache: "no-store" });
        if (!res.ok) throw new Error("needs-setup failed");
        const data: { needed?: boolean; requiresToken?: boolean } = await res.json();
        if (!alive) return;
        setRequiresToken(Boolean(data.requiresToken));
        setPhase(data.needed ? "form" : "configured");
      } catch {
        if (!alive) return;
        setCheckFailed(true);
        setPhase("form");
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  function update<K extends keyof Values>(key: K, value: string) {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
    setServerError(null);
  }

  function validate(): Errors {
    const next: Errors = {};
    if (!values.name.trim()) next.name = "اكتب الاسم الذي سيظهر في السجلات.";
    else if (values.name.trim().length > 80) next.name = "الاسم أطول من 80 حرفًا.";

    const username = values.username.trim().toLowerCase();
    if (!username) next.username = "اختر اسم مستخدم لتسجيل الدخول.";
    else if (!USERNAME_RE.test(username)) next.username = MESSAGES.username;

    if (!values.password) next.password = "اختر كلمة مرور.";
    else if (values.password.length < 10) next.password = MESSAGES.weak;

    if (!values.confirm) next.confirm = "أعد كتابة كلمة المرور.";
    else if (values.confirm !== values.password) next.confirm = "كلمتا المرور غير متطابقتين.";

    if (requiresToken && !values.token.trim()) next.token = "أدخل رمز الإعداد.";
    return next;
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = validate();
    setErrors(next);
    if (Object.keys(next).length) return;

    setSubmitting(true);
    setServerError(null);
    const username = values.username.trim().toLowerCase();

    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (values.token.trim()) headers["X-Setup-Token"] = values.token.trim();

      const res = await fetch("/api/admin/setup", {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: values.name.trim(),
          username,
          password: values.password,
          token: values.token.trim(),
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | { error?: string; code?: string }
        | null;

      if (res.status === 409 || data?.code === "configured") {
        setPhase("configured");
        return;
      }
      if (res.status === 403) {
        setServerError(MESSAGES.forbidden);
        return;
      }
      if (!res.ok) {
        if (data?.code === "username") setErrors({ username: MESSAGES.username });
        else if (data?.code === "weak") setErrors({ password: MESSAGES.weak });
        else setServerError(MESSAGES[data?.code ?? ""] ?? "تعذر إنشاء الحساب. حاول مرة أخرى.");
        return;
      }

      const login = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password: values.password }),
      });
      if (!login.ok) {
        setServerError("تم إنشاء الحساب، لكن تعذر تسجيل الدخول. سجّل الدخول من صفحة الإدارة.");
        return;
      }
      // Full reload is intentional: the legacy admin app boots from the hash.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/#admin");
    } catch {
      setServerError("تعذر الاتصال بالخادم. تأكد من تشغيل الخدمة وحاول مرة أخرى.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className={styles.page}>
      <section className={styles.story} aria-labelledby="signup-title">
        <div className={styles.storyTop}>
          <Link className={styles.brand} href="/">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/assets/aitu-logo.png" alt="" width={52} height={52} />
            <span>
              <b>شؤون الامتحانات</b>
              <small>Assiut International Technological University</small>
            </span>
          </Link>

          <h1 id="signup-title">ابدأ التشغيل في دقيقتين.</h1>
          <p className={styles.lead}>
            حساب العميد يفتح لوحة الإدارة كاملة: الأعضاء، القاعات، المواد، الجدول،
            وتوزيع المراقبات بعدالة.
          </p>

          <ul className={styles.promises}>
            <li>
              <span className={styles.promiseIcon}>
                <Icon name="scale" size={18} />
              </span>
              <span>
                <b>توزيع عادل للساعات</b>
                <small>الخوارزمية توازن الأنصبة وتحترم القيود والاستثناءات.</small>
              </span>
            </li>
            <li>
              <span className={styles.promiseIcon}>
                <Icon name="calendar" size={18} />
              </span>
              <span>
                <b>جدول جاهز للنشر</b>
                <small>راجع المشكلات، اقفل ما تريد الاحتفاظ به، ثم انشر النسخة المعتمدة.</small>
              </span>
            </li>
            <li>
              <span className={styles.promiseIcon}>
                <Icon name="shield" size={18} />
              </span>
              <span>
                <b>صلاحيات واضحة</b>
                <small>العميد يدير الحسابات، ومنسق الامتحانات يبني الجدول ويوزّع المراقبات.</small>
              </span>
            </li>
          </ul>
        </div>

        <ol className={styles.trail} aria-label="خطوات البدء">
          <li>
            <span>1</span> أنشئ حساب العميد
          </li>
          <li>
            <span>2</span> أدخل الأعضاء والقاعات
          </li>
          <li>
            <span>3</span> ابنِ الجدول وانشر
          </li>
        </ol>
      </section>

      <section className={styles.formCol}>
        <div className={styles.card}>
          <Link className={styles.back} href="/">
            <Icon name="arrow" size={16} />
            العودة إلى الجدول
          </Link>

          {phase === "checking" ? (
            <div className={styles.center} role="status">
              <span className={styles.spinner} aria-hidden="true" />
              <p>جارٍ التحقق من حالة النظام…</p>
            </div>
          ) : phase === "configured" ? (
            <div className={styles.center}>
              <span className={styles.badge}>
                <Icon name="check" size={26} />
              </span>
              <h2>النظام مُهيّأ بالفعل</h2>
              <p>
                يوجد حساب عميد على هذا النظام، ولا يمكن إنشاء حساب ثانٍ من هنا.
                سجّل الدخول للمتابعة، أو أضف بقية الحسابات من الإعدادات.
              </p>
              <Link className={`${styles.primary} ${styles.wide}`} href="/#admin">
                تسجيل الدخول
                <Icon name="arrow" size={18} />
              </Link>
              <Link className={styles.link} href="/guide">
                اقرأ دليل الاستخدام أولًا
              </Link>
            </div>
          ) : (
            <>
              <header className={styles.head}>
                <span className={styles.eyebrow}>
                  <Icon name="spark" size={15} />
                  الخطوة الأولى
                </span>
                <h2>إنشاء حساب العميد</h2>
                <p>
                  أول حساب فقط، بكل الصلاحيات. يمكنك إضافة مسؤولي الامتحانات لاحقًا
                  من الإعدادات.
                </p>
              </header>

              {checkFailed && (
                <p className={`${styles.alert} ${styles.alertWarn}`} role="status">
                  تعذّر التحقق من حالة النظام. يمكنك المحاولة على أي حال.
                </p>
              )}

              <form className={styles.form} onSubmit={onSubmit} noValidate>
                <Field
                  label="الاسم الكامل"
                  hint="كما سيظهر في سجل التغييرات والطباعة."
                  error={errors.name}
                >
                  <input
                    name="name"
                    value={values.name}
                    onChange={(event) => update("name", event.target.value)}
                    maxLength={80}
                    autoComplete="name"
                    placeholder="د. أحمد محمود"
                    aria-invalid={Boolean(errors.name)}
                  />
                </Field>

                <Field
                  label="اسم المستخدم"
                  hint="حروف إنجليزية صغيرة وأرقام: dean، exam.admin"
                  error={errors.username}
                >
                  <input
                    name="username"
                    value={values.username}
                    onChange={(event) => update("username", event.target.value)}
                    dir="ltr"
                    autoComplete="username"
                    spellCheck={false}
                    placeholder="dean"
                    aria-invalid={Boolean(errors.username)}
                  />
                </Field>

                <Field
                  label="كلمة المرور"
                  hint="10 أحرف على الأقل. الأفضل خليط من حروف وأرقام ورمز."
                  error={errors.password}
                >
                  <div className={styles.passwordRow}>
                    <input
                      name="password"
                      type={showPassword ? "text" : "password"}
                      value={values.password}
                      onChange={(event) => update("password", event.target.value)}
                      autoComplete="new-password"
                      aria-invalid={Boolean(errors.password)}
                    />
                    <button
                      type="button"
                      className={styles.reveal}
                      onClick={() => setShowPassword((value) => !value)}
                      aria-pressed={showPassword}
                    >
                      {showPassword ? "إخفاء" : "إظهار"}
                    </button>
                  </div>
                  {values.password && (
                    <div className={styles.strength} data-score={strength}>
                      <span className={styles.strengthBar}>
                        <i style={{ width: `${(strength / 4) * 100}%` }} />
                      </span>
                      <small>{STRENGTH_LABELS[strength]}</small>
                    </div>
                  )}
                </Field>

                <Field label="تأكيد كلمة المرور" error={errors.confirm}>
                  <input
                    name="confirm"
                    type={showPassword ? "text" : "password"}
                    value={values.confirm}
                    onChange={(event) => update("confirm", event.target.value)}
                    autoComplete="new-password"
                    aria-invalid={Boolean(errors.confirm)}
                  />
                </Field>

                {requiresToken && (
                  <Field
                    label="رمز الإعداد"
                    hint="يُطلب عند التسجيل من خارج جهاز الخادم (LEGAN_SETUP_TOKEN)."
                    error={errors.token}
                  >
                    <input
                      name="token"
                      value={values.token}
                      onChange={(event) => update("token", event.target.value)}
                      dir="ltr"
                      autoComplete="off"
                      aria-invalid={Boolean(errors.token)}
                    />
                  </Field>
                )}

                {serverError && (
                  <p className={styles.alert} role="alert">
                    <Icon name="alert" size={18} />
                    {serverError}
                  </p>
                )}

                <button className={styles.primary} type="submit" disabled={submitting}>
                  {submitting ? (
                    <>
                      <span className={styles.spinner} aria-hidden="true" />
                      جارٍ الإنشاء…
                    </>
                  ) : (
                    <>
                      إنشاء الحساب والدخول
                      <Icon name="arrow" size={18} />
                    </>
                  )}
                </button>
              </form>

              <footer className={styles.foot}>
                <span>
                  لديك حساب بالفعل؟ <Link href="/#admin">تسجيل الدخول</Link>
                </span>
                <Link className={styles.link} href="/guide">
                  دليل الاستخدام
                </Link>
              </footer>
            </>
          )}
        </div>
      </section>
    </main>
  );
}

function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={`${styles.field} ${error ? styles.fieldInvalid : ""}`}>
      <span className={styles.fieldLabel}>{label}</span>
      {children}
      {error ? (
        <span className={styles.fieldError} role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className={styles.fieldHint}>{hint}</span>
      ) : null}
    </label>
  );
}
