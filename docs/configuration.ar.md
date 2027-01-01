# مرجع تهيئة OmpBuddy

[← العودة إلى README](../README.ar.md)

<p><a href="configuration.md">English</a> · <a href="configuration.zh-CN.md">简体中文</a> · <a href="configuration.zh-TW.md">繁體中文</a> · <a href="configuration.ja.md">日本語</a> · <a href="configuration.ko.md">한국어</a> · <a href="configuration.ru.md">Русский</a> · <strong>العربية</strong></p>

الإنجليزية هي النسخة الافتراضية والمرجعية لهذا المستند. قد تتأخر الترجمات عنها.

يسرد هذا المستند كل سطح تهيئة يستخدمه OmpBuddy: تخطيط المجلدات، ومتغيرات البيئة، ومخططات ملفات التهيئة، وتهيئة نواة omp المضمّنة، وقواعد مساحات العمل وworktrees، وتهيئة البناء/الحزم. و`electron/paths.ts` هو مصدر الحقيقة لتحليل المسارات.

## 1. ثلاثة مجالات معزولة

| المجال | الجذر | ملاحظات |
| --- | --- | --- |
| omp المضيف | `%USERPROFILE%\.omp` (`~/.omp`) | لا يُقرأ ولا يُكتب أبدًا؛ عمليات النواة معزولة عبر `PI_CONFIG_ROOT` |
| OmpBuddy debug | `%APPDATA%\OmpBuddy-debug` + `%LOCALAPPDATA%\OmpBuddy-debug\worktrees` | `npm run dev` و`out/debug` و`npm start` |
| OmpBuddy prod | `%APPDATA%\OmpBuddy` + `%LOCALAPPDATA%\OmpBuddy\worktrees` | `out/prod` والبُنيات المحزّمة؛ الوضع المحزّم دائمًا prod |

تحليل variant (`resolveVariant`):

1. `app.isPackaged === true` ← `prod`؛
2. وإلا اقرأ `<bundleDir>/variant.json` (`out/<variant>/variant.json`)؛ الملف المفقود أو غير الصالح يُجهض العملية بخطأ.

تتجاهل التطبيقات المحزّمة `OB_HOME` و`OB_DEFAULT_CWD` و`OB_BUN` و`OB_OMP_CLI` و`OB_DEV_URL`، وتستخدم دائمًا ملف تعريف prod الحقيقي.

## 2. تخطيط المجلدات (داخل كل ملف تعريف)

