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
        }
    }

    fun start() {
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
    }

    companion object {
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
