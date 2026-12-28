package net.foxytail.media

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.Configurator
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import androidx.test.uiautomator.activeWindow
import androidx.test.uiautomator.waitForStable
import java.io.File
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ArtworkControlsTest {
    @Test
    fun hideAlbumArtwork() = verify { origin, _, _ ->
        openMusicAlbum(origin)
        clickMusicControl("Artwork")
        onElement(30000) { contentDescription == "Artwork source: Local" && isEnabled && isSelected }
        clickMusicControl("Artwork source: None")
        onElement { contentDescription == "Hide artwork" && isEnabled }.click()
        onElement { contentDescription == "Close artwork" }.click()
        onElement(10000) { contentDescription == "Play album" }
    }

    @Test
    fun restorePersistedAlbumArtwork() = verify { origin, _, _ ->
        openMusicAlbum(origin)
        clickMusicControl("Artwork")
        onElement(30000) { contentDescription == "Artwork source: None" && isEnabled && isSelected }
        clickMusicControl("Artwork source: Local")
        onElement { contentDescription == "Use local artwork" && isEnabled }.click()
        onElement { contentDescription == "Close artwork" }.click()
        onElement(10000) { contentDescription == "Play album" }
    }

    @Test
    fun persistedLocalArtworkAndCreditsCloseWithBack() = verify { origin, device, output ->
        openMusicAlbum(origin)
        clickMusicControl("Artwork")
        onElement(30000) { contentDescription == "Artwork source: Local" && isEnabled && isSelected }
        device.takeScreenshot(File(output, "artwork-local.png"))
        clickMusicControl("Artwork source: Provider")
        clickMusicControl("Provider ID")
        musicControl("Artwork provider ID").setText("00000000-0000-0000-0000-000000000000")
        clickMusicControl("Use artwork")
        onElement(10000) { textAsString() == "Check the provider ID and media type." }
        device.activeWindow().waitForStable()
        onElement(10000) { contentDescription == "Close artwork" && isVisibleToUser }
        device.takeScreenshot(File(output, "artwork-provider-error.png"))
        device.dumpWindowHierarchy(File(output, "artwork-provider-error.xml"))
        onElement { contentDescription == "Close artwork" && isVisibleToUser }.click()
        onElement(10000) { contentDescription == "Play album" }
        clickMusicControl("Artwork")
        onElement(30000) { contentDescription == "Artwork source: Local" && isEnabled && isSelected }
        device.pressBack()
        onElement(10000) { contentDescription == "Play album" }
        clickMusicControl("Credits")
        onElement(30000) { contentDescription == "TMDB" }
        onElement(10000) { textAsString() == "This product uses the TMDB API but is not endorsed or certified by TMDB." }
        device.takeScreenshot(File(output, "artwork-credits.png"))
        device.pressBack()
        onElement(10000) { contentDescription == "Play album" }
    }

    private fun verify(work: UiAutomatorTestScope.(String, UiDevice, File) -> Unit) = uiAutomator {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val origin = requireNotNull(InstrumentationRegistry.getArguments().getString("serverUrl"))
        val device = UiDevice.getInstance(instrumentation)
        Configurator.getInstance().waitForIdleTimeout = 0
        val output = requireNotNull(context.getExternalFilesDir(null))
        try {
            require(context.packageName in listOf("net.foxytail.media", "net.foxytail.media.tv"))
            device.executeShellCommand("am start -W -f 0x34000000 -n ${context.packageName}/net.foxytail.media.MainActivity")
            onElement(30000) { contentDescription == "Music" || contentDescription == "Server URL" }
            work(origin, device, output)
        } catch (error: Throwable) {
            device.dumpWindowHierarchy(File(output, "artwork-failure.xml"))
            device.takeScreenshot(File(output, "artwork-failure.png"))
            throw error
        }
    }
}