| المسار | المالك | المحتويات |
| --- | --- | --- |
| `<profile>/settings.json` | OmpBuddy | التهيئة الرئيسية، راجع القسم 5 |
| `<profile>/settings.json.bak` | OmpBuddy | آخر تهيئة حُفظت بنجاح (احتياطي بأفضل جهد عند فشل القراءة) |
| `<profile>/last-good.json` | OmpBuddy | لقطة آخر تهيئة نماذج/بيئة عاملة قبل التغيير؛ تُمسح بعد بدء ناجح للنواة، وتُستخدم فقط لاسترجاع عمليات الحفظ غير المُتحقق منها عبر عمليات إعادة التشغيل |
| `<profile>/settings.json.corrupt-*` | OmpBuddy | الملف الرئيسي المحفوظ غير القابل للتحليل حتى لا تحوّه القيم الافتراضية بصمت |
| `<profile>/session-status.json` | OmpBuddy | حالة تشغيل الجلسة، راجع القسم 5.4 |
| `<profile>/sessions-meta.json` | OmpBuddy | بيانات تجميع الجلسات وworktree الوصفية، راجع القسم 5.5 |
| `<profile>/automations.json` | OmpBuddy | تعريفات الأتمتة وسجل التشغيل (`{version:1, automations, runs}`؛ حتى 100 تشغيل لكل أتمتة، والمخرجات مقطوعة إلى 4000 حرف)؛ عند التلف يُعاد تسميته إلى `.corrupt-<ts>` ويُبدأ فارغًا |
| `<profile>/logs/kernel.log` | OmpBuddy | سجل stderr الخاص بالنواة للإلحاق فقط |
| `<profile>/omp/` | omp | `PI_CONFIG_ROOT` |
| `<profile>/omp/agent/` | omp | `PI_CODING_AGENT_DIR` |
| `<profile>/omp/agent/models.yml` | مولّد بواسطة OmpBuddy | مزوّدو نماذج مخصصون، راجع القسم 6.1 |
| `<profile>/omp/agent/config.yml` | omp | إعدادات omp، راجع القسم 6.2 |
| `<profile>/omp/agent/mcp.json` | المستخدم/omp | خوادم MCP (`mcpServers` مع تجاوزات `disabledServers`/`enabledServers`)، راجع القسم 6.3 |
| `<profile>/omp/agent/agents/*.md` | المستخدم/omp | تعريفات الوكلاء الفرعيين/الخبراء المُجسّدة، راجع القسم 6.4 |
| `<profile>/omp/agent/skills/` | المستخدم/omp | مجلدات المهارات، راجع القسم 6.4 |
| `<profile>/omp/agent/experts/<id>/` | OmpBuddy | نسخة حزمة الخبير القياسية (`plugin.json`، والوكلاء، والأصول، والمهارات)، راجع القسم 6.4 |
| `<profile>/omp/agent/.ompbuddy-tmp/` | OmpBuddy | مجلد معاملات تثبيت القدرات: يكتب `journal.json` قبل كل إعادة تسمية، ويكتب علامة `committed` عند النجاح، ثم ينظّف؛ وعند البدء يسترجع المعاملات غير المكتملة من السجل ويزيل المتبقيات |
| `<profile>/capabilities.json` | OmpBuddy | بيانات العرض الوصفية للقدرات (حقول عرض الخبير، `ownedSkills`، وأوصاف الموصلات وتلميحات المصادقة)؛ يُتجاهل ويُعاد توليده إن تلف |
| `<profile>/capability-assets/` | OmpBuddy | صور الخبراء الرمزية (≥512 كيبي بايت، تُعاد عبر IPC كعناوين data) |
| `<profile>/capability-packages/` | OmpBuddy | نسخ من حزم إضافات الموصلات المستوردة (من أجل الأوامر النسبية وتحليل `${PLUGIN_ROOT}`) |
| `<profile>/capability-data/<id>/` | OmpBuddy | مجلد بيانات `${PLUGIN_DATA}` الخاص بالموصل |
| `<profile>/omp/agent/sessions/**/*.jsonl` | omp | سجلات الجلسات (يقرؤها OmpBuddy للقراءة فقط ويعيد كتابة العناوين) |
| `<profile>/{Cache,Local Storage,IndexedDB,...}` | Electron | تخزين الـ renderer؛ يشير `userData` و`sessionData` كلاهما إلى `<profile>` |
| `%LOCALAPPDATA%\<profile>\worktrees\` | OmpBuddy | worktrees مهام Git (غير متزامنة مع الإعدادات المتجولة) |
| `%USERPROFILE%\<profile>\workspaces\` | OmpBuddy | مساحة العمل الافتراضية وجذر المجموعات الجديدة |

`<profile>` هو `OmpBuddy` في prod و`OmpBuddy-debug` في debug.

الموقع القديم: إذا وُجد `<profile>/worktrees` فلن يُرحَّل تلقائيًا؛ وتبقى الجلسات القديمة قابلة للفتح بالمسار المطلق، لكنها لا تُدرج في قائمة التنظيف الجماعي تحت جذر worktree الجديد، وتُبلغ صفحة التشخيصات بتحذير.

مساحة العمل الافتراضية: `<workspaceRoot>` (`~/OmpBuddy/workspaces` في prod، و`~/OmpBuddy-debug/workspaces` في debug). عندما يساوي `defaultWorkspace` في `settings.json` مساحة العمل الافتراضية المُدارة، يُنشأ المجلد عند البدء؛ أما مساحات العمل التي يختارها المستخدم فلا تُنشأ تلقائيًا.

## 3. متغيرات البيئة

### 3.1 متغيرات التطبيق (البُنيات غير المحزّمة فقط)

| المتغير | الافتراضي | الوصف |
| --- | --- | --- |
| `OB_HOME` | — | مسار مطلق. يتجاوز كل مجلدات وقت التشغيل: يصبح `<OB_HOME>` هو userData، مع `omp/` و`logs/` و`worktrees/` و`workspaces/` تحته. تُتجاهل المسارات النسبية مع تحذير |
| `OB_DEFAULT_CWD` | `<workspaceRoot>` | مسار مطلق؛ يتجاوز مساحة العمل الافتراضية. تُتجاهل المسارات النسبية مع تحذير |
| `OB_BUN` | `<repo>/vendor/runtime/bun/bun.exe` (على Windows يعود إلى `vendor/runtime/bun/downloads/<platform>-<arch>/bun.exe` عند غيابه) | يتجاوز ملف Bun التنفيذي للبُنيات غير المحزّمة |
| `OB_OMP_CLI` | `<repo>/vendor/oh-my-pi/packages/coding-agent/src/cli.ts` | يتجاوز مدخل CLI الخاص بـ omp للبُنيات غير المحزّمة |
| `OB_DEV_URL` | — | عنوان URL لخادم التطوير؛ يُحترم فقط عندما يكون `OB_DEV=1` ويستخدم العنوان `http:` مع مضيف حلقي (`localhost` أو `127.0.0.1` أو `[::1]`) |
| `OB_DEV` | — | يُحقن كـ `1` بواسطة `scripts/dev.mjs`؛ وبدونه يُتجاهل `OB_DEV_URL` |

بيئة النظام التي يقرؤها التطبيق: `APPDATA` (عبر `app.getPath("appData")`)، و`LOCALAPPDATA` (جذر worktree؛ يعود إلى `<profile>/worktrees` عند غيابه أو كونه نسبيًا)، و`USERPROFILE` (عبر `os.homedir()`). لا تُمرَّر متغيرات `OB_*` أبدًا إلى عمليات النواة الفرعية.

### 3.2 بيئة سكربت البناء

| المتغير | القيمة | الوصف |
| --- | --- | --- |
| `OB_BUILD_VARIANT` | `debug` / `prod` | يمرّره `scripts/build.mjs` إلى Vite لاختيار `out/<variant>/renderer`؛ وهو مفصول عن `mode` في Vite (دلالات production دائمًا) |
| `ELECTRON_GET_USE_PROXY` | أي قيمة | ليس إعدادًا للتطبيق؛ تستخدمه حزمة Electron لجلب مجموعات التحقق (checksums) عند تقييد الشبكة (مع `HTTPS_PROXY`) |

### 3.3 بيئة عملية النواة الفرعية (`buildKernelEnv`)

ترتيب الإنشاء:

1. انسخ بيئة عملية المضيف وأزل كل `OB_*` و`PI_*` و`OMP_*`، إضافةً إلى `ELECTRON_RUN_AS_NODE` و`NODE_OPTIONS`؛
2. اضبط `NO_COLOR=1` و`FORCE_COLOR=0`؛
3. ادمج الحقل `env` من `settings.json` (المفاتيح الصالحة: `^[A-Za-z_][A-Za-z0-9_]*$`؛ تُسقط `OB_*` والمفاتيح المحجوزة؛ لا تُحفظ القيم الفارغة؛ وتُحفظ القيم كما هي دون قص)؛
4. افرض متغيرات العزل.

المفاتيح المحجوزة (تُزال من بيئة المضيف، وتُرفض عند حفظ `settings.json`، وأخيرًا تُستبدل للنواة):

| المفتاح | القيمة |
| --- | --- |
| `PI_CONFIG_ROOT` | `<profile>/omp` |
| `PI_CODING_AGENT_DIR` | `<profile>/omp/agent` |
| `PI_NO_PTY` | `1` |
| `PI_CONFIG_DIR` | غير مضبوط (يمنع تغيير اسم مجلد تهيئة omp الافتراضي) |
| `PI_PROFILE` / `OMP_PROFILE` | غير مضبوط (يمنع omp من التبديل إلى `<PI_CONFIG_ROOT>/profiles/<name>`، وهو ما قد يكسر مجلد الوكيل المفترض) |
| `NODE_OPTIONS` / `ELECTRON_RUN_AS_NODE` | غير مضبوط (يمنع حقن خيارات وقت التشغيل) |

تنطبق قواعد البيئة نفسها على عمليات النواة الفرعية ومساعد إعدادات omp (`settings-helper`).

## 4. وسائط إطلاق النواة (تهيئة ثابتة)

`bun <omp-cli> --mode rpc-ui [--model <defaultModel>] [--approval-mode <approvalMode>]`، مع المسار المطلق لمساحة العمل كمجلد عمل و`windowsHide: true`.

- البروتوكول: omp JSONL RPC v2 (إعادة تجميع `rpc_chunk`، محدودة بـ `maxReassembledFrameBytes` المعلن في إطار الجاهزية، والافتراضي 64 MiB).
- المهلات: بدء النواة 90 ثانية؛ طلبات RPC العادية 60 ثانية؛ طلبات IPC 90 ثانية؛ `get_available_models` 120 ثانية؛ مساعد إعدادات omp 60 ثانية.
- قيم `--approval-mode`: `yolo` (وصول كامل)، و`write` (الأذونات الافتراضية)، و`always-ask` (السؤال قبل الكتابات والأوامر)، و`always-ask-cached` (الموافقات المتذكّرة). القيم المفقودة أو غير الصالحة تعود إلى `write`. تغيير `settings.json.approvalMode` يكتب أيضًا `tools.approvalMode` في omp، ويملأ البدء القيمة العامة المفقودة أو غير المتسقة؛ وقراءة إعدادات omp بلا آثار كتابة جانبية.
- عملية نواة واحدة لكل مساحة عمل؛ وتُوحَّد مفاتيح النواة إلى مسارات بأحرف صغيرة على win32.

## 5. ملفات تهيئة OmpBuddy

كل عمليات الكتابة ذرّية: اكتب ملفًا مؤقتًا فريدًا، ثم `fsync`، ثم أعد التسمية؛ وعند الفشل يُستبدل الهدف مباشرةً حيث يلزم. إضافةً إلى ذلك يحافظ `settings.json` على `.bak` (بأفضل جهد). إذا فشلت كتابة `settings.json` أو `models.yml`، يُسترجَع `settings.json` وتُعاد رسالة خطأ. وإذا تلف الملف الرئيسي و`.bak` معًا، يُحفظ الملف الرئيسي باسم `settings.json.corrupt-*`، وتُستخدم القيم الافتراضية، وتعرض صفحة الإعدادات `appInfo.settingsRecoveryWarning`.

### 5.1 `<profile>/settings.json`

| الحقل | النوع | الافتراضي/القواعد |
| --- | --- | --- |
| `version` | `1` | ثابت عند 1 |
| `language` | `"zh-CN" \| "zh-TW" \| "en" \| "ja" \| "ko" \| "ru" \| "ar"` | لغة الواجهة. تُسقط القيم غير الصالحة وتُستخدم لغة النظام؛ وملفات الإعدادات التي أُنشئت قبل وجود المفتاح تبقى على `zh-CN` |
| `theme` | `string` | واحدة من `light` و`dark` و`system` و`bamboo-mist` و`warm-paper` و`sea-salt` و`deep-sea`؛ القيم غير الصالحة تُوحَّد إلى `light` |
| `workspaces` | `string[]` | مسارات مطلقة مقصوصة فقط؛ تُزال التكرارات بحساسية غير حرفية على Windows؛ وتعود إلى مساحة العمل الافتراضية عند الفراغ |
| `workspaceNames` | `Record<string,string>` | المفاتيح مسارات مساحات عمل مسجّلة (محلولة)، والقيم أسماء عرض غير فارغة مقصوصة؛ تُسقط الإدخالات غير الصالحة |
| `pinnedItems` | `{kind:"session"\|"group", id:string}[]` | معرّفات المجموعات تُحلّ إلى مسارات مطلقة ويجب أن توجد في `workspaces`؛ وتُزال التكرارات حسب `kind+id` (معرّفات المجموعات غير حساسة لحالة الأحرف) |
| `groupSortMode` | `"updatedAt" \| "manual"` | أي قيمة غير `manual` تصبح `updatedAt` |
| `groupOrder` | `string[]` | يُبقي فقط مساحات العمل المسجّلة؛ وتُضاف مساحات العمل غير المدرجة بترتيب `workspaces` |
| `defaultWorkspace` | `string?` | مسار مطلق محلول؛ يُطابق دون حساسية لحالة الأحرف على Windows؛ ويعود إلى `workspaces[0]` عند غيابه أو عدم تسجيله |
| `defaultModel` | `string?` | للتوافق القديم فقط: يُرحَّل مرة واحدة عند البدء إلى `modelRoles.default` في `<agentDir>/config.yml`، ثم يُمسح؛ ولم تعد النواة تتلقى `--model` من هذا الحقل |
| `approvalMode` | `"yolo" \| "write" \| "always-ask" \| "always-ask-cached"` | يعود إلى `write`؛ القيم غير الصالحة تعود إلى `write`؛ ويُمرَّر كـ `--approval-mode` |
| `thinkingLevel` | `string?` | القيم المقبولة: `off` و`minimal` و`low` و`medium` و`high` و`xhigh` و`max` و`persistent` و`inherit`؛ و`auto` يُعامل كغير مضبوط |
| `providers` | `CustomProvider[]` | راجع القسم 5.2 |
| `env` | `Record<string,string>` | متغيرات بيئة مخصصة؛ تُرفض المفاتيح المحجوزة عند الحفظ (القسم 3.3)؛ وتُسقط `OB_*` عند الحقن في النواة |

### 5.2 `providers[]` (`CustomProvider`)

| الحقل | النوع | الافتراضي/القواعد |
| --- | --- | --- |
| `id` | `string` | مطلوب؛ يُتحقق منه عند الحفظ مقابل `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` ويجب أن يكون فريدًا دون حساسية لحالة الأحرف؛ ويجوز أن يطابق معرّف مزوّد مدمج لتجاوز تهيئته |
| `name` | `string?` | تسمية عرض OmpBuddy فقط؛ لا تُكتب إلى `models.yml` |
| `api` | `string?` | يعود إلى `openai-completions` عند تعريف `models` أو `type`؛ ويُحذف في إدخالات التجاوز فقط |
| `type` | `string?` | نوع نقطة نهاية المزوّد الأصلي (محرك الخدمة، مثل `ollama` أو `lm-studio`) |
| `baseUrl` | `string?` | مطلوب عند تعريف `models`؛ اختياري في إدخالات التجاوز فقط |
| `apiKey` | `string?` | قيمة `apiKey` الأصلية: نص حرفي، أو اسم متغير بيئة (مطابقة كاملة للنص، يحلّها omp في وقت التشغيل)، أو `!command` |
| `auth` | `"apiKey" \| "none" \| "oauth"`? | `auth` الأصلية؛ و`none` لا يتطلب مفتاحًا |
| `headers` | `Record<string,string>`? | `headers` الأصلية |
| `discovery` | `{type, timeoutMs?, injectV1?, advertisedReasoning?}`? | `discovery` الأصلية (تعداد النوع يتبع مخطط omp) |
| `modelOverrides` / `compat` / `extra` | `object?` | حقول أصلية تُمرَّر كما هي (`extra` يحمل حقول ProviderConfig الأخرى) |
| `models` | `CustomModelConfig[]` | قد تكون فارغة (تعتمد على الاكتشاف أو تهيئة التجاوز) |

`CustomModelConfig`: `id`، و`name` (يعود إلى `id`)، و`reasoning` (الافتراضي `true`)، و`input` (`text|image|audio|video`، الافتراضي `["text","image"]`)، و`contextWindow` (الافتراضي `128000`)، و`maxTokens` (الافتراضي `16384`)، و`cost`، و`compat`، و`imageCountBudget`، و`kind`، و`extra` (حقول النموذج الأصلية الأخرى تُمرَّر كما هي). عند الحفظ، يجب أن يكون `id` للنموذج غير فارغ، وألا يحتوي أي فراغات، وأن يكون فريدًا داخل المزوّد.

قبل التوحيد (normalization)، يشغّل `settings:save` الدالة `validateSettingsInput`: يرفض معرّفات مزوّدين غير صالحة/مكررة، ومعرّفات نماذج غير صالحة/مكررة، ومستويات تفكير غير مدعومة، وأسماء متغيرات بيئة غير صالحة أو محجوزة. ثم يُتحقق من `providers` و`env` المرشحين باستخدام `omp models --json` الأصلي (راجع `electron/omp/models.ts`).

### 5.3 `<agentDir>/models.yml` (ملف مولّد)

يُعرض من `settings.json.providers` ويُعاد كتابته عند كل حفظ للإعدادات وعند البدء؛ ويُحذف عند عدم وجود مزوّدين. يذكر تعليق الترويسة أن الملف مولّد بواسطة OmpBuddy وأن التعديلات اليدوية ستُستبدل. تستخدم سلاسل YAML تهريب علامات التنصيص المزدوجة بنمط JSON. البنية:

```yaml
providers:
  "<provider.id>":
    type: "<type>"            # optional
    baseUrl: "<baseUrl>"
    api: "openai-completions"
    apiKey: "DEEPSEEK_API_KEY" # literal / env var name / !command
    auth: "none"               # apiKey | none | oauth (optional)
    headers: {"X-Title":"OmpBuddy"}
    discovery: {"type":"ollama"}   # optional
    compat: {...}
    modelOverrides: {...}
    models:                    # optional (discovery / override entries)
      - id: "<id>"
        name: "<name>"
        reasoning: true|false
        input: ["text","image"]
        contextWindow: 128000
        maxTokens: 16384
