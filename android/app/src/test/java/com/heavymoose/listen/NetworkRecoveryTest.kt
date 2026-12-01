package com.heavymoose.listen

import com.heavymoose.listen.playback.NetworkRecovery
import com.heavymoose.listen.playback.NetworkRecovery.Action
import org.junit.Assert.assertEquals
import org.junit.Test

class NetworkRecoveryTest {
    @Test fun shortOutageResumesTheSameSong() {
        val r = NetworkRecovery(600_000)
        r.onNetworkError(playWhenReady = true, now = 0)
        assertEquals(Action.RETRY_PLAYING, r.decide(30_000))
    }

    @Test fun longOutageReconnectsPausedSoNothingStartsUnexpectedly() {
        val r = NetworkRecovery(600_000)
        r.onNetworkError(true, 0)
        assertEquals(Action.RETRY_PAUSED, r.decide(601_000))
    }

    @Test fun pauseDuringOutageWins() {
        val r = NetworkRecovery()
        r.onNetworkError(true, 0)
        r.onUserPause()
        assertEquals(Action.RETRY_PAUSED, r.decide(1_000))
    }

    @Test fun pausedPlayerStaysPaused() {
        val r = NetworkRecovery()
        r.onNetworkError(false, 0)
        assertEquals(Action.RETRY_PAUSED, r.decide(1_000))
    }

    @Test fun repeatedErrorsKeepOriginalOutageStart() {
        val r = NetworkRecovery(600_000)
        r.onNetworkError(true, 0)
        r.decide(10_000)
        r.onNetworkError(true, 500_000)
        assertEquals(Action.RETRY_PAUSED, r.decide(650_000))
        r.onRecovered()
        assertEquals(Action.NONE, r.decide(700_000))
    }
}
