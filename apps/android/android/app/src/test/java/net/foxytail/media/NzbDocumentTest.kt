package net.foxytail.media

import java.io.ByteArrayInputStream
import java.io.InputStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class NzbDocumentTest {
    @Test
    fun readsUtf8WithoutRewritingTheDocument() {
        val text = "<?xml version=\"1.0\" encoding=\"UTF-8\"?><nzb>Grüße</nzb>"
        assertEquals(text, NzbDocument.read(ByteArrayInputStream(text.toByteArray(Charsets.UTF_8))))
    }

    @Test
    fun rejectsEmptyAndMalformedUtf8() {
        assertThrows(IllegalArgumentException::class.java) { NzbDocument.read(ByteArrayInputStream(byteArrayOf())) }
        assertThrows(java.nio.charset.CharacterCodingException::class.java) {
            NzbDocument.read(ByteArrayInputStream(byteArrayOf(0xc3.toByte(), 0x28)))
        }
    }

    @Test
    fun boundsReadsFromStreamsWithNoDeclaredLength() {
        var reads = 0
        val input = object : InputStream() {
            override fun read(): Int { reads++; return 32 }
            override fun read(bytes: ByteArray, offset: Int, length: Int): Int {
                reads += length
                bytes.fill(32, offset, offset + length)
                return length
            }
        }
        assertThrows(IllegalArgumentException::class.java) { NzbDocument.read(input) }
        assertEquals(NzbDocument.MAX_BYTES + 8192, reads)
    }

    @Test
    fun acceptsTheMaximumDocumentSize() {
        assertEquals(NzbDocument.MAX_BYTES,
            NzbDocument.read(ByteArrayInputStream(ByteArray(NzbDocument.MAX_BYTES) { 32 })).length)
    }
}
