-- 020_governorate_shipping.sql
-- Shipping rule: orders whose goods total (subtotal - discount) is >= freeShippingThreshold
-- ship free. Orders below the threshold pay a per-governorate fee from governorateShipping.
-- Defaults: free at 1000 EGP and above, otherwise 40..130 EGP by governorate (all 27 governorates).

update public.store_settings
set data = coalesce(data, '{}'::jsonb)
  || jsonb_build_object('freeShippingThreshold', coalesce(data->'freeShippingThreshold', '1000'::jsonb))
  || jsonb_build_object('governorateShipping', coalesce(
       case when jsonb_typeof(data->'governorateShipping') = 'object' then data->'governorateShipping' end,
       '{
         "القاهرة": 40, "الجيزة": 40, "القليوبية": 45, "الإسكندرية": 50,
         "الدقهلية": 55, "الشرقية": 55, "الغربية": 55, "المنوفية": 55,
         "البحيرة": 60, "كفر الشيخ": 60, "دمياط": 60, "بورسعيد": 60,
         "الإسماعيلية": 60, "السويس": 60, "الفيوم": 65, "بني سويف": 65,
         "المنيا": 75, "أسيوط": 80, "سوهاج": 85, "قنا": 90,
         "الأقصر": 95, "أسوان": 100, "البحر الأحمر": 120, "مطروح": 100,
        "الوادي الجديد": 120, "شمال سيناء": 120, "جنوب سيناء": 130
       }'::jsonb
     ))
where id = 'default';

-- Replace the old "free shipping everywhere" default texts if the store still uses them.
update public.store_settings
set data = data
  || jsonb_build_object(
       'shippingText',
       case when data->>'shippingText' = 'شحن مجاني لجميع المحافظات'
            then 'شحن مجاني للطلبات من 1000 ج.م وحسب المحافظة للأقل'
            else data->>'shippingText' end,
       'topBarText1',
       case when data->>'topBarText1' = 'شحن مجاني تماماً لجميع محافظات مصر خلال 24 - 48 ساعة'
            then 'شحن مجاني للطلبات من 1000 ج.م — والتوصيل لجميع المحافظات خلال 24 - 48 ساعة'
            else data->>'topBarText1' end
     )
where id = 'default';

