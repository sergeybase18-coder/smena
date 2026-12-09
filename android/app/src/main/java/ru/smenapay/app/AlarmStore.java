package ru.smenapay.app;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;

/**
 * Keeps the schedule sent by the web app and turns it into system alarms.
 * Times arrive as local wall-clock strings ("2026-12-09T08:00") and are converted with the
 * current time zone every time, so a time zone change only needs a reschedule.
 */
final class AlarmStore {
    static final String PREFS = "smena.native";
    static final String CHANNEL_INFO = "smena.info";
    static final int SHIFT_BASE = 1000, PAYDAY_BASE = 3000, WIDGET_CODE = 4000, TEST_CODE = 4500, QUIET_BASE = 5000, MAX_QUIET = 40;
    static final int MAX_ALARMS = 40, MAX_PAYDAYS = 16;

    private AlarmStore() {}

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    static JSONObject payload(Context c) {
        try { return new JSONObject(prefs(c).getString("payload", "{}")); } catch (Exception e) { return new JSONObject(); }
    }

    static void save(Context c, String json) {
        try { new JSONObject(json); } catch (Exception e) { return; }
        prefs(c).edit().putString("payload", json).apply();
        scheduleAll(c);
    }

    static long epoch(String local) {
        try { return LocalDateTime.parse(local).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli(); }
        catch (Exception e) { return -1; }
    }

    static boolean canExact(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        return Build.VERSION.SDK_INT < 31 || (am != null && am.canScheduleExactAlarms());
    }

    static PendingIntent receiverIntent(Context c, int code, Intent extras, int flags) {
        Intent i = new Intent(c, AlarmReceiver.class);
        if (extras != null) i.putExtras(extras);
        i.setAction("ru.smenapay.app.ALARM." + code);
        return PendingIntent.getBroadcast(c, code, i, flags | PendingIntent.FLAG_IMMUTABLE);
    }

