package com.heavymoose.listen.playback

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import com.heavymoose.listen.diag.Diagnostics

/**
 * Observes the environment for diagnostics and recovery: network loss/recovery (transport type
 * only), audio output devices coming and going (Bluetooth/USB/wired *types* only — never names or
 * addresses, and no Bluetooth permission needed), and screen on/off/unlock.
 */
class SystemMonitors(
    private val context: Context,
    private val isPlaying: () -> Boolean,
    private val onNetworkAvailable: () -> Unit,
) {
    private val main = Handler(Looper.getMainLooper())
    private val cm = context.getSystemService(ConnectivityManager::class.java)
    private val am = context.getSystemService(AudioManager::class.java)
    @Volatile var online: Boolean = true; private set

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        private var lastTransport: String? = null
        override fun onAvailable(network: Network) {
            online = true
            Diagnostics.log("network_available", "playing" to isPlaying())
            main.post(onNetworkAvailable)
        }
        override fun onLost(network: Network) {
            online = false
            Diagnostics.log("network_lost", "transport" to lastTransport, "playing" to isPlaying())
        }
        override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
            val transport = when {
                caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
                caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
                caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
                caps.hasTransport(NetworkCapabilities.TRANSPORT_BLUETOOTH) -> "bluetooth"
                else -> "other"
            }
            if (transport != lastTransport) {
                lastTransport = transport
                Diagnostics.log("network_transport", "transport" to transport,
                    "validated" to caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED))
            }
        }
    }

    private val audioDeviceCallback = object : AudioDeviceCallback() {
        private var initial = true
        override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) {
            val sinks = added.filter { it.isSink }.map { typeName(it.type) }.distinct()
            if (sinks.isEmpty()) return
            Diagnostics.log(if (initial) "audio_outputs_initial" else "audio_output_connected", "types" to sinks.joinToString(","), "playing" to isPlaying())
            initial = false
        }
        override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) {
            val sinks = removed.filter { it.isSink }.map { typeName(it.type) }.distinct()
            if (sinks.isNotEmpty()) Diagnostics.log("audio_output_disconnected", "types" to sinks.joinToString(","), "playing" to isPlaying())
        }
    }

    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(c: Context, intent: Intent) {
            val e = when (intent.action) {
                Intent.ACTION_SCREEN_OFF -> "screen_off"
                Intent.ACTION_SCREEN_ON -> "screen_on"
                Intent.ACTION_USER_PRESENT -> "device_unlocked"
                else -> return
            }
            Diagnostics.log(e, "playing" to isPlaying())
            if (e == "screen_off") snapshot("screen_off")
        }
    }

    private val power = context.getSystemService(android.os.PowerManager::class.java)

    /** Doze (device idle), battery saver and the app's standby/restriction state: the usual suspects when a
     *  locked phone stops between songs. Logged as they change and with every environment snapshot. */
    private val powerReceiver = object : BroadcastReceiver() {
        override fun onReceive(c: Context, intent: Intent) {
            when (intent.action) {
                android.os.PowerManager.ACTION_DEVICE_IDLE_MODE_CHANGED ->
                    Diagnostics.log("doze", "idle" to power.isDeviceIdleMode, "playing" to isPlaying())
                android.os.PowerManager.ACTION_POWER_SAVE_MODE_CHANGED ->
                    Diagnostics.log("battery_saver", "on" to power.isPowerSaveMode, "playing" to isPlaying())
            }
        }
    }

    fun snapshot(reason: String) {
        try {
            val usm = context.getSystemService(android.app.usage.UsageStatsManager::class.java)
            val actm = context.getSystemService(android.app.ActivityManager::class.java)
            Diagnostics.log(
                "power_state", "reason" to reason,
                "doze" to power.isDeviceIdleMode,
                "batterySaver" to power.isPowerSaveMode,
                "batteryUnrestricted" to power.isIgnoringBatteryOptimizations(context.packageName),
                "backgroundRestricted" to (if (android.os.Build.VERSION.SDK_INT >= 28) actm.isBackgroundRestricted else null),
                "standbyBucket" to (if (android.os.Build.VERSION.SDK_INT >= 28) bucketName(usm.appStandbyBucket) else null),
                "interactive" to power.isInteractive,
                "playing" to isPlaying(),
            )
        } catch (e: Exception) { Diagnostics.log("monitor_error", "what" to "power_state", "error" to e.javaClass.simpleName) }
    }

    /**
     * Other apps' audio playback (anonymous: Android reports usage types, not package names). When our
     * playback stops and another media stream starts, the export shows it — the signature of another
     * app (e.g. a car's default music app) taking over after a Next press.
     */
    private var othersPlaying = -1
    private val playbackCallback = object : AudioManager.AudioPlaybackCallback() {
        override fun onPlaybackConfigChanged(configs: MutableList<android.media.AudioPlaybackConfiguration>) {
            val media = configs.count { it.audioAttributes.usage == android.media.AudioAttributes.USAGE_MEDIA }
            if (media != othersPlaying) {
                othersPlaying = media
                Diagnostics.log("media_streams", "activeMediaStreams" to media, "weArePlaying" to isPlaying())
            }
        }
    }

    fun start() {
        ContextCompat.registerReceiver(context, powerReceiver, IntentFilter().apply {
            addAction(android.os.PowerManager.ACTION_DEVICE_IDLE_MODE_CHANGED)
            addAction(android.os.PowerManager.ACTION_POWER_SAVE_MODE_CHANGED)
        }, ContextCompat.RECEIVER_NOT_EXPORTED)
        try { am.registerAudioPlaybackCallback(playbackCallback, main) } catch (e: Exception) { Diagnostics.log("monitor_error", "what" to "playback_callback", "error" to e.javaClass.simpleName) }
        snapshot("service_start")
        try { cm.registerDefaultNetworkCallback(networkCallback, main) } catch (e: Exception) { Diagnostics.log("monitor_error", "what" to "network", "error" to e.javaClass.simpleName) }
        am.registerAudioDeviceCallback(audioDeviceCallback, main)
        ContextCompat.registerReceiver(context, screenReceiver, IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_OFF); addAction(Intent.ACTION_SCREEN_ON); addAction(Intent.ACTION_USER_PRESENT)
        }, ContextCompat.RECEIVER_NOT_EXPORTED)
        online = cm.activeNetwork != null
    }

    fun stop() {
        try { cm.unregisterNetworkCallback(networkCallback) } catch (_: Exception) {}
        am.unregisterAudioDeviceCallback(audioDeviceCallback)
        try { context.unregisterReceiver(screenReceiver) } catch (_: Exception) {}
        try { context.unregisterReceiver(powerReceiver) } catch (_: Exception) {}
        try { am.unregisterAudioPlaybackCallback(playbackCallback) } catch (_: Exception) {}
    }

    companion object {
        fun bucketName(b: Int): String = when (b) {
            10 -> "active"; 20 -> "working_set"; 30 -> "frequent"; 40 -> "rare"; 45 -> "restricted"; 5 -> "exempted"
            else -> "bucket_$b"
        }

        fun typeName(type: Int): String = when (type) {
            AudioDeviceInfo.TYPE_BLUETOOTH_A2DP -> "bluetooth_a2dp"
            AudioDeviceInfo.TYPE_BLUETOOTH_SCO -> "bluetooth_sco"
            26 -> "ble_headset" // TYPE_BLE_HEADSET (API 31)
            27 -> "ble_speaker" // TYPE_BLE_SPEAKER (API 31)
            30 -> "ble_broadcast" // TYPE_BLE_BROADCAST (API 33)
            AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "builtin_speaker"
            AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> "builtin_earpiece"
            AudioDeviceInfo.TYPE_WIRED_HEADSET -> "wired_headset"
            AudioDeviceInfo.TYPE_WIRED_HEADPHONES -> "wired_headphones"
            AudioDeviceInfo.TYPE_USB_DEVICE -> "usb_device"
            AudioDeviceInfo.TYPE_USB_HEADSET -> "usb_headset"
            AudioDeviceInfo.TYPE_USB_ACCESSORY -> "usb_accessory"
            AudioDeviceInfo.TYPE_BUS -> "bus"
            AudioDeviceInfo.TYPE_HDMI -> "hdmi"
            AudioDeviceInfo.TYPE_TELEPHONY -> "telephony"
            AudioDeviceInfo.TYPE_REMOTE_SUBMIX -> "remote_submix"
            else -> "type_$type"
        }
    }
}
