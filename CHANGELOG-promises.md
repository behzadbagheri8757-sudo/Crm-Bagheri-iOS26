# تغییرات نسخهٔ کامل (روی v105-account-summary)

1. **وعدهٔ پرداخت** — ثبت قول پرداخت مشتری، کارت صفحهٔ مشتری، بلوک داشبورد با «دریافت شد» یک‌تپی، «بستن بدون پرداخت»، تمدید. (js/payment-promises.js، js/views/payment-promises.js)
2. **قول تحویل** — «فردا/۳ روز دیگه نخود و عدس بیار»: اقلام + تاریخ، بلوک داشبورد، «بارگیری» (جمع هر کالا برای امروز/فردا با هشدار کمبود)، «تحویل شد» = فاکتور پیش‌پر. (js/delivery-promises.js، js/views/delivery-promises.js)
3. **ویزیت بعدی** — تاریخ «ویزیت بعدی» برای هر ویزیت اختیاری شد؛ یادآوری از روی آخرین ویزیت مشتری ساخته می‌شود (بدون داده‌ی جدید). (js/visit-plan.js، js/views/visit-plan.js)

4. **مشتری یک‌بار‌مصرف («متفرقه»)** — علامت `oneOff` روی مشتری (تیک در فرم مشتری؛ مشتری با نام دقیق «متفرقه» پیش‌فرض تیک می‌خورد، قابل خاموش‌کردن). اثرها:
   - پیشنهاد روزانه، اولویت/ریسک و Watch آن را نمی‌بینند (`isTrackedCustomer`)؛ **بدهی و هشدار وصول مثل قبل می‌ماند**.
   - فاکتور «نام خریدار» (اختیاری) می‌گیرد؛ در صفحهٔ فاکتور، لیست فاکتورها (و جست‌وجو)، حساب مشتری و ردیف‌های صفحهٔ مشتری دیده می‌شود.
   - وعدهٔ پرداخت: چند وعده هم‌زمان (هر نفر یکی)، «تمدید» فقط همان وعده را جایگزین می‌کند، بستن خودکار با پرداخت/فاکتور خاموش است (فقط «دریافت شد/تحویل شد» صریح)، بدهی متفرقه با وعدهٔ یک نفر ساکت نمی‌شود، نام شخص (یادداشت) در داشبورد دیده می‌شود.
   - برای متفرقه «ویزیت بعدی» و کارت امتیاز/وضعیت رفتاری نشان داده نمی‌شود.

فایل‌های موجود تغییرکرده: models.js، db.js (customers.oneOff، invoices.buyerName)، backup.js، computation-bank.js، intelligence/action.js، priority.js، watch_lifecycle.js (فقط شرط مشتری فعال → isTrackedCustomer)، views/invoice.js، invoices.js، customers.js، watches.js، app.js (openAddTransaction، فرم فاکتور، فرم ویزیت)، views/customer.js، views/dashboard.js، css/visual-grammar-pages.css، index.html، sw.js (precache چهار فایل جدید + CACHE_NAME = baqeri-shell-v110).

تست‌ها: `node tests/payment-promises/run.js` · `tests/delivery-promises/run.js` · `tests/visit-plan/run.js` · `tests/one-off-customer/run.js`


## v170 — Direct in-form customer selection
- Removed the intermediate customer-selection sheet and its Continue button.
- Opening a new invoice, payment, or visit now opens that destination form host immediately with the shared customer selector and a disabled, data-free placeholder.
- Selecting an active customer immediately closes the unselected shell and rebuilds the requested form with that customer; customer-dependent contexts remain behind the existing no-cid guards.
- Existing cid call sites, customer-change confirmation/rebuild behavior, and invoice edit flow remain unchanged.
- Bumped the service-worker shell cache to v170.


## v171 — In-place customer activation
- Replaced the generic placeholder panel with the destination form's own visual structure for invoice, payment, and visit entry.
- The customer selector remains at the top; customer-dependent controls are empty or disabled until a valid active customer is selected.
- Selecting a customer now rebuilds the form content inside the already-open sheet. No `closeModal()` or second sheet opening is used for initial selection.
- Changing the customer in an already active form also rebuilds in-place after the existing unsaved-change confirmation.
- Bumped the service-worker shell cache to v171.


## v172 — Stable sheet during customer activation
- Fixed the remaining sheet replacement during initial customer selection: activation now renders directly into the existing `.sheet` node and does not call `openSheet()` or `closeModal()`.
- Applied the same in-place path to invoice, payment, and visit forms, including customer changes after the existing unsaved-change confirmation.
- Preserved the existing overlay, sheet element, dismissal handlers, and invoice host classes during activation.
- Kept the no-customer guards ahead of customer-dependent initialization and retained the no-products invoice state without opening a replacement sheet.
- Bumped the service-worker shell cache to v172.
