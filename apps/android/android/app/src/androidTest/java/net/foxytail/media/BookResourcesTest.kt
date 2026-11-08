package net.foxytail.media

import android.graphics.BitmapFactory
import android.graphics.Paint
import android.graphics.pdf.PdfDocument
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import okhttp3.OkHttpClient
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class BookResourcesTest {
    private val context get() = InstrumentationRegistry.getInstrumentation().targetContext

    @Test
    fun pdfPagesRenderInsideTheBookCacheOnly() {
        val resources = BookResources(context, OkHttpClient())
        val directory = File(context.cacheDir, "books").also { it.mkdirs() }
        val source = File(directory, "fixture-${System.nanoTime()}")
        val document = PdfDocument()
        repeat(3) { index ->
            val page = document.startPage(PdfDocument.PageInfo.Builder(300, 450, index + 1).create())
            page.canvas.drawText("Page ${index + 1}", 40f, 60f, Paint().apply { textSize = 24f })
            document.finishPage(page)
        }
        source.outputStream().use(document::writeTo)
        document.close()
        val rendered = JSONObject(resources.pdfPage(source.absolutePath, 1, 600))
        assertEquals(3, rendered.getInt("pages"))
        val image = File(rendered.getString("uri").removePrefix("file://"))
        assertTrue(image.isFile)
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(image.absolutePath, bounds)
        assertEquals(600, bounds.outWidth)
        assertEquals(900, bounds.outHeight)
        assertThrows(IllegalArgumentException::class.java) { resources.pdfPage(source.absolutePath, 3, 600) }
        val outside = File(context.cacheDir, "outside.pdf").also { source.copyTo(it, true) }
        assertThrows(IllegalArgumentException::class.java) { resources.pdfPage(outside.absolutePath, 0, 600) }
        assertThrows(IllegalArgumentException::class.java) {
            resources.download("/api/v1/items/x", "v", "https://media.example/", "Bearer token")
        }
        source.delete()
        image.delete()
        outside.delete()
    }
}