```

قبل الحفظ، تعرض العملية الرئيسية `providers` المرشحين في `PI_CODING_AGENT_DIR` مؤقت، وتشغّل `omp models --json` الأصلي مع `env` المرشح، وتمنع الحفظ عند ظهور تحذيرات مثل `models.yml validation failed`. قبل تغييرات النماذج/البيئة، تُكتب التهيئة السابقة إلى `<profile>/last-good.json` وتُنسخ احتياطيًا تحت `<profile>/backups/models/` (يُحتفظ بـ 10 نسخ). إذا فشل بدء النواة بخطأ يشير إلى models.yml/تهيئة المزوّد، يسترجع OmpBuddy باستخدام اللقطة في الذاكرة أولًا، وإلا `last-good.json` (أخطاء `config.yml` لا تسترجع الإعدادات)؛ وبدء نواة ناجح يمسح `last-good.json`. تُتحقق حالة تفعيل/تعطيل المزوّد وإعدادات omp معًا عبر `omp-settings:validate` قبل تثبيتها في `disabledProviders` في `config.yml`؛ ويُكتب النموذج الافتراضي إلى `modelRoles.default` عبر إجراء مساعد واحد `model-role` يستدعي `setModelRole` في omp. تستخدم اختبارات اتصال النموذج `providers` و`env` المسودتين، ومساحة العمل الحالية، ووضع بيانات الاعتماد المختار.

### 5.4 `<profile>/session-status.json`

```json
{
  "version": 1,
  "sessions": {
    "<sessionId>": { "status": "working|completed|failed|pending|planning", "updatedAt": 0, "reason": "…" }
  }
}
```

عند التحميل، تُعاد كتابة حالات `working` / `pending` / `planning` المتبقية إلى `failed` مع `reason: "interrupted"`. الملف المفقود أو التالف يبدأ بحالة فارغة.

### 5.5 `<profile>/sessions-meta.json`

`Record<sessionId, SessionMetaEntry>`:

| الحقل | الوصف |
| --- | --- |
| `sessionId` | المفتاح الأساسي (سلسلة غير فارغة مقصوصة) |
| `groupCwd` | المسار المطلق لمجموعة مساحة العمل التي تنتمي إليها المهمة؛ السلسلة الفارغة تزيلها صراحةً من المجموعة |
| `worktree` | اختياري: `{ path, branch, baseBranch, repoCwd, baseRef? }`؛ كل المسارات تستخدم `path.resolve` |
| `createdAt` | طابع زمني بالمللي ثانية |

يقرأ الملف القديم `<profile>/session-worktrees.json` للتوافق فقط عندما يكون `sessions-meta.json` مفقودًا أو تالفًا. عمليات الكتابة متسلسلة (قائمة انتظار داخل العملية) وتُستبدل ذرّيًا.

### 5.6 السجلات

`<profile>/logs/kernel.log`: سجل stderr الخاص بالنواة للإلحاق فقط (يحمل stdout بروتوكول RPC ولا يُكتب إلى القرص أبدًا).

## 6. تهيئة نواة omp المضمّنة

تعيش تهيئة omp في `<profile>/omp/agent` (وليس `~/.omp` أبدًا). يعدّل OmpBuddy ملفًا واحدًا من ملفات omp المضمّنة: `getBaseConfigRoot()` في `vendor/oh-my-pi/packages/utils/src/dirs.ts` تحترم `PI_CONFIG_ROOT` المطلق.

### 6.1 `models.yml`

راجع القسم 5.3؛ يُحمَّل عبر محمّل تهيئة النماذج الخاص بـ omp.

### 6.2 `config.yml`

تهيئة omp الأصلية التي يديرها سجل إعدادات omp، وتغطي كل مفتاح يدعمه `omp config list/get/set/reset` (يجمعها قسم إعدادات omp في مربع الحوار في: المظهر/النموذج/التفاعل/السياق/الذاكرة/الملفات/الطرفية/الأدوات/المهام/المزوّدون/المتقدّم).

- نقطة دخول القراءة/الكتابة: مربع حوار الإعدادات ← إعدادات omp؛ يستخدم OmpBuddy المساعد `settings-helper` لاستدعاء سجل omp من أجل التحقق والتوحيد وإعادة الضبط وإخفاء الأسرار.
- مصفوفة أدوار النموذج ومفتاح المستشار: مربع حوار الإعدادات ← Models & keys يقرأ ويكتب `modelRoles` و`advisor.enabled` في `config.yml` مباشرةً (لا حقول تخزين جديدة في OmpBuddy؛ وما زال الصف `default` يمرّ عبر `onSaveDefaultModel`).
- مفتاح المزامنة ثنائي الاتجاه: `tools.approvalMode` ↔ `settings.json.approvalMode` (يُزامن عند حفظ الإعدادات/تطبيق إعدادات omp، ويُصلَح عند البدء إن كان مفقودًا أو غير متسق؛ وقراءة القائمة لا تكتب إلى القرص).
- قبل الحفظ، يتحقق إجراء `validate` في `settings-helper` من كل مفتاح معلّق في الذاكرة (بلا كتابات وبلا إرجاع لقطة كاملة)، ثم يكتب الدفعة ذرّيًا.
- تعرض الصفوف الفروقات بين القيم `effective` والقيم العامة، إضافةً إلى تلميحات تجاوزات المشروع/البيئة.
- تتسبب التغييرات في إعادة تحميل النواة/إعادة تشغيلها حسب الحاجة (تُعيد OmpBuddy تشغيل المفاتيح التي تتطلب إعادة تشغيل مثل `tools.approvalMode`؛ وتُعاد أدوار النماذج والمستشار التحميل عبر مراقب التهيئة).

### 6.3 `mcp.json` والموصلات

```json
{
  "$schema": "… (optional)",
  "mcpServers": {
    "<name>": {
      "type": "stdio | http | sse",
      "command": "…", "args": ["…"], "cwd": "…", "env": { "KEY": "VALUE" },
      "url": "…", "headers": { "KEY": "VALUE" },
      "enabled": true
    }
  },
  "disabledServers": ["…"],
  "enabledServers": ["…"]
}
```

يقع في `<agentDir>/mcp.json`. يتبع التفعيل الفعلي قواعد omp: `disabledServers` يفوز دائمًا؛ ويمكن لـ `enabledServers` تجاوز `enabled:false` في إدخال ما. عندما يكتب مركز القدرات هذا الملف:

- مطابقة التحقق من الاسم تطابق omp: `^[a-zA-Z0-9_.:-]+(?: [a-zA-Z0-9_.:-]+)*$`، وبطول ≤100 حرف؛ يتطلب stdio وجود `command`، ويتطلب http/sse وجود `url`، ولا يجوز ضبط `command` و`url` معًا.
- التفعيل/التعطيل يحدّث كلاً من الحقل `enabled` في الإدخال و`disabledServers`/`enabledServers`، مع الحفاظ على الحقول غير المعروفة والخوادم الأخرى و`$schema`.
- تُخزّن `env`/`headers` كنص عادي؛ وتعرض الواجهة المفاتيح فقط، ولا تعرض القيم أبدًا.
- تبدأ الموصلات المستوردة (`mcp.json` عادي، أو مجلد، أو حزمة إضافة موصل WorkBuddy) بـ `enabled:false` ولا تُضاف إلى `enabledServers`؛ ويجب على المستخدم تأكيد تفعيلها. وتحلّ `command`/`cwd` النسبية في حزمة الإضافة إلى `<profile>/capability-packages/connector-<id>/`، ويُوسَّع `${PLUGIN_ROOT}`/`${PLUGIN_DATA}` وفقًا لذلك، وتُثبَّت `skills/` في `<agentDir>/skills/` مع تسجيل الملكية.
- تتسبب تغييرات الموصل في إعادة تشغيل النواة؛ وإذا كانت مهمة قيد التشغيل، تُعاد إعادة التشغيل بعد انتهاء المهمة، أو يمكن للمستخدم النقر على "إعادة تشغيل النواة للتطبيق" في مركز القدرات.
- تحرير موصل يستبدل فقط الحقول التي تملكها الاستمارة (`type/command/args/cwd/env/url/headers/enabled`)؛ وتُحفظ الحقول الأخرى غير المعروفة في الإدخال (مثل `timeout`) والحقول غير المعروفة في المستوى الأعلى.
- فحص الصحة: يستخدم `mcp-test` عملية مساعد Bun منفصلة للاتصال بالتهيئة الحالية وسرد الأدوات (مهلة 45 ثانية)، ويعيد نتائج منظمة للنجاح/الفشل/الحاجة إلى المصادقة. وهو لا يعكس الحالة الحية للنواة. قبل أول اختبار stdio تعرض الواجهة الأمر/الوسائط/مجلد العمل/مفاتيح متغيرات البيئة الدقيقة وتطلب التأكيد؛ وبعد تغيير التهيئة يُطلب التأكيد مرة أخرى.

### 6.4 `agents/*.md` و`skills/` وحزم الخبراء

- `<agentDir>/agents/*.md`: تعريفات الوكلاء الفرعيين/الخبراء في omp (الترويسة `name`/`description`، ومخطط omp الكامل). لا يعرض مركز القدرات إلا الإدخالات التي اكتشفها omp فعليًا؛ والإدخالات من المجلدات المدمجة/المشروع/الخارجية تُعلَّم للقراءة فقط ويمكن تفعيلها أو تعطيلها فقط.
- `<agentDir>/skills/<slug>/SKILL.md`: مجلد مهارة يحمّله مزوّد omp الأصلي؛ ويجب أن تتضمن الترويسة على الأقل `name` و`description`، ويتحقق مساعد Bun منه بمحلّل omp قبل الحفظ أو الاستيراد.
- تدعم استيرادات الخبراء: ملف `.md` واحدًا، أو مجلدًا/ملف ZIP يحتوي `.codebuddy-plugin/plugin.json` (أو `plugin.json`)، أو مجلدًا/ZIP يحتوي ملف `.md` واحدًا بالضبط. تُرفض فرق الخبراء `members` والحزم متعددة الوكلاء بـ `UNSUPPORTED:`.
- تُخزّن نسخة حزمة الخبير القياسية تحت `<agentDir>/experts/<id>/`؛ ويُجسَّد تعريف الوكيل في `<agentDir>/agents/<name>.md`، وتُعاد كتابة المسارات النسبية في متنه التي توجد في الحزمة (مثل `assets/guide.md`) إلى مسارات تثبيت مطلقة (كما تُوسَّع `${OMP_PLUGIN_ROOT}`/`${CLAUDE_PLUGIN_ROOT}`/`${PLUGIN_ROOT}`/`${PLUGIN_DATA}`)؛ وتُثبَّت `skills/` في الحزمة إلى `<agentDir>/skills/` وتُسجَّل في `ownedSkills` في `capabilities.json`. حذف خبير يزيل الملف المُجسَّد ونسخة الحزمة والمهارات المملوكة غير المشار إليها من خبير/موصل آخر.
- مفاتيح التبديل: تعطيل مهارة يضيف `skill:<name>` إلى `disabledExtensions` (ويزيله من `enabledExtensions`)؛ و"الاستدعاء اليدوي فقط" يكتب `skills.manualSkills`؛ وتعطيل خبير يكتب `task.disabledAgents`. تمرّ كلها عبر مساعد إعدادات omp لقراءة/كتابة `<agentDir>/config.yml`؛ ويعيد مراقب إعدادات النواة تحميل التهيئة، وتحدّث الجلسات المهارات/الوكلاء عبر `/reload`.
- يستخدم مركز القدرات `fs.watch` على `skills/` و`agents/` و`experts/` و`mcp.json` و`capabilities.json` (تأخير 300 مللي ثانية) لدفع `ompbuddy:capabilities:changed` وتحديث القائمة بعد التغييرات الخارجية.
- تمرّ كل عمليات تثبيت/إزالة المجلدات عبر معاملات في `<agentDir>/.ompbuddy-tmp/`: التحقق في مساحة تخزين مؤقتة على المجلد نفسه، ونسخ الهدف احتياطيًا، وإعادة التسمية للتثبيت، والاسترجاع بترتيب معاكس عند الفشل؛ وكل إعادة تسمية تضيف تعيينات الهدف/النسخ الاحتياطية إلى `journal.json` الخاص بالمعاملة، والنجاح يكتب علامة `committed`، وعند البدء يسترجع `recoverCapabilityTransactions` المعاملات غير المعلّمة (بحذف المخرجات الجزئية واستعادة النسخ الاحتياطية) ويزيل المتبقيات المُثبّتة. لا يُستبدل أبدًا معرّف مجلد حزمة خبير يملكه خبير آخر؛ وتأكيد الاستبدال لنفس المعرّف مع وكيل مُعاد تسميته يرحّل ويحذف الخبير القديم/المهارات المملوكة له؛ واستبدال إضافة موصل يزيل المهارات المملوكة التي أسقطتها الحزمة الجديدة وحزمة الإضافة القديمة. تقتصر استيرادات ZIP على 2000 إدخال / 20 MiB لكل ملف / 100 MiB إجماليًا، وترفض `..` والمسارات المطلقة وأحرف محركات الأقراص والروابط الرمزية والإدخالات المشفّرة؛ وتُعلَن تبعية ZIP باسم `yauzl`.

### 6.5 `<profile>/capabilities.json`

```json
{
  "version": 1,
  "skills": { "<name>": { "source": "imported|local|expert:<id>|connector:<id>", "installedAt": 0, "updatedAt": 0 } },
  "experts": {
    "<agentName>": {
      "id": "<package dir>", "packageDir": "<id>", "agentFile": "agents/x.md",
      "displayName": "…", "profession": "…", "quickPrompts": ["…"], "defaultInitPrompt": "…",
      "avatar": "…", "version": "…", "source": "local|imported", "installedAt": 0,
      "ownedSkills": ["…"]
    }
  },
  "connectors": {
    "<serverName>": { "description": "…", "source": "custom|imported|plugin", "ownedSkills": ["…"], "authNote": "…" }
  }
}
```

بيانات عرض وملكية فقط؛ وليست مصدر الحقيقة للتفعيل (فذلك يعيش في `config.yml` / `mcp.json`). إذا تلف، يمكن استرجاع القوائم من القرص؛ وتُحفظ التغييرات بمعاملات/استبدال ذرّي.

### 6.6 `sessions/**/*.jsonl`

ملفات جلسات omp تحت `<agentDir>/sessions`، بعمق ≤3. عند الفحص، يقوم OmpBuddy بما يلي:

- يحلّل فقط أول 64 KiB وآخر 64 KiB لتحديد العنوان/الوقت/مساحة العمل؛ وتُخفى الجلسات الفارغة؛
- يعيد التسمية عبر إعادة كتابة سطر العنوان: خانة العنوان في السطر الأول ثابتة عند 256 بايت (مع حشو بمسافات)، ويُحدَّث الحقل `title` في سطرَي `session`/`title` أيضًا مع الحفاظ على طول السطر؛ ويُستبدل ذرّيًا عبر ملف مؤقت؛
- يعمل فقط على الملفات تحت `<agentDir>/sessions`.

## 7. تهيئة مساحة العمل وworktree

| العنصر | القاعدة |
| --- | --- |
| مساحة العمل الافتراضية | `OB_DEFAULT_CWD` (غير محزّم ومطلق) وإلا `<workspaceRoot>` |
| مجموعة جديدة | ينشئ `<workspaceRoot>/<name>` ويضيفه إلى `workspaces`؛ ولا يجوز أن تحتوي الأسماء على `\ / : * ? " < > |` أو تتجاوز 255 حرفًا أو تكون `.`/`..` أو تستخدم أسماء أجهزة Windows المحجوزة (`con`/`prn`/`aux`/`nul`/`com1-9`/`lpt1-9`)؛ ويجب أن تبقى النتيجة داخل `<workspaceRoot>`؛ وعلى Windows تُكتشف التكرارات دون حساسية لحالة الأحرف وتُعاد استخدام المسارات المسجّلة الموجودة |
| مسارات مساحات العمل | مقصوصة ومطلقة فقط عند الحفظ والتحميل؛ وعلى Windows تُطابق `defaultWorkspace`/`workspaceNames`/`groupOrder`/`pinnedItems` و`workspaces` دون حساسية لحالة الأحرف |
| جذر worktree | Windows: `%LOCALAPPDATA%\<profile>\worktrees` (`LOCALAPPDATA` المفقود/غير المطلق يعود إلى `<profile>/worktrees`)؛ macOS/Linux: `<userData>/worktrees` |
| مسار worktree | `<worktreeRoot>/<repo dir name>/<base branch slug>-<8 random hex>` |
| بادئة فرع المهمة | `workbuddy/`؛ اسم فرع المهمة `workbuddy/<slug>-<uid>`؛ لا يمكن استخدام فروع المهام كفرع أساسي؛ ولا ينظّف فروع المهام إلا OmpBuddy |
| الفرع الأساسي | يجب أن يكون `HEAD` أو `refs/heads/*` أو `refs/remotes/*` ويُحلّ إلى commit |
| التنظيف الجماعي | ينظّف فقط worktrees داخل الجذر، وعلى فروع `workbuddy/`، وغير المستخدمة، وبدون تغييرات غير مثبّتة، وبدون commits غير مدفوعة، وغير المقفلة، وبمجلد موجود، ووفق شرط العمر؛ ويُحسب العمر من وقت تعديل مجلد worktree |

