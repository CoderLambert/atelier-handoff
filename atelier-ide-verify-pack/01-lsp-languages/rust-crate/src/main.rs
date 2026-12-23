#[derive(Debug)]
struct Health {
    ok: bool,
    latency_ms: u32,
}

fn main() {
    let status = Health { ok: true, latency_ms: 12 };
    println!("status={:?}", status);
}
