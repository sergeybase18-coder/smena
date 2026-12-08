package ru.smenapay.app;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;

/** Full-screen alarm over the lock screen. The tone is the notification's; closing it stops the sound. */
public class AlarmActivity extends Activity {
    private static final int INK = Color.rgb(0x18, 0x25, 0x22), LIME = Color.rgb(0xC5, 0xEF, 0x6C);

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(INK);
        getWindow().setNavigationBarColor(INK);
        Intent in = getIntent();
        String label = in.getStringExtra("label"), job = in.getStringExtra("job");

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        root.setBackgroundColor(INK);
        int pad = dp(28);
        root.setPadding(pad, dp(90), pad, dp(48));

        root.addView(text(LocalTime.now().format(DateTimeFormatter.ofPattern("HH:mm")), 64, Color.WHITE, true));
        TextView title = text("Смена: " + (label == null || label.isEmpty() ? "по плану" : label), 26, LIME, true);
        title.setPadding(0, dp(24), 0, dp(8));
        root.addView(title);
        root.addView(text("Начало " + AlarmReceiver.when(in.getStringExtra("start")) + (job == null || job.isEmpty() ? "" : "\n" + job), 17, Color.rgb(0xC9, 0xD2, 0xCC), false));

        LinearLayout spacer = new LinearLayout(this);
        root.addView(spacer, new LinearLayout.LayoutParams(1, 0, 1f));

        Button snooze = button("Отложить на 10 минут", Color.argb(40, 255, 255, 255), Color.WHITE);
        snooze.setOnClickListener(v -> { AlarmReceiver.snooze(this, in); close(); });
        root.addView(snooze, buttonParams());
        Button stop = button("Остановить", LIME, INK);
        stop.setOnClickListener(v -> close());
        LinearLayout.LayoutParams sp = buttonParams();
        sp.topMargin = dp(12);
        root.addView(stop, sp);
        setContentView(root);
    }

    private void close() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) nm.cancel(AlarmReceiver.NOTIFY_SHIFT);
        finish();
    }

    @Override public void onBackPressed() { /* a single accidental tap must not dismiss the alarm silently */ }

    private int dp(int v) { return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()); }

    private TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        t.setGravity(Gravity.CENTER);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private Button button(String label, int bg, int fg) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        b.setTextColor(fg);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable d = new GradientDrawable();
        d.setColor(bg);
        d.setCornerRadius(dp(18));
        b.setBackground(d);
        b.setStateListAnimator(null);
        return b;
    }

    private LinearLayout.LayoutParams buttonParams() { return new LinearLayout.LayoutParams(-1, dp(64)); }
}
