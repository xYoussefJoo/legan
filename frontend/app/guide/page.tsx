import type { Metadata } from "next";
import Link from "next/link";
import Icon, { type IconName } from "@/components/Icon";
import styles from "./guide.module.css";

export const metadata: Metadata = {
  title: "دليل الاستخدام | شؤون الامتحانات",
  description:
    "من البيانات إلى جدول منشور: ست خطوات لبناء جدول الامتحانات وتوزيع المراقبات، وشرح لكل شاشات لوحة الإدارة.",
};

type Tab = { id: string; label: string; icon: IconName; note: string };
type Group = { title: string; tabs: Tab[] };

const GROUPS: Group[] = [
  {
    title: "البيانات الأساسية",
    tabs: [
      {
        id: "subjects",
        label: "المواد",
        icon: "book",
        note: "كل مادة بأستاذها وفرقتها ونوعها. أستاذ المادة لا يراقب امتحانها.",
      },
      {
        id: "staff",
        label: "أعضاء الهيئة",
        icon: "users",
        note: "المعيدون والمدرسون المساعدون وأعضاء الهيئة، ومن يحق له رئاسة اللجنة.",
      },
      {
        id: "rooms",
        label: "اللجان والقاعات",
        icon: "door",
        note: "القاعات وسعتها وعدد المراقبين المطلوب في كل قاعة.",
      },
      {
        id: "busy",
        label: "التدريس والانشغالات",
        icon: "clock",
        note: "المحاضرات والسكاشن التي تمنع تكليف العضو في هذا الوقت.",
      },
      {
        id: "rules",
        label: "قواعد التوزيع",
        icon: "sliders",
        note: "أقصى لجان في اليوم، أقصى فاصل، وظائف رئاسة اللجنة، وسلوك العجز.",
      },
    ],
  },
  {
    title: "الجدولة",
    tabs: [
      {
        id: "timetable",
        label: "جدولة الامتحانات",
        icon: "layout",
        note: "رتّب المواد على الأيام والمواعيد حسب الفرقة، أو استورد جدولًا جاهزًا من Excel.",
      },
      {
        id: "build",
        label: "توزيع المراقبين",
        icon: "bolt",
        note: "المعالج السداسي: بيانات ← قواعد ← مواعيد ← أعذار ← فحص ← إنشاء وتحقق.",
      },
      {
        id: "schedule",
        label: "الجدول النهائي",
        icon: "calendar",
        note: "عرض يوم بيوم، تعديل يدوي، وتثبيت (قفل) أي تكليف تريد الاحتفاظ به.",
      },
    ],
  },
  {
    title: "المتابعة",
    tabs: [
      {
        id: "issues",
        label: "المشاكل والأخطاء",
        icon: "alert",
        note: "كل ما يخالف القواعد: تعارض مواعيد، نقص مراقبين، أو مخالفة قاعدة.",
      },
      {
        id: "requests",
        label: "الأعذار والطلبات",
        icon: "bell",
        note: "طلبات الأعضاء مع أثرها على الطاقة قبل الاعتماد، ورفض أو قبول جماعي.",
      },
    ],
  },
  {
    title: "التقارير والأرشيف",
    tabs: [
      {
        id: "stats",
        label: "الإحصائيات",
        icon: "chart",
        note: "الأنصبة والساعات لكل عضو، موزعة على الأيام واللجان.",
      },
      {
        id: "fairness",
        label: "التكافؤ والتقارير",
        icon: "scale",
        note: "مؤشر العدالة، ومحاكاة بدائل للتوزيع قبل الاعتماد.",
      },
      {
        id: "archive",
        label: "الأرشيف والاعتماد",
        icon: "check",
        note: "نسخة ثابتة من الجدول والتكليفات باسم المعتمِد وتاريخه.",
      },
      {
        id: "audit",
        label: "سجل التعديلات",
        icon: "shield",
        note: "من عدّل ماذا ومتى، ومقارنة قبل/بعد لكل حفظ.",
      },
      {
        id: "codes",
        label: "أكواد الدخول",
        icon: "lock",
        note: "أكواد من ستة أرقام يدخل بها العضو إلى بوابة «جدولي».",
      },
    ],
  },
  {
    title: "النظام",
    tabs: [
      {
        id: "settings",
        label: "الإعدادات",
        icon: "shield",
        note: "بيانات الكلية، نصوص الموقع، المستخدمون والصلاحيات، والنسخ الاحتياطي.",
      },
    ],
  },
];

