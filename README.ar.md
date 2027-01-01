<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/svg/logo-horizontal-tagline-dark.svg">
    <img src="brand/svg/logo-horizontal-tagline.svg" width="560" alt="OmpBuddy — البرمجة والعمل اليومي، مع رفيق مفتوح المصدر.">
  </picture>
</p>

<h1 align="center">OmpBuddy</h1>

<p align="center">وكيل برمجة مكتبي مفتوح المصدر مبني على omp — للبرمجة والعمل اليومي والمهام المكتبية.</p>

<p align="center"><a href="https://ompbuddy.atoken.tech">ompbuddy.atoken.tech</a> · <a href="https://github.com/Jayvinz/OmpBuddy/releases">الإصدارات</a></p>

<p align="center"><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.ru.md">Русский</a> · <strong>العربية</strong></p>

الإنجليزية هي النسخة الافتراضية والمرجعية لهذا المستند. قد تتأخر الترجمات عنها.

OmpBuddy هو إصدار مكتبي مفتوح المصدر من وكيل البرمجة [oh-my-pi](https://github.com/can1357/oh-my-pi) (`omp`). هو يضمّن مصدر omp مباشرةً داخل تطبيق Electron بوصفه نواة التنفيذ، لذلك لا يستدعي OmpBuddy أبدًا نسخة `omp` المثبتة محليًا ولا يقرأ `~/.omp` أو يكتب فيه. يعمل على Windows وmacOS وLinux ويتبنى مبدأ الأولوية المحلية: تبقى بيانات التطبيق وبيانات الاعتماد والجلسات على جهازك، بينما تُرسل طلبات النماذج فقط إلى المزوّدين الذين تهيّئهم.

صُمّم الواجهة لسير عمل سطح المكتب. فهي تحافظ على قدرات الوكيل بمستوى الطرفية وتضيف مساحة عمل للمستندات والملفات وGit والمهام اليومية. الواجهة متاحة بسبع لغات: الإنجليزية والصينية المبسطة والصينية التقليدية واليابانية والكورية والروسية والعربية (من اليمين إلى اليسار).

<p align="center">
  <img src="docs/assets/ompbuddy-main-window.png" alt="النافذة الرئيسية لـ OmpBuddy" width="860">
</p>

## المزايا

- **الجلسات ومساحات العمل** — إنشاء الجلسات واستئنافها وإعادة تسميتها وتثبيتها وحذفها؛ تنظيمها في مجموعات مساحات عمل؛ إعادة ترتيب المجموعات والعناصر المثبتة بالسحب والإفلات؛ نقل المهام بين المجموعات؛ تنفيذ إجراءات جماعية؛ البحث في جميع الجلسات والتنقل بينها بسرعة.
- **المحادثة والأدوات** — استجابات متدفقة وعرض عملية التفكير، وMarkdown مع تظليل الصيغة، ومرفقات الصور والملفات، وأسئلة لقطات الشاشة، واختيار النموذج ومستوى التفكير، وتفصيل استخدام السياق، ومطالبات الموافقة، وبطاقات أدوات حية، وحالة الهدف/الحلقة، ووضع طرفية CLI مدمج مضغوط يتضمن واجهة omp النصية (TUI).
- **منصة العمل الجانبية** — شجرة ملفات مساحة العمل ومعايناتها، وتغييرات Git (فروقات موحّدة/مقسّمة، تجهيز/إلغاء تجهيز/تجاهل/استعادة/حذف، commit، push)، وطرفيات متعددة، ومتصفح مدمج، ومحادثات جانبية مؤقتة.
- **Git وworktrees** — البحث عن الفروع، والفروع المحلية/البعيدة، والسحب (pull)، والتبديل بين الفروع مع حمايات ضد شجرة العمل المتسخة، وworktrees معزولة للمهام مع معاينة آمنة للتنظيف الجماعي.
- **مركز القدرات** — إدارة المهارات والخبراء (الوكلاء الفرعيين) وموصلات MCP من الشريط الجانبي. إنشاء التعريفات أو تحريرها، واستيراد المجلدات المحلية وملفات ZIP وحزم الخبراء وحزم إضافات الموصلات أو ملف `mcp.json` العادي؛ والتحقق قبل الحفظ، واختبار الموصلات مقابل التهيئة الفعلية، والاحتفاظ بنسخ احتياطية عند الاستبدال، ومراقبة التغييرات الخارجية، وإعادة تحميل المهارات/الخبراء عبر omp.
- **الأتمتة وسير العمل** — أتمتة لمرة واحدة وعلى فترات زمنية ومبنية على cron تشغّل أمرًا نصيًا (في جلسة جديدة أو معاد استخدامها) أو أمر shell، مع سجل التشغيل والإشعارات والمهلات واستعادة التشغيلات الفائتة؛ بالإضافة إلى عناصر التحكم في الهدف/الحلقة، ومركز الذاكرة، وأدوار النماذج، ونموذج مستشار.
- **النماذج والأذونات** — مزوّدو نماذج مخصصون يُعرضون إلى `models.yml`، وحقن متغيرات البيئة، والنموذج الافتراضي وأدوار النماذج، وأربعة أوضاع موافقة مرتبطة بـ omp، ومحرّر إعدادات omp كامل مع التحقق وإعادة التحميل.
- **محلي ومعزول** — نواة omp واحدة لكل مساحة عمل، ومجلدات تهيئة/ملفات تعريف معزولة، وكتابة ذرّية للإعدادات مع نسخ احتياطية، وعدم الوصول إلى ملف تعريف المضيف `~/.omp`.
- **المظهر واللغة** — سمات فاتحة وداكنة ووفق النظام وسمات مسماة؛ وسبع لغات للواجهة تشمل العربية من اليمين إلى اليسار.

## البدء السريع

المتطلبات:

- Node.js `>= 22.12` وnpm.
- Linux: `python3` و`make` و`g++` لبناء `node-pty` أثناء أول `npm install`.
- Git LFS اختياري: عندما تكون مخرجات LFS الخاصة بوقت التشغيل مفقودة، يقوم `npm run vendor:install` بتنزيل Bun وإضافة `pi_natives` الأصلية للمنصة الحالية من npm. على Windows، يذهب Bun المنزَّل إلى `vendor/runtime/bun/downloads/` حتى تبقى الملفات المتتبعة عبر LFS دون تغيير.

```bash
git lfs install && git lfs pull   # optional: fetch win32-x64 bun.exe and the native addon
npm install                       # first Linux install needs python3/make/g++ for node-pty
npm run vendor:install            # fetch the host runtime and install embedded omp dependencies
npm run dev                       # Vite + Electron development (debug variant)
npm run build:debug               # build debug variant into out/debug
npm run build:prod                # build production variant into out/prod
npm start                         # run out/debug (debug profile)
npm test                          # build debug electron and run unit tests
npm run package                   # build and package prod for the host platform into release/
```

يُنتج `npm run package` مجلدًا محمولًا للمنصة المضيفة في `release/OmpBuddy-<platform>-<arch>/` (على Windows `OmpBuddy.exe`، وعلى macOS `OmpBuddy.app`، وعلى Linux `OmpBuddy`) مع مثبّت أصلي (NSIS `.exe` لـ Windows، و`.dmg` لـ macOS، و`.deb` لـ Linux). كما تنشر CI الأرشيفات والمثبّتات لـ Windows وLinux وmacOS (يُبنى NSIS `.exe` لـ Windows و`.dmg` لمعماريّتي arm64 وx64 عبر الترجمة المتبادلة على مشغّل Linux)؛ راجع [الإصدارات](https://github.com/Jayvinz/OmpBuddy/releases).

## البيانات والعزل

| المجال | الموقع | ملاحظات |
| --- | --- | --- |
| omp المضيف | `~/.omp` | لا يُقرأ ولا يُكتب أبدًا |
| OmpBuddy debug | Windows: `%APPDATA%\OmpBuddy-debug` و`%LOCALAPPDATA%\OmpBuddy-debug\worktrees`؛ macOS: `~/Library/Application Support/OmpBuddy-debug`؛ Linux: `~/.config/OmpBuddy-debug` | `npm run dev` و`out/debug` و`npm start`؛ `PB_HOME` ينطبق فقط على البُنيات غير المحزّمة |
| OmpBuddy prod | Windows: `%APPDATA%\OmpBuddy` و`%LOCALAPPDATA%\OmpBuddy\worktrees`؛ macOS: `~/Library/Application Support/OmpBuddy`؛ Linux: `~/.config/OmpBuddy` | `out/prod` والبُنيات المحزّمة (دائمًا prod) |

- يحتوي كل ملف تعريف على `settings.json` و`omp/` (`PI_CONFIG_ROOT`) و`omp/agent/` (`PI_CODING_AGENT_DIR`) و`logs/`.
- تقع مساحات العمل الافتراضية تحت `~/OmpBuddy/workspaces` (prod) و`~/OmpBuddy-debug/workspaces` (debug).
- تتلقى النواة دائمًا `PI_CONFIG_ROOT=<profile>/omp` و`PI_CODING_AGENT_DIR=<profile>/omp/agent` و`PI_NO_PTY=1`. وتُزال متغيرات المضيف `PB_*` و`PI_*` و`OMP_*`، ولا يمكن لـ `settings.json` تجاوز المفاتيح المحجوزة.
- متغيرات `PB_*` (`PB_HOME` و`PB_DEFAULT_CWD` و`PB_BUN` و`PB_OMP_CLI` و`PB_DEV_URL`) تنطبق فقط على البُنيات غير المحزّمة. يتطلب `npm run start:prod` أن يكون `PB_HOME` مسارًا مطلقًا حتى لا يمسّ ملف التعريف الحقيقي الخاص بـ prod.

## البنية

```text
OmpBuddy (Electron 37 + React 18 + TypeScript + Vite 6)
├─ electron/main.ts            window, IPC surface, kernel registry
├─ electron/paths.ts           variant/profile/directory resolution
├─ electron/omp/kernel.ts      embedded omp process (RPC UI mode) and JSONL framing
├─ electron/sessions.ts        JSONL session scanner
├─ electron/capabilities.ts    skill/expert/connector discovery, transactional installs, watching
├─ electron/store.ts           settings.json → models.yml and kernel environment
├─ src/                        desktop renderer (sidebar, chat, CLI, right panel, settings)
└─ vendor/
   ├─ oh-my-pi/                embedded omp 19.8.16 source (MIT)
   └─ runtime/bun/bun.exe      Bun 1.5.0 runtime for the embedded omp kernel
```

تسلسل النواة هو: renderer ← preload IPC ← `OmpKernel` ← `bun vendor/oh-my-pi/packages/coding-agent/src/cli.ts --mode rpc-ui` ← omp JSONL RPC v2 (إعادة تجميع الأجزاء) ← أحداث تُدفع مرة أخرى إلى renderer.

التغيير الوحيد في مصدر omp المضمّن يجعل `getBaseConfigRoot()` في `vendor/oh-my-pi/packages/utils/src/dirs.ts` يحترم `PI_CONFIG_ROOT` المطلق، مما يُبقي كل نواة داخل ملف تعريف OmpBuddy.

## التهيئة والتوثيق

- [مرجع التهيئة](docs/configuration.ar.md) — تخطيط المجلدات، ومتغيرات البيئة، ومخطط `settings.json`، وتهيئة omp المضمّنة (`models.yml` و`config.yml` و`mcp.json` والمهارات/الوكلاء)، ومساحات العمل وworktrees، وإعداد البناء/الحزم، وثوابت الأمان في وقت التشغيل.
- الترجمات: [English](docs/configuration.md) · [简体中文](docs/configuration.zh-CN.md) · [繁體中文](docs/configuration.zh-TW.md) · [日本語](docs/configuration.ja.md) · [한국어](docs/configuration.ko.md) · [Русский](docs/configuration.ru.md) · [العربية](docs/configuration.ar.md)

مرجع سريع:

- **الإعدادات** — يخزّن `<profile>/settings.json` مساحات العمل واللغة والسمة والمزوّدين ومتغيرات البيئة ووضع الموافقة وحالة التثبيت/التجميع. تُكتب الإعدادات والملفات المولّدة ذرّيًا مع نسخ احتياطية حيث ينطبق ذلك.
- **المزوّدون المخصصون** — يُهيّؤون في Settings → Models & keys ويُعرضون إلى `<agentDir>/models.yml`؛ وتُجرى عملية تحقق عبر `omp models --json` قبل الحفظ. تُحقن متغيرات البيئة (مثل `DEEPSEEK_API_KEY=...`) في عملية النواة.
- **إعدادات omp** — يقرأ قسم إعدادات omp في مربع الحوار ويكتب `<agentDir>/config.yml` عبر سجل omp الخاص به، ويغطي كامل سطح `omp config list/get/set/reset`، مع البحث والتحقق وإعادة الضبط ومعالجة القيم المخفية. يبقى `approvalMode` متزامنًا مع `tools.approvalMode`.
- **القدرات** — توجد المهارات والوكلاء وخوادم MCP تحت `<agentDir>/skills/` و`<agentDir>/agents/` و`<agentDir>/mcp.json`؛ وتوجد بيانات العرض الوصفية في `<profile>/capabilities.json`. تبدأ الموصلات المستوردة معطّلة؛ وتُخزّن `env`/`headers` الخاصة بالموصل كنص عادي في `mcp.json`.
- **سلامة البيانات** — لا يقرأ التطبيق `~/.omp` أبدًا، ويُبقي عمليات النواة على مسارات معزولة، ويقيّد التنقل وقوائم `openPath` المسموحة، ويشحن CSP إنتاجيًا يُحقن في وقت البناء.

## القيود المعروفة

- الحزم هي مجلدات محمولة تُبنى للمنصة المضيفة باستخدام `@electron/packager`، وتُغلّف أيضًا كمثبّتات أصلية (NSIS `.exe` لكل مستخدم، و`.dmg` لـ macOS، و`.deb` لـ Linux). بُنيات macOS موقّعة وقتيًا (ad-hoc) وليست موثّقة (notarized).
- تعتمد حزم Linux على `node-pty/build/Release/pty.node` المبني أثناء `npm ci`؛ وتعتمد لقطات الشاشة على macOS/Linux على إذن تسجيل الشاشة في النظام وعلى جلسة سطح مكتب (قد تعود Wayland إلى `desktopCapturer` في Electron).
- مطالبات `form` في omp غير معروضة بعد؛ بينما `ask` مدعومة. إدخال الصوت (STT) غير موصول.
- مزايا WorkBuddy السحابية (سوق المهارات/الخبراء/الموصلات، والمزامنة والمشاركة السحابية، وفرق الخبراء، ومراجعة النشر، وفحص الأمان السحابي، وتفويض الموصلات من الخادم، والجداول/المهام السحابية، وموصلات WeCom/Feishu، وإضافات computer-use) غير مُعاد إنتاجها. يدعم مركز القدرات استيراد المجلدات/ملفات ZIP المحلية والتعريفات المخصصة، لا سوقًا بعيدًا؛ ولا يتوفر تدفق OAuth المحلي (استخدم رموز headers/env أو أكمل بيانات الاعتماد يدويًا بعد استيراد حزمة موصل)؛ وتدعم استيرادات الخبراء حزم الوكيل الواحد فقط (تُرفض فرق `members`)، وتُحفظ `hooks`/`bin` الخاصة بالحزمة دون تنفيذ، و"Ask only" تُطابق `/plan on` لجلسة جديدة.
- تعمل فحوص صحة الموصلات في مساعد Bun منفصل وتُبلّغ عن آخر نتيجة اختبار، لا عن الحالة الحية للنواة. تتطلب تغييرات الموصل إعادة تشغيل النواة؛ والمهمة قيد التشغيل تُعيد تشغيل النواة بعد انتهائها. وتُعاد تحميل المهارات/الخبراء عبر `/reload`.
- مصادر المهارات/الخبراء للقراءة فقط (المشروع، والإضافة، والمدمجة، ومجلدات الوكلاء الأخرى) يمكن تفعيلها أو تعطيلها دون تحريرها أو حذفها. تكتب مفاتيح تبديل المهارات/الخبراء مفاتيح تهيئة omp (`disabledExtensions`/`enabledExtensions`، و`task.disabledAgents`، و`skills.manualSkills`).
- لا تُرحَّل worktrees الموجودة في الموقع القديم `<profile>/worktrees` تلقائيًا؛ وتبقى الجلسات القديمة قابلة للفتح لكنها تُستبعد من التنظيف الجماعي، وتُظهر التشخيصات تحذيرًا.
- تستخدم الإضافة الأصلية على Windows حزمة npm الجاهزة `@oh-my-pi/pi-natives-win32-x64@19.8.16`. تتطلب إعادة بناء أجزاء Rust وجود Bun 1.5.0 (`bun --cwd=packages/natives run build`).

## الترخيص والإشعارات

- كود المشروع مرخّص بموجب MIT (راجع [`LICENSE`](LICENSE))؛ ومصدر omp المضمّن مرخّص بموجب MIT (راجع `vendor/oh-my-pi/LICENSE`) مع تسجيل التغييرات في `vendor/oh-my-pi/OMPBUDDY_VENDOR.md`.
- أسماء العلامات والشعارات والألوان وإرشادات النسخ موجودة في [`brand/README.md`](brand/README.md)؛ ويُفضَّل إعادة استخدام أصول العلامة مع إسناد CC BY 4.0.
- OmpBuddy مشروع مفتوح المصدر مستقل مبني على omp؛ وليس تابعًا لـ Stencil Labs أو Tencent WorkBuddy ولا معتمدًا منهما. لقد استُخدم WorkBuddy فقط كمرجع لتفاعلات الواجهة، ولا يحتوي هذا المشروع على أي كود أو أصول من WorkBuddy.
