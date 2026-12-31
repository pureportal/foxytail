package net.foxytail.media.ambient

internal class SendPace(refresh: Long) {
    private val glide = maxOf(CONTROLLER_REFRESH_MS, refresh)
    private val shortest = maxOf(SHORTEST_MS, refresh)
    private var pictureDue = 0L
    private var period = 0f

    fun addPicture(due: Long) {
        val gap = (due - pictureDue).toFloat()
        pictureDue = due
        period =
            when {
                gap > SLOWEST_MS -> 0f
                period == 0f -> gap
                else -> period + (gap - period) * FOLLOW
            }
    }

    fun soonest(rendered: Long) = rendered + shortest

    fun next(rendered: Long, held: Long?): Long {
        val step = rendered + glide
        val picture = held ?: if (period > 0f) pictureDue + period.toLong() else return step
        return when {
            step <= picture - glide -> step
            held != null -> maxOf(held, soonest(rendered))
            else -> maxOf(step, picture + GRACE_MS)
        }
    }

    private companion object {
        const val CONTROLLER_REFRESH_MS = 16L
        const val SHORTEST_MS = 4L
        const val GRACE_MS = 4L
        const val SLOWEST_MS = 100f
        const val FOLLOW = 0.2f
    }
}
