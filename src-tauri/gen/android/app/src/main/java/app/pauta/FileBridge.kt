package app.pauta

import android.content.Context
import android.content.Intent
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import java.io.File

object FileBridge {
  @JvmStatic
  fun openFile(context: Context, path: String, mimeType: String): String {
    return try {
      val file = File(path)
      if (!file.exists()) {
        return "Arquivo não encontrado."
      }
      val uri = FileProvider.getUriForFile(
        context,
        context.packageName + ".fileprovider",
        file,
      )
      val type = if (mimeType == "application/octet-stream") {
        MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase()) ?: mimeType
      } else mimeType
      val intent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, type)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      context.startActivity(intent)
      ""
    } catch (error: Exception) {
      error.message ?: "Não foi possível abrir o arquivo."
    }
  }
}
