package ru.smenapay.app;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

/** Fires a shift alarm, a quiet reminder or a payday note; also handles "Отложить" and "Остановить". */
public class AlarmReceiver extends BroadcastReceiver {
    static final int NOTIFY_SHIFT = 7001, NOTIFY_PAYDAY = 7002;
    static final String STOP = "ru.smenapay.app.STOP", SNOOZE = "ru.smenapay.app.SNOOZE";

    @Override public void onReceive(Context c, Intent intent) {
        String action = intent.getAction() == null ? "" : intent.getAction();
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (STOP.equals(action)) { if (nm != null) nm.cancel(NOTIFY_SHIFT); return; }
        if (SNOOZE.equals(action)) { snooze(c, intent); if (nm != null) nm.cancel(NOTIFY_SHIFT); return; }
        String kind = intent.getStringExtra("kind");
        if ("payday".equals(kind)) { payday(c, intent); return; }
        if ("quiet_on".equals(kind)) { quietOn(c); return; }
        if ("quiet_off".equals(kind)) { quietOff(c); return; }
        if ("shift".equals(kind)) shift(c, intent);
    }

    /** Turns on priority mode only if the phone was in normal mode; remembers that the app did it. */
    static void quietOn(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null || !nm.isNotificationPolicyAccessGranted()) return;
        if (nm.getCurrentInterruptionFilter() == NotificationManager.INTERRUPTION_FILTER_ALL) {
            nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY);
            AlarmStore.prefs(c).edit().putBoolean("quietByApp", true).apply();
        }
    }
    /** Restores normal mode only if the app turned quiet on and the user has not changed it since. */
    static void quietOff(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null || !AlarmStore.prefs(c).getBoolean("quietByApp", false)) return;
        AlarmStore.prefs(c).edit().putBoolean("quietByApp", false).apply();
        if (nm.isNotificationPolicyAccessGranted() && nm.getCurrentInterruptionFilter() == NotificationManager.INTERRUPTION_FILTER_PRIORITY)
            nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_ALL);
    }

    static String when(String start) {
        try {
            LocalDateTime t = LocalDateTime.parse(start);
            return t.format(DateTimeFormatter.ofPattern("d MMMM, HH:mm", new Locale("ru")));
        } catch (Exception e) { return start == null ? "" : start.replace('T', ' '); }
    }

    static void snooze(Context c, Intent from) {
        Intent x = new Intent();
        if (from.getExtras() != null) x.putExtras(from.getExtras());
        x.putExtra("snoozed", true);
        AlarmStore.setAlarm(c, System.currentTimeMillis() + 10 * 60000L, AlarmStore.TEST_CODE + 1, x, true);
    }

    static Intent copy(Context c, Intent from, String action) {
        Intent i = new Intent(c, AlarmReceiver.class).setAction(action);
        if (from.getExtras() != null) i.putExtras(from.getExtras());
        return i;
    }

    static void shift(Context c, Intent intent) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        boolean sound = intent.getBooleanExtra("sound", false);
        String label = intent.getStringExtra("label"), job = intent.getStringExtra("job"), shiftId = intent.getStringExtra("shiftId");
        String title = "Смена: " + (label == null || label.isEmpty() ? "по плану" : label);
        String text = when(intent.getStringExtra("start")) + (job == null || job.isEmpty() ? "" : " · " + job);
        PendingIntent open = AlarmStore.openApp(c, shiftId, 9001);
        Notification.Builder b = new Notification.Builder(c, sound ? AlarmStore.alarmChannel(c) : AlarmStore.silentChannel(c))
                .setSmallIcon(R.drawable.ic_stat_smena)
                .setContentTitle(title)
                .setContentText(text)
                .setContentIntent(open)
                .setAutoCancel(true)
                .setCategory(sound ? Notification.CATEGORY_ALARM : Notification.CATEGORY_REMINDER)
                .setVisibility(Notification.VISIBILITY_PUBLIC);
        if (sound) {
            Intent full = new Intent(c, AlarmActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION);
            if (intent.getExtras() != null) full.putExtras(intent.getExtras());
            PendingIntent fullPi = PendingIntent.getActivity(c, 9002, full, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            b.setFullScreenIntent(fullPi, true)
                    .setOngoing(true)
                    .setDeleteIntent(PendingIntent.getBroadcast(c, 9003, copy(c, intent, STOP), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
                    .addAction(new Notification.Action.Builder(null, "Отложить 10 мин",
                            PendingIntent.getBroadcast(c, 9004, copy(c, intent, SNOOZE), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)).build())
                    .addAction(new Notification.Action.Builder(null, "Остановить",
                            PendingIntent.getBroadcast(c, 9005, copy(c, intent, STOP), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)).build());
        }
        Notification n = b.build();
        if (sound) n.flags |= Notification.FLAG_INSISTENT; // repeat the tone until stopped
        try { nm.notify(NOTIFY_SHIFT, n); } catch (SecurityException ignored) { }
    }

    static void payday(Context c, Intent intent) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        String label = intent.getStringExtra("label"), job = intent.getStringExtra("job");
        Notification n = new Notification.Builder(c, AlarmStore.silentChannel(c))
                .setSmallIcon(R.drawable.ic_stat_smena)
                .setContentTitle("Сегодня " + (label == null ? "выплата" : label.toLowerCase(new Locale("ru"))) + (job == null || job.isEmpty() ? "" : " · " + job))
                .setContentText("Когда деньги придут, отметьте их в «Смене» → «Получил деньги».")
                .setContentIntent(AlarmStore.openApp(c, null, 9006))
                .setAutoCancel(true)
                .build();
        try { nm.notify(NOTIFY_PAYDAY, n); } catch (SecurityException ignored) { }
        AlarmStore.scheduleAll(c); // book the next month
    }
}
