package com.heavymoose.listen.update

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.heavymoose.listen.diag.Diagnostics
import com.heavymoose.listen.ui.MainActivity
import java.util.concurrent.TimeUnit

/**
 * Background update check, about once a day (WorkManager; any network, battery not low). Same privacy
 * rules as the in-app check: one anonymous GET of the static latest.json, nothing about the phone sent.
 * When a newer same-signer version exists it posts ONE silent notification per version
 * ("Heavy Moose update available"). It never downloads, never touches audio and never interrupts playback:
 * the channel is low-importance (no sound, no vibration, no heads-up). Tapping it opens the in-app update
 * flow, which downloads, verifies and hands off to Android's installer for the user's confirmation.
 */
object UpdateNotifier {
    const val CHANNEL = "updates"
    const val WORK = "hm-update-check"
    const val NOTIFICATION_ID = 4201
    const val EXTRA_OPEN_UPDATE = "com.heavymoose.listen.OPEN_UPDATE"
    private const val PREFS = "updates"
    private const val KEY_ENABLED = "notifyEnabled"
    private const val KEY_NOTIFIED = "notifiedVersion"

    fun enabled(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_ENABLED, true)

    fun setEnabled(c: Context, on: Boolean) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY_ENABLED, on).apply()
        Diagnostics.log("update_notifications", "enabled" to on)
        schedule(c)
        if (!on) NotificationManagerCompat.from(c).cancel(NOTIFICATION_ID)
    }

    /** Called on every app start: keeps exactly one periodic check while enabled, none when disabled. */
    fun schedule(c: Context) {
        // WorkManager initialises itself through androidx.startup; JVM unit tests (Robolectric) don't run it.
        val wm = try { WorkManager.getInstance(c) } catch (e: IllegalStateException) { Diagnostics.log("update_schedule_unavailable"); return }
        if (!enabled(c)) { wm.cancelUniqueWork(WORK); return }
        val req = PeriodicWorkRequestBuilder<UpdateWorker>(24, TimeUnit.HOURS, 4, TimeUnit.HOURS)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).setRequiresBatteryNotLow(true).build())
            .setInitialDelay(6, TimeUnit.HOURS)
            .build()
        wm.enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, req)
    }

    /**
     * Test builds only: make the SAME periodic work run now (WorkManager's next-schedule-time override for
     * one period; later runs return to the daily cadence). WorkManager ignores a plain JobScheduler
     * force-run that comes before the scheduled time, so this is how the suites trigger the real worker.
     */
    fun runPeriodicNowForTest(c: Context, once: Boolean = false) {
        if (!com.heavymoose.listen.BuildConfig.TEST_HOOKS || !enabled(c)) return
        if (once) {
            // WorkManager will not run the periodic job again within its minimum interval (15 min), so a
            // repeat run in the suites uses the same worker class as a one-time request with the same constraints.
            WorkManager.getInstance(c).enqueue(androidx.work.OneTimeWorkRequestBuilder<UpdateWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).setRequiresBatteryNotLow(true).build()).build())
            Diagnostics.log("update_worker_run_once_requested"); return
        }
        val req = PeriodicWorkRequestBuilder<UpdateWorker>(24, TimeUnit.HOURS, 4, TimeUnit.HOURS)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).setRequiresBatteryNotLow(true).build())
            .setNextScheduleTimeOverride(System.currentTimeMillis())
            .build()
        WorkManager.getInstance(c).enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.UPDATE, req)
        Diagnostics.log("update_worker_run_now_requested")
    }

    fun ensureChannel(c: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = c.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL) == null) nm.createNotificationChannel(
            NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_LOW).apply {
                description = "A new version of the Heavy Moose app is available (silent; never interrupts playback)."
                setSound(null, null); enableVibration(false); setShowBadge(true)
            })
    }

    /** Posts the notification once per versionCode. Returns true if it was shown. */
    fun notifyIfNew(c: Context, m: UpdateManifest): Boolean {
        val prefs = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (!enabled(c)) return false
        if (prefs.getLong(KEY_NOTIFIED, 0) >= m.versionCode) { Diagnostics.log("update_notification_skipped", "reason" to "already notified", "versionCode" to m.versionCode); return false }
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            Diagnostics.log("update_notification_skipped", "reason" to "notifications not allowed", "versionCode" to m.versionCode); return false
        }
        ensureChannel(c)
        val open = Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra(EXTRA_OPEN_UPDATE, true)
        val pi = PendingIntent.getActivity(c, NOTIFICATION_ID, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(com.heavymoose.listen.R.drawable.ic_stat_moose)
            .setContentTitle("Heavy Moose update available")
            .setContentText("Version ${m.versionName} is ready. Tap to update.")
            .setStyle(NotificationCompat.BigTextStyle().bigText("Version ${m.versionName} is ready. Tap to update. It is checked against this app's signing key before Android asks you to confirm." + (if (m.notes.isNotEmpty()) "\n" + m.notes else "")))
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
            .setOnlyAlertOnce(true).setSilent(true).setAutoCancel(true)
            .setContentIntent(pi)
            .build()
        try { NotificationManagerCompat.from(c).notify(NOTIFICATION_ID, n) } catch (e: SecurityException) { return false }
        prefs.edit().putLong(KEY_NOTIFIED, m.versionCode).apply()
        Diagnostics.log("update_notification_posted", "versionCode" to m.versionCode)
        return true
    }
}

class UpdateWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        Diagnostics.init(applicationContext)
        if (!UpdateNotifier.enabled(applicationContext)) return Result.success()
        return when (val r = Updater(applicationContext).check(force = true, source = "background")) {
            is UpdateCheck.Available -> { UpdateNotifier.notifyIfNew(applicationContext, r.manifest); Result.success() }
            is UpdateCheck.Failed -> Result.success() // try again at the next daily slot; no retry storms
            else -> Result.success()
        }
    }
}
