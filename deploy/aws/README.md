# نشر مسار على AWS

هذا الدليل ينشر النظام كاملاً على خادم واحد في Amazon Web Services: قاعدة البيانات، والخادم، والواجهة، مع شهادة HTTPS مجانية تلقائية ونسخ احتياطي يومي.

```text
المتصفح ──HTTPS──▶ Caddy (80/443) ──▶ مسار (الواجهة + الخادم) ──▶ PostgreSQL 16
                                          │
                                          └── /data/uploads (الصور المرفوعة)
```

كل شيء يعمل بـ Docker على خادم EC2 واحد. الملفات في هذا المجلد:

| الملف | وظيفته |
|---|---|
| `setup.sh` | يجهّز خادم Ubuntu جديداً ويشغّل النظام (يُلصق في User data) |
| `docker-compose.yml` | تعريف الخدمات الثلاث: قاعدة البيانات، النظام، Caddy |
| `Caddyfile` | إعداد HTTPS والوكيل |
| `init-roles.sh` | ينشئ دوري قاعدة البيانات عند أول تشغيل |
| `create-company.sh` | ينشئ شركة حقيقية مع حساب المالك |
| `set-domain.sh` | يربط اسم نطاق ويفعّل HTTPS |
| `enable-ai.sh` | يفعّل المساعد الذكي ويفحص الاتصال بـ Amazon Bedrock |
| `update.sh` | يحدّث لآخر نسخة من الكود (بعد نسخة احتياطية) |
| `backup.sh` / `restore.sh` | نسخة احتياطية واسترجاع |

---

## 1) قبل البدء

