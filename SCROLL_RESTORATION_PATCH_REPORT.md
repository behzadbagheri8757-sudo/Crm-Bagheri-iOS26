# BAGHERI CRM v164 — Route Scroll Restoration Patch

## مبنای تغییر
- فایل مبنا: `BAGHERI-CRM-v164-Named-OneOff-UIUX-Fixed.zip`
- SHA-256 مبنا: `dd1dc6a670eb9c896fa121695ea5408f00667dc37f99b14246cc4891906451e3`
- دامنه تغییر: فقط Router، نسخه کش Service Worker و تست مستقل بازگردانی اسکرول.

## تغییرات

### 1. شناسه مستقل برای هر ورودی History
- موقعیت اسکرول دیگر فقط با hash مسیر شناخته نمی‌شود.
- هر ورودی History یک `appEntryId` مستقل دارد؛ بنابراین دو بازدید از یک مسیر می‌توانند موقعیت‌های متفاوت داشته باشند.
- `appScrollY` در همان state ورودی History نگهداری می‌شود و با `replaceState` به‌روزرسانی می‌شود؛ هیچ ورودی جدیدی با History API ساخته نمی‌شود.

### 2. ثبت پیوسته و امن موقعیت
- موقعیت در رویداد scroll فوراً در حافظه ثبت می‌شود.
- نوشتن در History با تأخیر کوتاه و ادغام‌شده انجام می‌شود تا `replaceState` در هر فریم اجرا نشود.
- هنگام ناوبری، pagehide و مخفی‌شدن صفحه، موقعیت جاری ذخیره می‌شود.
- زمان‌سنج ذخیره‌سازی قدیمی هنگام تغییر مسیر لغو می‌شود تا روی ورودی بعدی اثر نگذارد.

### 3. پوشش همه مسیرهای برگشت
- برگشت مرورگر و ژست Back با شناسه همان ورودی History بازیابی می‌شوند.
- دکمه Back داخلی برنامه همچنان از مقصد معنایی فعلی استفاده می‌کند؛ آخرین موقعیت صفحه والد با hash کامل، شامل query string، بازیابی می‌شود.
- تغییر مسیر مستقیم از طریق `location.hash` نیز با snapshot پیوسته پوشش داده می‌شود.
- ورود عادی به صفحه جدید از ابتدای صفحه آغاز می‌شود.

### 4. هماهنگی نمایش
- `history.scrollRestoration` روی `manual` قرار می‌گیرد تا بازیابی خودکار مرورگر با Router رقابت نکند.
- بازیابی پس از دو `requestAnimationFrame` انجام می‌شود تا صفحه مقصد فرصت ورود به layout داشته باشد.
- وضعیت فشرده/باز هدر پس از بازیابی با موقعیت واقعی همگام می‌شود.
- نسخه کش Service Worker از `v160` به `v161` افزایش یافت تا iPhone نسخه قدیمی Router را از cache اجرا نکند.

## فایل‌های تغییرکرده
- `js/router.js`
- `sw.js`
- `tests/scroll-restoration/run.js` (تست جدید)

هیچ تغییری در CSS، داده‌های IndexedDB، schema، FIFO، مانده مشتریان، محاسبات مالی، بکاپ یا Restore اعمال نشده است.

## نتایج آزمون

### PASS
- بررسی نحوی تمام فایل‌های JavaScript پروژه.
- تست مستقل Router: بازیابی Back داخلی، شروع از بالای صفحه در Forward، شناسه مستقل ورودی‌ها، Back مرورگر، مسیر والد دارای query string و ناوبری مستقیم با hash.
- `tests/one-off-customer/run.js`: 21 passed.
- `tests/named-oneoff-conversion/run.js`: 48 passed.
- `tests/quick-view-summary/run.js`: 21 passed.
- `tests/payment-promises/run.js`: 50 passed.
- `tests/delivery-promises/run.js`: 51 passed.
- `tests/v117/run.js`: 213 passed.
- `tests/visit-plan/run.js`: 28 passed.
- `tests/watch-ack-integrity/run.js`: 56 passed.

### محدودیت/موارد از قبل موجود
- `tests/audit-v7_8/run_all.js` به‌دلیل نبود فایل fixture با نام `tests/audit-v7_8/baqeri-backup-2026-10-27_2.json` اجرا نشد.
- `tests/header-scroll/check.js` به‌دلیل انتظار قدیمی برای قالب تاریخ `روز/ماه/سال` شکست می‌خورد؛ همین شکست روی ZIP مبنای دست‌نخورده نیز بازتولید شد و ناشی از این پچ نیست.
- اجرای واقعی روی Safari و Home Screen آیفون در این محیط ممکن نبود؛ بنابراین تأیید نهایی رفتار iOS روی دستگاه واقعی همچنان نیازمند آزمون دستگاه است.

## نتیجه
پچ از نظر تست‌های قابل اجرا در محیط فعلی PASS است. هیچ ادعایی درباره آزمون واقعی iPhone/Safari ارائه نمی‌شود.
