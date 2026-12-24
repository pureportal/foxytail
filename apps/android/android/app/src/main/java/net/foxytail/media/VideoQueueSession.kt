package net.foxytail.media

import org.json.JSONObject

internal enum class VideoQueueStatus(val value: String) {
    READY("ready"),
    PLAYING("playing"),
    BLOCKED("blocked"),
    COMPLETE("complete"),
}

internal data class VideoQueueStart(val episodeId: String, val order: String?, val orderId: String?) {
    init {
        playbackId(episodeId)
        require(order == null || orderId == null)
        require(order == null || order == "aired" || order == "absolute")
        orderId?.let(::playbackId)
    }
}

internal data class VideoQueueState(
    val id: String,
    val revision: Long,
    val position: Int,
    val total: Int,
    val status: VideoQueueStatus,
    val itemId: String?,
) {
    companion object {
        fun parse(value: JSONObject): VideoQueueState {
            val id = playbackId(value.getString("id"))
            val revision = value.getLong("revision")
            val position = value.getInt("position")
            val total = value.getInt("total")
            val status = VideoQueueStatus.entries.single { it.value == value.getString("status") }
            require(revision > 0 && total in 0..10000 && position >= 0)
            require(total == 0 && position == 0 || position < total)
            val current = value.optJSONObject("current")
            val item =
                if (current == null || current.isNull("itemId")) null
                else playbackId(current.getString("itemId"))
            require(
                status !in listOf(VideoQueueStatus.READY, VideoQueueStatus.PLAYING) || item != null
            )
            return VideoQueueState(id, revision, position, total, status, item)
        }
    }
}

internal class VideoQueueSession
private constructor(
    private val api: PlaybackApi,
    private val lease: String,
    first: VideoQueueState,
) {
    @Volatile
    var state = first
        private set

    private fun control(): JSONObject =
        JSONObject()
            .put("queueId", state.id)
            .put("revision", state.revision)
            .put("leaseId", lease)

    fun attach(source: VideoSource) {
        require(source.itemId == state.itemId && !source.revoked)
        val saved =
            api.request(
                "$ROUTE/attach",
                "POST",
                JSONObject().put("control", control()).put("playbackSessionId", source.sessionId),
            )
        val next = VideoQueueState.parse(saved)
        require(next.id == state.id && next.revision > state.revision)
        state = next
    }

    fun advance(direction: Int, completed: Boolean): String? {
        require(direction in listOf(-1, 1) && (!completed || direction == 1))
        val result =
            api.request(
                "$ROUTE/navigate",
                "POST",
                JSONObject()
                    .put("control", control())
                    .put("direction", direction)
                    .put("completed", completed),
            )
        val next = VideoQueueState.parse(result.getJSONObject("queue"))
        require(
            result.getString("leaseId") == lease &&
                next.id == state.id &&
                next.revision > state.revision
        )
        val item = if (result.isNull("itemId")) null else playbackId(result.getString("itemId"))
        require(next.itemId == item)
        state = next
        return item
    }

    companion object {
        private const val ROUTE = "/api/v1/video-queues"

        fun start(
            api: PlaybackApi,
            series: String?,
            from: VideoQueueStart?,
            shuffle: Boolean,
        ): VideoQueueSession {
            require(series != null || from == null && !shuffle)
            api.verify()
            var queue = api.request("$ROUTE/current")
            if (series != null) {
                val selection =
                    JSONObject()
                        .put("revision", queue.getLong("revision"))
                        .put("seriesId", playbackId(series))
                        .put("shuffle", shuffle)
                if (from != null) {
                    selection.put("startEpisodeId", from.episodeId)
                    from.order?.let { selection.put("order", it) }
                    from.orderId?.let { selection.put("orderId", it) }
                }
                queue = api.request("$ROUTE/current", "PUT", selection)
            }
            if (queue.isNull("id")) throw PlaybackApiError("video_queue_empty")
            val before = VideoQueueState.parse(queue)
            if (before.status == VideoQueueStatus.BLOCKED)
                throw PlaybackApiError("video_queue_blocked")
            if (before.status == VideoQueueStatus.COMPLETE)
                throw PlaybackApiError("video_queue_complete")
            val claimed =
                api.request(
                    "$ROUTE/claim",
                    "POST",
                    JSONObject().put("queueId", before.id).put("revision", before.revision),
                )
            val next = VideoQueueState.parse(claimed.getJSONObject("queue"))
            val item = playbackId(claimed.getString("itemId"))
            require(next.id == before.id && next.revision > before.revision && next.itemId == item)
            return VideoQueueSession(api, playbackId(claimed.getString("leaseId")), next)
        }
    }
}
