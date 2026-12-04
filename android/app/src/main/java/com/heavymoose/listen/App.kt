package com.heavymoose.listen

import android.app.Activity
import android.app.Application
import android.os.Bundle
import com.heavymoose.listen.diag.Diagnostics

class App : Application() {
    private var started = 0

    override fun onCreate() {
        super.onCreate()
        Diagnostics.init(this)
        Diagnostics.log("process_start")
        com.heavymoose.listen.update.UpdateNotifier.schedule(this)
        registerActivityLifecycleCallbacks(object : ActivityLifecycleCallbacks {
            override fun onActivityStarted(a: Activity) { if (started++ == 0) Diagnostics.log("app_foreground") }
            override fun onActivityStopped(a: Activity) { if (--started == 0) Diagnostics.log("app_background") }
            override fun onActivityCreated(a: Activity, b: Bundle?) {}
            override fun onActivityResumed(a: Activity) {}
            override fun onActivityPaused(a: Activity) {}
            override fun onActivitySaveInstanceState(a: Activity, b: Bundle) {}
            override fun onActivityDestroyed(a: Activity) {}
        })
    }
}
