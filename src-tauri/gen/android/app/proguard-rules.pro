# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile
# Chamado por JNI a partir do Rust.
-keep class app.pauta.FileBridge { *; }

# Wry chama getCookies por JNI; sem esta regra o R8 remove o metodo.
-keepclassmembers class app.pauta.RustWebView {
    public java.lang.String getCookies(java.lang.String);
}
