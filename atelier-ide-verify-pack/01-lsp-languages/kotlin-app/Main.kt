data class BuildInfo(val name: String, val version: String)

fun main() {
    val info = BuildInfo("Atelier", "1.0.0")
    println("${info.name} ${info.version}")
}
