/**
 * Cubic Hermite interpolation on the unit interval.
 * Both trajectories of the race (ghost teams and the playing team) are built from these segments.
 *
 * @param p0 value at s = 0
 * @param m0 slope at s = 0, scaled to the unit interval (slope per second * segment duration)
 * @param p1 value at s = 1
 * @param m1 slope at s = 1, scaled to the unit interval
 * @param s position within the segment, between 0 and 1
 */
export function hermite(p0: number, m0: number, p1: number, m1: number, s: number): number {
    const s2 = s * s
    const s3 = s2 * s
    return (2 * s3 - 3 * s2 + 1) * p0 + (s3 - 2 * s2 + s) * m0 + (-2 * s3 + 3 * s2) * p1 + (s3 - s2) * m1
}

/**
 * Derivative with respect to s of the cubic Hermite segment (see hermite).
 * Divide by the segment duration to get the slope per second.
 */
export function hermiteSlope(p0: number, m0: number, p1: number, m1: number, s: number): number {
    const s2 = s * s
    return (6 * s2 - 6 * s) * p0 + (3 * s2 - 4 * s + 1) * m0 + (-6 * s2 + 6 * s) * p1 + (3 * s2 - 2 * s) * m1
}