- **حساب AWS:** سجّل على [aws.amazon.com](https://aws.amazon.com) وأضف بطاقة دفع.
- **المنطقة (Region):** من أعلى يمين الكونسول اختر المنطقة الأقرب للأردن:
  - **Middle East (Bahrain) — me-south-1**: الأقرب. أول مرة لازم تفعّلها: من اسم حسابك فوق ← Account ← AWS Regions ← Enable، وبتاخد دقائق.
  - **Middle East (UAE) — me-central-1**: بديل قريب.
  - **Europe (Frankfurt) — eu-central-1**: مفعّلة تلقائياً وأرخص قليلاً.
- **تنبيه ميزانية (مهم):** Billing ← Budgets ← Create budget ← Monthly cost budget بمبلغ مثل 30$، حتى يوصلك إيميل لو زادت التكلفة.

## 2) إنشاء الخادم (EC2)

من الكونسول: **EC2 ← Instances ← Launch instances**، وعبّي:

| الحقل | القيمة |
|---|---|
| **Name** | `masar` |
| **Application and OS Images** | **Ubuntu** ← Ubuntu Server **24.04 LTS** (64-bit x86) |
| **Instance type** | **t3.small** (2 vCPU، 2GB) — الحد الأدنى المريح. لعدد مستخدمين أكبر: t3.medium |
| **Key pair** | Create new key pair ← اسمه `masar-key` ← نزّل الملف واحفظه (للدخول بـ SSH، اختياري) |
| **Network settings** ← Edit | فعّل: **Allow SSH traffic from: Anywhere** (زر **Connect** في المتصفح يدخل من عناوين أمازون، فـ My IP يمنعه؛ الدخول بالمفتاح فقط بدون كلمة مرور)، و**Allow HTTPS traffic from the internet**، و**Allow HTTP traffic from the internet** |
| **Configure storage** | **30 GiB**، النوع **gp3** |

ثم افتح **Advanced details** وانزل لآخر حقل **User data**، والصق هذا كما هو:

```bash
#!/bin/bash
export SEED_DEMO=true
curl -fsSL https://raw.githubusercontent.com/momenshehadeh/masar/main/deploy/aws/setup.sh -o /root/masar-setup.sh
bash /root/masar-setup.sh > /var/log/masar-setup.log 2>&1
```

- `SEED_DEMO=true` يعبّي الشركة التجريبية `demo` ببيانات 90 يوماً، مناسب للعرض.
- **للتشغيل الفعلي بدون بيانات تجريبية** اكتب `SEED_DEMO=false`.
- إذا عندك نطاق جاهز ومربوط بعنوان الخادم، أضف سطراً: `export DOMAIN=masar.example.com`.

اضغط **Launch instance**.

## 3) عنوان ثابت (Elastic IP)

بدون هذه الخطوة يتغيّر عنوان الخادم كلما أوقفته وشغّلته.

1. **EC2 ← Network & Security ← Elastic IPs ← Allocate Elastic IP address ← Allocate**.
2. اختر العنوان الجديد ← **Actions ← Associate Elastic IP address** ← اختر الخادم `masar` ← **Associate**.

## 4) انتظر واكتشف الرابط

التجهيز الأول يأخذ **8 إلى 15 دقيقة**: تثبيت Docker، وبناء النظام، وإنشاء الجداول، وتعبئة البيانات التجريبية.

لمتابعة التقدّم: اختر الخادم ← **Connect ← EC2 Instance Connect ← Connect** (يفتح طرفية في المتصفح بدون أي برنامج)، ثم:

```bash
sudo tail -f /var/log/masar-setup.log
```

لما يطلع السطر `✅ مسار يعمل على: http://…`، افتح العنوان في المتصفح:

```text
http://<Elastic IP>
```

## 5) تسجيل الدخول

### الشركة التجريبية (إذا SEED_DEMO=true)

الشركة: **`demo`**

| المستخدم | كلمة المرور | الدور | يفتح على |
|---|---|---|---|
| `admin` | `admin12345` | المالك — كل الصلاحيات | لوحة الإدارة |
| `manager` | `pass12345` | مدير المبيعات | لوحة الإدارة |
| `super` | `pass12345` | مشرف المندوبين | لوحة الإدارة |
| `acc` | `pass12345` | المحاسب | لوحة الإدارة |
| `store` | `pass12345` | أمين المستودع | لوحة الإدارة |
| `rep1`, `rep2`, `rep3` | `rep12345` | مندوب (كل واحد بسيارة) | واجهة المندوب للموبايل |

> هذه كلمات مرور معروفة. على خادم عام غيّرها من **الإعدادات ← المستخدمون**، أو لا تفعّل البيانات التجريبية أصلاً.

### شركتك الحقيقية

من طرفية الخادم (EC2 Instance Connect):

```bash
cd /opt/masar/deploy/aws
```

```bash
sudo ./create-company.sh acme "شركة أكمي للتوزيع" admin "كلمة-مرور-قوية"
```

- `acme`: رمز الشركة، يكتبه كل مستخدم في خانة **الشركة** عند الدخول (أحرف إنجليزية صغيرة).
- `admin`: اسم مستخدم المالك، وكلمة المرور 8 أحرف على الأقل.

بعدها ادخل كمالك، ومن **الإعدادات**:
1. عبّئ بيانات الشركة: الاسم، والرقم الضريبي، والعنوان، وهل الأسعار شاملة الضريبة.
2. أضف المستخدمين: مدير المبيعات، والمحاسب، وأمين المستودع، والمندوبين، مع حد الخصم لكل مندوب.
3. أنشئ المستودعات وسيارة لكل مندوب من **المستودعات والسيارات**.
4. أضف الأصناف والعملاء، ثم أول **استلام بضاعة** لتبدأ أرصدة المخزون.

كل شركة معزولة تماماً عن غيرها على مستوى قاعدة البيانات، فالشركة التجريبية وشركتك على نفس الخادم لا ترى إحداهما الأخرى.

## 6) اسم نطاق و HTTPS (مهم للمندوبين)

**المتصفح لا يعطي موقع GPS للمندوب إلا على HTTPS.** على عنوان IP بدون نطاق، يعمل كل شيء إلا تحديد الموقع والنطاق الجغرافي للفواتير.

1. اشترِ نطاقاً (من Route 53 في AWS أو أي مزوّد).
2. في إعدادات DNS للنطاق أضف سجلاً:
   - النوع: **A**
   - الاسم: `masar` (فيصير `masar.example.com`) أو اتركه فارغاً للنطاق الرئيسي
   - القيمة: **Elastic IP** الخادم
3. انتظر دقائق حتى ينتشر السجل، ثم من طرفية الخادم:

```bash
sudo /opt/masar/deploy/aws/set-domain.sh masar.example.com
```

Caddy يصدر شهادة HTTPS مجانية من Let's Encrypt ويجددها تلقائياً. افتح `https://masar.example.com`.

## 6.5) تطبيق المندوب على الموبايل

التطبيق يعمل بدون إنترنت، ويرسل الفواتير للخادم لما يرجع النت. طريقتان:

- **أندرويد:** ثبّت ملف `masar-rep.apk` على موبايل المندوب (من الإعدادات اسمح بتثبيت التطبيقات من مصادر غير معروفة لمرة واحدة). أول فتح: اكتب **عنوان الخادم** (النطاق، مثل `masar.example.com`)، ثم رمز الشركة واسم المندوب وكلمة المرور.
- **آيفون أو بدون تثبيت:** افتح `https://masar.example.com/app` من متصفح الموبايل ← «إضافة إلى الشاشة الرئيسية».

أول دخول لازم يكون والإنترنت شغّال (يحمّل العملاء والأصناف والأسعار ومخزون السيارة). بعدها يشتغل بدونه. يُفضّل أن يفتح المندوب التطبيق كل صباح وهو على إنترنت بعد تحميل سيارته، حتى يأخذ آخر مخزون وأسعار.

> التطبيق يقبل عنوان IP بدون HTTPS للتجربة فقط. للتشغيل الفعلي اربط النطاق (القسم 6).

## 6.7) المساعد الذكي (Amazon Bedrock)

صفحة **المساعد الذكي** في الموقع تجاوب على أسئلة مثل «كم بعنا اليوم؟» أو «مين العملاء اللي ذممهم أقدم من 90 يوم؟» من بيانات الشركة، وكل مستخدم يسأل فقط عمّا تسمح به صلاحياته. المساعد يقرأ ولا يعدّل شيئاً، والمندوب لا يصل إليه.

يعمل عبر **Amazon Bedrock** (نموذج Claude من Anthropic). البيانات تبقى داخل AWS ولا تُستخدم لتدريب النماذج. الخادم يتصل بصلاحية **دور IAM** مربوط به، فلا توجد مفاتيح أو كلمات سر تُحفظ.

1. **فعّل النموذج:** من الكونسول افتح **Amazon Bedrock** (بنفس منطقة الخادم) ← **Model access** أو **Model catalog** ← اختر **Claude Opus 5.5** من Anthropic ← اطلب الوصول. أول مرة يطلب نموذجاً قصيراً عن استخدامك.
2. **أنشئ دوراً للخادم:** **IAM ← Roles ← Create role** ← Trusted entity: **AWS service** ← Use case: **EC2** ← Next ← Next ← الاسم `masar-ai` ← **Create role**. ثم افتح الدور ← **Add permissions ← Create inline policy ← JSON** والصق:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [{ "Effect": "Allow", "Action": "bedrock-mantle:CreateInference", "Resource": "*" }]
   }
   ```

   ← Next ← الاسم `bedrock-claude` ← **Create policy**.
3. **اربط الدور بالخادم:** **EC2 ← Instances ←** اختر `masar` ← **Actions ← Security ← Modify IAM role** ← `masar-ai` ← **Update IAM role**.
4. **اسمح للحاوية بقراءة الدور:** **Actions ← Instance settings ← Modify instance metadata options** ← **Metadata response hop limit** = `2` ← **Save**.
5. **فعّل من الخادم:** ادخل بـ SSH ونفّذ:

   ```bash
   sudo /opt/masar/deploy/aws/update.sh
   sudo /opt/masar/deploy/aws/enable-ai.sh
   ```

   يطبع في النهاية ✅ إذا نجح الاتصال، أو سبب الفشل وما يجب تعديله.

- **التكلفة:** تُحسب على فاتورة AWS حسب حجم كل سؤال، تقريباً 10 إلى 20 سنتاً للسؤال الواحد (راجع أسعار Bedrock لمنطقتك). كل مستخدم محدود بـ 30 سؤالاً في الساعة (`AI_HOURLY_LIMIT` في `.env`). فعّل تنبيه الميزانية من القسم 1.
- **نموذج أرخص:** أضف في `.env` السطر `AI_MODEL=anthropic.claude-sonnet-5-5` (نصف التكلفة تقريباً) أو `anthropic.claude-haiku-5-5` (الأرخص، أقل دقة في الأسئلة المركّبة)، ثم `sudo docker compose up -d app`. فعّل النموذج نفسه من Bedrock أولاً.
- **الإيقاف:** `sudo /opt/masar/deploy/aws/enable-ai.sh off`.

## 7) التشغيل اليومي

كل الأوامر من مجلد `/opt/masar/deploy/aws` وبـ `sudo`.

| المهمة | الأمر |
|---|---|
| تحديث لآخر نسخة من الكود | `sudo ./update.sh` |
| حالة الخدمات | `sudo docker compose ps` |
| سجل النظام (للأخطاء) | `sudo docker compose logs -f --tail 100 app` |
| إعادة تشغيل النظام | `sudo docker compose restart app` |
| نسخة احتياطية الآن | `sudo ./backup.sh` |
| استرجاع نسخة | `sudo ./restore.sh /opt/masar-backups/db-YYYYMMDD-HHMMSS.dump` |

### النسخ الاحتياطي

- **تلقائياً كل يوم الساعة 2:30 فجراً** إلى `/opt/masar-backups`، مع آخر 14 نسخة من قاعدة البيانات والصور.
- هذه النسخ على نفس الخادم. لحماية من فقدان الخادم نفسه، فعّل لقطات القرص اليومية:
  **EC2 ← Elastic Block Store ← Lifecycle Manager ← Create lifecycle policy** ← EBS snapshot policy ← Target: الخادم `masar` ← كل 24 ساعة، احتفظ بـ 7.

### الأسرار

كلمات مرور قاعدة البيانات ومفتاح الجلسات تتولّد تلقائياً عند التجهيز في `/opt/masar/deploy/aws/.env` (يقرأه root فقط). لا ترفعه على GitHub ولا تشاركه. إذا ضاع الخادم وعندك نسخة احتياطية، الاسترجاع يعمل بأسرار جديدة.

## 8) التكلفة التقريبية

الأسعار تختلف حسب المنطقة، وهذه تقديرات شهرية لتشغيل متواصل. تأكد من [حاسبة AWS](https://calculator.aws).

| البند | تقريباً شهرياً |
|---|---|
| t3.small | 15–20$ |
| قرص 30GB gp3 | ~3$ |
| عنوان IPv4 عام (Elastic IP) | ~3.6$ |
| لقطات القرص | 1–2$ |
| **المجموع** | **~23–29$** |

الحسابات الجديدة عندها Free Tier لكن بخوادم 1GB، وهي صغيرة على بناء النظام.

## 9) قائمة الأمان

- [ ] الدخول بـ SSH بالمفتاح فقط، وHTTP/HTTPS للجميع.
- [ ] نطاق مع HTTPS قبل ما يبدأ المندوبون العمل الفعلي.
- [ ] كلمات مرور قوية لكل المستخدمين، وتغيير كلمات مرور الشركة التجريبية أو عدم تفعيلها.
- [ ] تنبيه ميزانية في AWS Billing.
- [ ] لقطات قرص يومية (Lifecycle Manager).
- [ ] الخادم يحدّ محاولات الدخول الفاشلة تلقائياً: 10 لكل حساب و30 لكل عنوان خلال 15 دقيقة.

## 10) حل المشاكل

| المشكلة | الحل |
|---|---|
| الصفحة لا تفتح بعد 15 دقيقة | `sudo tail -100 /var/log/masar-setup.log` وابحث عن خطأ. تأكد أن HTTP (80) مفتوح في Security group |
| `502` أو `Bad Gateway` | النظام لسا يقلع أو توقف: `sudo docker compose ps` ثم `sudo docker compose logs --tail 50 app` |
| البناء توقف بخطأ ذاكرة | الخادم أصغر من 2GB. غيّر النوع لـ t3.small أو أكبر: أوقف الخادم ← Actions ← Instance settings ← Change instance type |
| HTTPS لا يعمل بعد ربط النطاق | تأكد أن سجل A يشير لـ Elastic IP (`nslookup masar.example.com`)، وأن 443 مفتوح، ثم `sudo docker compose logs caddy` |
| "محاولات دخول كثيرة" | انتظر 15 دقيقة، أو أعد تشغيل النظام: `sudo docker compose restart app` |
| المندوب لا يظهر موقعه | يحتاج HTTPS (القسم 6) وإذن الموقع في متصفح الموبايل |
