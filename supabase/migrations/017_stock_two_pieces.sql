-- كل المنتجات: الكمية المتاحة قطعتان فقط.
-- الموقع نفسه يفرض السقف (MAX_PIECES_PER_PRODUCT في app.js)، وهذا يوحّد بيانات المخزن
-- حتى تتطابق رسالة "المتاح بالمخزن" عند إنشاء الطلب.
update public.products
set stock_qty = 2
where stock_qty is distinct from 2;
