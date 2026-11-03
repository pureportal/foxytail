package net.foxytail.media

import android.content.Context
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import androidx.test.uiautomator.textAsString
import androidx.test.uiautomator.uiAutomator
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

@RunWith(AndroidJUnit4::class)
class AppearanceTest {
    @Test
    fun appearanceImportsWebThemeAndRejectsInvalidChanges() = uiAutomator {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val device = UiDevice.getInstance(instrumentation)
        val directory = requireNotNull(context.getExternalFilesDir(null))
        startActivity(MainActivity::class.java)
        acquisitionControl("Appearance")
        acquisitionControl("Reset appearance")
        acquisitionControl("Daylight", upward = true)
        assertTrue(device.wait(Until.hasObject(By.desc("Daylight").selected(true)), 5000))
        device.takeScreenshot(File(directory, "appearance-daylight.png"))
        acquisitionControl("Density: Comfortable")
        acquisitionOption("Density", "Compact")
        onElement(5000) { contentDescription == "Density: Compact" }
        acquisitionControl("Corners: Soft")
        acquisitionOption("Corners", "Square")
        onElement(5000) { contentDescription == "Corners: Square" }
        acquisitionControl("Export theme")
        val exported = JSONObject(onElement(5000) { contentDescription == "Theme JSON" }.text)
        assertEquals("Daylight", exported.getString("name"))
        assertEquals("compact", exported.getJSONObject("layout").getString("density"))
        assertEquals("square", exported.getJSONObject("layout").getString("corners"))
        acquisitionControl("Close theme json", upward = true)
        acquisitionControl("Import theme")
        onElement(5000) { contentDescription == "Theme JSON" }.setText("{\"version\":1}")
        hideAcquisitionKeyboard()
        acquisitionControl("Apply theme")
        onElement(5000) { textAsString()?.contains("Invalid theme") == true }
        val preferences = context.getSharedPreferences("appearance", Context.MODE_PRIVATE)
        assertEquals("Daylight", JSONObject(preferences.getString("theme", null)!!).getString("name"))
        val imported = File(directory, "appearance-import.json").readText()
        onElement(5000) { contentDescription == "Theme JSON" }.setText(imported)
        hideAcquisitionKeyboard()
        device.takeScreenshot(File(directory, "appearance-json.png"))
        acquisitionControl("Apply theme")
        assertTrue(device.wait(Until.gone(By.desc("Theme JSON")), 5000))
        acquisitionControl("Export theme")
        val actual = JSONObject(onElement(5000) { contentDescription == "Theme JSON" }.text)
        val expected = JSONObject(imported)
        assertEquals(expected.getString("name"), actual.getString("name"))
        for (section in listOf("colors", "layout")) {
            val expectedValues = expected.getJSONObject(section)
            for (key in expectedValues.keys()) {
                assertEquals("$section.$key", expectedValues.get(key), actual.getJSONObject(section).get(key))
            }
        }
        acquisitionControl("Close theme json", upward = true)
        assertTrue(device.wait(Until.gone(By.desc("Theme JSON")), 5000))
        device.takeScreenshot(File(directory, "appearance-imported.png"))
        acquisitionControl("Close appearance", upward = true)
        onElement(5000) { contentDescription == "Appearance" }
    }

    @Test
    fun importedAppearanceSurvivesRelaunch() = uiAutomator {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val expected = JSONObject(File(context.getExternalFilesDir(null), "appearance-import.json").readText())
        startActivity(MainActivity::class.java)
        acquisitionControl("Appearance")
        onElement(5000) { contentDescription == expected.getString("name") && isSelected }
        onElement(5000) { contentDescription == "Density: Compact" }
        acquisitionControl("Export theme")
        val actual = JSONObject(onElement(5000) { contentDescription == "Theme JSON" }.text)
        assertEquals(expected.getString("name"), actual.getString("name"))
        assertEquals(expected.getJSONObject("layout").toString(), actual.getJSONObject("layout").toString())
        acquisitionControl("Close theme json", upward = true)
        acquisitionControl("Close appearance", upward = true)
    }
}
