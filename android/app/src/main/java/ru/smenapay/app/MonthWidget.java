package ru.smenapay.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.StyleSpan;
import android.widget.RemoteViews;
import org.json.JSONObject;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

/** Home-screen month: days with shifts tinted by the job colour, night shifts in blue text, today in lime. */
public class MonthWidget extends AppWidgetProvider {
    private static final int CELLS = 42;

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { render(c, m, ids); AlarmStore.scheduleWidgetRefresh(c); }

    static int cellId(Context c, int i) { return c.getResources().getIdentifier("d" + i, "id", c.getPackageName()); }

    static int tint(String hex) {
        try {
            int col = Color.parseColor(hex);
            return Color.argb(150, Color.red(col), Color.green(col), Color.blue(col));
        } catch (Exception e) { return Color.argb(150, 0x71, 0x97, 0x4f); }
    }

    static void render(Context c, AppWidgetManager m, int[] ids) {
        Locale ru = new Locale("ru");
        LocalDate today = LocalDate.now(), first = today.withDayOfMonth(1);
        int offset = first.getDayOfWeek().getValue() - 1, length = first.lengthOfMonth();
        JSONObject days = AlarmStore.payload(c).optJSONObject("days");
        String title = first.format(DateTimeFormatter.ofPattern("LLLL yyyy", ru));
        title = title.substring(0, 1).toUpperCase(ru) + title.substring(1);
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_month);
            v.setTextViewText(R.id.month_title, title);
            v.setOnClickPendingIntent(R.id.month_root, AlarmStore.openApp(c, null, 9200 + id % 100));
            for (int i = 0; i < CELLS; i++) {
                int cell = cellId(c, i);
                int day = i - offset + 1;
                if (day < 1 || day > length) {
                    v.setTextViewText(cell, "");
                    v.setInt(cell, "setBackgroundColor", Color.TRANSPARENT);
                    continue;
                }
                LocalDate date = first.withDayOfMonth(day);
                JSONObject info = days == null ? null : days.optJSONObject(date.toString());
                boolean isToday = date.equals(today);
                CharSequence text = String.valueOf(day);
                if (isToday) {
                    SpannableString bold = new SpannableString(text);
                    bold.setSpan(new StyleSpan(Typeface.BOLD), 0, bold.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                    text = bold;
                }
                v.setTextViewText(cell, text);
                v.setInt(cell, "setBackgroundColor", info == null ? Color.TRANSPARENT : tint(info.optString("c")));
                int color = isToday ? Color.rgb(0xC5, 0xEF, 0x6C)
                        : info != null && info.optBoolean("n") ? Color.rgb(0xC9, 0xD6, 0xFF)
                        : info != null ? Color.WHITE
                        : date.getDayOfWeek().getValue() >= 6 ? Color.rgb(0x8F, 0x9A, 0x94) : Color.rgb(0xC9, 0xD2, 0xCC);
                v.setTextColor(cell, color);
            }
            m.updateAppWidget(id, v);
        }
    }
}
