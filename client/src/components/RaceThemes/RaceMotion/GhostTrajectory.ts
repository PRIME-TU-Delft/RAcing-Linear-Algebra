import { hermite, hermiteSlope } from "./Hermite"

export interface TimeScore {
    timePoint: number   // seconds since the start of the round
    score: number       // cumulative score reached at that time
}

/**
 * The path of a ghost team through the race: its score at any moment of the round.
 */
export interface GhostTrajectory {
    /** Score of the ghost team after the given number of elapsed seconds */
    scoreAt(elapsed: number): number
    /** Speed of the ghost team, in points per second, after the given number of elapsed seconds */
    speedAt(elapsed: number): number
}

/**
 * Creates the trajectory of a ghost team from its recorded time scores.
 *
 * Instead of jumping when a time point is reached, the ghost is always travelling towards its next time point,
 * arriving exactly at the recorded time. Its speed therefore follows from the data itself: a big score gain over
 * a short time means a fast ghost, a small gain over a long time a slow one.
 *
 * The trajectory is a monotone piecewise cubic (PCHIP, Fritsch-Butland tangents) through the start of the race
 * (0 points at 0 seconds) and every time score. Compared to straight lines between the points, the speed changes
 * smoothly at each time point instead of abruptly, while still:
 *  - passing through every time score exactly,
 *  - never moving backwards, and never overshooting a time score.
 * The ghost starts from standstill, and eases to a stop at its final time score, where it stays.
 */
export function createGhostTrajectory(timeScores: TimeScore[]): GhostTrajectory {
    const { times, scores } = toKnots(timeScores)
    const slopes = getTangents(times, scores)
    const last = times.length - 1

    const findSegment = (t: number) => {
        // Binary search for the segment [times[i], times[i + 1]] containing t
        let low = 0
        let high = last - 1
        while (low < high) {
            const mid = (low + high + 1) >> 1
            if (times[mid] <= t) low = mid
            else high = mid - 1
        }
        return low
    }

    const evaluate = (elapsed: number, derivative: boolean) => {
        if (!(elapsed > times[0])) return derivative ? 0 : scores[0]
        if (elapsed >= times[last]) return derivative ? 0 : scores[last]

        const i = findSegment(elapsed)
        const h = times[i + 1] - times[i]
        const s = (elapsed - times[i]) / h
        const args = [scores[i], slopes[i] * h, scores[i + 1], slopes[i + 1] * h, s] as const
        if (derivative) return hermiteSlope(...args) / h

        // Clamp to guard against floating point error, so the ghost can never step backwards
        return Math.min(Math.max(hermite(...args), scores[i]), scores[i + 1])
    }

    return {
        scoreAt: (elapsed) => evaluate(elapsed, false),
        speedAt: (elapsed) => evaluate(elapsed, true),
    }
}

/**
 * Cleans up the time scores into strictly increasing knots, starting at 0 points at 0 seconds.
 * Scores are cumulative, so they are made non-decreasing. Time points that occur more than once are merged.
 */
function toKnots(timeScores: TimeScore[]) {
    const valid = (timeScores ?? [])
        .filter(x => x && Number.isFinite(x.timePoint) && Number.isFinite(x.score) && x.timePoint >= 0)
        .sort((a, b) => a.timePoint - b.timePoint)

    const times: number[] = [0]
    const scores: number[] = [0]
    for (const { timePoint, score } of valid) {
        const cumulativeScore = Math.max(score, scores[scores.length - 1])
        if (timePoint === times[times.length - 1]) {
            scores[scores.length - 1] = cumulativeScore
        } else {
            times.push(timePoint)
            scores.push(cumulativeScore)
        }
    }

    return { times, scores }
}

/**
 * Computes the slope (points per second) of the trajectory at every knot.
 * Interior slopes use the weighted harmonic mean of the neighbouring secants, which keeps the curve monotone.
 * The end points have a slope of 0, so the ghost starts from standstill and comes to rest at its final score.
 */
function getTangents(times: number[], scores: number[]) {
    const n = times.length
    const slopes = new Array<number>(n).fill(0)

    for (let k = 1; k < n - 1; k++) {
        const hPrev = times[k] - times[k - 1]
        const hNext = times[k + 1] - times[k]
        const secantPrev = (scores[k] - scores[k - 1]) / hPrev
        const secantNext = (scores[k + 1] - scores[k]) / hNext

        // Standing still on either side: the ghost must momentarily stop at this time point to stay monotone
        if (secantPrev <= 0 || secantNext <= 0) continue

        const wPrev = 2 * hNext + hPrev
        const wNext = hNext + 2 * hPrev
        slopes[k] = (wPrev + wNext) / (wPrev / secantPrev + wNext / secantNext)
    }

    return slopes
}