    static PendingIntent openApp(Context c, String shiftId, int code) {
        Intent i = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (shiftId != null) i.putExtra("shiftId", shiftId);
        return PendingIntent.getActivity(c, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** One alarm: sound alarms use setAlarmClock (status bar icon, survives Doze); others exact or best effort. */
    static void setAlarm(Context c, long at, int code, Intent extras, boolean alarmClock) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (am == null) return;
        PendingIntent pi = receiverIntent(c, code, extras, PendingIntent.FLAG_UPDATE_CURRENT);
        try {
            if (canExact(c)) {
                if (alarmClock) am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, openApp(c, extras == null ? null : extras.getStringExtra("shiftId"), code + 10000)), pi);
                else am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            }
        } catch (SecurityException e) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
        }
    }

    static void cancel(Context c, int code) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        PendingIntent pi = receiverIntent(c, code, null, PendingIntent.FLAG_NO_CREATE);
        if (am != null && pi != null) { am.cancel(pi); pi.cancel(); }
    }

    static void scheduleAll(Context c) {
        for (int i = 0; i < MAX_ALARMS; i++) cancel(c, SHIFT_BASE + i);
        for (int i = 0; i < MAX_PAYDAYS; i++) cancel(c, PAYDAY_BASE + i);
        for (int i = 0; i < MAX_QUIET * 2; i++) cancel(c, QUIET_BASE + i);
        JSONObject p = payload(c);
        long now = System.currentTimeMillis();
        boolean enabled = p.optBoolean("enabled", false), sound = p.optBoolean("sound", false);
        int lead = p.optInt("lead", 60);
        if (enabled) {
            JSONArray alarms = p.optJSONArray("alarms");
            int n = 0;
            for (int i = 0; alarms != null && i < alarms.length() && n < MAX_ALARMS; i++) {
                JSONObject a = alarms.optJSONObject(i);
                if (a == null) continue;
                long start = epoch(a.optString("start"));
                long at = start - a.optInt("lead", lead) * 60000L;
                if (start < 0 || at <= now) continue;
                Intent x = new Intent();
                x.putExtra("kind", "shift").putExtra("shiftId", a.optString("id")).putExtra("label", a.optString("label"))
                        .putExtra("job", a.optString("job")).putExtra("start", a.optString("start")).putExtra("sound", sound);
                setAlarm(c, at, SHIFT_BASE + n, x, sound);
                n++;
            }
            JSONArray paydays = p.optJSONArray("paydays");
            int k = 0;
            LocalDate today = LocalDate.now();
            for (int i = 0; paydays != null && i < paydays.length(); i++) {
                JSONObject d = paydays.optJSONObject(i);
                if (d == null) continue;
                for (int m = 0; m < 2 && k < MAX_PAYDAYS; m++) {
                    LocalDate month = today.withDayOfMonth(1).plusMonths(m);
                    LocalDate date = month.withDayOfMonth(Math.min(Math.max(1, d.optInt("day", 1)), month.lengthOfMonth()));
                    long at = date.atTime(10, 0).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
                    if (at <= now) continue;
                    Intent x = new Intent();
                    x.putExtra("kind", "payday").putExtra("label", d.optString("label")).putExtra("job", d.optString("job"));
                    setAlarm(c, at, PAYDAY_BASE + k, x, false);
                    k++;
                }
            }
        }
        scheduleQuiet(c, p, now);
        scheduleWidgetRefresh(c);
        updateWidgets(c);
    }

    static boolean quietAllowed(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        return nm != null && nm.isNotificationPolicyAccessGranted();
    }

    /** «Не беспокоить» from the start to the end of each planned shift (alarms still ring). */
    static void scheduleQuiet(Context c, JSONObject p, long now) {
        JSONArray quiet = p.optJSONArray("quiet");
        if (quiet == null || quiet.length() == 0) { AlarmReceiver.quietOff(c); return; }
        if (!quietAllowed(c)) return;
        boolean inside = false;
        for (int i = 0, n = 0; i < quiet.length() && n < MAX_QUIET; i++) {
            JSONObject s = quiet.optJSONObject(i);
            if (s == null) continue;
            long start = epoch(s.optString("start")), end = epoch(s.optString("end"));
            if (start < 0 || end <= now) continue;
            if (start <= now) inside = true;
            else setAlarm(c, start, QUIET_BASE + n * 2, new Intent().putExtra("kind", "quiet_on"), false);
            setAlarm(c, end, QUIET_BASE + n * 2 + 1, new Intent().putExtra("kind", "quiet_off"), false);
            n++;
        }
        if (inside) AlarmReceiver.quietOn(c);
    }

    /** The widget is redrawn when the next shift starts or ends and at midnight. */
    static void scheduleWidgetRefresh(Context c) {
        long now = System.currentTimeMillis();
        long next = LocalDate.now().plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli();
        JSONArray shifts = payload(c).optJSONArray("shifts");
        for (int i = 0; shifts != null && i < shifts.length(); i++) {
            JSONObject s = shifts.optJSONObject(i);
            if (s == null) continue;
            for (String key : new String[]{"start", "end"}) {
                long t = epoch(s.optString(key));
                if (t > now && t < next) next = t;
            }
        }
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (am == null) return;
        Intent i = new Intent(c, ShiftWidget.class).setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
        PendingIntent pi = PendingIntent.getBroadcast(c, WIDGET_CODE, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        am.set(AlarmManager.RTC, next + 1000, pi);
    }

    static void updateWidgets(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        if (m == null) return;
        int[] ids = m.getAppWidgetIds(new ComponentName(c, ShiftWidget.class));
        if (ids.length > 0) ShiftWidget.render(c, m, ids);
        int[] weeks = m.getAppWidgetIds(new ComponentName(c, WeeksWidget.class));
        if (weeks.length > 0) WeeksWidget.render(c, m, weeks);
        int[] months = m.getAppWidgetIds(new ComponentName(c, MonthWidget.class));
        if (months.length > 0) MonthWidget.render(c, m, months);
    }

    // ---- notification channels -------------------------------------------------------------

    static Uri tone(Context c) {
        String saved = prefs(c).getString("tone", null);
        if (saved != null) return Uri.parse(saved);
        Uri def = RingtoneManager.getActualDefaultRingtoneUri(c, RingtoneManager.TYPE_ALARM);
        return def != null ? def : RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
    }

    /** Channel sound cannot change after creation, so the alarm channel id follows the chosen tone. */
    static String alarmChannel(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        String id = "smena.alarm." + Integer.toHexString(tone(c).toString().hashCode());
        if (nm != null && nm.getNotificationChannel(id) == null) {
            for (NotificationChannel old : nm.getNotificationChannels())
                if (old.getId().startsWith("smena.alarm.")) nm.deleteNotificationChannel(old.getId());
            NotificationChannel ch = new NotificationChannel(id, "Будильник смены", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Сигнал перед сменой. Громкость — как у будильника телефона.");
            ch.setSound(tone(c), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            ch.enableVibration(true);
            ch.setVibrationPattern(new long[]{0, 700, 500, 700});
            ch.setBypassDnd(true);
            ch.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(ch);
        }
        return id;
    }

    static String silentChannel(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm != null && nm.getNotificationChannel(CHANNEL_INFO) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL_INFO, "Напоминания и выплаты", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Напоминание о смене без будильника и дни выплат.");
            nm.createNotificationChannel(ch);
        }
        return CHANNEL_INFO;
    }

    static String toneTitle(Context c) {
        try {
            android.media.Ringtone r = RingtoneManager.getRingtone(c, tone(c));
            return r == null ? "Стандартный сигнал" : r.getTitle(c);
        } catch (Exception e) { return "Стандартный сигнал"; }
    }
}
