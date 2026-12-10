package ru.smenapay.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;
import org.json.JSONArray;
import org.json.JSONObject;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

/** Home-screen widget: the shift in progress or the next planned one. */
public class ShiftWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { render(c, m, ids); AlarmStore.scheduleWidgetRefresh(c); }

    @Override public void onReceive(Context c, Intent intent) {
        super.onReceive(c, intent);
        if (AppWidgetManager.ACTION_APPWIDGET_UPDATE.equals(intent.getAction()) && intent.getIntArrayExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS) == null) {
            AlarmStore.updateWidgets(c);
            AlarmStore.scheduleWidgetRefresh(c);
        }
    }

    static void render(Context c, AppWidgetManager m, int[] ids) {
        Locale ru = new Locale("ru");
        JSONObject next = null;
        boolean running = false;
        long now = System.currentTimeMillis();
        JSONArray shifts = AlarmStore.payload(c).optJSONArray("shifts");
        for (int i = 0; shifts != null && i < shifts.length(); i++) {
            JSONObject s = shifts.optJSONObject(i);
            if (s == null) continue;
            long start = AlarmStore.epoch(s.optString("start")), end = AlarmStore.epoch(s.optString("end"));
            if (end <= now || start < 0) continue;
            if (next == null || start < AlarmStore.epoch(next.optString("start"))) { next = s; running = start <= now; }
        }
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_shift);
            v.setOnClickPendingIntent(R.id.widget_root, AlarmStore.openApp(c, next == null ? null : next.optString("id"), 9100 + id % 100));
            if (AlarmStore.payload(c).optBoolean("locked")) {
                v.setTextViewText(R.id.widget_title, "Смена Плюс");
                v.setTextViewText(R.id.widget_day, "Виджет — в «Смена Плюс»");
                v.setTextViewText(R.id.widget_time, "Откройте «Смену», чтобы подключить");
                v.setViewVisibility(R.id.widget_job, View.GONE);
            } else if (next == null) {
                v.setTextViewText(R.id.widget_title, "Ближайшая смена");
                v.setTextViewText(R.id.widget_day, "Нет смен по плану");
                v.setTextViewText(R.id.widget_time, "Добавьте смену в «Смене»");
                v.setViewVisibility(R.id.widget_job, View.GONE);
            } else {
                LocalDateTime start = LocalDateTime.parse(next.optString("start")), end = LocalDateTime.parse(next.optString("end"));
                LocalDate today = LocalDate.now();
                String day = start.toLocalDate().equals(today) ? "Сегодня" : start.toLocalDate().equals(today.plusDays(1)) ? "Завтра"
                        : start.format(DateTimeFormatter.ofPattern("EEEE, d MMMM", ru));
                day = day.substring(0, 1).toUpperCase(ru) + day.substring(1);
                DateTimeFormatter hm = DateTimeFormatter.ofPattern("HH:mm");
                v.setTextViewText(R.id.widget_title, running ? "Идёт смена" : "Ближайшая смена");
                v.setTextViewText(R.id.widget_day, running ? "до " + end.format(hm) + (end.toLocalDate().equals(today) ? "" : ", " + end.format(DateTimeFormatter.ofPattern("d MMM", ru))) : day);
                v.setTextViewText(R.id.widget_time, next.optString("label") + " · " + start.format(hm) + "–" + end.format(hm) + (end.toLocalDate().isAfter(start.toLocalDate()) ? " +1" : ""));
                String job = next.optString("job");
                v.setViewVisibility(R.id.widget_job, job.isEmpty() ? View.GONE : View.VISIBLE);
                v.setTextViewText(R.id.widget_job, job);
            }
            m.updateAppWidget(id, v);
        }
    }
}