type Step = {
  n: string;
  title: string;
  lead: string;
  body: string;
  tabs: { id: string; label: string }[];
  icon: IconName;
};

const STEPS: Step[] = [
  {
    n: "١",
    title: "جهّز البيانات الأساسية",
    lead: "من غير بيانات صحيحة، أي توزيع هيطلع ناقص.",
    body: "أضف المواد وأستاذ كل مادة وفرقتها، ثم أعضاء الهيئة مع وظائفهم وصلاحياتهم، ثم القاعات وعدد المراقبين المطلوب في كل قاعة. سجّل المحاضرات والسكاشن في «التدريس والانشغالات» حتى لا يُكلَّف أحد وقت تدريسه.",
    tabs: [
      { id: "subjects", label: "المواد" },
      { id: "staff", label: "الأعضاء" },
      { id: "rooms", label: "القاعات" },
      { id: "busy", label: "الانشغالات" },
    ],
    icon: "users",
  },
  {
    n: "٢",
    title: "اضبط قواعد التوزيع",
    lead: "القواعد هي اللي بتحدد شكل العدالة.",
    body: "حدد أقصى عدد لجان للعضو في اليوم، وأقصى فاصل بين لجانه، والوظائف المسموح لها برئاسة اللجنة الفرعية. اختار هل النظام يترك المكان فارغًا عند العجز أو يوسّع الفاصل ويميّز التكليف للمراجعة.",
    tabs: [{ id: "rules", label: "القواعد" }],
    icon: "sliders",
  },
  {
    n: "٣",
    title: "رتّب مواعيد الامتحانات",
    lead: "التوزيع بيتم على الامتحانات اللي لها موعد.",
    body: "اختار الفرق والأيام، وحدد نوع كل مادة ومدة الامتحان، والنظام يرتّب المواد على الأيام مع مراعاة عدم تكرار الفرقة في نفس الوقت. عندك جدول جاهز؟ استورده من Excel بدل الإدخال اليدوي.",
    tabs: [{ id: "timetable", label: "جدولة الامتحانات" }],
    icon: "layout",
  },
  {
    n: "٤",
    title: "راجع الأعذار والانشغالات",
    lead: "الطلب المعلّق يوقف الإنشاء — عن قصد.",
    body: "راجع طلبات الأعضاء واعتمد ما يستحق. النظام يحسب أثر كل عذر على الطاقة قبل الاعتماد، ويظهر لك هل القبول هيخلّي فترة معينة بلا مراقبين كافيين. اقفل الطلبات المعلّقة قبل ما تبدأ التوزيع.",
    tabs: [
      { id: "requests", label: "الطلبات" },
      { id: "busy", label: "الانشغالات" },
    ],
    icon: "bell",
  },
  {
    n: "٥",
    title: "شغّل توزيع المراقبين",
    lead: "ست خطوات داخلية، وأنت بس بتراجع.",
    body: "افتح «توزيع المراقبين» وامشي على المعالج: البيانات، القواعد، المواعيد والفواصل، الأعذار، الفحص قبل الإنشاء، ثم الإنشاء والتحقق. الفحص يمنعك قبل ما تبدأ لو فيه فترة مش ممكن تتغطّى. أي تكليف بتقفله يدويًا بيفضل زي ما هو في كل إعادة توزيع.",
    tabs: [{ id: "build", label: "توزيع المراقبين" }],
    icon: "bolt",
  },
  {
    n: "٦",
    title: "راجع واعتمد وانشر",
    lead: "الحفظ هو النشر: الجدول بيظهر للجميع فور الاعتماد.",
    body: "راجع الجدول النهائي يوم بيوم، وافتح «المشاكل والأخطاء» وتأكد إنها صفر. شوف مؤشر التكافؤ، ولو محتاج بديل شغّل المحاكاة. بعدها اعتمد التوزيع، واحفظ نسخة في الأرشيف باسم واضح — دي النسخة اللي ترجع لها لو حصل تعديل.",
    tabs: [
      { id: "schedule", label: "الجدول" },
      { id: "issues", label: "المشاكل" },
      { id: "fairness", label: "التكافؤ" },
      { id: "archive", label: "الأرشيف" },
    ],
    icon: "check",
  },
];

