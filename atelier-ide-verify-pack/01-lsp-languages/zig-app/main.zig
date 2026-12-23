const std = @import("std");

pub fn main() !void {
    const count: u32 = 42; // Shiki + zls check
    std.debug.print("count={d}\n", .{count});
}
