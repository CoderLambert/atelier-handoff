// Level 2 Monaco Built-in: Swift
struct Route {
    let path: String
    let handler: () -> String
}

let health = Route(path: "/health") { "ok" }
print(health.handler())