## 8. تهيئة البناء

### 8.1 تخطيط مخرجات variant

```text
out/debug/{package.json, variant.json, electron/*.js(+.map), renderer/…}   # source maps, unminified renderer
out/prod/{package.json, variant.json, electron/*.js, renderer/…}          # minified renderer
release/OmpBuddy-<platform>-<arch>/                                         # host-platform prod package (win32/darwin/linux)
```

`package.json` الخاص بـvariant: `{ name: "ompbuddy", productName: "OmpBuddy", version, description, main: "electron/main.js" }`؛ و`variant.json`: `{"variant":"<variant>"}`.

### 8.2 سكربتات npm

| الأمر | السلوك |
| --- | --- |
| `npm run dev` | يصرّف `out/debug/electron` ← خادم تطوير Vite (المنفذ 5273) ← `electron out/debug`، مع حقن `OB_DEV_URL` + `OB_DEV=1` |
| `npm run build:debug` / `build:prod` | `scripts/build.mjs <variant>`: tsc (مع `--sourceMap` في debug) + بناء Vite (`OB_BUILD_VARIANT`) |
| `npm run build` | مثل `build:prod` |
| `npm run typecheck` | `tsc -p tsconfig.json --noEmit` + `tsc -p tsconfig.electron.json --noEmit` |
| `npm run start` | `electron out/debug` (يُقرأ variant من `out/debug/variant.json`) |
| `npm run start:prod` | يشغّل `out/prod`؛ **يتطلب أن يكون `OB_HOME` مسارًا مطلقًا**، وإلا يرفض البدء |
| `npm test` | يصرّف electron في debug ← `node --test tests/*.test.cjs` |
| `npm run package` | `build:prod` ← تحزّم `@electron/packager` مجلد `out/prod` للمنصة/المعمارية المضيفة ← تنسخ Bun المضيف والإضافة الأصلية وomp المضمّن ← `release/` (macOS يضيف توقيعًا وقتيًا) |
| `npm run vendor:install` | ينزّل وقت تشغيل Bun المضيف وإضافة `pi_natives` الأصلية من npm عند غيابهما، ثم يشغّل `install --frozen-lockfile` بـBun المضمّن لتثبيت `vendor/oh-my-pi/node_modules` |