create or replace function public.create_order(
  p_customer jsonb,
  p_items jsonb,
  p_coupon text default null,
  p_bundle_ids jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_clean_name text;
  v_clean_phone text;
  v_clean_gov text;
  v_clean_address text;
  v_clean_notes text;
  v_payment_method text;
  v_transfer_ref text;
  v_screenshot_path text;

  v_settings jsonb := '{}'::jsonb;
  v_rate_limit_enabled boolean := true;
  v_rate_limit_max integer := 3;
  v_rate_limit_window_mins integer := 10;
  v_recent_orders_count integer;

  v_quote jsonb;
  v_subtotal numeric(12,2);
  v_discount numeric(12,2);
  v_discount_type text;
  v_goods_total numeric(12,2);
  v_fee_map jsonb;
  v_threshold numeric(12,2);
  v_shipping numeric(12,2);
  v_total numeric(12,2);

  v_order_id uuid;
  v_order_code text;
  v_quoted_item jsonb;

  v_headers_raw text;
  v_headers_json jsonb;
  v_forwarded_for text;
  v_client_ip inet := null;
  v_user_agent text := null;
begin
  -- 1. Validate customer details
  if p_customer is null or jsonb_typeof(p_customer) <> 'object' then
    raise exception 'بيانات العميل غير مكتملة';
  end if;

  v_clean_name := trim(coalesce(p_customer->>'customer', ''));
  v_clean_phone := trim(regexp_replace(coalesce(p_customer->>'phone', ''), '[^0-9]', '', 'g'));
  v_clean_gov := trim(coalesce(p_customer->>'gov', ''));
  v_clean_address := trim(coalesce(p_customer->>'address', ''));
  v_clean_notes := nullif(trim(coalesce(p_customer->>'notes', '')), '');
  v_payment_method := coalesce(nullif(trim(coalesce(p_customer->>'payment', '')), ''), 'الدفع عند الاستلام');
  v_transfer_ref := nullif(trim(coalesce(p_customer->>'transferRef', '')), '');
  v_screenshot_path := nullif(trim(coalesce(p_customer->>'paymentScreenshotPath', '')), '');

  if length(v_clean_name) < 2 then
    raise exception 'يرجى إدخال اسم العميل بالكامل (حرفان على الأقل)';
  end if;

  if v_clean_phone !~ '^01[0125][0-9]{8}$' then
    raise exception 'رقم الهاتف غير صحيح. يجب أن يكون رقم مصري يبدأ بـ 010 أو 011 أو 012 أو 015 ويتكون من 11 رقماً';
  end if;

  if length(v_clean_gov) < 2 then
    raise exception 'يرجى اختيار المحافظة';
  end if;

  if length(v_clean_address) < 5 then
    raise exception 'يرجى إدخال العنوان بالتفصيل (5 أحرف على الأقل)';
  end if;

  -- 2. Configurable Server-side Rate Limit (read from store_settings)
  select data into v_settings from public.store_settings where id = 'default';
  if v_settings is not null then
    v_rate_limit_enabled := coalesce((v_settings->>'rateLimitEnabled')::boolean, true);
    v_rate_limit_max := greatest(1, coalesce((v_settings->>'rateLimitMaxOrders')::integer, 3));
    v_rate_limit_window_mins := greatest(1, coalesce((v_settings->>'rateLimitWindowMinutes')::integer, 10));
  end if;

  if v_rate_limit_enabled then
    select count(*) into v_recent_orders_count
    from public.orders
    where phone = v_clean_phone
      and created_at >= (now() - make_interval(mins => v_rate_limit_window_mins));

    if v_recent_orders_count >= v_rate_limit_max then
      raise exception 'تم تجاوز الحد الأقصى للطلبات المسموح به (% طلبات خلال % دقيقة). يرجى الانتظار بضع دقائق أو التواصل مع خدمة العملاء عبر واتساب.', v_rate_limit_max, v_rate_limit_window_mins;
    end if;
  end if;

  -- 3. Calculate authoritative pricing and validate items/stock/bundles/coupons from DB
  v_quote := public.quote_cart(p_items, p_coupon, p_bundle_ids);

  v_subtotal := (v_quote->>'subtotal')::numeric;
  v_discount := (v_quote->>'discount')::numeric;
  v_discount_type := nullif(v_quote->>'discount_type', '');

  -- 3b. Shipping: free when goods total >= threshold, otherwise per-governorate fee
  v_goods_total := greatest(0, v_subtotal - v_discount);
  v_threshold := greatest(0, coalesce(nullif(v_settings->>'freeShippingThreshold', '')::numeric, 1000));
  v_shipping := 0;
  if v_goods_total > 0 and v_goods_total < v_threshold then
    v_fee_map := coalesce(
      case when jsonb_typeof(v_settings->'governorateShipping') = 'object' then v_settings->'governorateShipping' end,
      '{
        "القاهرة": 40, "الجيزة": 40, "القليوبية": 45, "الإسكندرية": 50,
        "الدقهلية": 55, "الشرقية": 55, "الغربية": 55, "المنوفية": 55,
        "البحيرة": 60, "كفر الشيخ": 60, "دمياط": 60, "بورسعيد": 60,
        "الإسماعيلية": 60, "السويس": 60, "الفيوم": 65, "بني سويف": 65,
        "المنيا": 75, "أسيوط": 80, "سوهاج": 85, "قنا": 90,
        "الأقصر": 95, "أسوان": 100, "البحر الأحمر": 120, "مطروح": 100,
        "الوادي الجديد": 120, "شمال سيناء": 120, "جنوب سيناء": 130
      }'::jsonb
    );
    if v_fee_map ? v_clean_gov then
      v_shipping := greatest(0, coalesce(nullif(v_fee_map->>v_clean_gov, '')::numeric, 0));
    else
      v_shipping := 100;
    end if;
  end if;
  v_total := v_goods_total + v_shipping;

  -- 4. Atomically lock and decrement stock for each ordered product
  for v_quoted_item in select value from jsonb_array_elements(v_quote->'items') order by (value->>'id') loop
    update public.products
    set
      stock_qty = stock_qty - (v_quoted_item->>'qty')::integer,
      in_stock = case when (stock_qty - (v_quoted_item->>'qty')::integer) > 0 then in_stock else false end
    where id = (v_quoted_item->>'id')
      and is_active = true
      and in_stock = true
      and stock_qty >= (v_quoted_item->>'qty')::integer;

    if not found then
      raise exception 'عذراً، نفدت الكمية المطلوبة من المنتج "%" أثناء إتمام الطلب.', (v_quoted_item->>'name');
    end if;
  end loop;

  -- 5. Extract client IP and user-agent safely if forwarded by PostgREST
  begin
    v_headers_raw := nullif(trim(current_setting('request.headers', true)), '');
    if v_headers_raw is not null then
      v_headers_json := v_headers_raw::jsonb;
      v_forwarded_for := nullif(trim(split_part(coalesce(v_headers_json->>'x-forwarded-for', ''), ',', 1)), '');
      if v_forwarded_for is not null then
        v_client_ip := inet(v_forwarded_for);
      end if;
      v_user_agent := nullif(trim(v_headers_json->>'user-agent'), '');
    end if;
  exception when others then
    v_client_ip := null;
    v_user_agent := null;
  end;

  -- 6. Insert into orders
  insert into public.orders (
    customer, phone, gov, address, notes,
    payment, transfer_ref, payment_screenshot_path,
    subtotal, discount, discount_type,
    coupon_code, coupon_discount,
    bundle_discount, bundle_ids,
    shipping, total, status,
    client_ip, user_agent
  )
  values (
    v_clean_name, v_clean_phone, v_clean_gov, v_clean_address, v_clean_notes,
    v_payment_method, v_transfer_ref, v_screenshot_path,
    v_subtotal, v_discount, v_discount_type,
    nullif(v_quote->>'coupon_code', ''), coalesce((v_quote->>'coupon_discount')::numeric, 0),
    coalesce((v_quote->>'bundle_discount')::numeric, 0), p_bundle_ids,
    v_shipping, v_total, 'جديد',
    v_client_ip, v_user_agent
  )
  returning id, order_code into v_order_id, v_order_code;

  -- 7. Insert line items
  for v_quoted_item in select value from jsonb_array_elements(v_quote->'items') loop
    insert into public.order_items (
      order_id, product_id, model, name, qty, unit_price, line_total, bundle_applied
    )
    values (
      v_order_id,
      nullif(v_quoted_item->>'id', ''),
      nullif(v_quoted_item->>'model', ''),
      v_quoted_item->>'name',
      (v_quoted_item->>'qty')::integer,
      (v_quoted_item->>'unit_price')::numeric,
      (v_quoted_item->>'line_total')::numeric,
      case when v_discount_type = 'bundle' and p_bundle_ids is not null and (p_bundle_ids ? (v_quoted_item->>'id')) then true else false end
    );
  end loop;

  -- 8. Increment coupon used count if a valid coupon was applied
  if v_discount_type = 'coupon' and (v_quote->>'coupon_code') is not null then
    update public.coupons
    set used_count = used_count + 1
    where code = v_quote->>'coupon_code';
  end if;

  -- 9. Add initial audit history record
  insert into public.order_status_history (order_id, old_status, new_status, note)
  values (v_order_id, null, 'جديد', 'إنشاء الطلب من المتجر بنجاح');

  return jsonb_build_object(
    'success', true,
    'id', v_order_id,
    'order_code', v_order_code,
    'customer', v_clean_name,
    'phone', v_clean_phone,
    'subtotal', v_subtotal,
    'discount', v_discount,
    'discount_type', v_discount_type,
    'shipping', v_shipping,
    'total', v_total
  );
end;
$$;

revoke all on function public.create_order(jsonb, jsonb, text, jsonb) from public;
grant execute on function public.create_order(jsonb, jsonb, text, jsonb) to anon, authenticated;
