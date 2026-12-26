package cn.edu.wust.talks;

import android.annotation.SuppressLint;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.CalendarContract;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;
import androidx.webkit.WebViewAssetLoader;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.InflaterInputStream;

public class MainActivity extends AppCompatActivity {

    private static final String APP_ORIGIN = "https://appassets.androidplatform.net";
    private static final String APP_START_URL = APP_ORIGIN + "/assets/www/index.html";
    private static final String BASE_OFFICIAL_URL = "https://wust.91wllm.cn";
    private static final String MOBILE_UA =
        "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
    private static final String DESKTOP_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

    private static class LoginWallException extends Exception {
        LoginWallException(String location) {
            super("LOGIN_REQUIRED (" + location + ")");
        }
    }

    private static final Pattern CALENDAR_PAIR_PATTERN = Pattern.compile(
        "<li>[\\s\\S]*?<a\\b([^>]*)href=\"/(teachin|jobfair)/view/id/(\\d+)\"[^>]*>([\\s\\S]*?)</a>\\s*</li>\\s*<li class=\"date-subtitle\">([\\s\\S]*?)</li>"
    );
    private static final Pattern DATA_ZONE_PATTERN = Pattern.compile(
        "data-zone=(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))"
    );
    private static final Pattern BRACKET_TIME_PATTERN = Pattern.compile(
        "【(\\d{2}:\\d{2})\\s*[-~]\\s*(\\d{2}:\\d{2})】"
    );
    private static final Pattern BRACKET_ANY_PATTERN = Pattern.compile("【([^】]+)】");
    private static final Pattern DATE_KEY_PATTERN = Pattern.compile("^(\\d{4})-(\\d{1,2})-(\\d{1,2})$");
    private static final Pattern DESKTOP_LINK_PATTERN = Pattern.compile(
        "href=\"/teachin/view/id/(\\d+)\"[^>]*>([\\s\\S]*?)</a>", Pattern.CASE_INSENSITIVE
    );
    private static final Pattern DESKTOP_DATE_PATTERN = Pattern.compile(
        "<div class=\"new-time\">\\s*<p>(\\d{1,2})月</p>\\s*<p>(\\d{1,2})日</p>", Pattern.CASE_INSENSITIVE
    );
    private static final Pattern DESKTOP_TIME_PATTERN = Pattern.compile(
        "<span class=\"time\">\\s*(\\d{2}:\\d{2})\\s*[-~]\\s*(\\d{2}:\\d{2})\\s*</span>", Pattern.CASE_INSENSITIVE
    );
    private static final Pattern DESKTOP_ADDR_PATTERN = Pattern.compile(
        "<span class=\"address\">([\\s\\S]*?)</span>", Pattern.CASE_INSENSITIVE
    );

    private static final Pattern TEACHIN_LI_PATTERN = Pattern.compile(
        "<li>\\s*<a href=\"/teachin/view/id/(\\d+)\">([\\s\\S]*?)</a>\\s*</li>"
    );
    private static final Pattern STATE_PATTERN = Pattern.compile(
        "<span class=\"State[^\"]*\">([\\s\\S]*?)</span>"
    );
    private static final Pattern TITLE_PATTERN = Pattern.compile(
        "<span class=\"text-titles\">([\\s\\S]*?)</span>"
    );
    private static final Pattern LOC_SPAN_PATTERN = Pattern.compile(
        "<span class=\"icon-map-marker[^\"]*\">([\\s\\S]*?)</span>"
    );
    private static final Pattern LOC_P_PATTERN = Pattern.compile(
        "<p class=\"icon-map-marker\">([\\s\\S]*?)</p>"
    );
    private static final Pattern TIME_P_PATTERN = Pattern.compile(
        "<p class=\"icon-time\">([\\s\\S]*?)</p>"
    );
    private static final Pattern TIME_VAL_PATTERN = Pattern.compile(
        "(\\d{4}[-.]\\d{2}[-.]\\d{2})\\s+(\\d{2}:\\d{2})-(\\d{2}:\\d{2})"
    );
    private static final Pattern JOBFAIR_LI_PATTERN = Pattern.compile(
        "<li>\\s*<a href=\"/jobfair/view/id/(\\d+)\">([\\s\\S]*?)</a>\\s*</li>"
    );
    private static final Pattern H5_TITLE_SPAN_PATTERN = Pattern.compile(
        "<span(?![^>]*class=\"State)[^>]*>([\\s\\S]*?)</span>"
    );
    private static final Pattern CANCEL_REASON_PATTERN = Pattern.compile("取消原因：([^<]+)");
    private static final Pattern DETAIL_ADDR_PATTERN = Pattern.compile(
        "<span class=\"label\">宣讲地址：</span>\\s*<span>([\\s\\S]*?)</span>"
    );
    private static final Pattern DETAIL_POS_PATTERN = Pattern.compile(
        "onclick=\"setJid\\(\\d+\\)\"[^>]*>([\\s\\S]*?)</a>"
    );
    private static final Pattern UNZIP_CONTENT_PATTERN = Pattern.compile(
        "Base64\\.decode\\(unzip\\(\"([^\"]+)\"\\)\\.substr\\((\\d+)\\)\\)\\.substr\\((\\d+)\\)"
    );

