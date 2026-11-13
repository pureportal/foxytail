package net.foxytail.media

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.uiAutomator
import androidx.test.uiautomator.textAsString
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ClientStartupTest {
    @Test
    fun bundledClientStartsAndRejectsUnsafeOrigins() = uiAutomator {
        startActivity(MainActivity::class.java)
        onElement(30_000) { contentDescription == "Server URL" }
        val input = onElement { className == "android.widget.EditText" }
        input.setText("http://media.example")
        onElement { textAsString() == "Connect" }.click()
        onElement { textAsString() == "Enter an HTTPS server URL" }
        input.setText("https://user:password@media.example")
        onElement { textAsString() == "Connect" }.click()
        onElement { textAsString() == "Enter a server origin" }
    }
}
