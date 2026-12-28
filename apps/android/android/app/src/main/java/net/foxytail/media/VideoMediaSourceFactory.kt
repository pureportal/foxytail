package net.foxytail.media

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.exoplayer.LoadingInfo
import androidx.media3.exoplayer.source.CompositeSequenceableLoaderFactory
import androidx.media3.exoplayer.source.DefaultCompositeSequenceableLoaderFactory
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.MergingMediaSource
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.exoplayer.source.SequenceableLoader
import androidx.media3.extractor.ExtractorsFactory
import androidx.media3.extractor.text.DefaultSubtitleParserFactory
import androidx.media3.extractor.text.SubtitleExtractor

@OptIn(UnstableApi::class)
internal class VideoMediaSourceFactory(
    private val data: DataSource.Factory,
    private val media: MediaSource.Factory = DefaultMediaSourceFactory(data),
) : MediaSource.Factory by media {
    private val parsers = DefaultSubtitleParserFactory()

    override fun createMediaSource(mediaItem: MediaItem): MediaSource {
        val (streamed, local) =
            mediaItem.localConfiguration?.subtitleConfigurations.orEmpty().partition {
                it.uri.scheme == "https"
            }
        if (streamed.isEmpty()) return media.createMediaSource(mediaItem)
        return MergingMediaSource(
            false,
            false,
            IndependentSubtitleLoading,
            media.createMediaSource(mediaItem.buildUpon().setSubtitleConfigurations(local).build()),
            *streamed.map(::subtitles).toTypedArray(),
        )
    }

    private fun subtitles(subtitle: MediaItem.SubtitleConfiguration): MediaSource {
        val format =
            Format.Builder()
                .setId(subtitle.id)
                .setSampleMimeType(subtitle.mimeType)
                .setLanguage(subtitle.language)
                .setSelectionFlags(subtitle.selectionFlags)
                .setRoleFlags(subtitle.roleFlags)
                .setLabel(subtitle.label)
                .build()
        return ProgressiveMediaSource.Factory(
                { PendingSubtitleDataSource(data.createDataSource()) },
                ExtractorsFactory { arrayOf(SubtitleExtractor(parsers.create(format), format)) },
            )
            .createMediaSource(MediaItem.fromUri(subtitle.uri))
    }
}

@OptIn(UnstableApi::class)
internal object IndependentSubtitleLoading :
    CompositeSequenceableLoaderFactory by DefaultCompositeSequenceableLoaderFactory() {
    private val composite = DefaultCompositeSequenceableLoaderFactory()

    override fun create(
        loaders: List<SequenceableLoader>,
        loaderTrackTypes: List<List<Int>>,
    ): SequenceableLoader {
        val (subtitles, media) =
            loaders.indices.partition { index ->
                loaderTrackTypes[index].all { it == C.TRACK_TYPE_TEXT }
            }
        if (subtitles.isEmpty() || media.isEmpty()) return composite.create(loaders, loaderTrackTypes)
        fun combine(selected: List<Int>) =
            composite.create(selected.map(loaders::get), selected.map(loaderTrackTypes::get))
        return MediaFirstLoader(combine(media), combine(subtitles))
    }
}

@OptIn(UnstableApi::class)
private class MediaFirstLoader(
    private val media: SequenceableLoader,
    private val subtitles: SequenceableLoader,
) : SequenceableLoader {
    override fun getBufferedPositionUs() = media.bufferedPositionUs

    override fun getNextLoadPositionUs() =
        media.nextLoadPositionUs.takeUnless { it == C.TIME_END_OF_SOURCE }
            ?: subtitles.nextLoadPositionUs

    override fun continueLoading(loadingInfo: LoadingInfo): Boolean {
        val subtitlesContinued = subtitles.continueLoading(loadingInfo)
        return media.continueLoading(loadingInfo) || subtitlesContinued
    }

    override fun isLoading() = media.isLoading || subtitles.isLoading

    override fun reevaluateBuffer(positionUs: Long) {
        media.reevaluateBuffer(positionUs)
        subtitles.reevaluateBuffer(positionUs)
    }
}
