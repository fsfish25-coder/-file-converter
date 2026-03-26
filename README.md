# محوّل الملفات — Word ↔ PDF

تطبيق ويب محسَّن للـ iPhone لتحويل ملفات Word إلى PDF والعكس، يعمل عبر Netlify.

---

## 🗂 هيكل المشروع

```
converter-app/
├── index.html                          ← الواجهة الأمامية (صفحة واحدة)
├── netlify.toml                        ← إعدادات Netlify
├── package.json
└── netlify/
    └── functions/
        ├── convert-word-to-pdf.js      ← دالة تحويل Word → PDF
        └── convert-pdf-to-word.js      ← دالة تحويل PDF → Word
```

---

## 🚀 خطوات النشر على Netlify

### الطريقة الأولى: عبر واجهة Netlify (الأسهل)

1. **ارفع المشروع على GitHub**
   ```bash
   git init
   git add .
   git commit -m "Initial commit"
   git remote add origin https://github.com/YOUR_USERNAME/file-converter.git
   git push -u origin main
   ```

2. **اذهب إلى [app.netlify.com](https://app.netlify.com)**
3. اضغط **"Add new site"** → **"Import an existing project"**
4. اختر **GitHub** وحدد المستودع
5. في إعدادات البناء:
   - **Build command**: (اتركه فارغاً)
   - **Publish directory**: `.`
6. اضغط **"Deploy site"**

### الطريقة الثانية: عبر Netlify CLI

```bash
npm install -g netlify-cli
netlify login
netlify deploy --prod --dir .
```

---

## ⚙️ متطلبات عمل التحويل

تحتاج الدوال الخلفية إلى **LibreOffice** مثبتاً على الخادم. Netlify لا يوفره افتراضياً، لذا لديك خياران:

### الخيار أ: استخدام خدمة API خارجية (الأبسط والأكثر موثوقية)

استبدل كود الدالة باستدعاء API جاهز مثل:

- **CloudConvert** (https://cloudconvert.com/api) — 25 تحويل مجاني/يوم
- **ConvertAPI** (https://www.convertapi.com) — خطة مجانية متاحة
- **IlovePDF API** (https://developer.ilovepdf.com)

مثال مع CloudConvert:
```js
// في convert-word-to-pdf.js
const CloudConvert = require('cloudconvert');
const cloudConvert = new CloudConvert(process.env.CLOUDCONVERT_API_KEY);

const job = await cloudConvert.jobs.create({
  tasks: {
    'upload-file': { operation: 'import/upload' },
    'convert-file': {
      operation: 'convert',
      input: 'upload-file',
      output_format: 'pdf'
    },
    'export-file': {
      operation: 'export/url',
      input: 'convert-file'
    }
  }
});
```

### الخيار ب: Netlify + Docker / EC2

استخدم سيرفر مخصص (VPS) مع LibreOffice مثبت وادمجه كـ API مع Netlify.

---

## 🔑 متغيرات البيئة (إذا استخدمت خدمة خارجية)

في لوحة تحكم Netlify → **Site settings** → **Environment variables** أضف:

```
CLOUDCONVERT_API_KEY=your_key_here
```

---

## 📱 مزايا التطبيق

- ✅ واجهة محسَّنة للـ iPhone (safe-area، touch-friendly)
- ✅ سحب وإفلات الملفات
- ✅ مؤشر تقدم مرئي
- ✅ دعم اللغة العربية بالكامل (RTL)
- ✅ تصميم داكن/فاتح جميل
- ✅ لا يحتاج تثبيتاً (PWA-ready)

---

## 🛠 تطوير محلي

```bash
npm install
npx netlify dev
# افتح http://localhost:8888
```

---

## 📋 ملاحظات مهمة

- حجم الملف المدعوم: حتى **10MB** على الخطة المجانية
- مهلة تنفيذ الدالة: **10 ثوانٍ** (مجاني) أو **26 ثانية** (مدفوع)
- للملفات الكبيرة استخدم **Netlify Background Functions**