const CHECKLIST = [
  "كل امتحان له أستاذ مادة وفرقة ومدة صحيحة.",
  "كل قاعة لها سعة وعدد مراقبين كافٍ لكل امتحان.",
  "مفيش فرقة عندها امتحانين في نفس الوقت.",
  "الطلبات المعلّقة صفر، وكل عذر معتمد له أثر محسوب.",
  "فحص ما قبل الإنشاء أمر بدون أخطاء.",
  "المشاكل المفتوحة صفر، ومؤشر التكافؤ في المدى المقبول.",
  "نسخة معتمدة محفوظة في الأرشيف باسم النسخة.",
];

export default function GuidePage() {
  return (
    <div className={styles.page}>
      <aside className={styles.side} aria-label="روابط لوحة الإدارة">
        <Link className={styles.brand} href="/">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/assets/aitu-logo.png" alt="" width={44} height={44} />
          <span>
            <b>شؤون الامتحانات</b>
            <small>دليل التشغيل</small>
          </span>
        </Link>

        <Link className={styles.sideHome} href="/">
          <Icon name="arrow" size={16} />
          الجدول العام
        </Link>

        <nav className={styles.nav} aria-label="أقسام لوحة الإدارة">
          <Link className={styles.navItem} href="/#admin">
            <span className={styles.navIcon}>
              <Icon name="dashboard" size={17} />
            </span>
            نظرة عامة
          </Link>

          {GROUPS.map((group) => (
            <div className={styles.group} key={group.title}>
              <span className={styles.groupTitle}>{group.title}</span>
              {group.tabs.map((tab) => (
                <Link
                  className={styles.navItem}
                  key={tab.id}
                  href={`/#admin/${tab.id}`}
                >
                  <span className={styles.navIcon}>
                    <Icon name={tab.icon} size={17} />
                  </span>
                  {tab.label}
                </Link>
              ))}
            </div>
          ))}
        </nav>

        <div className={styles.sideFoot}>
          <Link className={styles.sideCta} href="/#admin">
            افتح لوحة الإدارة
            <Icon name="arrow" size={16} />
          </Link>
          <Link className={styles.sideLink} href="/signup">
            إنشاء حساب العميد
          </Link>
        </div>
      </aside>

      <div className={styles.mobileBar}>
        <Link className={styles.mobileBrand} href="/">
          <Icon name="arrow" size={16} />
          الجدول العام
        </Link>
        <div className={styles.mobileTabs}>
          <Link href="/#admin">نظرة عامة</Link>
          {GROUPS.flatMap((group) =>
            group.tabs.map((tab) => (
              <Link key={tab.id} href={`/#admin/${tab.id}`}>
                {tab.label}
              </Link>
            )),
          )}
        </div>
      </div>

      <main className={styles.main} id="main">
        <section className={styles.hero}>
          <div className={styles.heroGlow} aria-hidden="true" />
          <div className={styles.heroCopy}>
            <span className={styles.eyebrow}>
              <Icon name="spark" size={15} />
              دليل التشغيل
            </span>
            <h1>من البيانات إلى جدول منشور، في ست خطوات.</h1>
            <p>
              لوحة الإدارة بتعمل حاجتين: ترتّب الامتحانات على الأيام، وتوزّع
              المراقبات بعدالة على الأعضاء. الدليل ده بيمشّيك على الترتيب الصحيح،
              ويشرح كل شاشة ووظيفتها.
            </p>
            <div className={styles.heroActions}>
              <Link className={styles.primary} href="/#admin">
                ابدأ من لوحة الإدارة
                <Icon name="arrow" size={18} />
              </Link>
              <Link className={styles.ghost} href="/">
                شاهد الجدول العام
              </Link>
            </div>
            <dl className={styles.facts}>
              <div>
                <dt>٦</dt>
                <dd>خطوات للتشغيل</dd>
              </div>
              <div>
                <dt>١٧</dt>
                <dd>شاشة إدارة</dd>
              </div>
              <div>
                <dt>٢</dt>
                <dd>دقيقة لإنشاء الحساب</dd>
              </div>
            </dl>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="steps-title">
          <header className={styles.sectionHead}>
            <span className={styles.kicker}>المسار الكامل</span>
            <h2 id="steps-title">الست خطوات بالترتيب</h2>
            <p>
              كل خطوة بتفتح الشاشة الصح. لو خطوة ناقصة، الخطوة اللي بعدها هتشتكي
              — وده المقصود.
            </p>
          </header>

          <ol className={styles.steps}>
            {STEPS.map((step) => (
              <li className={styles.step} key={step.n}>
                <span className={styles.stepMark} aria-hidden="true">
                  {step.n}
                </span>
                <div className={styles.stepCard}>
                  <div className={styles.stepHead}>
                    <span className={styles.stepIcon}>
                      <Icon name={step.icon} size={20} />
                    </span>
                    <div>
                      <h3>{step.title}</h3>
                      <p className={styles.stepLead}>{step.lead}</p>
                    </div>
                  </div>
                  <p className={styles.stepBody}>{step.body}</p>
                  <div className={styles.stepLinks}>
                    <span>افتح:</span>
                    {step.tabs.map((tab) => (
                      <Link key={tab.id} href={`/#admin/${tab.id}`}>
                        {tab.label}
                        <Icon name="arrow" size={13} />
                      </Link>
                    ))}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className={styles.section} aria-labelledby="tabs-title">
          <header className={styles.sectionHead}>
            <span className={styles.kicker}>خريطة اللوحة</span>
            <h2 id="tabs-title">كل شاشة ووظيفتها</h2>
            <p>اللوحة مقسّمة خمس مجموعات، بنفس ترتيب الشريط الجانبي.</p>
          </header>

          <div className={styles.groups}>
            {GROUPS.map((group) => (
              <article className={styles.groupCard} key={group.title}>
                <h3>{group.title}</h3>
                <ul>
                  {group.tabs.map((tab) => (
                    <li key={tab.id}>
                      <Link href={`/#admin/${tab.id}`}>
                        <span className={styles.tabIcon}>
                          <Icon name={tab.icon} size={17} />
                        </span>
                        <span>
                          <b>{tab.label}</b>
                          <small>{tab.note}</small>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>

        <section className={styles.section} aria-labelledby="check-title">
          <div className={styles.checkGrid}>
            <div>
              <header className={styles.sectionHead}>
                <span className={styles.kicker}>قبل النشر</span>
                <h2 id="check-title">قائمة مراجعة سريعة</h2>
                <p>
                  عدّي على البنود دي قبل ما تعتمد التوزيع. تقدر تعلّم عليها هنا
                  كمسودة مراجعة.
                </p>
              </header>
              <ul className={styles.checklist}>
                {CHECKLIST.map((item, index) => (
                  <li key={item}>
                    <input type="checkbox" id={`check-${index}`} />
                    <label htmlFor={`check-${index}`}>
                      <span className={styles.box} aria-hidden="true">
                        <Icon name="check" size={12} />
                      </span>
                      {item}
                    </label>
                  </li>
                ))}
              </ul>
            </div>

            <aside className={styles.tipPanel}>
              <span className={styles.tipIcon}>
                <Icon name="shield" size={22} />
              </span>
              <h3>قاعدتان تحمياك</h3>
              <p>
                <b>القفل اليدوي:</b> أي تكليف تثبته في الجدول مش بيتغيّر في
                إعادة التوزيع.
              </p>
              <p>
                <b>الأرشيف:</b> الاعتماد بيحفظ نسخة ثابتة بالأسماء والتواريخ،
                فترجع لها لو احتجت.
              </p>
              <Link className={styles.tipLink} href="/#admin/archive">
                افتح الأرشيف
                <Icon name="arrow" size={15} />
              </Link>
            </aside>
          </div>
        </section>

        <section className={styles.finalCta}>
          <div>
            <h2>جاهز تبدأ؟</h2>
            <p>
              أنشئ حساب العميد، وبعدها امشي على الخطوات الست. الدليل موجود هنا في
              أي وقت من الشريط الجانبي.
            </p>
          </div>
          <div className={styles.finalActions}>
            <Link className={styles.primary} href="/signup">
              إنشاء حساب العميد
              <Icon name="arrow" size={18} />
            </Link>
            <Link className={styles.ghost} href="/#admin">
              عندي حساب
            </Link>
          </div>
        </section>

        <footer className={styles.foot}>
          <span>شؤون الامتحانات — جامعة أسيوط التكنولوجية الدولية</span>
          <span>
            <Link href="/">الجدول العام</Link>
            <Link href="/#admin">لوحة الإدارة</Link>
            <Link href="/signup">إنشاء حساب</Link>
          </span>
        </footer>
      </main>
    </div>
  );
}
