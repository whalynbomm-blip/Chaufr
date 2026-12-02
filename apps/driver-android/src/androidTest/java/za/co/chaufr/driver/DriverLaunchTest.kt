package za.co.chaufr.driver

import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertFalse
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DriverLaunchTest {
    @Test
    fun mainActivityLaunchesWithoutExternalServiceKeys() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.onActivity { activity ->
                assertFalse("Driver activity unexpectedly finished during startup", activity.isFinishing)
            }
        }
    }
}