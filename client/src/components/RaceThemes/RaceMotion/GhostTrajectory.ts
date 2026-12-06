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

const MAX_SPEED_RAMP = 1        // longest time (s) over which the speed changes at a time point, on either side of it
const SPEED_RAMP_FRACTION = 0.25    // the speed changes during at most this fraction of the stretches around a time point

/**
 * Creates the trajectory of a ghost team from its recorded time scores.
 *
 * Instead of jumping when a time point is reached, the ghost is always travelling towards its next time point,
 * at a constant speed: the score gained over that stretch divided by the time it takes. Its speed therefore follows
 * from the data itself, a big score gain over a short time means a fast ghost, a small gain over a long time a slow
 * one, and it never arrives early to then wait for the time point.
 *
 * To avoid sudden jolts, the speed changes gradually around each time point, over at most a second on either side.
 * Outside of those moments the ghost is exactly on the straight line between its time scores; at a time point it is
 * off by at most a quarter of a second's worth of points.
 *
 * Moving on from the start of the race right away, the ghost never stands still before its final time score:
 * where the recorded score stays the same over several time points, the next gain is spread over all of that time.
 * It never moves backwards, and stops at its final time score.
 */
export function createGhostTrajectory(timeScores: TimeScore[]): GhostTrajectory {
    const { times, scores } = toKnots(timeScores)
    const last = times.length - 1

    // Speed over every stretch between two time points, and over how long the speed changes around each time point
    const speeds = times.slice(0, -1).map((t, i) => (scores[i + 1] - scores[i]) / (times[i + 1] - t))
    const speedBefore = (k: number) => (k > 0 ? speeds[k - 1] : 0)
    const speedAfter = (k: number) => (k < last ? speeds[k] : 0)
    const rampWidths = times.map((t, k) => {
        if (k === 0) return 0   // leave the start at full speed right away
        const stretchBefore = t - times[k - 1]
        const stretchAfter = k < last ? times[k + 1] - t : Infinity
        return Math.min(MAX_SPEED_RAMP, SPEED_RAMP_FRACTION * stretchBefore, SPEED_RAMP_FRACTION * stretchAfter)
    })

    const findStretch = (t: number) => {
        // Binary search for the last time point at or before t
        let low = 0
        let high = last
        while (low < high) {
            const mid = (low + high + 1) >> 1
            if (times[mid] <= t) low = mid
            else high = mid - 1
        }
        return low
    }

    /**
     * Position and speed while the speed changes around time point k: it goes linearly from the speed before the
     * time point to the speed after it, starting rampWidth before the time point and ending rampWidth after it.
     */
    const duringRamp = (k: number, t: number) => {
        const w = rampWidths[k]
        const v1 = speedBefore(k)
        const v2 = speedAfter(k)
        const u = t - (times[k] - w)
        return {
            score: scores[k] - v1 * w + v1 * u + ((v2 - v1) * u * u) / (4 * w),
            speed: v1 + ((v2 - v1) * u) / (2 * w),
        }
    }

    const evaluate = (elapsed: number) => {
        if (!(elapsed >= times[0]) || last === 0) return { score: scores[0], speed: 0 }

        const k = findStretch(elapsed)
        if (k < last && times[k + 1] - elapsed < rampWidths[k + 1]) return duringRamp(k + 1, elapsed)
        if (elapsed - times[k] < rampWidths[k]) return duringRamp(k, elapsed)
        if (k === last) return { score: scores[last], speed: 0 }
        return { score: scores[k] + speeds[k] * (elapsed - times[k]), speed: speeds[k] }
    }

    return {
        // Clamped to guard against floating point error, so the ghost never ends up outside its recorded scores
        scoreAt: (elapsed) => Math.min(Math.max(evaluate(elapsed).score, scores[0]), scores[last]),
        speedAt: (elapsed) => Math.max(evaluate(elapsed).speed, 0),
    }
}

/**
 * Cleans up the time scores into knots with strictly increasing times and scores, starting at 0 points at 0 seconds.
 * Scores are cumulative, so they are made non-decreasing, and time points that occur more than once are merged.
 * Of time points with the same score, only the last one is kept, so that the ghost keeps moving instead of
 * standing still until its score changes (it reaches that score later, rather than earlier, than recorded).
 */
function toKnots(timeScores: TimeScore[]) {
    const valid = (timeScores ?? [])
        .filter(x => x && Number.isFinite(x.timePoint) && Number.isFinite(x.score) && x.timePoint >= 0)
        .sort((a, b) => a.timePoint - b.timePoint)

    const times: number[] = [0]
    const scores: number[] = [0]
    for (const { timePoint, score } of valid) {
        const lastIndex = times.length - 1
        const cumulativeScore = Math.max(score, scores[lastIndex])

        if (timePoint === times[lastIndex]) {
            scores[lastIndex] = cumulativeScore     // the same time point: keep the highest score
        } else if (cumulativeScore === scores[lastIndex]) {
            // No gain since the previous time point: move that time point here, except for the start of the race
            if (lastIndex > 0) times[lastIndex] = timePoint
        } else {
            times.push(timePoint)
            scores.push(cumulativeScore)
        }
    }

    return { times, scores }
}