### 8.3 Vite (`vite.config.mts`)

- `base: "./"`، و`root: "."`؛ خادم التطوير: `port: 5273`، و`strictPort: true`؛
- `build.target: "chrome138"`؛ والمخرجات `out/<variant>/renderer`، و`emptyOutDir: true`؛
- debug: `sourcemap: true` و`minify: false`؛ prod: `sourcemap: false` و`minify: "esbuild"`؛
- حقن CSP `<meta>` في وقت البناء (`apply: "build"`):
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:`

### 8.4 TypeScript

- `tsconfig.json`: الـ renderer (React JSX، وESM، وتحليل bundler، وstrict).
- `tsconfig.electron.json`: عملية Electron الرئيسية (CommonJS، و`moduleResolution: Node`، و`rootDir: electron`، وبلا `outDir` ثابت — يمرّره سكربت البناء كـ `out/<variant>/electron`، وstrict، وأنواع `node`).

### 8.5 الحزم (`scripts/package.mjs`)

| العنصر | القيمة |
| --- | --- |
| مجلد المصدر | `out/prod` (يرفض إذا كان `electron/main.js` أو `renderer/index.html` مفقودًا) |
| المخرجات | `release/OmpBuddy-<platform>-<arch>/`؛ Windows `OmpBuddy.exe`، macOS `OmpBuddy.app`، Linux `OmpBuddy` |
| البيانات الوصفية | `name: OmpBuddy`، و`executableName: OmpBuddy`، و`appBundleId: com.ompbuddy.app`؛ ويضبط Windows أيضًا `ProductName`/`FileDescription`/`CompanyName`/`InternalName` |
| الأيقونات | `brand/icon.ico` في Windows و`brand/icon.icns` في macOS مضمّنة في التطبيق؛ ويعرض Linux وWindows `icon-512.png` / `icon.ico` عبر `extraResource` في وقت التشغيل؛ ويقرأ `BrowserWindow.icon` مجلد `brand/` مباشرةً أثناء التطوير |
| المنصة/المعمارية | المنصة/المعمارية المضيفة (`win32`/`darwin`/`linux` × `x64`/`arm64`)، و`asar: false`، و`prune: false`، و`overwrite: true` |
| إصدار Electron | يُقرأ من `devDependencies.electron` في `package.json` الجذري (حاليًا `37.10.3`) |
| Fuses | `RunAsNode=false`، و`EnableNodeOptionsEnvironmentVariable=false`، و`EnableNodeCliInspectArguments=false` |
| الموارد المضمّنة | `resources/bun(.exe)` + `resources/pi_natives.<platform>-<arch>.node` + تبعيات وقت التشغيل (node-pty، وkoffi، وnode-screenshots وحزم المنصات، وyauzl) + أيقونات المنصات (Windows `icon.ico`، Linux `icon-512.png`)؛ `vendor/oh-my-pi` ← `resources/oh-my-pi` (نسخة منزوعة الإشارات تتجاوز `tests`/`test`/`__tests__`/`site`/`bench`/`.github`/`docs`/`.git` و`pi_natives.*.node`)؛ وموارد macOS تعيش تحت `OmpBuddy.app/Contents/Resources` |

مواقع الموارد في البُنيات المحزّمة: تستخدم النواة `resources/bun(.exe)` + `resources/oh-my-pi/packages/coding-agent/src/cli.ts` (الإضافة الأصلية بجوار Bun حتى يتمكن محمّل omp من العثور عليها عبر مرشح execDir)؛ والـ renderer هو `resources/app/renderer/index.html` (تسمح قائمة التنقل المسموحة بهذا الملف فقط وبمتغيرات hash/query الخاصة به).

### 8.6 المتطلبات على مستوى المستودع (`scripts/vendor.mjs` و`.gitattributes`)

- Node.js `>= 22.12.0` (`package.json.engines`).
- يتتبع Git LFS الملف `vendor/runtime/bun/bun.exe` (Bun 1.5.0) و`vendor/oh-my-pi/packages/natives/native/pi_natives.win32-x64.node`؛ وعلى المنصات غير Windows أو عند غيابهما/كونهما لا يزالان مؤشر LFS، ينزّلهما `npm run vendor:install` من npm عبر `npm pack @oven/bun-*` / `@oh-my-pi/pi-natives-<platform>-<arch>`: يكتب Windows Bun إلى `vendor/runtime/bun/downloads/<platform>-<arch>/` (دون استبدال الملفات المتتبعة عبر LFS)، وتكتب المنصات الأخرى إلى `vendor/runtime/bun/`؛ وتُكتب التنزيلات إلى ملف مؤقت ثم تُعاد تسميتها ذرّيًا.
- يجب أن يوجد `vendor/oh-my-pi/node_modules` (`npm run vendor:install`).
- `.gitignore`: `node_modules/` و`out/` و`.tmp/` و`release/` و`*.log` و`vendor/runtime/bun/bun` و`vendor/runtime/bun/pi_natives.*.node` و`vendor/runtime/bun/downloads/`.
- CI (`.github/workflows/ci.yml`): تشغّل الـ PR/push على Linux + Windows (typecheck/test/package)؛ وتعمل macOS فقط لوسم `v*` أو `workflow_dispatch` يدوي؛ وتُؤرشف المخرجات كـ `tar.gz` قبل الرفع للحفاظ على أذونات Unix والروابط الرمزية.
- الإصدارات المعروفة: Electron `37.10.3`، وTypeScript `5.7.x`، وVite `6.x`، وomp المضمّن `19.8.16`.

## 9. ثوابت الأمان ووقت التشغيل

| العنصر | التهيئة |
| --- | --- |
| النافذة | `contextIsolation: true`، و`nodeIntegration: false`، و`sandbox: true`، و`preload: electron/preload.js`، وشريط عنوان مخصص (`titleBarStyle: "hidden"`؛ يستخدم Windows/Linux طبقة `titleBarOverlay` بارتفاع 30 بكسل، ويستخدم macOS أزرار النظام مع قوائم أدوار لـ Cmd+C/V/Q/W) |
| التنقل | يحظر `will-navigate`/`will-redirect` إلى عناوين غير مسموحة؛ ويرفض `setWindowOpenHandler` دائمًا؛ ويسمح التطوير بأصل خادم التطوير فقط |
| فتح المسار | لا يسمح `openPath` إلا بالمجلدات والامتدادات الآمنة: `.html .htm .txt .md .json .log .png .jpg .jpeg .gif .webp .pdf` |
| الروابط الخارجية | لا يسمح `openExternal` إلا بـ `http(s)://` |
| النسخة الواحدة | يُستدعى `app.requestSingleInstanceLock()` بعد `setPath("userData")`/`setPath("sessionData")`؛ وملفا تعريف debug وprod مستقلان ويمكن تشغيلهما معًا |
| عتبات التشخيص | الذاكرة: استخدام ≥90% تحذير، ≥98% فشل؛ القرص الحر: <5 GiB تحذير، <1 GiB فشل؛ مجلد البيانات >5 GiB تحذير |