    private SwipeRefreshLayout swipeRefresh;
    private WebView mainWebView;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private long lastBackPressMs = 0L;
    private volatile boolean syncBusy = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        swipeRefresh = findViewById(R.id.swipe_refresh);
        mainWebView = findViewById(R.id.main_webview);

        boolean night = (getResources().getConfiguration().uiMode
            & android.content.res.Configuration.UI_MODE_NIGHT_MASK)
            == android.content.res.Configuration.UI_MODE_NIGHT_YES;
        applySystemBarAppearance(night);

        swipeRefresh.setOnRefreshListener(() -> {
            if (mainWebView != null) {
                mainWebView.evaluateJavascript(
                    "window.syncOfficialFromAndroid ? window.syncOfficialFromAndroid(true) : location.reload();",
                    null
                );
            }
        });

        final WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
            .build();

        WebSettings settings = mainWebView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        mainWebView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");
        mainWebView.setOnScrollChangeListener((v, scrollX, scrollY, oldX, oldY) ->
            swipeRefresh.setEnabled(scrollY == 0)
        );

        mainWebView.setWebViewClient(new WebViewClient() {
            @Nullable
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && "appassets.androidplatform.net".equalsIgnoreCase(uri.getHost())) {
                    return false;
                }
                if (uri != null) {
                    openUrlInExternalBrowser(uri.toString());
                }
                return true;
            }
        });

        mainWebView.loadUrl(APP_START_URL);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (mainWebView == null) {
                    finish();
                    return;
                }
                mainWebView.evaluateJavascript(
                    "(function(){ return window.handleAndroidBack ? window.handleAndroidBack() : false; })()",
                    value -> {
                        if ("true".equals(value)) {
                            return;
                        }
                        long now = System.currentTimeMillis();
                        if (now - lastBackPressMs < 2000) {
                            finish();
                        } else {
                            lastBackPressMs = now;
                            Toast.makeText(MainActivity.this, "再按一次退出武科大宣讲会", Toast.LENGTH_SHORT).show();
                        }
                    }
                );
            }
        });
    }

    private void openUrlInExternalBrowser(String url) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            startActivity(intent);
        } catch (Exception e) {
            Toast.makeText(this, "无法打开外部浏览器，已为您保留链接文本", Toast.LENGTH_SHORT).show();
        }
    }

    private void applySystemBarAppearance(boolean isDark) {
        int bgColor = Color.parseColor(isDark ? "#000000" : "#F5F5F7");
        int surfaceColor = Color.parseColor(isDark ? "#1C1C1E" : "#FFFFFF");
        int accentColor = Color.parseColor(isDark ? "#0A84FF" : "#0071E3");
        getWindow().setStatusBarColor(bgColor);
        getWindow().setNavigationBarColor(bgColor);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(!isDark);
            controller.setAppearanceLightNavigationBars(!isDark);
        }
        if (mainWebView != null) {
            mainWebView.setBackgroundColor(bgColor);
        }
        if (swipeRefresh != null) {
            swipeRefresh.setProgressBackgroundColorSchemeColor(surfaceColor);
            swipeRefresh.setColorSchemeColors(accentColor);
        }
    }

    private void dispatchToMainJs(String fnName, String jsonStr) {
        mainHandler.post(() -> {
            if (mainWebView == null) return;
            String b64 = Base64.encodeToString(jsonStr.getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
            String js = "if(window." + fnName + "){try{window." + fnName
                + "(JSON.parse(decodeURIComponent(escape(atob('" + b64 + "')))));}catch(e){}}";
            mainWebView.evaluateJavascript(js, null);
        });
    }

    private static String readStreamUtf8(InputStream in) throws Exception {
        try (ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private static String httpGetHtml(String urlStr) throws Exception {
        return httpGetHtml(urlStr, MOBILE_UA);
    }

    private static String httpGetHtml(String urlStr, String ua) throws Exception {
        String currentUrl = urlStr;
        for (int hop = 0; hop < 2; hop++) {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(currentUrl);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(10000);
                conn.setInstanceFollowRedirects(false);
                conn.setRequestProperty("User-Agent", ua);
                conn.setRequestProperty("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");
                conn.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9");
                conn.setRequestProperty("Referer", BASE_OFFICIAL_URL + "/");
                int code = conn.getResponseCode();
                if (code >= 300 && code < 400) {
                    String loc = conn.getHeaderField("Location");
                    if (loc == null) loc = "";
                    if (loc.toLowerCase(Locale.ROOT).contains("/user/login")) {
                        throw new LoginWallException(loc);
                    }
                    if (hop == 0 && !loc.isEmpty()) {
                        currentUrl = new URL(url, loc).toString();
                        continue;
                    }
                    throw new Exception("HTTP " + code);
                }
                if (code < 200 || code >= 300) {
                    throw new Exception("HTTP " + code);
                }
                try (InputStream in = conn.getInputStream()) {
                    return readStreamUtf8(in);
                }
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
        throw new Exception("Too many redirects");
    }

    private static String httpPostForm(String urlStr, String formBody) throws Exception {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(10000);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
            conn.setRequestProperty("X-Requested-With", "XMLHttpRequest");
            conn.setRequestProperty("User-Agent", DESKTOP_UA);
            conn.setRequestProperty("Accept", "application/json, text/javascript, */*; q=0.01");
            conn.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9");
            conn.setRequestProperty("Referer", BASE_OFFICIAL_URL + "/");
            byte[] payload = formBody.getBytes(StandardCharsets.UTF_8);
            conn.setFixedLengthStreamingMode(payload.length);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload);
            }
            int code = conn.getResponseCode();
            if (code >= 300 && code < 400) {
                String loc = conn.getHeaderField("Location");
                if (loc != null && loc.toLowerCase(Locale.ROOT).contains("/user/login")) {
                    throw new LoginWallException(loc);
                }
                throw new Exception("HTTP " + code);
            }
            if (code < 200 || code >= 300) {
                throw new Exception("HTTP " + code);
            }
            try (InputStream in = conn.getInputStream()) {
                return readStreamUtf8(in);
            }
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String stripTags(String html) {
        if (html == null || html.isEmpty()) return "";
        return html
            .replaceAll("(?is)<style[^>]*>.*?</style>", "")
            .replaceAll("(?is)<script[^>]*>.*?</script>", "")
            .replaceAll("(?i)<br\\s*/?>", "\n")
            .replaceAll("(?i)</(p|div|li|tr|h[1-6])>", "\n")
            .replaceAll("<[^>]+>", "")
            .replace("&nbsp;", " ")
            .replace("&amp;", "&")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&#39;", "'")
            .replaceAll("[ \\t]+\\n", "\n")
            .replaceAll("\\n{3,}", "\n\n")
            .trim();
    }

    private static String firstGroup(Pattern pattern, String text) {
        Matcher m = pattern.matcher(text);
        return m.find() ? m.group(1) : "";
    }

    private static String decode91wllmAnnouncement(String html) {
        Matcher m = UNZIP_CONTENT_PATTERN.matcher(html);
        if (!m.find()) return "";
        try {
            byte[] compressed = Base64.decode(m.group(1), Base64.DEFAULT);
            int sub1 = Integer.parseInt(m.group(2));
            int sub2 = Integer.parseInt(m.group(3));

            ByteArrayOutputStream inflatedOut = new ByteArrayOutputStream();
            try (InflaterInputStream inf = new InflaterInputStream(new ByteArrayInputStream(compressed))) {
                byte[] buf = new byte[4096];
                int n;
                while ((n = inf.read(buf)) != -1) {
                    inflatedOut.write(buf, 0, n);
                }
            }
            String inflated = new String(inflatedOut.toByteArray(), StandardCharsets.UTF_8);
            if (sub1 >= inflated.length()) return "";
            byte[] rawBytes = Base64.decode(inflated.substring(sub1), Base64.DEFAULT);
            String rawHtml = new String(rawBytes, StandardCharsets.UTF_8);
            String sliced = sub2 < rawHtml.length() ? rawHtml.substring(sub2) : rawHtml;
            String text = stripTags(sliced);
            if (!text.isEmpty()) {
                return text.length() > 1800 ? text.substring(0, 1800) : text;
            }
            if (sliced.toLowerCase().contains("<img")) {
                return "企业已发布图文招聘海报简章，点击下方官方公告链接可查看完整高清原图。";
            }
            return "";
        } catch (Exception e) {
            return "";
        }
    }

    private static JSONObject parseDetailHtml(String html, String sourceId) throws Exception {
        JSONObject det = new JSONObject();
        det.put("sourceId", sourceId);

        String cancelReason = stripTags(firstGroup(CANCEL_REASON_PATTERN, html)).replaceAll("[。.\\s]+$", "");
        boolean cancelled = !cancelReason.isEmpty() || html.contains("活动已取消");
        det.put("isCancelled", cancelled);
        if (cancelled) {
            det.put("cancelReason", cancelReason.isEmpty() ? "官网已标注活动取消" : cancelReason);
        }

        String addr = stripTags(firstGroup(DETAIL_ADDR_PATTERN, html));
        if (!addr.isEmpty() && !"地址待定".equals(addr)) {
            det.put("location", addr);
        }

        Set<String> posSet = new LinkedHashSet<>();
        Matcher pm = DETAIL_POS_PATTERN.matcher(html);
        while (pm.find() && posSet.size() < 12) {
            String p = stripTags(pm.group(1));
            if (!p.isEmpty()) posSet.add(p);
        }
        JSONArray posArr = new JSONArray();
        for (String p : posSet) posArr.put(p);
        det.put("positions", posArr);
        det.put("majorsText", String.join(" ", posSet));

        String ann = decode91wllmAnnouncement(html);
        if (!ann.isEmpty()) {
            det.put("announcement", ann);
        }
        return det;
    }

    private static List<JSONObject> parseTeachinListHtml(String html) throws Exception {
        List<JSONObject> list = new ArrayList<>();
        Matcher m = TEACHIN_LI_PATTERN.matcher(html);
        while (m.find()) {
            String sid = m.group(1);
            String body = m.group(2);
            String stateText = stripTags(firstGroup(STATE_PATTERN, body));
            String companyName = stripTags(firstGroup(TITLE_PATTERN, body));
            String locText = stripTags(firstGroup(LOC_SPAN_PATTERN, body));
            String timeRaw = stripTags(firstGroup(TIME_P_PATTERN, body));

            Matcher tm = TIME_VAL_PATTERN.matcher(timeRaw);
            if (companyName.isEmpty() || !tm.find()) continue;

            String normTime = tm.group(1).replace('.', '-') + " " + tm.group(2) + "-" + tm.group(3);
            if (locText.isEmpty()) {
                locText = stateText.contains("空") ? "线上宣讲" : "校内宣讲";
            }

            JSONObject obj = new JSONObject();
            obj.put("sourceId", sid);
            obj.put("companyName", companyName);
            obj.put("statusText", stateText);
            obj.put("location", locText);
            obj.put("timeText", normTime);
            obj.put("sourceUrl", BASE_OFFICIAL_URL + "/teachin/view/id/" + sid);
            list.add(obj);
        }
        return list;
    }

    private static JSONArray parseJobfairListHtml(String html) throws Exception {
        JSONArray arr = new JSONArray();
        Matcher m = JOBFAIR_LI_PATTERN.matcher(html);
        while (m.find() && arr.length() < 10) {
            String sid = m.group(1);
            String body = m.group(2);
            String lastSpan = "";
            Matcher sm = H5_TITLE_SPAN_PATTERN.matcher(body);
            while (sm.find()) {
                lastSpan = sm.group(1);
            }
            String title = stripTags(lastSpan).replaceFirst("^【学生邀请函】", "").trim();
            if (title.isEmpty()) continue;

            String place = stripTags(firstGroup(LOC_P_PATTERN, body));
            String date = stripTags(firstGroup(TIME_P_PATTERN, body)).replace('.', '-');

            JSONObject fair = new JSONObject();
            fair.put("title", title);
            fair.put("place", place.isEmpty() ? "武汉科技大学" : place);
            fair.put("date", date);
            fair.put("url", BASE_OFFICIAL_URL + "/jobfair/view/id/" + sid);
            arr.put(fair);
        }
        return arr;
    }

    private static void parseCalendarDateJson(
        String jsonStr,
        List<JSONObject> outTalks,
        List<JSONObject> outFairs,
        Set<String> seenTalks,
        Set<String> seenFairs
    ) {
        if (jsonStr == null || jsonStr.trim().isEmpty()) return;
        try {
            JSONObject obj = new JSONObject(jsonStr);
            List<String> keys = new ArrayList<>();
            Iterator<String> it = obj.keys();
            while (it.hasNext()) {
                String k = it.next();
                if (DATE_KEY_PATTERN.matcher(k).matches()) {
                    keys.add(k);
                }
            }
            Collections.sort(keys, (a, b) -> {
                Matcher ma = DATE_KEY_PATTERN.matcher(a);
                Matcher mb = DATE_KEY_PATTERN.matcher(b);
                if (!ma.matches() || !mb.matches()) return a.compareTo(b);
                int va = Integer.parseInt(ma.group(1)) * 10000 + Integer.parseInt(ma.group(2)) * 100 + Integer.parseInt(ma.group(3));
                int vb = Integer.parseInt(mb.group(1)) * 10000 + Integer.parseInt(mb.group(2)) * 100 + Integer.parseInt(mb.group(3));
                return Integer.compare(va, vb);
            });

            for (String key : keys) {
                String html = obj.optString(key, "");
                if (html.isEmpty()) continue;
                Matcher km = DATE_KEY_PATTERN.matcher(key);
                if (!km.matches()) continue;
                String dateStr = String.format(
                    Locale.US, "%04d-%02d-%02d",
                    Integer.parseInt(km.group(1)),
                    Integer.parseInt(km.group(2)),
                    Integer.parseInt(km.group(3))
                );

                Matcher pm = CALENDAR_PAIR_PATTERN.matcher(html);
                while (pm.find()) {
                    String attrs = pm.group(1);
                    String kind = pm.group(2);
                    String sid = pm.group(3);
                    String rawTitle = pm.group(4);
                    String subText = stripTags(pm.group(5)).replaceAll("^[\\s\\u3000]+|[\\s\\u3000]+$", "");

                    if ("teachin".equals(kind)) {
                        if (!seenTalks.add(sid)) continue;
                        String zone = "";
                        Matcher zm = DATA_ZONE_PATTERN.matcher(attrs);
                        if (zm.find()) {
                            zone = zm.group(1) != null ? zm.group(1) : (zm.group(2) != null ? zm.group(2) : zm.group(3));
                            zone = stripTags(zone);
                        }
                        String companyName = stripTags(rawTitle);
                        if (companyName.isEmpty()) continue;

                        Matcher tm = BRACKET_TIME_PATTERN.matcher(subText);
                        String sClock = "14:00";
                        String eClock = "16:00";
                        if (tm.find()) {
                            sClock = tm.group(1);
                            eClock = tm.group(2);
                        }

                        String loc = subText.replaceAll("【[^】]*】", "").replaceAll("^[\\s\\u3000]+|[\\s\\u3000]+$", "");
                        if (!zone.isEmpty() && loc.startsWith(zone + zone)) {
                            loc = loc.substring(zone.length()).trim();
                        }
                        if (loc.startsWith("空中宣讲会")) {
                            loc = loc.substring("空中宣讲会".length()).trim();
                            if (loc.isEmpty()) loc = "线上宣讲";
                        }
                        if (loc.isEmpty()) {
                            loc = zone.contains("空") ? "线上宣讲" : (zone.isEmpty() ? "校内宣讲" : zone);
                        }

                        JSONObject item = new JSONObject();
                        item.put("sourceId", sid);
                        item.put("companyName", companyName);
                        item.put("statusText", zone);
                        item.put("location", loc);
                        item.put("timeText", dateStr + " " + sClock + "-" + eClock);
                        item.put("sourceUrl", BASE_OFFICIAL_URL + "/teachin/view/id/" + sid);
                        outTalks.add(item);
                    } else if ("jobfair".equals(kind)) {
                        if (!seenFairs.add(sid)) continue;
                        String title = stripTags(rawTitle).replaceFirst("^【学生邀请函】", "").trim();
                        if (title.isEmpty()) continue;
                        String bracket = firstGroup(BRACKET_ANY_PATTERN, subText);
                        String place = subText.replaceAll("【[^】]*】", "").replaceAll("^[\\s\\u3000]+|[\\s\\u3000]+$", "");
                        if (place.isEmpty()) place = "武汉科技大学";
                        String date = bracket.matches("^\\d{2}:\\d{2}.*")
                            ? (dateStr + " " + bracket)
                            : (!bracket.isEmpty() ? (dateStr + " (" + bracket.replace("~", " ~ ") + ")") : dateStr);

                        JSONObject fair = new JSONObject();
                        fair.put("title", title);
                        fair.put("place", place);
                        fair.put("date", date);
                        fair.put("url", BASE_OFFICIAL_URL + "/jobfair/view/id/" + sid);
                        outFairs.add(fair);
                    }
                }
            }
        } catch (Exception ignored) {}
    }

    private static List<JSONObject> parseDesktopHomepageTalks(String html, int curYear, int curMonth) {
        List<JSONObject> out = new ArrayList<>();
        if (html == null || html.isEmpty()) return out;
        String[] blocks = html.split("<div class=\"cont clearfix\">");
        for (int i = 1; i < blocks.length; i++) {
            String blk = blocks[i];
            try {
                Matcher lm = DESKTOP_LINK_PATTERN.matcher(blk);
                if (!lm.find()) continue;
                String sid = lm.group(1);
                String companyName = stripTags(lm.group(2));
                if (companyName.isEmpty()) continue;

                Matcher dm = DESKTOP_DATE_PATTERN.matcher(blk);
                Matcher tm = DESKTOP_TIME_PATTERN.matcher(blk);
                if (!dm.find() || !tm.find()) continue;

                int month = Integer.parseInt(dm.group(1));
                int day = Integer.parseInt(dm.group(2));
                int year = curYear;
                if (month == 1 && curMonth == 12) year = curYear + 1;
                else if (month == 12 && curMonth == 1) year = curYear - 1;
                String dateStr = String.format(Locale.US, "%04d-%02d-%02d", year, month, day);
                String loc = stripTags(firstGroup(DESKTOP_ADDR_PATTERN, blk));
                if (loc.isEmpty()) loc = "校内宣讲";

                String statusText = "";
                if (blk.contains("已取消") || blk.contains("取消")) statusText = "已取消";
                else if (blk.contains("已举办")) statusText = "已举办";
                else if ((loc + companyName).contains("线上") || (loc + companyName).contains("空宣")) statusText = "空中宣讲会";

                JSONObject item = new JSONObject();
                item.put("sourceId", sid);
                item.put("companyName", companyName);
                item.put("statusText", statusText);
                item.put("location", loc);
                item.put("timeText", dateStr + " " + tm.group(1) + "-" + tm.group(2));
                item.put("sourceUrl", BASE_OFFICIAL_URL + "/teachin/view/id/" + sid);
                out.add(item);
            } catch (Exception ignored) {}
        }
        return out;
    }

    private void startNativeOfficialSync(boolean silent) {
        if (syncBusy) return;
        syncBusy = true;

        ioExecutor.execute(() -> {
            try {
                Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("GMT+8"));
                int currYear = cal.get(Calendar.YEAR);
                int currMonth = cal.get(Calendar.MONTH) + 1;
                int nextYear = currMonth == 12 ? currYear + 1 : currYear;
                int nextMonth = currMonth == 12 ? 1 : currMonth + 1;

                List<JSONObject> merged = new ArrayList<>();
                List<JSONObject> fairList = new ArrayList<>();
                Set<String> seen = new HashSet<>();
                Set<String> seenFairs = new HashSet<>();

                // 1) 主通道：免登录公开就业日历 JSON 接口 POST /default/date（本月 + 下月）
                try {
                    String body1 = "year=" + URLEncoder.encode(String.valueOf(currYear), "UTF-8")
                        + "&month=" + URLEncoder.encode(String.valueOf(currMonth), "UTF-8");
                    parseCalendarDateJson(httpPostForm(BASE_OFFICIAL_URL + "/default/date", body1), merged, fairList, seen, seenFairs);
                } catch (Exception ignored) {}
                try {
                    String body2 = "year=" + URLEncoder.encode(String.valueOf(nextYear), "UTF-8")
                        + "&month=" + URLEncoder.encode(String.valueOf(nextMonth), "UTF-8");
                    parseCalendarDateJson(httpPostForm(BASE_OFFICIAL_URL + "/default/date", body2), merged, fairList, seen, seenFairs);
                } catch (Exception ignored) {}

                // 2) 副通道：免登录公开桌面端首页 GET /
                try {
                    String homeHtml = httpGetHtml(BASE_OFFICIAL_URL + "/", DESKTOP_UA);
                    for (JSONObject item : parseDesktopHomepageTalks(homeHtml, currYear, currMonth)) {
                        String sid = item.optString("sourceId");
                        if (seen.add(sid)) merged.add(item);
                    }
                } catch (Exception ignored) {}

                // 3) 兼容通道：旧版移动端列表页（若未开启登录墙）
                if (merged.isEmpty()) {
                    try {
                        String p1 = httpGetHtml(BASE_OFFICIAL_URL + "/teachin/index?page=1", MOBILE_UA);
                        for (JSONObject item : parseTeachinListHtml(p1)) {
                            String sid = item.optString("sourceId");
                            if (seen.add(sid)) merged.add(item);
                        }
                    } catch (Exception ignored) {}
                }

                if (merged.isEmpty()) {
                    throw new Exception("未能获取到宣讲会排期");
                }

                // 按时间倒序，保留全部近期及最新最多 30 场
                Collections.sort(merged, (a, b) -> b.optString("timeText", "").compareTo(a.optString("timeText", "")));
                if (merged.size() > 30) {
                    merged = new ArrayList<>(merged.subList(0, 30));
                }

                // 预拉取前 4 场详情（若遇 /user/login 跳转则立即锁定跳过，确保下拉刷新 <1s 完成）
                boolean detailLocked = false;
                int limit = Math.min(4, merged.size());
                for (int i = 0; i < limit && !detailLocked; i++) {
                    JSONObject item = merged.get(i);
                    String sid = item.optString("sourceId");
                    try {
                        String dHtml = httpGetHtml(BASE_OFFICIAL_URL + "/teachin/view/id/" + sid, MOBILE_UA);
                        JSONObject det = parseDetailHtml(dHtml, sid);
                        if (det.optBoolean("isCancelled")) {
                            item.put("isCancelled", true);
                            item.put("cancelReason", det.optString("cancelReason"));
                        }
                        if (det.has("positions")) item.put("positions", det.getJSONArray("positions"));
                        if (det.has("announcement")) item.put("announcement", det.getString("announcement"));
                    } catch (LoginWallException e) {
                        detailLocked = true;
                    } catch (Exception ignored) {}
                }

                JSONArray jobfairs = new JSONArray();
                for (int i = 0; i < Math.min(12, fairList.size()); i++) {
                    jobfairs.put(fairList.get(i));
                }
                if (jobfairs.length() == 0) {
                    try {
                        String jfHtml = httpGetHtml(BASE_OFFICIAL_URL + "/jobfair/index?page=1", MOBILE_UA);
                        jobfairs = parseJobfairListHtml(jfHtml);
                    } catch (Exception ignored) {}
                }

                JSONArray talksArr = new JSONArray();
                for (JSONObject t : merged) talksArr.put(t);

                JSONObject out = new JSONObject();
                out.put("ok", true);
                out.put("silent", silent);
                out.put("syncedAt", System.currentTimeMillis());
                out.put("talks", talksArr);
                if (jobfairs.length() > 0) out.put("jobfairs", jobfairs);

                syncBusy = false;
                mainHandler.post(() -> {
                    if (swipeRefresh != null) swipeRefresh.setRefreshing(false);
                });
                dispatchToMainJs("onOfficialSyncDone", out.toString());
            } catch (Exception e) {
                syncBusy = false;
                mainHandler.post(() -> {
                    if (swipeRefresh != null) swipeRefresh.setRefreshing(false);
                });
                if (!silent) {
                    try {
                        JSONObject err = new JSONObject();
                        err.put("message", "连接就业网失败：" + e.getMessage());
                        dispatchToMainJs("onOfficialSyncError", err.toString());
                    } catch (Exception ignored) {}
                }
            }
        });
    }

    public class AndroidBridge {

        @JavascriptInterface
        public boolean isAndroidApp() {
            return true;
        }

        @JavascriptInterface
        public void setSystemBarTheme(boolean isDark) {
            mainHandler.post(() -> applySystemBarAppearance(isDark));
        }

        @JavascriptInterface
        public void copyText(String text, String toastMsg) {
            mainHandler.post(() -> {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) {
                    cm.setPrimaryClip(ClipData.newPlainText("wust-talks", text == null ? "" : text));
                }
                if (toastMsg != null && !toastMsg.isEmpty()) {
                    Toast.makeText(MainActivity.this, toastMsg, Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public void shareText(String title, String text) {
            mainHandler.post(() -> {
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("text/plain");
                send.putExtra(Intent.EXTRA_SUBJECT, title == null ? "武科大宣讲会" : title);
                send.putExtra(Intent.EXTRA_TEXT, text == null ? "" : text);
                startActivity(Intent.createChooser(send, "分享宣讲会信息"));
            });
        }

        @JavascriptInterface
        public void addCalendarEvent(String title, String location, String description, long startMs, long endMs) {
            mainHandler.post(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_INSERT)
                        .setData(CalendarContract.Events.CONTENT_URI)
                        .putExtra(CalendarContract.Events.TITLE, title)
                        .putExtra(CalendarContract.Events.EVENT_LOCATION, location)
                        .putExtra(CalendarContract.Events.DESCRIPTION, description)
                        .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, startMs)
                        .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, endMs);
                    startActivity(intent);
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "未检测到系统日历应用", Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public void openExternalUrl(String url) {
            if (url != null && (url.startsWith("https://") || url.startsWith("http://"))) {
                mainHandler.post(() -> openUrlInExternalBrowser(url));
            }
        }

        @JavascriptInterface
        public void finishRefreshing() {
            mainHandler.post(() -> {
                if (swipeRefresh != null) {
                    swipeRefresh.setRefreshing(false);
                }
            });
        }

        @JavascriptInterface
        public void syncOfficialSite() {
            startNativeOfficialSync(false);
        }

        @JavascriptInterface
        public void syncOfficialSiteSilent() {
            startNativeOfficialSync(true);
        }

        @JavascriptInterface
        public void fetchTalkDetail(String sourceId) {
            if (sourceId == null || !sourceId.matches("\\d+")) return;
            ioExecutor.execute(() -> {
                try {
                    String html = httpGetHtml(BASE_OFFICIAL_URL + "/teachin/view/id/" + sourceId);
                    JSONObject det = parseDetailHtml(html, sourceId);
                    dispatchToMainJs("onOfficialDetailDone", det.toString());
                } catch (Exception ignored) {}
            });
        }
    }

    @Override
    protected void onDestroy() {
        ioExecutor.shutdownNow();
        if (mainWebView != null) {
            mainWebView.destroy();
            mainWebView = null;
        }
        super.onDestroy();
    }
}
