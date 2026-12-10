package ru.smenapay.app;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONObject;
import java.util.List;
import ru.rustore.sdk.pay.RuStorePayClient;
import ru.rustore.sdk.pay.model.PreferredPurchaseType;
import ru.rustore.sdk.pay.model.ProductId;
import ru.rustore.sdk.pay.model.ProductPurchase;
import ru.rustore.sdk.pay.model.ProductPurchaseParams;
import ru.rustore.sdk.pay.model.ProductPurchaseStatus;
import ru.rustore.sdk.pay.model.Purchase;
import ru.rustore.sdk.pay.model.SdkTheme;
import ru.rustore.sdk.pay.model.SubscriptionPurchase;
import ru.rustore.sdk.pay.model.SubscriptionPurchaseStatus;

/** «Смена Плюс» via RuStore Pay SDK. Only the purchase status is stored on the device; no account, no own server. */
final class Plus {
    interface Done { void result(boolean changed, String message); }
    static final String MONTH = "smena_plus_month", YEAR = "smena_plus_year", FOREVER = "smena_plus_forever";
    private Plus() {}

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("plus", Context.MODE_PRIVATE); }

    static String status(Context c) {
        SharedPreferences p = prefs(c);
        try { return new JSONObject().put("active", p.getBoolean("active", false)).put("product", p.getString("product", "")).toString(); }
        catch (Exception ex) { return "{\"active\":false}"; }
    }

    static boolean known(String id) { return MONTH.equals(id) || YEAR.equals(id) || FOREVER.equals(id); }

    /** Re-reads purchases from RuStore and stores whether Plus is active. */
    static void refresh(Context c, Done done) {
        try {
            RuStorePayClient.Companion.getInstance().getPurchaseInteractor().getPurchases(null, null, null)
                .addOnSuccessListener(list -> {
                    String product = activeProduct(list);
                    SharedPreferences p = prefs(c);
                    boolean was = p.getBoolean("active", false);
                    p.edit().putBoolean("active", product != null).putString("product", product == null ? "" : product)
                        .putLong("checked", System.currentTimeMillis()).apply();
                    done.result(was != (product != null), product != null ? "Смена Плюс подключена" : null);
                })
                .addOnFailureListener(error -> done.result(false, null));
        } catch (Throwable error) { done.result(false, null); }
    }

    static String activeProduct(List<Purchase> list) {
        if (list == null) return null;
        String found = null;
        for (Purchase purchase : list) {
            if (purchase instanceof SubscriptionPurchase) {
                SubscriptionPurchase s = (SubscriptionPurchase) purchase;
                String id = s.getProductId() == null ? "" : s.getProductId().getValue();
                if (known(id) && s.getStatus() == SubscriptionPurchaseStatus.ACTIVE) found = id;
            } else if (purchase instanceof ProductPurchase) {
                ProductPurchase s = (ProductPurchase) purchase;
                String id = s.getProductId() == null ? "" : s.getProductId().getValue();
                ProductPurchaseStatus st = s.getStatus();
                if (FOREVER.equals(id) && (st == ProductPurchaseStatus.CONFIRMED || st == ProductPurchaseStatus.PAID)) return FOREVER;
            }
        }
        return found;
    }

    static void buy(Context c, String id, boolean dark, Done done) {
        if (!known(id)) { done.result(false, "Неизвестный тариф"); return; }
        try {
            ProductPurchaseParams params = new ProductPurchaseParams(new ProductId(id), null, null, null, null, null);
            RuStorePayClient.Companion.getInstance().getPurchaseInteractor()
                .purchase(params, PreferredPurchaseType.ONE_STEP, dark ? SdkTheme.DARK : SdkTheme.LIGHT, null)
                .addOnSuccessListener(result -> refresh(c, (changed, message) -> done.result(true, "Смена Плюс подключена. Спасибо!")))
                .addOnFailureListener(error -> {
                    String name = error.getClass().getSimpleName();
                    done.result(false, name.contains("Cancel") ? null : "Оплата не прошла. Попробуйте ещё раз или выберите другой способ");
                });
        } catch (Throwable error) { done.result(false, "Оплата сейчас недоступна. Проверьте интернет и RuStore"); }
    }
}
