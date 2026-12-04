// A straight stretch of a route.
export const seg = (a, b) => ({ a, b, length: Math.hypot(b.x - a.x, b.z - a.z) });

// The wagon's pose at `from`, turned towards `to`.
export const facing = (from, to) => ({ x: from.x, z: from.z, yaw: Math.atan2(to.x - from.x, to.z - from.z) });
