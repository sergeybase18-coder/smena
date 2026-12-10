package ru.smenapay.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.graphics.Color;
import android.view.View;
import java.io.ByteArrayInputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/** Local, offline WebView shell. The page itself never goes online; the network is used only by the RuStore Pay SDK
 *  for «Смена Плюс» (see Plus). Alarms, widget and sharing are native (see AlarmStore). */
public class MainActivity extends Activity {
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private String pendingExport;
    private android.widget.FrameLayout root;
    private View navBackground;
    private static final int EXPORT = 10, IMPORT = 11, TONE = 12, NOTIFY_PERMISSION = 20;
    private static final String HOME = "https://appassets.androidplatform.net/assets/index.html";

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(245,246,242));
        getWindow().setNavigationBarColor(Color.WHITE);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        web = new WebView(this);
        // WebView ignores its own padding, so the page is placed with margins inside a container.
        // Android 15 draws apps edge-to-edge: keep the page out of the status bar, the system
        // navigation buttons, display cutouts and the keyboard. The strip under the bottom menu stays white.
        root = new android.widget.FrameLayout(this);
        root.setBackgroundColor(Color.rgb(245,246,242));
        navBackground = new View(this);
        navBackground.setBackgroundColor(Color.WHITE);
        root.addView(web, new android.widget.FrameLayout.LayoutParams(-1, -1));
        root.addView(navBackground, new android.widget.FrameLayout.LayoutParams(-1, 0, android.view.Gravity.BOTTOM));
        setContentView(root);
        root.setOnApplyWindowInsetsListener((view,insets) -> {
            int left, top, right, bottom;
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.displayCutout());
                android.graphics.Insets ime = insets.getInsets(android.view.WindowInsets.Type.ime());
                left = bars.left; top = bars.top; right = bars.right; bottom = Math.max(bars.bottom, ime.bottom);
            } else {
                left = insets.getSystemWindowInsetLeft(); top = insets.getSystemWindowInsetTop();
                right = insets.getSystemWindowInsetRight(); bottom = insets.getSystemWindowInsetBottom();
            }
            android.widget.FrameLayout.LayoutParams page = (android.widget.FrameLayout.LayoutParams) web.getLayoutParams();
            page.setMargins(left, top, right, bottom);
            web.setLayoutParams(page);
            navBackground.getLayoutParams().height = bottom;
            navBackground.requestLayout();
            return android.os.Build.VERSION.SDK_INT >= 30 ? android.view.WindowInsets.CONSUMED : insets.consumeSystemWindowInsets();
        });
        if (android.os.Build.VERSION.SDK_INT >= 30 && getWindow().getInsetsController() != null) {
            int light = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getInsetsController().setSystemBarsAppearance(light, light);
        }
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true); // SAF input selection, no unrestricted file URLs.
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.addJavascriptInterface(new ExportBridge(), "Android");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest request) {
                Uri u = request.getUrl();
                return !("https".equals(u.getScheme()) && "appassets.androidplatform.net".equals(u.getHost()) && u.getPath()!=null && u.getPath().startsWith("/assets/"));
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (!"https".equals(u.getScheme()) || !"appassets.androidplatform.net".equals(u.getHost())) return missing();
                String path = u.getPath();
                if (path == null || !path.startsWith("/assets/") || path.contains("..")) return missing();
                path = path.substring(8);
                // Only bundled product assets. Source archives are excluded.
                if (!path.matches("(index\\.html|app\\.js|core\\.js|reminders\\.js|pwa\\.js|style\\.css|icon\\.svg|icon-192\\.png|manifest\\.webmanifest|sw\\.js)")) return missing();
                try {
                    String mime = path.endsWith(".js") ? "application/javascript" : path.endsWith(".css") ? "text/css" : path.endsWith(".svg") ? "image/svg+xml" : path.endsWith(".png") ? "image/png" : path.endsWith(".webmanifest") ? "application/manifest+json" : "text/html";
                    return new WebResourceResponse(mime, "UTF-8", getAssets().open(path));
                } catch (Exception ex) { return missing(); }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onJsConfirm(WebView w, String url, String message, JsResult result) {
                new AlertDialog.Builder(MainActivity.this).setMessage(message)
                        .setPositiveButton("Сохранить", (d, which) -> result.confirm())
                        .setNegativeButton("Отмена", (d, which) -> result.cancel())
                        .setOnCancelListener(d -> result.cancel()).show();
                return true;
            }
            @Override public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try { startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE), IMPORT); }
                catch (Exception ex) { fileCallback.onReceiveValue(null); fileCallback = null; }
                return true;
            }
        });
        web.loadUrl(startUrl(getIntent()));
        if (state == null) proceedPayIntent(getIntent());
        Plus.refresh(this, this::plusChanged);
    }
    private void proceedPayIntent(Intent intent) {
        try { ru.rustore.sdk.pay.RuStorePayClient.Companion.getInstance().getIntentInteractor().proceedIntent(intent, ru.rustore.sdk.pay.model.SdkTheme.LIGHT); } catch (Throwable ignored) {}
    }
    private void plusChanged(boolean changed, String message) {
        runOnUiThread(() -> {
            if (web == null || (!changed && message == null)) return;
            String m = message == null ? "null" : org.json.JSONObject.quote(message);
            web.evaluateJavascript("window.smenaPlusChanged && window.smenaPlusChanged(" + m + ")", null);
        });
    }
    private String startUrl(Intent intent) {
        String id = intent == null ? null : intent.getStringExtra("shiftId");
        return id == null || id.isEmpty() ? HOME : HOME + "?shift=" + Uri.encode(id);
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        proceedPayIntent(intent);
        if (intent.getStringExtra("shiftId") != null) web.loadUrl(startUrl(intent));
    }
    @Override protected void onResume() {
        super.onResume();
        // Permissions may have changed in system settings: let the page redraw its status rows.
        if (web != null) web.evaluateJavascript("window.smenaNativeResumed && window.smenaNativeResumed()", null);
        if (web != null) Plus.refresh(this, this::plusChanged);
    }
    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        web.evaluateJavascript("window.smenaNativeResumed && window.smenaNativeResumed()", null);
    }
    private WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
    }
    private final class ExportBridge {
        @JavascriptInterface public void exportFile(String name, String content, String type) {
            if (content == null || content.length() > 10 * 1024 * 1024) return;
            runOnUiThread(() -> {
                if (pendingExport != null) return;
                pendingExport = content;
                String mime = type != null && type.startsWith("text/csv") ? "text/csv" : "application/json";
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).setType(mime).addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE, name);
                try { startActivityForResult(intent, EXPORT); }
                catch(Exception ex) { pendingExport = null; finished(false); }
            });
        }
        /** Schedule from the page: alarms before planned shifts, paydays and widget data. */
        @JavascriptInterface public String plusStatus() { return Plus.status(MainActivity.this); }
        @JavascriptInterface public void buyPlus(String id) {
            boolean dark = (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES;
            runOnUiThread(() -> Plus.buy(MainActivity.this, id, dark, MainActivity.this::plusChanged));
        }
        @JavascriptInterface public void restorePlus() {
            runOnUiThread(() -> Plus.refresh(MainActivity.this, (changed, message) -> plusChanged(true, message != null ? message : "Покупок «Смена Плюс» не найдено")));
        }
        @JavascriptInterface public void scheduleAlarms(String json) {
            if (json == null || json.length() > 512 * 1024) return;
            AlarmStore.save(getApplicationContext(), json);
        }
        @JavascriptInterface public String status() {
            android.content.Context c = getApplicationContext();
            android.app.NotificationManager nm = c.getSystemService(android.app.NotificationManager.class);
            android.os.PowerManager pm = c.getSystemService(android.os.PowerManager.class);
            boolean notifications = nm != null && nm.areNotificationsEnabled();
            boolean fullScreen = android.os.Build.VERSION.SDK_INT < 34 || (nm != null && nm.canUseFullScreenIntent());
            boolean battery = pm != null && pm.isIgnoringBatteryOptimizations(c.getPackageName());
            boolean pin = android.appwidget.AppWidgetManager.getInstance(c).isRequestPinAppWidgetSupported();
            org.json.JSONObject o = new org.json.JSONObject();
            try {
                o.put("notifications", notifications).put("exact", AlarmStore.canExact(c)).put("fullScreen", fullScreen)
                        .put("battery", battery).put("tone", AlarmStore.toneTitle(c)).put("pinWidget", pin)
                        .put("maker", android.os.Build.MANUFACTURER).put("quiet", AlarmStore.quietAllowed(c));
            } catch (Exception ignored) { }
            return o.toString();
        }
        @JavascriptInterface public void requestNotifications() {
            runOnUiThread(() -> {
                if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED
                        && !"denied".equals(AlarmStore.prefs(MainActivity.this).getString("notifyAsked", ""))) {
                    AlarmStore.prefs(MainActivity.this).edit().putString("notifyAsked", "denied").apply();
                    requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, NOTIFY_PERMISSION);
                } else {
                    openSettings(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName()));
                }
            });
        }
        @JavascriptInterface public void openExactAlarmSettings() {
            runOnUiThread(() -> {
                if (android.os.Build.VERSION.SDK_INT >= 31) openSettings(new Intent(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + getPackageName())));
            });
        }
        @JavascriptInterface public void openFullScreenSettings() {
            runOnUiThread(() -> {
                if (android.os.Build.VERSION.SDK_INT >= 34) openSettings(new Intent(android.provider.Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + getPackageName())));
            });
        }
        @JavascriptInterface public void openBatterySettings() {
            runOnUiThread(() -> {
                try { startActivity(new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))); }
                catch (Exception ex) { openSettings(new Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); }
            });
        }
        @JavascriptInterface public void openQuietSettings() {
            runOnUiThread(() -> openSettings(new Intent(android.provider.Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)));
        }
        @JavascriptInterface public boolean pinWeeksWidget() {
            android.appwidget.AppWidgetManager m = android.appwidget.AppWidgetManager.getInstance(MainActivity.this);
            if (!m.isRequestPinAppWidgetSupported()) return false;
            return m.requestPinAppWidget(new android.content.ComponentName(MainActivity.this, WeeksWidget.class), null, null);
        }
        @JavascriptInterface public void openAppSettings() {
            runOnUiThread(() -> openSettings(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))));
        }
        @JavascriptInterface public void pickTone() {
            runOnUiThread(() -> {
                Intent i = new Intent(android.media.RingtoneManager.ACTION_RINGTONE_PICKER)
                        .putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_TYPE, android.media.RingtoneManager.TYPE_ALARM)
                        .putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_TITLE, "Мелодия будильника")
                        .putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false)
                        .putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, true)
                        .putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, AlarmStore.tone(MainActivity.this));
                try { startActivityForResult(i, TONE); } catch (Exception ignored) { }
            });
        }
        /** Rings in 15 seconds with the current tone, so the user can lock the screen and check. */
        @JavascriptInterface public void testAlarm() {
            Intent x = new Intent();
            x.putExtra("kind", "shift").putExtra("label", "Проверка будильника").putExtra("job", "Так будет звонить перед сменой")
                    .putExtra("start", java.time.LocalDateTime.now().plusMinutes(1).withSecond(0).withNano(0).toString().substring(0, 16)).putExtra("sound", true);
            AlarmStore.setAlarm(getApplicationContext(), System.currentTimeMillis() + 15000, AlarmStore.TEST_CODE, x, true);
        }
        @JavascriptInterface public boolean pinWidget() {
            android.appwidget.AppWidgetManager m = android.appwidget.AppWidgetManager.getInstance(MainActivity.this);
            if (!m.isRequestPinAppWidgetSupported()) return false;
            return m.requestPinAppWidget(new android.content.ComponentName(MainActivity.this, ShiftWidget.class), null, null);
        }
        @JavascriptInterface public boolean isDarkMode() {
            return (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES;
        }
        /** The page tells which theme it shows; system bars and the strips around the page follow it. */
        @JavascriptInterface public void setDarkTheme(boolean dark) {
            runOnUiThread(() -> applyBars(dark));
        }
        @JavascriptInterface public boolean pinMonthWidget() {
            android.appwidget.AppWidgetManager m = android.appwidget.AppWidgetManager.getInstance(MainActivity.this);
            if (!m.isRequestPinAppWidgetSupported()) return false;
            return m.requestPinAppWidget(new android.content.ComponentName(MainActivity.this, MonthWidget.class), null, null);
        }
        /** Picture of the month from the page (PNG, base64) → system share sheet. */
        @JavascriptInterface public void shareImage(String base64, String name) {
            if (base64 == null || base64.length() > 12 * 1024 * 1024 || name == null || !name.matches("[A-Za-z0-9._-]{1,80}\\.png")) return;
            runOnUiThread(() -> {
                try {
                    java.io.File dir = ShareProvider.dir(MainActivity.this);
                    dir.mkdirs();
                    java.io.File[] old = dir.listFiles();
                    if (old != null) for (java.io.File f : old) f.delete();
                    byte[] png = android.util.Base64.decode(base64, android.util.Base64.DEFAULT);
                    try (java.io.FileOutputStream out = new java.io.FileOutputStream(new java.io.File(dir, name))) { out.write(png); }
                    Uri uri = ShareProvider.uriFor(name);
                    Intent send = new Intent(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM, uri)
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    send.setClipData(android.content.ClipData.newRawUri("", uri));
                    startActivity(Intent.createChooser(send, "Поделиться графиком"));
                } catch (Exception ignored) { }
            });
        }
        @JavascriptInterface public void shareText(String text) {
            if (text == null || text.length() > 100000) return;
            runOnUiThread(() -> {
                Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
                try { startActivity(Intent.createChooser(send, "Поделиться графиком")); } catch (Exception ignored) { }
            });
        }
    }
    private void applyBars(boolean dark) {
        if (root == null) return;
        root.setBackgroundColor(dark ? Color.rgb(15, 21, 19) : Color.rgb(245, 246, 242));
        navBackground.setBackgroundColor(dark ? Color.rgb(27, 36, 33) : Color.WHITE);
        getWindow().setStatusBarColor(dark ? Color.rgb(15, 21, 19) : Color.rgb(245, 246, 242));
        getWindow().setNavigationBarColor(dark ? Color.rgb(27, 36, 33) : Color.WHITE);
        if (android.os.Build.VERSION.SDK_INT >= 30 && getWindow().getInsetsController() != null) {
            int light = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getInsetsController().setSystemBarsAppearance(dark ? 0 : light, light);
        } else {
            getWindow().getDecorView().setSystemUiVisibility(dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
    }
    private void openSettings(Intent intent) {
        try { startActivity(intent); }
        catch (Exception ex) {
            try { startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); }
            catch (Exception ignored) { }
        }
    }
    private void finished(boolean success) { web.evaluateJavascript("window.smenaExportFinished && window.smenaExportFinished(" + success + ")", null); }
    @Override protected void onActivityResult(int requestCode, int resultCode, Intent intent) {
        super.onActivityResult(requestCode,resultCode,intent);
        if(requestCode == IMPORT && fileCallback != null) {
            fileCallback.onReceiveValue(resultCode == RESULT_OK && intent != null && intent.getData() != null ? new Uri[]{intent.getData()} : null);
            fileCallback = null;
        }
        if(requestCode == TONE && resultCode == RESULT_OK && intent != null) {
            Uri picked = intent.getParcelableExtra(android.media.RingtoneManager.EXTRA_RINGTONE_PICKED_URI);
            if (picked != null) AlarmStore.prefs(this).edit().putString("tone", picked.toString()).apply();
            else AlarmStore.prefs(this).edit().remove("tone").apply();
            AlarmStore.alarmChannel(this);
            web.evaluateJavascript("window.smenaNativeResumed && window.smenaNativeResumed()", null);
        }
        if(requestCode == EXPORT) {
            boolean success = false;
            if(resultCode == RESULT_OK && intent != null && intent.getData() != null && pendingExport != null) {
                try(OutputStream out = getContentResolver().openOutputStream(intent.getData(), "wt")) {
                    if(out != null) { out.write(pendingExport.getBytes(StandardCharsets.UTF_8)); success = true; }
                } catch(Exception ignored) { }
            }
            pendingExport = null;
            finished(success);
        }
    }
    @Override public void onBackPressed() {
        web.evaluateJavascript("document.querySelector('dialog[open]') ? (document.querySelector('dialog[open]').close(), 'closed') : 'none'", result -> {
            if (!"\"closed\"".equals(result)) super.onBackPressed();
        });
    }
    @Override protected void onDestroy() {
        if(fileCallback != null) fileCallback.onReceiveValue(null);
        web.removeJavascriptInterface("Android");
        web.destroy();
        super.onDestroy();
    }
}
