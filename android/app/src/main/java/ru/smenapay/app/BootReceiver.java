package ru.smenapay.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** The system forgets alarms on reboot; time, time zone, app update or exact-alarm permission changes move them. */
public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent intent) {
        AlarmStore.scheduleAll(c);
    }
}
