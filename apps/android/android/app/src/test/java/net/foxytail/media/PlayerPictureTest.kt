package net.foxytail.media

import org.junit.Assert.assertArrayEquals
import org.junit.Test

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
class PlayerPictureTest {
    private fun apply(matrix: FloatArray, red: Float, green: Float, blue: Float) =
        (0 until 3).map { row ->
            matrix[row] * red + matrix[4 + row] * green + matrix[8 + row] * blue + matrix[12 + row]
        }.toFloatArray()

    private fun matrix(brightness: Float, contrast: Float, saturation: Float) =
        pictureMatrix(brightness, contrast, saturation).getMatrix(0, false)

    @Test
    fun neutralLevelsKeepColors() {
        assertArrayEquals(floatArrayOf(0.2f, 0.5f, 0.9f), apply(matrix(1f, 1f, 1f), 0.2f, 0.5f, 0.9f), 1e-5f)
    }

    @Test
    fun levelsFollowTheWebPictureFilters() {
        assertArrayEquals(floatArrayOf(0.6f, 0.6f, 0.6f), apply(matrix(1.5f, 1f, 1f), 0.4f, 0.4f, 0.4f), 1e-5f)
        assertArrayEquals(floatArrayOf(0.35f, 0.35f, 0.35f), apply(matrix(1f, 0.5f, 1f), 0.2f, 0.2f, 0.2f), 1e-5f)
        val grey = 0.2126f * 0.8f + 0.7152f * 0.2f + 0.0722f * 0.1f
        assertArrayEquals(floatArrayOf(grey, grey, grey), apply(matrix(1f, 1f, 0f), 0.8f, 0.2f, 0.1f), 1e-5f)
    }
}
