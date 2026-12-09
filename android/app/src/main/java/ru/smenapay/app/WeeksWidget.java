package ru.smenapay.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.RelativeSizeSpan;
import android.text.style.StyleSpan;
import android.widget.RemoteViews;
import org.json.JSONObject;
import java.time.LocalDate;

/** This week and the next one, Monday first: day number and a short shift name in the job colour. */
public class WeeksWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { render(c, m, ids); AlarmStore.scheduleWidgetRefresh(c); }

    static void render(Context c, AppWidgetManager m, int[] ids) {
        LocalDate today = LocalDate.now(), monday = today.minusDays(today.getDayOfWeek().getValue() - 1);
        JSONObject days = AlarmStore.payload(c).optJSONObject("days");
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_weeks);
            v.setOnClickPendingIntent(R.id.weeks_root, AlarmStore.openApp(c, null, 9300 + id % 100));
            for (int i = 0; i < 14; i++) {
                int cell = c.getResources().getIdentifier("w" + i, "id", c.getPackageName());
                LocalDate date = monday.plusDays(i);
                JSONObject info = days == null ? null : days.optJSONObject(date.toString());
                String num = String.valueOf(date.getDayOfMonth()), label = info == null ? "" : info.optString("l");
                SpannableString text = new SpannableString(label.isEmpty() ? num : num + "\n" + label);
                if (!label.isEmpty()) text.setSpan(new RelativeSizeSpan(0.8f), num.length() + 1, text.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                if (date.equals(today)) text.setSpan(new StyleSpan(Typeface.BOLD), 0, num.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                v.setTextViewText(cell, text);
                v.setInt(cell, "setBackgroundColor", info == null ? Color.argb(18, 255, 255, 255) : MonthWidget.tint(info.optString("c")));
                v.setTextColor(cell, date.equals(today) ? Color.rgb(0xC5, 0xEF, 0x6C)
                        : info != null && info.optBoolean("n") ? Color.rgb(0xC9, 0xD6, 0xFF)
                        : info != null ? Color.WHITE : date.isBefore(today) ? Color.rgb(0x6F, 0x7A, 0x74) : Color.rgb(0xC9, 0xD2, 0xCC));
            }
            m.updateAppWidget(id, v);
        }
    }
}
