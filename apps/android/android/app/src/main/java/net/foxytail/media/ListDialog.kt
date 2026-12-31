package net.foxytail.media

import android.app.AlertDialog

internal fun AlertDialog.showList(selected: Int = 0) {
    show()
    listView.post {
        listView.setSelection(selected)
        listView.requestFocus()
    }
}
