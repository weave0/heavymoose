package com.heavymoose.listen.queue

import kotlin.random.Random

/**
 * No-repeat shuffle cycles over playlist indices. A cycle is a permutation of the whole queue that
 * starts with the song that is playing; every song plays once before any song repeats. When a
 * cycle wraps (repeat all), a fresh permutation starts. New songs join the unplayed remainder.
 */
object ShuffleCycle {

    fun newCycle(count: Int, first: Int, random: Random = Random.Default): IntArray {
        require(count >= 0)
        if (count == 0) return IntArray(0)
        val start = first.coerceIn(0, count - 1)
        val rest = (0 until count).filter { it != start }.shuffled(random)
        return (listOf(start) + rest).toIntArray()
    }

    /**
     * Adds [newIndices] (already present in the playlist) to the part of [order] that has not played
     * yet, at random positions. [currentPos] is the position of the playing item within [order].
     */
    fun mergeNew(order: IntArray, currentPos: Int, newIndices: List<Int>, random: Random = Random.Default): IntArray {
        val known = order.toHashSet()
        val fresh = newIndices.filter { it !in known }.distinct()
        if (fresh.isEmpty()) return order
        val played = order.take(currentPos + 1)
        val remaining = order.drop(currentPos + 1).toMutableList()
        for (index in fresh) remaining.add(random.nextInt(remaining.size + 1), index)
        return (played + remaining).toIntArray()
    }

    /**
     * Rebuilds a saved cycle (track IDs) against the current [queue]. IDs no longer in the queue are
     * dropped; queue entries missing from the saved order join the unplayed remainder. Falls back to a
     * new cycle starting at [current] when nothing usable was saved.
     */
    fun restore(savedOrder: List<String>, queue: List<String>, current: String?, random: Random = Random.Default): IntArray {
        val indexOf = HashMap<String, Int>(queue.size * 2).apply { queue.forEachIndexed { i, id -> putIfAbsent(id, i) } }
        val currentIndex = current?.let { indexOf[it] } ?: 0
        val order = savedOrder.mapNotNull { indexOf[it] }.distinct()
        if (order.isEmpty() || currentIndex !in order) return newCycle(queue.size, currentIndex, random)
        val missing = queue.indices.filter { it !in order.toHashSet() }
        return mergeNew(order.toIntArray(), order.indexOf(currentIndex), missing, random)
    }

    fun isPermutation(order: IntArray, count: Int): Boolean =
        order.size == count && order.toHashSet().size == count && order.all { it in 0 until count }
}