## 10. نقاط الدخول والأسبقية

1. **أسبقية تحليل المجلدات**: غير محزّم مع `OB_HOME` مطلق ← جذر `OB_HOME`؛ وإلا `appData/<profile>` + `localAppData/<profile>/worktrees` + `homeDir/<profile>/workspaces`. وعندما يكون `LOCALAPPDATA` غير متاح، تعود worktrees إلى `<profile>/worktrees`.
2. **أسبقية مساحة العمل الافتراضية**: غير محزّم مع `OB_DEFAULT_CWD` مطلق ← ذلك المسار؛ وإلا `<workspaceRoot>`؛ وبعد التحقق عند البدء يكون `settings.defaultWorkspace` هو المرجع.
3. **أسبقية بيئة النواة**: بيئة عملية المضيف (مع إزالة `OB_*`/`PI_*`/`OMP_*`) ← `settings.json.env` (مع إزالة `OB_*` والمفاتيح المحجوزة) ← متغيرات العزل المفروضة.
4. **نقاط دخول الواجهة**: الشريط الجانبي ← مركز القدرات (إدارة المهارات / الخبراء / الموصلات، والاستيراد، والإنشاء/التحرير، وفحص الصحة، والمزامنة مع المجلد والنواة)؛ الإعدادات ← البيانات والمجلدات (variant/ملف التعريف في وقت التشغيل، وملفات التهيئة، و`PI_CONFIG_ROOT`، و`PI_CODING_AGENT_DIR`، وuserData، ومجلد worktree، وجذر مساحة العمل الافتراضية)؛ الإعدادات ← Models & keys (المزوّدون، وenv)؛ الإعدادات ← الأذونات (`approvalMode`)؛ الإعدادات ← إعدادات omp (كل مفاتيح `config.yml`).
5. **إعادة الضبط**: أغلق التطبيق واحذف مجلد `<profile>` المطابق لإعادة ضبط ذلك variant (variant الآخر وomp المضيف غير متأثران)؛ واحذف `out/` لإعادة بناء المخرجات.
