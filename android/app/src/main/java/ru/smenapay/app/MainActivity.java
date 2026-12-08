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

/** Local, offline WebView shell. No network permission. Not yet APK-tested. */
public class MainActivity extends Activity {
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private String pendingExport;
    private static final int EXPORT = 10, IMPORT = 11;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(245,246,242));
        getWindow().setNavigationBarColor(Color.WHITE);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        web = new WebView(this);
        // WebView ignores its own padding, so the page is placed with margins inside a container.
        // Android 15 draws apps edge-to-edge: keep the page out of the status bar, the system
        // navigation buttons, display cutouts and the keyboard. The strip under the bottom menu stays white.
        android.widget.FrameLayout root = new android.widget.FrameLayout(this);
        root.setBackgroundColor(Color.rgb(245,246,242));
        View navBackground = new View(this);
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
        web.loadUrl("https://appassets.androidplatform.net/assets/index.html");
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
    }
    private void finished(boolean success) { web.evaluateJavascript("window.smenaExportFinished && window.smenaExportFinished(" + success + ")", null); }
    @Override protected void onActivityResult(int requestCode, int resultCode, Intent intent) {
        super.onActivityResult(requestCode,resultCode,intent);
        if(requestCode == IMPORT && fileCallback != null) {
            fileCallback.onReceiveValue(resultCode == RESULT_OK && intent != null && intent.getData() != null ? new Uri[]{intent.getData()} : null);
            fileCallback = null;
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
